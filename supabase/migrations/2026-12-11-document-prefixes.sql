-- ===========================================================================
-- DOCUMENT PREFIXES ARE SETTINGS (audit 2 U2; QR, 2026-12-11)
-- ===========================================================================
-- WHY: a letter's and an HR document's prefix (ACL/, ASL/, AD/SCA/, OFR, EMP,
-- PR) was typed in the function that numbers it. Each is now a row of
-- `id_formats`, edited in Settings › Agency › Identity, Reference prefixes,
-- as the house heads are (2026-12-07-reference-prefixes.sql), seeded with
-- today's values, so every next reference reads as it does today.
-- WHAT IT CHANGES
--   * `id_formats` takes six rows, the prefix alone (width and next number
--     unused, the row's check asks for them): `client_letter` ACL,
--     `supplier_letter` ASL, `service_agreement` AD/SCA, `hr_offer` OFR,
--     `hr_contract` EMP, `perf_review` PR. A letter's prefix may hold one
--     slash (`id_formats_check`, `id_format_set`).
--   * `doc_type_serial`, `hiring_doc_serial` and `perf_release` read them
--     through `ref_head(kind)`; `id_format_set` saves them (filed
--     `team.changed` under Reference prefixes); `id_formats_list` lists them
--     after the house heads.
--   * `hiring_docs_serial_check` takes any prefix of 1 to 6 capitals after
--     the head, so an offer or contract already issued keeps its form.
--   * Nothing issued changes: a reference keeps the text it was given.
-- ORDER: this file, then the pages (an old Settings page lists the five
--   house heads alone and saves them as before). Safe to run twice: each
--   check is restated only while it lacks the new pattern; the rows are
--   added only where missing.
-- ROLLBACK: restate the five functions from `git show origin/main~:supabase/schema.sql`;
--   delete the six `id_formats` rows; restore `id_formats_check` to
--   `prefix ~ '^[A-Z]{1,6}$'` (only while no prefix holds a slash),
--   `hiring_docs_serial_check` to `^[A-Z]{1,6}/(OFR|EMP)[0-9]{7}$` (only
--   while no serial holds another prefix) and `id_formats_kind_check`
--   without the six kinds.
-- ===========================================================================

do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''perf_review''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage', 'portal', 'hr', 'quote', 'client', 'supplier',
      'client_letter', 'supplier_letter', 'service_agreement', 'hr_offer', 'hr_contract', 'perf_review'));
  end if;
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%(/[A-Z]{1,6})?%') then
    alter table public.id_formats drop constraint if exists id_formats_check;
    alter table public.id_formats add constraint id_formats_check check ((kind = 'job' and pattern is not null)
      or (kind <> 'job' and prefix ~ '^[A-Z]{1,6}(/[A-Z]{1,6})?$' and width between (case when kind = 'revision' then 1 else 2 end) and 6 and next_no >= 1));
  end if;
  if to_regclass('public.hiring_docs') is not null then
    if not exists (select 1 from pg_constraint c where c.conname = 'hiring_docs_serial_check'
        and c.conrelid = to_regclass('public.hiring_docs') and pg_get_constraintdef(c.oid) like '%^[A-Z]{1,6}/[A-Z]{1,6}[0-9]{7}%') then
      alter table public.hiring_docs drop constraint if exists hiring_docs_serial_check;
      alter table public.hiring_docs add constraint hiring_docs_serial_check
        check (serial is null or serial ~ '^[A-Z]{1,6}/[A-Z]{1,6}[0-9]{7}$') not valid;
    end if;
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values
  ('client_letter', 'ACL', 2, 1), ('supplier_letter', 'ASL', 2, 1), ('service_agreement', 'AD/SCA', 2, 1),
  ('hr_offer', 'OFR', 2, 1), ('hr_contract', 'EMP', 2, 1), ('perf_review', 'PR', 2, 1)
on conflict (kind) do nothing;

create or replace function public.doc_type_serial(p_type text, p_client uuid, p_member uuid, p_supplier uuid, p_day date)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  t       public.doc_types;
  cl      public.clients;
  mb      public.team_members;
  sp      public.suppliers;
  v_day   date := coalesce(p_day, (timezone(public.agency_tz(), now()))::date);
  v_base  text;
  v_serial text;
  v_n     int;
