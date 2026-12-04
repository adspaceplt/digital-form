-- ===========================================================================
-- WORK ORDERS (2026-12-04)
-- ===========================================================================
-- WHY: the user asked on 4 Dec for a work order: an internal document, made
-- once a quotation is confirmed, showing the scope of works, the period and
-- the arrangements, printed on the letterhead, and holding no amount of any
-- kind. It is never sent to the client.
-- LAYERS (DESIGN.md §7): `work_orders` links its client and its quotation
-- by id (layer 1); its reference is agency numbering (layer 2, `id_formats`
-- `work_order`); it is fed by an approved quotation (layer 4, docs/MAP.md
-- §B: quotation → work order).
-- WHAT IT CHANGES
--   * `id_formats` gains `work_order` (WO, 3 digits): ADP/WO{YYMM}-{n},
--     counted a month, in Settings › Numbering, Document numbers;
--     `id_format_set` and `id_formats_list` take it.
--   * `work_orders`: read by Clients: Quotations at View in the client's
--     scope; written only by its functions (no write policy):
--     `work_order_prefill` (what the sheet opens with), `work_order_save`
--     (make or edit, at Work), `work_order_set` (issue and back to draft,
--     complete, reopen, remove, restore), `work_order_delete` (a removed one never issued,
--     at Full Access, its reference typed back).
--   * A work order is made only from a quotation signed and approved by
--     its reviewer (`work_order_ready`: `not-confirmed` before), one live
--     a quotation (`exists`). Its scope is the quotation's lines read by the
--     database (`work_order_scope`): a line's name with any amount cut off
--     (`work_order_label`), its quantity, basis, months and the inclusions
--     naming no amount; never a rate, total, discount, tax or term figure.
--     Words typed with an amount are refused `has-amount`
--     (`work_order_priced`).
--   * `activity_section` files `client.work_order` under Clients.
-- ORDER: this file first, then the pages. It only adds (a table, its
-- functions, a numbering row, an Activity tag) and restates
-- `id_formats_list`, `id_format_set` and `activity_section` with one kind
-- more each, so an open tab of the pages before it meets nothing new: its
-- Settings lists only the series it names. A failed run leaves the database
-- as it was (one transaction); the pages then wait.
-- Safe to run twice.
-- ROLLBACK (in order): drop function public.work_order_delete(uuid, text);
-- drop function public.work_order_set(uuid, text, timestamptz); drop
-- function public.work_order_save(uuid, uuid, jsonb, timestamptz); drop
-- function public.work_order_prefill(uuid); drop function
-- public.work_order_ref(date); drop function public.work_order_next(); drop
-- function public.work_order_ready(public.quotations); drop function
-- public.work_order_scope(uuid); drop function public.work_order_label(text);
-- drop function public.work_order_priced(text); run `id_format_set`,
-- `id_formats_list` and `activity_section` from 2026-12-02-document-templates.sql
-- again; drop table public.work_orders; delete from public.id_formats where
-- kind = 'work_order'; restore `id_formats_kind_check` without it.
-- ===========================================================================

-- WORK ORDERS ----------------------------------------------------------------

/* The series in Settings › Numbering, Document numbers. */
alter table public.id_formats drop constraint if exists id_formats_kind_check;
alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
  'doc_letter', 'doc_internal', 'doc_standard', 'work_order'));
insert into public.id_formats (kind, prefix, width, next_no) values ('work_order', 'WO', 3, 1)
on conflict (kind) do nothing;

/* A work order: what ADspace will do for a confirmed quotation, when and
   how, for the team alone. It holds no amount of any kind. */
