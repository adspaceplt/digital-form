-- ===========================================================================
-- RENEWAL AS A LINE OF ITS OWN, ONE START A QUOTATION (2026-12-09)
-- ===========================================================================
-- WHY: QR, 9 Dec 2026 (docs/MAP.md §B, risks 1 to 3): a renewal moved the
-- client's service line to the renewing quotation and wrote its new term,
-- rate and start over the old, so the first quotation's invoice cycles lost
-- it and months tied to it fell outside its dates; the work order read the
-- preferred start first while the invoices read the lines' start; and a
-- line's start was written in two formats.
-- LAYERS (DESIGN.md §7): identity (`renews_id`, the line a renewal
-- continues, on delete set null) and business chain (a quotation's start is
-- its lines', read by its invoices and its work order alike).
-- WHAT IT CHANGES
--   * `client_services.renews_id` (uuid, references client_services, on
--     delete set null); one live continuation a line
--     (`client_services_renews_one`).
--   * `quotation_review`: a renewing line is inserted as a new confirmed
--     line of the renewing quotation, its term, rate and start from the
--     quotation, naming the line it continues; the line renewed is left as
--     it stood. A line already continued is not added again.
--   * `quote_client_extras`: a line already continued is refused for a
--     renewal (`bad-renewal`, as a line not confirmed).
--   * `client_services.start_on` holds a full day alone
--     (`client_services_start_on_day`); a month alone becomes its 1st
--     (live: no such row on 9 Dec 2026). `quotation_start` reads it plainly.
--   * One start a quotation: `work_order_period` reads `quotation_start`
--     (the lines' start, which Approve writes from the preferred start)
--     first, then the preferred start, then the day approved.
--     `work_order_save` stores that period and no longer takes one typed;
--     `work_order_period_follow` keeps a live work order's period on it
--     whenever a line's start moves.
-- ORDER: this file, then the pages (an open tab's work order sheet still
-- sends a period, which is ignored). Safe to run twice.
-- ROLLBACK: drop trigger `client_services_work_order_period` and function
-- `work_order_period_follow`; restate `quotation_review`,
-- `quote_client_extras`, `quotation_start`, `work_order_period` and
-- `work_order_save` from schema.sql as it stood before this file; drop
-- constraint `client_services_start_on_day`. `renews_id` may stay (the
-- renewal lines made meanwhile stay as lines of their quotation).

alter table public.client_services add column if not exists renews_id uuid
  references public.client_services(id) on delete set null;
create unique index if not exists client_services_renews_one
  on public.client_services(renews_id) where renews_id is not null and archived_at is null;

update public.client_services set start_on = start_on || '-01' where start_on ~ '^\d{4}-\d{2}$';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'client_services_start_on_day') then
    alter table public.client_services add constraint client_services_start_on_day
      check (start_on is null or start_on ~ '^\d{4}-\d{2}-\d{2}$');
  end if;
end $$;

/* A live work order's period follows its quotation's start: a line's
   start set, moved or removed repaints it (a completed or removed one is
   left as it stood). */
create or replace function public.work_order_period_follow()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  q public.quotations;
  v_per jsonb;
begin
  if tg_op = 'UPDATE' and new.start_on is not distinct from old.start_on and new.quotation_id is not distinct from old.quotation_id
     and new.archived_at is not distinct from old.archived_at then
    return null;
  end if;
  select * into q from public.quotations x
   where x.id = case when tg_op = 'DELETE' then old.quotation_id else new.quotation_id end;
  if q.id is null then return null; end if;
  v_per := public.work_order_period(q);
  update public.work_orders w
     set period_start = (v_per->>'start')::date, period_end = (v_per->>'end')::date
   where w.quotation_id = q.id and w.removed_at is null and w.status <> 'completed'
     and (w.period_start is distinct from (v_per->>'start')::date or w.period_end is distinct from (v_per->>'end')::date);
  return null;
end $$;
revoke all on function public.work_order_period_follow() from public, anon, authenticated;
drop trigger if exists client_services_work_order_period on public.client_services;
create trigger client_services_work_order_period after insert or update or delete on public.client_services
  for each row execute function public.work_order_period_follow();

create or replace function public.quote_client_extras(p_client uuid, p_lines jsonb, p_sel jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_e public.billing_entities;
  l jsonb;
begin
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    if coalesce(l->>'renews', '') <> '' and not exists (
         select 1 from public.client_services s
          where s.id = (l->>'renews')::uuid and s.client_id = p_client and s.archived_at is null and s.state = 'confirmed'
            and not exists (select 1 from public.client_services x where x.renews_id = s.id and x.archived_at is null)) then
      return jsonb_build_object('error', 'bad-renewal', 'line', l->>'label');
    end if;
  end loop;
  if coalesce(p_sel->>'entity', '') = '' then return '{}'::jsonb; end if;
  if p_sel->>'entity' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('error', 'bad-entity');
  end if;
  select e.* into v_e from public.billing_entities e join public.client_entities ce on ce.entity_id = e.id
   where e.id = (p_sel->>'entity')::uuid and ce.client_id = p_client;
  if v_e.id is null then return jsonb_build_object('error', 'bad-entity'); end if;
  return jsonb_build_object('bill_to', jsonb_strip_nulls(jsonb_build_object('entity_id', v_e.id, 'legal_name', v_e.legal_name,
    'company_no', v_e.company_no, 'billing_address', v_e.billing_address)));
end $$;
revoke all on function public.quote_client_extras(uuid, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.quotation_start(p_id uuid)
returns date language sql stable security definer set search_path = public as $$
  select min(s.start_on::date)
    from public.client_services s
   where s.quotation_id = p_id and s.archived_at is null
$$;
revoke all on function public.quotation_start(uuid) from public, anon, authenticated;

create or replace function public.quotation_review(p_id uuid, p_ok boolean, p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  c  public.clients;
  co jsonb;
  v_note text := btrim(coalesce(p_note, ''));
  v_billing text := 'kept';
  v_lines int := 0;
  v_l jsonb;
  v_admin boolean;
  v_renewed int := 0;
  v_sid uuid;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if q.signed_at is null then return jsonb_build_object('error', 'not-signed'); end if;
  if q.reviewed_at is not null then return jsonb_build_object('error', 'reviewed'); end if;
  if q.submitted_at is null or q.returned_at is not null then return jsonb_build_object('error', 'not-submitted'); end if;
  -- A colleague with no role is no admin: a null here would let anyone through.
  v_admin := coalesce(me.is_admin, false) or coalesce(me.role, '') = 'admin';
  if q.reviewer_id is distinct from me.id and not v_admin then return jsonb_build_object('error', 'not-reviewer'); end if;

  if not coalesce(p_ok, false) then
    if length(v_note) < 2 or length(v_note) > 1000 then return jsonb_build_object('error', 'note-required'); end if;
    update public.quotations set returned_at = now(), return_note = v_note, returned_by = me.name where id = q.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.quotation', q.brand, q.ref || ' · sent back by ' || me.name || ': ' || v_note);
    perform public.quote_sign_tell(array[public.quote_sign_member(q.submitted_by_id)], 'quote.returned',
      'Quotation sent back · ' || q.brand, q.ref || ' · ' || v_note, q.client_id, q.id::text || ':' || now()::text);
    return jsonb_build_object('ok', true, 'returned', true);
  end if;

  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  select * into c from public.clients where id = q.client_id for update;
  v_lines := 0;
  co := q.signed->'company';
  if exists (select 1 from public.bukku_links b where b.kind = 'client' and b.record_id = c.id and b.held_at is not null) then
    v_billing := 'held';
  elsif q.totals ? 'bill_to' then
    v_billing := 'kept';
  elsif coalesce(btrim(c.legal_name), '') = '' and coalesce(btrim(c.company_no), '') = '' and coalesce(btrim(c.billing_address), '') = '' then
    if not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'billing-access'); end if;
    update public.clients
       set legal_name = co->>'legal_name', company_no = co->>'company_no',
           company_no_old = coalesce(co->>'company_no_old', company_no_old), tin = coalesce(co->>'tin', tin),
           sst_no = coalesce(co->>'sst_no', sst_no), billing_address = co->>'billing_address',
           finance_email = coalesce(co->>'finance_email', finance_email)
     where id = c.id;
    v_billing := 'filled';
  elsif exists (select 1 from jsonb_each(coalesce(q.signed->'record_pick', '{}'::jsonb)) p where p.value->>'pick' = 'use') then
    -- The signed name or number the colleague chose over the record's
    -- (QUOTATION BRAND AND COMPANY PICK).
    if not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'billing-access'); end if;
    update public.clients
       set legal_name = case when q.signed->'record_pick'->'legal_name'->>'pick' = 'use' then co->>'legal_name' else legal_name end,
           company_no = case when q.signed->'record_pick'->'company_no'->>'pick' = 'use' then co->>'company_no' else company_no end
     where id = c.id;
    v_billing := 'updated';
  end if;

  update public.client_services set state = 'confirmed'
   where quotation_id = q.id and archived_at is null and state <> 'confirmed';
  select count(*) into v_lines from public.client_services where quotation_id = q.id and archived_at is null;
  /* A renewal (2026-12-09, QR) is a line of its own for the new term,
     naming the line it continues (`renews_id`): the line renewed keeps its
     quotation, dates, rate and tenure, so the first quotation's invoices
     and the months tied to it still read it. A line is continued once. */
  for v_l in select * from jsonb_array_elements(q.lines) loop
    if coalesce(v_l->>'renews', '') <> '' then
      insert into public.client_services (client_id, service_slug, label, qty, rate, unit, state, note,
                                          tenure, term_adjust, term_pct, detail, quotation_id, tax_code, start_on, renews_id)
      select s.client_id, s.service_slug, s.label, (v_l->>'qty')::numeric, (v_l->>'rate')::numeric, s.unit, 'confirmed',
             'Renewed by quotation ' || q.ref,
             case when v_l->>'basis' = 'month' then coalesce((v_l->>'months')::int, (q.totals->>'term')::int) else 1 end,
             v_l->>'basis' = 'month', case when v_l->>'basis' = 'month' then coalesce((v_l->>'pct')::numeric, (q.totals->>'term_pct')::numeric) else 0 end,
             coalesce(nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(v_l->'detail', '[]'::jsonb))),
                                             E'\n'), ''), s.detail),
             q.id, coalesce(nullif(v_l->>'tax_code', ''), s.tax_code), nullif(v_l->>'start', '')::date, s.id
        from public.client_services s
       where s.id = (v_l->>'renews')::uuid and s.client_id = q.client_id and s.archived_at is null
         and not exists (select 1 from public.client_services x where x.renews_id = s.id and x.archived_at is null);
      if found then v_renewed := v_renewed + 1; end if;
    end if;
  end loop;
  if v_lines = 0 then
    for v_l in select * from jsonb_array_elements(q.lines) loop
      if coalesce(v_l->>'renews', '') <> '' then continue; end if;
      insert into public.client_services (client_id, service_slug, label, qty, rate, unit, state, note,
                                          tenure, term_adjust, term_pct, detail, quotation_id, tax_code)
      values (q.client_id,
              case when exists (select 1 from public.services s where s.slug = v_l->>'slug') then v_l->>'slug' end,
              public.quote_line_label(q.totals, v_l), (v_l->>'qty')::numeric, (v_l->>'rate')::numeric,
              case when v_l->>'basis' = 'month' then 'Per month' else 'One-time' end, 'confirmed',
              'Quotation ' || q.ref,
              case when v_l->>'basis' = 'month' then coalesce((v_l->>'months')::int, (q.totals->>'term')::int) else 1 end,
              v_l->>'basis' = 'month', case when v_l->>'basis' = 'month' then coalesce((v_l->>'pct')::numeric, (q.totals->>'term_pct')::numeric) else 0 end,
              nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(v_l->'detail', '[]'::jsonb))), E'\n'), ''),
              q.id, nullif(v_l->>'tax_code', ''))
      returning id into v_sid;
      if coalesce(v_l->>'start', '') <> '' then
        update public.client_services set start_on = (v_l->>'start')::date where id = v_sid;
      end if;
      v_lines := v_lines + 1;
    end loop;
  end if;

  update public.quotations set reviewed_at = now(), reviewed_by = me.name, reviewed_role = nullif(btrim(coalesce(me.designation, '')), '')
   where id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || ' · reviewed and approved by ' || me.name ||
          case when q.reviewer_id is distinct from me.id then ' in place of ' || coalesce(q.reviewer_name, 'the reviewer') else '' end ||
          ' · ' || (v_lines + v_renewed) || case when v_lines + v_renewed = 1 then ' service line confirmed · ' else ' service lines confirmed · ' end ||
          case v_renewed when 0 then '' when 1 then '1 renewed · ' else v_renewed || ' renewed · ' end ||
          case v_billing when 'filled' then 'Billing filled from the signed quotation' when 'updated' then 'Billing updated from the signed quotation' when 'held' then 'Billing not changed, as Bukku keeps this client''s billing details'
               else 'Billing not changed' end);
  perform public.quote_sign_tell(array_remove(array[public.quote_sign_member(q.submitted_by_id), public.quote_sign_member(c.owner_id)], me.id),
    'quote.reviewed', 'Quotation approved · ' || q.brand, q.ref || ' · by ' || me.name, q.client_id, q.id::text);
  return jsonb_build_object('ok', true, 'billing', v_billing, 'lines', v_lines + v_renewed);
