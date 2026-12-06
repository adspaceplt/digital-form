-- Company assets: purchase bills from Bukku, and the reference's separator
-- (2026-12-06; docs/rules/assets.md).
--
--   * An asset or damage report reference may stand with no separator
--     (ADFA109 beside AST-0001): `id_formats.pattern` of kinds `asset` and
--     `damage` holds it, '' none, null or '-' a hyphen; set in Settings ›
--     Numbering (`id_format_set` p_pattern 'none' or 'hyphen'), read by
--     `id_ref_next` (the one join of prefix, separator and digits),
--     `asset_ref_take`, `asset_report_ref_take` and `assets_list`.
--   * `asset_bill_lines`: Bukku's purchase bills' lines, kept by
--     `bukku-sync` `assetbills` (the service role's `asset_bill_lines_take`),
--     a bill read once (`asset_bill_reads`); RLS on, no policy, no grant.
--   * `asset_bill_matches()` (Team › Assets Full control): each asset with
--     no Bukku bill beside the best line held for it (its words and its
--     price), with a confidence; never applied by itself.
--   * `asset_bill_take(p_rows)` (Full control): the ticked rows alone, each
--     filling the purchase date, the Bukku bill and the supplier matched
--     (its Bukku link, else its name; else none); `asset_bill_undo(p_rows)`
--     puts back what it changed while nothing has changed since.
--   * `asset_bill_find(p_number)` (Edit): one bill held, by its number, with
--     its lines and the supplier matched, for the asset sheet's Read bill.
--
-- Safe to run twice. Rollback: drop the six functions and two tables;
-- restore `asset_ref_take`, `asset_report_ref_take`, `assets_list` and
-- `id_format_set` from 2026-12-06-assets-release-2.sql /
-- 2026-12-05-assets-release-1.sql; update id_formats set pattern = null
-- where kind in ('asset', 'damage').

-- ---- The separator --------------------------------------------------------
create or replace function public.id_ref_next(p_kind text, p_no bigint default null)
returns text language sql stable security definer set search_path = public as $$
  select f.prefix || case when f.pattern = '' then '' else '-' end
         || lpad(coalesce(p_no, f.next_no)::text, greatest(f.width, length(coalesce(p_no, f.next_no)::text)), '0')
    from public.id_formats f where f.kind = p_kind
$$;
revoke all on function public.id_ref_next(text, bigint) from public, anon, authenticated;

create or replace function public.asset_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v text;
begin
  select * into f from public.id_formats x where x.kind = 'asset' for update;
  if f.kind is null or f.prefix is null then return null; end if;
  loop
    v := public.id_ref_next('asset', f.next_no);
    f.next_no := f.next_no + 1;
    exit when not exists (select 1 from public.assets a where upper(a.ref) = upper(v));
  end loop;
  update public.id_formats set next_no = f.next_no where kind = 'asset';
  return v;
end $$;
revoke all on function public.asset_ref_take() from public, anon, authenticated;

create or replace function public.asset_report_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v text;
begin
  select * into f from public.id_formats x where x.kind = 'damage' for update;
  if f.kind is null or f.prefix is null then return null; end if;
  loop
    v := public.id_ref_next('damage', f.next_no);
    f.next_no := f.next_no + 1;
    exit when not exists (select 1 from public.asset_reports r where upper(r.ref) = upper(v));
  end loop;
  update public.id_formats set next_no = f.next_no where kind = 'damage';
  return v;
end $$;
revoke all on function public.asset_report_ref_take() from public, anon, authenticated;

create or replace function public.assets_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_reports jsonb;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select coalesce(jsonb_agg(x.j order by x.c desc), '[]'::jsonb) into v_reports
    from (select public.asset_report_json(r, false) as j, r.created_at as c from public.asset_reports r) x
   where x.j ->> 'state' <> 'closed';
  return jsonb_build_object('ok', true,
    'rows', coalesce((select jsonb_agg(public.asset_json(a.id) order by t.sort, lower(a.name), a.ref)
                        from public.assets a join public.asset_types t on t.id = a.type_id), '[]'::jsonb),
    'reports', v_reports,
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'grp', t.grp, 'life', t.life_years)
                                order by t.sort, lower(t.name)) from public.asset_types t), '[]'::jsonb),
    'people', public.asset_people(),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name))
                             from public.suppliers s where s.status <> 'inactive'), '[]'::jsonb),
    'terms', (select jsonb_build_object('version', (public.asset_terms_now() ->> 'version')::int)),
    'decide_two', coalesce(public.app_setting('asset_decide_two', null), 1) = 1,
    'next_ref', public.id_ref_next('asset'));