create table if not exists public.work_orders (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients(id) on delete cascade,
  quotation_id  uuid not null references public.quotations(id) on delete cascade,
  ref           text not null unique,
  status        text not null default 'draft' check (status in ('draft', 'issued', 'completed')),
  scope         jsonb not null default '[]'::jsonb,
  period_start  date not null,
  period_end    date not null,
  schedule      text,
  lead_id       uuid references public.team_members(id) on delete set null,
  lead_name     text,
  contact_id    uuid references public.client_contacts(id) on delete set null,
  contact       jsonb,
  delivery      text,
  notes         text,
  made_by       text,
  made_by_id    uuid,
  updated_by    text,
  updated_by_id uuid,
  issued_at     timestamptz,
  issued_by     text,
  issued_by_id  uuid,
  completed_at  timestamptz,
  completed_by  text,
  completed_by_id uuid,
  removed_at    timestamptz,
  removed_by    text,
  removed_by_id uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint work_orders_period_check check (period_end >= period_start)
);
create index if not exists work_orders_client_idx on public.work_orders (client_id, created_at desc);
create index if not exists work_orders_quotation_idx on public.work_orders (quotation_id);
alter table public.work_orders enable row level security;
revoke all on table public.work_orders from public, anon, authenticated;
grant select on table public.work_orders to authenticated;
drop policy if exists work_orders_read on public.work_orders;
create policy work_orders_read on public.work_orders for select to authenticated
  using (public.allowed('clients.quotes', 'view'));
drop policy if exists client_scope on public.work_orders;
create policy client_scope on public.work_orders as restrictive for select to authenticated
  using ((select public.client_scope_free('view')) or public.client_scope_ok('client', client_id, 'view'));
drop trigger if exists client_scope_guard on public.work_orders;
create trigger client_scope_guard before insert or update on public.work_orders
  for each row execute function public.client_scope_guard('client', 'client_id');
drop trigger if exists whom_ids on public.work_orders;
create trigger whom_ids before insert or update on public.work_orders
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'updated_by', 'updated_by_id', 'issued_by', 'issued_by_id',
    'completed_by', 'completed_by_id', 'removed_by', 'removed_by_id');

/* Words that carry an amount: a currency with a figure, either way round. */
create or replace function public.work_order_priced(p_text text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_text, '') ~* '(^|[^a-z])(rm|myr|sgd|usd)\s*[0-9]|\$\s*[0-9]|[0-9]\s*(rm|myr|sgd|usd)([^a-z]|$)'
$$;
revoke all on function public.work_order_priced(text) from public, anon, authenticated;

/* A line's name without its amount: the name up to the part that prices
   it (Meta advertising · budget up to RM 5,000 reads Meta advertising). */
create or replace function public.work_order_label(p_text text)
returns text language plpgsql immutable set search_path = public as $$
declare
  v_parts text[] := regexp_split_to_array(coalesce(p_text, ''), '\s*(·|,)\s*');
  v_out text := '';
  v_p text;
begin
  if not public.work_order_priced(p_text) then return coalesce(nullif(btrim(coalesce(p_text, '')), ''), 'Service'); end if;
  foreach v_p in array v_parts loop
    exit when public.work_order_priced(v_p);
    v_out := case when v_out = '' then v_p else v_out || ' · ' || v_p end;
  end loop;
  if v_out = '' then
    v_out := btrim(regexp_replace(regexp_replace(coalesce(p_text, ''),
      '(rm|myr|sgd|usd|s\$|us\$|\$)\s*[0-9][0-9,]*(\.[0-9]+)?', '', 'gi'), '\s+(up to|to|of|at|from)?\s*$', '', 'i'));
  end if;
  return coalesce(nullif(btrim(v_out), ''), 'Service');
end $$;
revoke all on function public.work_order_label(text) from public, anon, authenticated;

/* The scope a quotation gives a work order: each line's name, quantity,
   basis, months and inclusions, with no rate, amount, discount or tax,
   and no inclusion naming an amount. `i` is the line's place in the
   quotation, the key the sheet's choices are made by. */
create or replace function public.work_order_scope(p_quotation uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'i', o - 1,
           'label', public.work_order_label(public.quote_line_label(q.totals, l)),
           'qty', case when coalesce(l->>'qty', '') ~ '^[0-9]{1,4}(\.0+)?$' then (l->>'qty')::numeric::int else 1 end,
           'basis', case when l->>'basis' = 'month' then 'month' else 'once' end,
           'months', case when l->>'basis' = 'month'
                          then coalesce(nullif(l->>'months', '')::int, nullif(q.totals->>'term', '')::int) end,
           'detail', coalesce((select jsonb_agg(d) from jsonb_array_elements_text(
                         case when jsonb_typeof(l->'detail') = 'array' then l->'detail' else '[]'::jsonb end) d
                       where btrim(d) <> '' and not public.work_order_priced(d)), '[]'::jsonb))
           order by o), '[]'::jsonb)
    from public.quotations q, jsonb_array_elements(case when jsonb_typeof(q.lines) = 'array' then q.lines else '[]'::jsonb end) with ordinality x(l, o)
   where q.id = p_quotation