begin
  select * into t from public.doc_types d where d.id = p_type;
  if t.id is null then return jsonb_build_object('error', 'no-type'); end if;
  if t.family = 'client' then
    select * into cl from public.clients c where c.id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
    if coalesce(btrim(cl.client_code), '') = '' then return jsonb_build_object('error', 'no-client-code'); end if;
    v_base := public.ref_head('client_letter') || '/' || upper(btrim(cl.client_code));
  elsif t.family = 'supplier' then
    select * into sp from public.suppliers s where s.id = p_supplier;
    if sp.id is null then return jsonb_build_object('error', 'no-supplier'); end if;
    v_base := public.ref_head(case when t.id = 'supplier_sca' then 'service_agreement' else 'supplier_letter' end) || '/' || upper(btrim(sp.code));
  elsif t.family = 'hr' then
    select * into mb from public.team_members m where m.id = p_member;
    if mb.id is null then return jsonb_build_object('error', 'no-member'); end if;
    if coalesce(btrim(mb.staff_code), '') = '' then return jsonb_build_object('error', 'no-staff-code'); end if;
    v_base := public.ref_head('hr') || '/' || upper(mb.staff_code) || '/' || coalesce(t.code, 'GL') || to_char(v_day, 'YYMM');
    -- Two issues for one colleague, kind and month wait for each other
    -- here, as a letter's do, so the second never takes the first's number
    -- (review 2026-11-24).
    perform pg_advisory_xact_lock(hashtext('adhr:' || v_base));
    v_serial := v_base; v_n := 1;
    while public.serial_taken(v_serial) loop
      v_n := v_n + 1; v_serial := v_base || '-' || v_n;
    end loop;
    return jsonb_build_object('serial', v_serial);
  else
    return jsonb_build_object('error', 'not-issuable');
  end if;
  /* A Supplier Service Agreement is numbered by its month
     ({service agreement prefix}/{Supplier ID}/{YYMM}{NN}, 2026-10-18); every other letter by
     its day. */
  v_base := v_base || '/' || to_char(v_day, case when t.id = 'supplier_sca' then 'YYMM' else 'YYMMDD' end);
  -- Two issuers on one client (or supplier) and day wait for each other
  -- here, so the second never reads the first one's number as free.
  perform pg_advisory_xact_lock(hashtext('acl:' || v_base));
  v_n := 1;
  loop
    v_serial := v_base || case when v_n < 10 then '0' else '' end || v_n;
    exit when not public.serial_taken(v_serial);
    v_n := v_n + 1;
    if v_n > 999 then return jsonb_build_object('error', 'no-serial'); end if;
  end loop;
  return jsonb_build_object('serial', v_serial);
end $$;
revoke all on function public.doc_type_serial(text, uuid, uuid, uuid, date) from public, anon, authenticated;