end $$;
revoke all on function public.assets_list() from public, anon;
grant execute on function public.assets_list() to authenticated;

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
  v_monthly boolean := p_kind in ('trip', 'request', 'revision', 'doc_letter', 'doc_internal', 'doc_standard', 'payment');
  -- An asset's or a damage report's separator: 'none' or 'hyphen', else kept.
  v_sep text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.id_formats where kind = p_kind for update;
  if f.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_word := case p_kind when 'creator' then 'Creator ID' when 'campaign' then 'Campaign ID' when 'trip' then 'Outstation trip number'
    when 'request' then 'Request number' when 'revision' then 'Quotation revision' when 'doc_letter' then 'Letters'
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' when 'asset' then 'Asset reference' when 'damage' then 'Damage report reference' else 'Job reference' end;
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
  if p_kind in ('asset', 'damage') then
    if p_pattern is not null and p_pattern not in ('none', 'hyphen') then return jsonb_build_object('error', 'bad-separator'); end if;
    v_sep := case p_pattern when 'none' then '' when 'hyphen' then '-' else case when f.pattern = '' then '' else '-' end end;
  end if;
  if p_width is null or p_width < (case when p_kind = 'revision' then 1 when p_kind in ('request', 'doc_letter', 'doc_internal', 'doc_standard', 'payment') then 3 else 2 end)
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
  elsif p_kind = 'asset' then
    select max(substring(a.ref from length(v_p) + length(v_sep) + 1)::bigint) into v_top
      from public.assets a where a.ref ~ ('^' || v_p || v_sep || '[0-9]+$');
  elsif p_kind = 'damage' then
    select max(substring(r.ref from length(v_p) + length(v_sep) + 1)::bigint) into v_top
      from public.asset_reports r where r.ref ~ ('^' || v_p || v_sep || '[0-9]+$');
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
         then 'payment details reference ' || coalesce(f.pattern, 'not set') || ' → ' || v_t end,
    case when p_kind in ('asset', 'damage') and v_sep is distinct from (case when f.pattern = '' then '' else '-' end)
         then 'separator ' || case when f.pattern = '' then 'none' else 'hyphen' end || ' → ' || case when v_sep = '' then 'none' else 'hyphen' end end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.id_formats set prefix = v_p, width = p_width, next_no = case when v_monthly then f.next_no else p_next end,
    pattern = case when p_kind = 'creator' and v_t <> '' then v_t when p_kind in ('asset', 'damage') then nullif(v_sep, '-') else pattern end,
    updated_at = now(), updated_by = me.id
   where kind = p_kind;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', case when p_kind = 'trip' then 'Outstation trip numbers' when p_kind in ('request', 'revision') then 'Request and quotation numbers'
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' when p_kind = 'payment' then 'Payment numbers' when p_kind = 'asset' then 'Asset numbers' when p_kind = 'damage' then 'Damage report numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.id_format_set(text, text, int, bigint, text) from public, anon;
grant execute on function public.id_format_set(text, text, int, bigint, text) to authenticated;

-- ---- Bukku's purchase bills, kept for matching ----------------------------
create table if not exists public.asset_bills (
  bill_id      bigint primary key,
  number       text,
  bill_date    date not null,
  contact_id   bigint,
  contact_name text,
  total        numeric(14, 2),
  read_at      timestamptz not null default now()
);
create index if not exists asset_bills_number_idx on public.asset_bills (upper(btrim(number)));
alter table public.asset_bills enable row level security;
revoke all on table public.asset_bills from public, anon, authenticated;