$$;
revoke all on function public.work_order_scope(uuid) from public, anon, authenticated;

/* A quotation a work order may be made from: signed and approved by its
   reviewer (on its link or on paper), its lines Confirmed, not cancelled,
   revised, withdrawn or removed. */
create or replace function public.work_order_ready(q public.quotations)
returns text language sql stable security definer set search_path = public as $$
  select case
    when q.id is null or q.removed_at is not null then 'not-found'
    when q.signed_at is null or q.reviewed_at is null then 'not-confirmed'
    when q.status = 'not_proceeding' or q.withdrawn_at is not null then 'not-proceeding'
    when exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then 'revised'
  end
$$;
revoke all on function public.work_order_ready(public.quotations) from public, anon, authenticated;

/* The month's next number, as Settings shows it. */
create or replace function public.work_order_next()
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(w.ref from length(h.head) + 1)::bigint), 0) + 1
    from (select 'ADP/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-' as head
            from public.id_formats f where f.kind = 'work_order') h
    left join public.work_orders w on upper(w.ref) like h.head || '%'
     and substring(w.ref from length(h.head) + 1) ~ '^[0-9]{1,9}$' $$;
revoke all on function public.work_order_next() from public, anon, authenticated;

/* A work order's reference: ADP/{prefix}{YYMM}-{n}, counted a month,
   under a lock on the month so two never take one number. */
create or replace function public.work_order_ref(p_day date)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v_head text;
  v_n bigint;
  v_ref text;
begin
  select * into f from public.id_formats x where x.kind = 'work_order';
  if f.kind is null or f.prefix is null then return null; end if;
  v_head := 'ADP/' || f.prefix || to_char(p_day, 'YYMM') || '-';
  perform pg_advisory_xact_lock(hashtext('workorder:' || v_head));
  select coalesce(max(substring(w.ref from length(v_head) + 1)::bigint), 0) + 1 into v_n
    from public.work_orders w
   where upper(w.ref) like v_head || '%' and substring(w.ref from length(v_head) + 1) ~ '^[0-9]{1,9}$';
  loop
    v_ref := v_head || lpad(v_n::text, greatest(coalesce(f.width, 3), length(v_n::text)), '0');
    exit when not public.serial_taken(v_ref) and not exists (select 1 from public.work_orders w where upper(w.ref) = upper(v_ref));
    v_n := v_n + 1;
  end loop;
  return v_ref;
end $$;
revoke all on function public.work_order_ref(date) from public, anon, authenticated;

/* What the sheet opens with for a quotation: its scope, the period from
   its start (the client's preferred start, else its lines' start, else the
   day it was approved) over its term, the client's person in charge and
   primary contact. */