end $$;
revoke all on function public.quotation_review(uuid, boolean, text) from public, anon;
grant execute on function public.quotation_review(uuid, boolean, text) to authenticated;

create or replace function public.work_order_period(q public.quotations)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_start date;
  v_term int;
begin
  v_start := coalesce(public.quotation_start(q.id), q.commence_on,
    (q.reviewed_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date);
  v_term := case when exists (select 1 from jsonb_array_elements(q.lines) l where l->>'basis' = 'month')
                 then greatest(1, coalesce(nullif(q.totals->>'term', '')::int,
                   (select max(nullif(l->>'months', '')::int) from jsonb_array_elements(q.lines) l), 1))
                 else 0 end;
  return jsonb_build_object('start', v_start,
    'end', case when v_term > 0 then (v_start + make_interval(months => v_term) - interval '1 day')::date else v_start end);
end $$;
revoke all on function public.work_order_period(public.quotations) from public, anon, authenticated;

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
    if exists (select 1 from public.work_orders x where x.quotation_id = q.id) then
      return jsonb_build_object('error', case when exists (select 1 from public.work_orders x where x.quotation_id = q.id and x.removed_at is null)
                                              then 'exists' else 'removed-exists' end);
    end if;
  end if;

  -- Every check before any write. The period is the quotation's own (its
  -- lines' start over its term, as its invoices read it), never typed.
  v_start := (public.work_order_period(q)->>'start')::date;
  v_end := (public.work_order_period(q)->>'end')::date;
  if length(coalesce(v_schedule, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'schedule', 'max', 2000); end if;
  if length(coalesce(v_delivery, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'delivery', 'max', 2000); end if;
  if length(coalesce(v_notes, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'notes', 'max', 2000); end if;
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
    if length(coalesce(v_note, '')) > 500 then return jsonb_build_object('error', 'too-long', 'field', 'n' || (v_line->>'i'), 'max', 500); end if;
    if public.work_order_priced(v_note) then return jsonb_build_object('error', 'has-amount'); end if;
    v_line := v_line || jsonb_build_object('included', coalesce((v_pick->>'included')::boolean, true));
    if v_note is not null then v_line := v_line || jsonb_build_object('note', v_note); end if;
    if (v_line->>'included')::boolean then v_kept := v_kept + 1; end if;
    v_scope := v_scope || jsonb_build_array(v_line);
  end loop;
  if v_kept = 0 then return jsonb_build_object('error', 'no-lines'); end if;
  if public.work_order_priced(v_scope::text) then return jsonb_build_object('error', 'has-amount'); end if;

  if p_id is null then
    v_ref := public.work_order_ref(q.ref);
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

-- Each live work order takes its quotation's period (none live on 9 Dec 2026).
update public.work_orders w
   set period_start = (public.work_order_period(q)->>'start')::date, period_end = (public.work_order_period(q)->>'end')::date
  from public.quotations q
 where q.id = w.quotation_id and w.removed_at is null and w.status <> 'completed'
   and (w.period_start is distinct from (public.work_order_period(q)->>'start')::date
        or w.period_end is distinct from (public.work_order_period(q)->>'end')::date);

select public.functions_tidy();