create table if not exists public.asset_bill_lines (
  bill_id     bigint not null references public.asset_bills(bill_id) on delete cascade,
  line_no     int not null,
  description text,
  quantity    numeric(14, 4),
  unit_price  numeric(14, 2),
  amount      numeric(14, 2),
  words       text[] not null default '{}',
  primary key (bill_id, line_no)
);
create index if not exists asset_bill_lines_words_idx on public.asset_bill_lines using gin (words);
alter table public.asset_bill_lines enable row level security;
revoke all on table public.asset_bill_lines from public, anon, authenticated;

/* The words a name or a bill line is matched by: lower case, letters and
   digits, two characters or more, the measures and joining words left out. */
create or replace function public.asset_words(p_text text)
returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct w), '{}')
    from regexp_split_to_table(lower(coalesce(p_text, '')), '[^a-z0-9]+') w
   where char_length(w) >= 2
     and w not in ('gb', 'tb', 'inch', 'in', 'cm', 'mm', 'and', 'the', 'set', 'with', 'for', 'of', 'to', 'pcs', 'pc', 'unit', 'units', 'new')
$$;
revoke all on function public.asset_words(text) from public, anon;

/* Which bills are held already: bukku-sync reads the rest. */
create or replace function public.asset_bills_held()
returns bigint[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(b.bill_id), '{}') from public.asset_bills b
$$;
revoke all on function public.asset_bills_held() from public, anon, authenticated;
grant execute on function public.asset_bills_held() to service_role;

/* bukku-sync's write: each bill and its lines, every row checked before
   any is written; a bill read again replaces its lines. */
create or replace function public.asset_bill_lines_take(p_bills jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b jsonb;
  l jsonb;
  i int;
  n int := 0;
begin
  if jsonb_typeof(p_bills) <> 'array' then return jsonb_build_object('error', 'bad-request'); end if;
  for b in select * from jsonb_array_elements(p_bills) loop
    if coalesce(b->>'id', '') !~ '^[0-9]{1,15}$' or coalesce(b->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
       or jsonb_typeof(coalesce(b->'lines', '[]'::jsonb)) <> 'array' then
      return jsonb_build_object('error', 'bad-request', 'bill', b->>'id');
    end if;
  end loop;
  for b in select * from jsonb_array_elements(p_bills) loop
    insert into public.asset_bills (bill_id, number, bill_date, contact_id, contact_name, total, read_at)
    values ((b->>'id')::bigint, left(nullif(btrim(b->>'number'), ''), 60), (b->>'date')::date,
            nullif(b->>'contact_id', '')::bigint, left(nullif(btrim(b->>'contact_name'), ''), 200),
            nullif(b->>'total', '')::numeric, now())
    on conflict (bill_id) do update set number = excluded.number, bill_date = excluded.bill_date, contact_id = excluded.contact_id,
      contact_name = excluded.contact_name, total = excluded.total, read_at = now();
    delete from public.asset_bill_lines x where x.bill_id = (b->>'id')::bigint;
    i := 0;
    for l in select * from jsonb_array_elements(coalesce(b->'lines', '[]'::jsonb)) loop
      i := i + 1;
      insert into public.asset_bill_lines (bill_id, line_no, description, quantity, unit_price, amount, words)
      values ((b->>'id')::bigint, i, left(nullif(btrim(l->>'description'), ''), 1000),
              case when coalesce(l->>'quantity', '') ~ '^-?[0-9.]+$' then (l->>'quantity')::numeric end,
              case when coalesce(l->>'unit_price', '') ~ '^-?[0-9.]+$' then round((l->>'unit_price')::numeric, 2) end,
              case when coalesce(l->>'amount', '') ~ '^-?[0-9.]+$' then round((l->>'amount')::numeric, 2) end,
              public.asset_words(l->>'description'));
    end loop;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'kept', n);
end $$;
revoke all on function public.asset_bill_lines_take(jsonb) from public, anon, authenticated;
grant execute on function public.asset_bill_lines_take(jsonb) to service_role;

/* The supplier a bill names: its Bukku link, else the one supplier of its
   name; none otherwise. */
create or replace function public.asset_bill_supplier(p_contact bigint, p_name text)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.id from public.bukku_links k join public.suppliers s on s.id = k.record_id
      where k.kind = 'supplier' and k.contact_id = p_contact limit 1),
    (select min(s.id::text)::uuid from public.suppliers s
      where lower(btrim(s.name)) = lower(btrim(coalesce(p_name, '')))
     having count(*) = 1))