create or replace function public.work_order_prefill(p_quotation uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  c  public.clients;
  v_why text;
  v_start date;
  v_term int;
  v_contact uuid;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_quotation;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  v_why := public.work_order_ready(q);
  if v_why is not null then return jsonb_build_object('error', v_why); end if;
  if exists (select 1 from public.work_orders w where w.quotation_id = q.id and w.removed_at is null) then
    return jsonb_build_object('error', 'exists');
  end if;
  select * into c from public.clients x where x.id = q.client_id;
  v_start := coalesce(q.commence_on,
    (select min(s.start_on::date) from public.client_services s
      where s.quotation_id = q.id and s.archived_at is null and s.start_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    (q.reviewed_at at time zone public.agency_tz())::date);
  v_term := case when exists (select 1 from jsonb_array_elements(q.lines) l where l->>'basis' = 'month')
                 then greatest(1, coalesce(nullif(q.totals->>'term', '')::int,
                   (select max(nullif(l->>'months', '')::int) from jsonb_array_elements(q.lines) l), 1))
                 else 0 end;
  select k.id into v_contact from public.client_contacts k
   where k.client_id = q.client_id and k.archived_at is null
   order by k.is_primary desc nulls last, k.created_at limit 1;
  return jsonb_build_object('ok', true, 'quotation', q.ref, 'scope', public.work_order_scope(q.id),
    'period_start', v_start,
    'period_end', case when v_term > 0 then (v_start + make_interval(months => v_term) - interval '1 day')::date else v_start end,
    'lead_id', (select t.id from public.team_members t where t.id = c.owner_id and t.active),
    'contact_id', v_contact);
end $$;
revoke all on function public.work_order_prefill(uuid) from public, anon;
grant execute on function public.work_order_prefill(uuid) to authenticated;
create or replace function public.id_format_set(p_kind text, p_prefix text, p_width int, p_next bigint, p_pattern text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  f   public.id_formats;
  v_p text := upper(btrim(coalesce(p_prefix, '')));
  v_t text := btrim(coalesce(p_pattern, ''));
  v_top bigint;
  v_moved text[] := '{}';
  v_word text;
  v_monthly boolean := p_kind in ('trip', 'request', 'revision', 'doc_letter', 'doc_internal', 'doc_standard', 'work_order');
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.id_formats where kind = p_kind for update;
  if f.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_word := case p_kind when 'creator' then 'Creator ID' when 'campaign' then 'Campaign ID' when 'trip' then 'Outstation trip number'
    when 'request' then 'Request number' when 'revision' then 'Quotation revision' when 'doc_letter' then 'Letters'
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'work_order' then 'Work orders' else 'Job reference' end;
  if p_kind = 'job' then
    if length(v_t) > 40 or position('{creator}' in v_t) = 0 or position('{campaign}' in v_t) = 0 then
      return jsonb_build_object('error', 'bad-pattern');
    end if;
    if v_t is distinct from f.pattern then
      update public.id_formats set pattern = v_t, updated_at = now(), updated_by = me.id where kind = p_kind;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'team.changed', 'Creator and campaign IDs', v_word || ': ' || f.pattern || ' → ' || v_t);
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if v_p !~ '^[A-Z]{1,6}$' then return jsonb_build_object('error', 'bad-prefix'); end if;
  if p_width is null or p_width < (case when p_kind = 'revision' then 1 when p_kind in ('request', 'doc_letter', 'doc_internal', 'doc_standard', 'work_order') then 3 else 2 end)
     or p_width > (case p_kind when 'revision' then 3 else 6 end) then return jsonb_build_object('error', 'bad-width'); end if;
  if p_next is null or p_next < 1 then return jsonb_build_object('error', 'bad-next'); end if;
  -- A creator's payment details reference: its Creator ID and a run of n.
  if p_kind = 'creator' and v_t <> '' and (length(v_t) > 40 or position('{creator}' in v_t) = 0 or v_t !~ '\{n{1,6}\}') then
    return jsonb_build_object('error', 'bad-request-pattern');
  end if;
  -- The next number stays above every number in use under that prefix; a
  -- trip's and a document series' number counts afresh each month, and a
  -- request's letters are drawn at random, so none of them keeps a next
  -- number.
  if v_monthly then
    v_top := null;
  elsif p_kind = 'creator' then
    select max(substring(c.creator_code from length(v_p) + 1)::bigint) into v_top
      from public.creators c where c.creator_code ~ ('^' || v_p || '[0-9]+$');
  else
    select max(substring(m.campaign_code from length(v_p) + 1)::bigint) into v_top
      from public.campaigns m where m.campaign_code ~ ('^' || v_p || '[0-9]+$');
  end if;
  if v_top is not null and p_next <= v_top then
    return jsonb_build_object('error', 'bad-next', 'top', v_top);
  end if;
  v_moved := array_remove(array[
    case when v_p <> f.prefix then 'prefix ' || f.prefix || ' → ' || v_p end,
    case when p_width <> f.width then 'digits ' || f.width || ' → ' || p_width end,
    case when not v_monthly and p_next <> f.next_no then 'next ' || f.next_no || ' → ' || p_next end,
    case when p_kind = 'creator' and v_t <> '' and v_t is distinct from f.pattern
         then 'payment details reference ' || coalesce(f.pattern, 'not set') || ' → ' || v_t end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.id_formats set prefix = v_p, width = p_width, next_no = case when v_monthly then f.next_no else p_next end,
    pattern = case when p_kind = 'creator' and v_t <> '' then v_t else pattern end,
    updated_at = now(), updated_by = me.id
   where kind = p_kind;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', case when p_kind = 'trip' then 'Outstation trip numbers' when p_kind in ('request', 'revision') then 'Request and quotation numbers'
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard', 'work_order') then 'Document numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.id_format_set(text, text, int, bigint, text) from public, anon;
grant execute on function public.id_format_set(text, text, int, bigint, text) to authenticated;

create or replace function public.id_formats_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then coalesce(jsonb_agg(jsonb_build_object(
           'kind', f.kind, 'prefix', f.prefix, 'width', f.width,
           'next', case when f.kind = 'trip'
                        then coalesce((select m.last from public.outstation_ref_months m
                                        where m.month = to_char(now() at time zone public.agency_tz(), 'YYYYMM')), 0) + 1
                        when f.kind in ('doc_letter', 'doc_internal', 'doc_standard') then public.doc_series_next(f.kind)
                        when f.kind = 'work_order' then public.work_order_next()
                        else f.next_no end,
           'pattern', f.pattern)
           order by array_position(array['creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard', 'work_order'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

/* Make or edit a work order. The scope is the quotation's, read again
   here: the page sends only which lines stay and a note on each, never a
   line's words. Typed words carrying an amount are refused. */
create or replace function public.work_order_save(p_id uuid, p_quotation uuid, p_payload jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  pl  jsonb := coalesce(p_payload, '{}'::jsonb);
  w   public.work_orders;
  q   public.quotations;
  v_why text;
  v_base jsonb;
  v_scope jsonb := '[]'::jsonb;
  v_line jsonb;
  v_pick jsonb;
  v_note text;
  v_start date;
  v_end date;
  v_schedule text := nullif(btrim(coalesce(pl->>'schedule', '')), '');
  v_delivery text := nullif(btrim(coalesce(pl->>'delivery', '')), '');
  v_notes text := nullif(btrim(coalesce(pl->>'notes', '')), '');
  v_lead uuid;
  v_lead_name text;
  v_contact uuid;
  v_card jsonb;
  v_ref text;
  v_kept int := 0;
  v_now timestamptz := now();
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_id is not null then
    select * into w from public.work_orders x where x.id = p_id for update;
    if w.id is null or not public.client_scope_ok('client', w.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
    if w.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
    if w.status = 'completed' then return jsonb_build_object('error', 'completed'); end if;
    if p_expected is not null and w.updated_at is distinct from p_expected then
      return jsonb_build_object('error', 'stale', 'row', to_jsonb(w));
    end if;
    select * into q from public.quotations x where x.id = w.quotation_id;
  else
    select * into q from public.quotations x where x.id = p_quotation for update;
    if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
    v_why := public.work_order_ready(q);
    if v_why is not null then return jsonb_build_object('error', v_why); end if;
    if exists (select 1 from public.work_orders x where x.quotation_id = q.id and x.removed_at is null) then
      return jsonb_build_object('error', 'exists');
    end if;
  end if;

  -- Every check before any write.
  begin
    v_start := nullif(pl->>'period_start', '')::date;
    v_end := nullif(pl->>'period_end', '')::date;
  exception when others then
    return jsonb_build_object('error', 'bad-period');
  end;
  if v_start is null or v_end is null or v_end < v_start then return jsonb_build_object('error', 'bad-period'); end if;
  if length(coalesce(v_schedule, '')) > 2000 or length(coalesce(v_delivery, '')) > 2000 or length(coalesce(v_notes, '')) > 2000 then
    return jsonb_build_object('error', 'too-long');
  end if;
  if public.work_order_priced(v_schedule) or public.work_order_priced(v_delivery) or public.work_order_priced(v_notes) then
    return jsonb_build_object('error', 'has-amount');
  end if;
  if coalesce(pl->>'lead_id', '') <> '' then
    if pl->>'lead_id' !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-lead'); end if;
    select t.id, t.name into v_lead, v_lead_name from public.team_members t where t.id = (pl->>'lead_id')::uuid and t.active;
    if v_lead is null then return jsonb_build_object('error', 'bad-lead'); end if;
  end if;
  if coalesce(pl->>'contact_id', '') <> '' then
    if pl->>'contact_id' !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-contact'); end if;
    select k.id, jsonb_strip_nulls(jsonb_build_object('name', k.name, 'salutation', k.salutation, 'role', k.role,
             'phone', k.phone, 'email', k.email))
      into v_contact, v_card
      from public.client_contacts k where k.id = (pl->>'contact_id')::uuid and k.client_id = q.client_id and k.archived_at is null;
    if v_contact is null then return jsonb_build_object('error', 'bad-contact'); end if;
  end if;
  v_base := public.work_order_scope(q.id);
  for v_line in select * from jsonb_array_elements(v_base) loop
    select p into v_pick from jsonb_array_elements(case when jsonb_typeof(pl->'lines') = 'array' then pl->'lines' else '[]'::jsonb end) p
     where p->>'i' = v_line->>'i' limit 1;
    v_note := nullif(btrim(coalesce(v_pick->>'note', '')), '');
    if length(coalesce(v_note, '')) > 500 then return jsonb_build_object('error', 'too-long'); end if;
    if public.work_order_priced(v_note) then return jsonb_build_object('error', 'has-amount'); end if;
    v_line := v_line || jsonb_build_object('included', coalesce((v_pick->>'included')::boolean, true));
    if v_note is not null then v_line := v_line || jsonb_build_object('note', v_note); end if;
    if (v_line->>'included')::boolean then v_kept := v_kept + 1; end if;
    v_scope := v_scope || jsonb_build_array(v_line);
  end loop;
  if v_kept = 0 then return jsonb_build_object('error', 'no-lines'); end if;
  if public.work_order_priced(v_scope::text) then return jsonb_build_object('error', 'has-amount'); end if;

  if p_id is null then
    v_ref := public.work_order_ref((v_now at time zone public.agency_tz())::date);
    if v_ref is null then return jsonb_build_object('error', 'no-series'); end if;
    insert into public.work_orders (client_id, quotation_id, ref, scope, period_start, period_end, schedule, lead_id, lead_name,
                                    contact_id, contact, delivery, notes, made_by, made_by_id, updated_by, updated_by_id)
    values (q.client_id, q.id, v_ref, v_scope, v_start, v_end, v_schedule, v_lead, v_lead_name, v_contact, v_card, v_delivery, v_notes,
            me.name, me.id, me.name, me.id)
    returning * into w;
    insert into public.activity_log (actor, action, subject, detail, client_id)
    values (me.name, 'client.work_order', q.brand, w.ref || ' created from ' || q.ref, q.client_id);
  else
    update public.work_orders
       set scope = v_scope, period_start = v_start, period_end = v_end, schedule = v_schedule, lead_id = v_lead, lead_name = v_lead_name,
           contact_id = v_contact, contact = v_card, delivery = v_delivery, notes = v_notes,
           updated_by = me.name, updated_by_id = me.id, updated_at = v_now
     where id = w.id
    returning * into w;
    insert into public.activity_log (actor, action, subject, detail, client_id)
    values (me.name, 'client.work_order', q.brand, w.ref || ' edited', q.client_id);
  end if;
  return jsonb_build_object('ok', true, 'id', w.id, 'ref', w.ref, 'row', to_jsonb(w));
end $$;
revoke all on function public.work_order_save(uuid, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.work_order_save(uuid, uuid, jsonb, timestamptz) to authenticated;

/* Issue, Mark completed, Reopen, Remove and Restore, each with its way
   back: `draft` takes an issued one back to Draft (Issue's Undo), Reopen a
   completed one to Issued, Restore a removed one. */
create or replace function public.work_order_set(p_id uuid, p_act text, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  w  public.work_orders;
  v_brand text;
  v_word text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_act, '') not in ('issue', 'draft', 'complete', 'reopen', 'remove', 'restore') then return jsonb_build_object('error', 'bad-act'); end if;
  select * into w from public.work_orders x where x.id = p_id for update;
  if w.id is null or not public.client_scope_ok('client', w.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and w.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', to_jsonb(w));
  end if;
  if p_act = 'restore' then
    if w.removed_at is null then return jsonb_build_object('ok', true, 'row', to_jsonb(w)); end if;
  elsif w.removed_at is not null then
    return jsonb_build_object('error', 'removed');
  end if;
  if p_act = 'issue' and w.status <> 'draft' then return jsonb_build_object('error', 'not-draft'); end if;
  if p_act in ('complete', 'draft') and w.status <> 'issued' then return jsonb_build_object('error', 'not-issued'); end if;
  if p_act = 'reopen' and w.status <> 'completed' then return jsonb_build_object('error', 'not-completed'); end if;
  update public.work_orders
     set status = case p_act when 'issue' then 'issued' when 'draft' then 'draft' when 'complete' then 'completed' when 'reopen' then 'issued' else status end,
         issued_at = case p_act when 'issue' then now() when 'draft' then null else issued_at end,
         issued_by = case p_act when 'issue' then me.name when 'draft' then null else issued_by end,
         issued_by_id = case p_act when 'issue' then me.id when 'draft' then null else issued_by_id end,
         completed_at = case p_act when 'complete' then now() when 'reopen' then null else completed_at end,
         completed_by = case p_act when 'complete' then me.name when 'reopen' then null else completed_by end,
         completed_by_id = case p_act when 'complete' then me.id when 'reopen' then null else completed_by_id end,
         removed_at = case p_act when 'remove' then now() when 'restore' then null else removed_at end,
         removed_by = case p_act when 'remove' then me.name when 'restore' then null else removed_by end,
         removed_by_id = case p_act when 'remove' then me.id when 'restore' then null else removed_by_id end,
         updated_by = me.name, updated_by_id = me.id, updated_at = now()
   where id = w.id
  returning * into w;
  select q.brand into v_brand from public.quotations q where q.id = w.quotation_id;
  v_word := case p_act when 'issue' then ' issued' when 'draft' then ' back to Draft' when 'complete' then ' marked completed' when 'reopen' then ' reopened'
                       when 'remove' then ' removed' else ' restored' end;
  insert into public.activity_log (actor, action, subject, detail, client_id)
  values (me.name, 'client.work_order', coalesce(v_brand, ''), w.ref || v_word, w.client_id);
  return jsonb_build_object('ok', true, 'row', to_jsonb(w));
end $$;
revoke all on function public.work_order_set(uuid, text, timestamptz) from public, anon;
grant execute on function public.work_order_set(uuid, text, timestamptz) to authenticated;

/* Delete: a removed work order that was never issued, its reference typed
   back, at Clients: Quotations Full Access. An issued one is kept. */
create or replace function public.work_order_delete(p_id uuid, p_ref text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  w  public.work_orders;
  v_brand text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into w from public.work_orders x where x.id = p_id for update;
  if w.id is null or not public.client_scope_ok('client', w.client_id, 'manage') then return jsonb_build_object('error', 'not-found'); end if;
  if upper(btrim(coalesce(p_ref, ''))) <> upper(w.ref) then return jsonb_build_object('error', 'mismatch'); end if;
  if w.removed_at is null then return jsonb_build_object('error', 'not-removed'); end if;
  if w.issued_at is not null then return jsonb_build_object('error', 'issued'); end if;
  select q.brand into v_brand from public.quotations q where q.id = w.quotation_id;
  delete from public.work_orders where id = w.id;
  insert into public.activity_log (actor, action, subject, detail, client_id)
  values (me.name, 'client.work_order', coalesce(v_brand, ''), w.ref || ' deleted', w.client_id);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.work_order_delete(uuid, text) from public, anon;
grant execute on function public.work_order_delete(uuid, text) to authenticated;

create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.deleted', 'post.edited', 'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

-- END OF WORK ORDERS ---------------------------------------------------------

select public.functions_tidy();