create or replace function public.hiring_doc_serial(p_kind text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_pre text := public.ref_head('hr') || '/' || public.ref_head(case p_kind when 'offer' then 'hr_offer' else 'hr_contract' end) || to_char(now() at time zone public.agency_tz(), 'YYMM');
  v_n int;
begin
  perform pg_advisory_xact_lock(hashtext('hiring_doc_serial:' || p_kind));
  select coalesce(max(right(d.serial, 3)::int), 0) + 1 into v_n
    from (select d.serial from public.hiring_docs d where d.serial like v_pre || '___'
          union all select k.serial from public.hiring_serials_kept k where k.serial like v_pre || '___') d;
  if v_n > 999 then raise exception 'no-serial'; end if;
  return v_pre || lpad(v_n::text, 3, '0');
end $$;
revoke all on function public.hiring_doc_serial(text) from public, anon, authenticated;

create or replace function public.perf_release(p_token text, p_review uuid, p_rev integer, p_notify boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare err text; m public.team_members; r public.perf_reviews; tm public.team_members; held jsonb;
begin
  err := public.perf_check(p_token, 'work');
  if err is not null then return jsonb_build_object('error', err); end if;
  m := public.ops_me();
  select * into r from public.perf_reviews where id = p_review for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if r.team_member_id = m.id then return jsonb_build_object('error', 'own-review'); end if;
  if p_rev is not null and r.rev <> p_rev then
    return jsonb_build_object('error', 'stale', 'record', public.perf_json(r, true));
  end if;
  if r.status <> 'draft' then return jsonb_build_object('error', 'not-draft'); end if;
  held := public.perf_period_held(r.period);
  if held is not null then return held; end if;
  if not (public.perf_calc(r) ->> 'complete')::boolean then
    return jsonb_build_object('error', 'incomplete');
  end if;
  select * into tm from public.team_members where id = r.team_member_id;
  if r.serial is null and coalesce(btrim(tm.staff_code), '') = '' then
    return jsonb_build_object('error', 'no-staff-code');
  end if;
  update public.perf_reviews set status = 'released', released_at = now(),
         dispute_until = now() + make_interval(days => public.perf_setting('dispute_days', r.period)::integer), reviewer_id = m.id,
         evaluated_on = coalesce(evaluated_on, (now() at time zone public.agency_tz())::date),
         serial = coalesce(serial, public.ref_head('hr') || '/' || upper(btrim(tm.staff_code)) || '/' || public.ref_head('perf_review') || to_char(period, 'YYMM')),
         rev = rev + 1, updated_at = now()
   where id = r.id returning * into r;
  perform public.perf_log(r.id, r.team_member_id, 'released',
    jsonb_build_object('version', r.version, 'notified', coalesce(p_notify, true)));
  if coalesce(p_notify, true) then
    perform public.perf_notify(r.team_member_id, 'perf.released',
      'Your ' || public.perf_month_word(r.period) || ' performance review is ready.',
      -- released again after a correction is told again (audit 2026-11-15)
      'perf.released.' || r.id || '.' || r.version || '.' || r.rev);
  end if;
  return public.perf_json(r, true);
end $$;
revoke all on function public.perf_release(text, uuid, integer, boolean) from public, anon;
revoke all on function public.perf_release(text, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.perf_release(text, uuid, integer, boolean) to authenticated;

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
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' when 'asset' then 'Asset reference' when 'damage' then 'Damage report reference'
    when 'portal' then 'Portal references' when 'hr' then 'HR references' when 'quote' then 'Quotation references'
    when 'client' then 'Client IDs' when 'supplier' then 'Supplier IDs'
    when 'client_letter' then 'Client letters' when 'supplier_letter' then 'Supplier letters' when 'service_agreement' then 'Service agreements'
    when 'hr_offer' then 'Employment offers' when 'hr_contract' then 'Employment contracts' when 'perf_review' then 'Performance reviews' else 'Job reference' end;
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
  -- A letter's prefix may hold one slash (AD/SCA); every other prefix is
  -- capitals alone.
  if v_p !~ (case when p_kind in ('client_letter', 'supplier_letter', 'service_agreement') then '^[A-Z]{1,6}(/[A-Z]{1,6})?$' else '^[A-Z]{1,6}$' end) then
    return jsonb_build_object('error', 'bad-prefix');
  end if;
  -- A reference's head (ADP/, ADHR/), the quotation's prefix or a Client
  -- or Supplier ID's: the prefix alone; a reference or ID already issued
  -- keeps the head it was given.
  -- Two kinds never share a prefix (`id_formats_prefix_uidx`): their
  -- counters would issue one reference twice.
  if exists (select 1 from public.id_formats x where x.kind <> p_kind and upper(btrim(x.prefix)) = v_p) then
    return jsonb_build_object('error', 'prefix-taken', 'kind', (select x.kind from public.id_formats x
                                                               where x.kind <> p_kind and upper(btrim(x.prefix)) = v_p limit 1));
  end if;
  if p_kind in ('portal', 'hr', 'quote', 'client', 'supplier', 'client_letter', 'supplier_letter', 'service_agreement', 'hr_offer', 'hr_contract', 'perf_review') then
    if v_p = f.prefix then return jsonb_build_object('ok', true); end if;
    update public.id_formats set prefix = v_p, updated_at = now(), updated_by = me.id where kind = p_kind;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Reference prefixes', v_word || ': ' || f.prefix || ' → ' || v_p);
    return jsonb_build_object('ok', true);
  end if;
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

create or replace function public.id_formats_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then coalesce(jsonb_agg(jsonb_build_object(
           'kind', f.kind, 'prefix', f.prefix, 'width', f.width,
           'next', case when f.kind = 'trip'
                        then coalesce((select m.last from public.outstation_ref_months m
                                        where m.month = to_char(now() at time zone public.agency_tz(), 'YYYYMM')), 0) + 1
                        when f.kind in ('doc_letter', 'doc_internal', 'doc_standard') then public.doc_series_next(f.kind)
                        when f.kind = 'payment' then public.pos_ref_next()
                        else f.next_no end,
           'pattern', f.pattern)
           order by array_position(array['portal', 'hr', 'quote', 'client', 'supplier',
             'client_letter', 'supplier_letter', 'service_agreement', 'hr_offer', 'hr_contract', 'perf_review', 'creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

select public.functions_tidy();