$$;
revoke all on function public.asset_bill_supplier(bigint, text) from public, anon, authenticated;

/* What the caller may do with bills: bukku-sync asks before it spends the
   token. */
create or replace function public.asset_bill_gate()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('work', public.assets_may('work'), 'manage', public.assets_may('manage'))
$$;
revoke all on function public.asset_bill_gate() from public, anon;
grant execute on function public.asset_bill_gate() to authenticated;

/* One bill as the matcher and the sheet show it. */
create or replace function public.asset_bill_json(p_bill bigint, p_line int)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('bill_id', b.bill_id, 'number', b.number, 'date', b.bill_date, 'supplier', b.contact_name,
           'supplier_id', public.asset_bill_supplier(b.contact_id, b.contact_name), 'total', b.total,
           'line', l.line_no, 'description', l.description, 'quantity', l.quantity, 'unit_price', l.unit_price, 'amount', l.amount)
    from public.asset_bills b left join public.asset_bill_lines l on l.bill_id = b.bill_id and l.line_no = p_line
   where b.bill_id = p_bill
$$;
revoke all on function public.asset_bill_json(bigint, int) from public, anon, authenticated;

/* Match Bukku bills (Full control): each asset with no Bukku bill, its best
   line held (the price equal to its cost, its words shared) and how sure;
   none where no line shares a word or the price. */
create or replace function public.asset_bill_matches()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.assets_may('manage') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true,
    'bills', (select count(*) from public.asset_bills),
    'read_at', (select max(b.read_at) from public.asset_bills b),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'cost', a.cost, 'type', t.name,
               'purchased_on', a.purchased_on,
               'match', case when m.bill_id is not null then public.asset_bill_json(m.bill_id, m.line_no) || jsonb_build_object('sure', m.sure) end)
               order by (m.bill_id is null), m.rank desc nulls last, a.ref)
        from public.assets a
        join public.asset_types t on t.id = a.type_id
        left join lateral (
          select x.bill_id, x.line_no, x.score as rank,
                 case when x.price and x.shared >= 1 then 'high' when x.price or x.ratio >= 0.5 then 'medium' else 'low' end as sure
            from (
              select l.bill_id, l.line_no, b.bill_date,
                     (a.cost is not null and (abs(a.cost - coalesce(l.unit_price, -1)) <= 0.01 or abs(a.cost - coalesce(l.amount, -1)) <= 0.01
                       or (coalesce(l.quantity, 0) > 0 and abs(a.cost - l.amount / l.quantity) <= 0.01))) as price,
                     cardinality(array(select unnest(aw.w) intersect select unnest(l.words))) as shared,
                     cardinality(array(select unnest(aw.w) intersect select unnest(l.words)))::numeric / greatest(cardinality(aw.w), 1) as ratio,
                     0::numeric as score
                from public.asset_bill_lines l
                join public.asset_bills b on b.bill_id = l.bill_id
                cross join (select public.asset_words(a.name) as w) aw
               where l.words && aw.w
                  or (a.cost is not null and (abs(a.cost - coalesce(l.unit_price, -1)) <= 0.01 or abs(a.cost - coalesce(l.amount, -1)) <= 0.01))
            ) y
            cross join lateral (select y.bill_id, y.line_no, y.price, y.shared, y.ratio,
                                       (case when y.price then 0.6 else 0 end + 0.4 * y.ratio) as score, y.bill_date) x
           where x.shared >= 1 or x.price
           order by x.score desc, x.bill_date desc
           limit 1) m on true
       where a.bukku_bill is null), '[]'::jsonb));
end $$;
revoke all on function public.asset_bill_matches() from public, anon;
grant execute on function public.asset_bill_matches() to authenticated;

/* The ticked rows alone (Full control): each fills its purchase date, its
   Bukku bill and the supplier matched (kept where none is matched); every
   row checked before any is written. Answers what each held before, for
   its Undo. */
create or replace function public.asset_bill_take(p_rows jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  r   jsonb;
  a   public.assets;
  b   public.asset_bills;
  v_sup uuid;
  v_before jsonb := '[]'::jsonb;
begin
  if me.id is null or not public.assets_may('manage') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return jsonb_build_object('error', 'nothing'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(r->>'asset', '') !~ '^[0-9a-f-]{36}$' or coalesce(r->>'bill', '') !~ '^[0-9]{1,15}$' then
      return jsonb_build_object('error', 'bad-request');
    end if;
    if not exists (select 1 from public.assets x where x.id = (r->>'asset')::uuid) then return jsonb_build_object('error', 'not-found'); end if;
    if not exists (select 1 from public.asset_bills x where x.bill_id = (r->>'bill')::bigint) then return jsonb_build_object('error', 'no-bill'); end if;
  end loop;
  for r in select * from jsonb_array_elements(p_rows) loop
    select * into a from public.assets x where x.id = (r->>'asset')::uuid for update;
    select * into b from public.asset_bills x where x.bill_id = (r->>'bill')::bigint;
    v_sup := public.asset_bill_supplier(b.contact_id, b.contact_name);
    v_before := v_before || jsonb_build_object('asset', a.id, 'purchased_on', a.purchased_on, 'supplier_id', a.supplier_id,
                                               'bukku_bill', a.bukku_bill, 'taken', left(b.number, 40));
    update public.assets
       set purchased_on = least(b.bill_date, (now() at time zone public.agency_tz())::date), bukku_bill = left(b.number, 40),
           supplier_id = coalesce(v_sup, a.supplier_id), updated_by = me.name, updated_by_id = me.id, updated_at = now()
     where id = a.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.edited', a.ref, a.name || ': purchase read from Bukku bill ' || coalesce(b.number, b.bill_id::text));
  end loop;
  return jsonb_build_object('ok', true, 'taken', jsonb_array_length(p_rows), 'before', v_before);
end $$;
revoke all on function public.asset_bill_take(jsonb) from public, anon;
grant execute on function public.asset_bill_take(jsonb) to authenticated;

/* Undo (Full control): each asset back as it was, while it still holds the
   bill taken; one changed since is named and left. */
create or replace function public.asset_bill_undo(p_rows jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  r   jsonb;
  a   public.assets;
begin
  if me.id is null or not public.assets_may('manage') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_rows) <> 'array' then return jsonb_build_object('error', 'bad-request'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(r->>'asset', '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-request'); end if;
    select * into a from public.assets x where x.id = (r->>'asset')::uuid;
    if a.id is null or a.bukku_bill is distinct from r->>'taken' then
      return jsonb_build_object('error', 'moved-on', 'ref', a.ref);
    end if;
  end loop;
  for r in select * from jsonb_array_elements(p_rows) loop
    update public.assets
       set purchased_on = nullif(r->>'purchased_on', '')::date, bukku_bill = nullif(r->>'bukku_bill', ''),
           supplier_id = nullif(r->>'supplier_id', '')::uuid, updated_by = me.name, updated_by_id = me.id, updated_at = now()
     where id = (r->>'asset')::uuid
     returning * into a;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.edited', a.ref, a.name || ': purchase from Bukku undone');
  end loop;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_bill_undo(jsonb) from public, anon;
grant execute on function public.asset_bill_undo(jsonb) to authenticated;

/* One bill held, by its number (Edit): the asset sheet's Read bill. */
create or replace function public.asset_bill_find(p_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id bigint;
begin
  if not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if char_length(btrim(coalesce(p_number, ''))) not between 1 and 60 then return jsonb_build_object('error', 'bad-request'); end if;
  select b.bill_id into v_id from public.asset_bills b where upper(btrim(b.number)) = upper(btrim(p_number))
   order by b.bill_date desc limit 1;
  if v_id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'bill', public.asset_bill_json(v_id, null) - 'line' - 'description' - 'quantity' - 'unit_price' - 'amount'
    || jsonb_build_object('lines', coalesce((select jsonb_agg(jsonb_build_object('line', l.line_no, 'description', l.description,
                                       'quantity', l.quantity, 'unit_price', l.unit_price, 'amount', l.amount) order by l.line_no)
                                       from public.asset_bill_lines l where l.bill_id = v_id), '[]'::jsonb)));
end $$;
revoke all on function public.asset_bill_find(text) from public, anon;
grant execute on function public.asset_bill_find(text) to authenticated;

select public.functions_tidy();
