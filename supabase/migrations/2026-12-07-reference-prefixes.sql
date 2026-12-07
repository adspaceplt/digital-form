-- ===========================================================================
-- REFERENCE PREFIXES ARE SETTINGS (2026-12-07)
-- ===========================================================================
-- WHY: the Saved settings sweep's D1 (QR, 2026-12-07: "go settings"): the
-- house heads ADP/ and ADHR/ and the quotation's QT were typed in fourteen
-- functions and six page lines. Each is now a numbering setting, read
-- wherever a reference is made or checked, seeded with today's values, so
-- nothing reads differently.
-- WHAT IT CHANGES
--   * `id_formats` takes three rows: `portal` ADP (every ADP/ reference:
--     requests, quotations, documents, payments), `hr` ADHR (offers,
--     contracts, HR letters, payslips) and `quote` QT (a quotation's
--     prefix after the head). Their width and next number are unused (the
--     row's check asks for them). Settings › Agency › Identity, Reference
--     prefixes, edits them (`id_format_set`, Business settings Work, filed
--     `team.changed` under Reference prefixes); `id_formats_list` lists them
--     first.
--   * `ref_head(kind)` reads one; `quote_ref`, `quote_draft_ref`,
--     `public_request_ref`, `doc_series_next`, `doc_series_ref`,
--     `pos_ref_next`, `pos_ref_take`, `hiring_doc_serial`,
--     `doc_type_serial` and `perf_release` make their references from it.
--   * What reads a reference reads any head, so a reference already issued
--     keeps its form: `request_ref_find` drops any head typed,
--     `quotation_edit` asks whether a reference is of the quotation's month
--     whatever its head, `work_order_ref` takes the serial after any head
--     and prefix (a quotation's; a reference that is no quotation's never
--     reaches a work order). The five `request_ref` checks and
--     `hiring_docs.serial`'s take any head of 1 to 6 capitals.
-- ORDER: this file first, then the pages (an old page types ADP/ in its
--   examples, which still read true until a prefix is changed). Safe to run
--   twice: each check is restated only while it lacks the new pattern.
--   A rerun of 2026-11-29-request-ref-tiers.sql after the portal head has
--   changed fails (its checks name ADP/) and rolls back whole.
-- ROLLBACK: restate each function from its file before this one
--   (`git show origin/main~:supabase/schema.sql`); put the five request_ref
--   checks back as 2026-11-29-request-ref-tiers.sql states them and
--   `hiring_docs_serial_check` to `^ADHR/(OFR|EMP)[0-9]{7}$` (only while no
--   reference holds another head); delete the three `id_formats` rows; drop
--   `ref_head(text)`.
-- ===========================================================================

/* Three heads beside the other numbers: widened only while the check lacks
   'quote', so a re-run never narrows it. */
do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''quote''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage', 'portal', 'hr', 'quote'));
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values ('portal', 'ADP', 2, 1), ('hr', 'ADHR', 2, 1), ('quote', 'QT', 2, 1)
on conflict (kind) do nothing;

/* A submitted request's and an HR document's reference under any head. */
do $$
declare t text;
begin
  foreach t in array array['client_detail_forms', 'supplier_forms', 'hiring_candidates', 'client_requests', 'feedback_responses'] loop
    if not exists (select 1 from pg_constraint c where c.conname = t || '_request_ref_check'
        and c.conrelid = ('public.' || t)::regclass and pg_get_constraintdef(c.oid) like '%^[A-Z]{1,6}/[A-Z]{1,6}%') then
      execute format('alter table public.%I drop constraint if exists %I', t, t || '_request_ref_check');
      execute format('alter table public.%I add constraint %I check (request_ref is null or request_ref ~ %L) not valid',
        t, t || '_request_ref_check', '^[A-Z]{1,6}/[A-Z]{1,6}[0-9]{4}-[A-Z2-9]{3,6}$');
    end if;
  end loop;
  if to_regclass('public.hiring_docs') is not null then
    if not exists (select 1 from pg_constraint c where c.conname = 'hiring_docs_serial_check'
        and c.conrelid = to_regclass('public.hiring_docs') and pg_get_constraintdef(c.oid) like '%^[A-Z]{1,6}/(OFR|EMP)%') then
      alter table public.hiring_docs drop constraint if exists hiring_docs_serial_check;
      alter table public.hiring_docs add constraint hiring_docs_serial_check
        check (serial is null or serial ~ '^[A-Z]{1,6}/(OFR|EMP)[0-9]{7}$') not valid;
    end if;
  end if;
end $$;

/* A reference's head or prefix as Settings holds it (`portal`, `hr`,
   `quote`). */
create or replace function public.ref_head(p_kind text)
returns text language sql stable security definer set search_path = public as $$
  select f.prefix from public.id_formats f where f.kind = p_kind
$$;
revoke all on function public.ref_head(text) from public, anon, authenticated;

create or replace function public.request_ref_find(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_q   text := upper(regexp_replace(regexp_replace(coalesce(p_q, ''), '^\s*[A-Za-z]{1,6}/', '', 'i'), '[^A-Za-z0-9-]', '', 'g'));
  v_out jsonb := '[]'::jsonb;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if length(v_q) < 3 or length(v_q) > 20 then return jsonb_build_object('ok', true, 'rows', v_out); end if;
  if public.allowed('clients.billing', 'view') then
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('kind', 'client', 'ref', x.request_ref, 'id', x.id, 'slug', x.slug,
        'name', x.name, 'code', x.client_code, 'at', x.submitted_at) order by x.submitted_at desc)
      from (select f.request_ref, f.submitted_at, c.id, c.slug, c.name, c.client_code
              from public.client_detail_forms f join public.clients c on c.id = f.client_id
             where f.request_ref like '%' || v_q || '%' and public.client_seen(c.id, 'view')
             order by f.submitted_at desc limit 5) x), '[]'::jsonb);
  end if;
  if public.allowed('clients.requests', 'view') then
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('kind', 'request', 'ref', x.request_ref, 'id', x.id, 'slug', x.slug,
        'name', x.name, 'code', x.client_code, 'at', x.created_at) order by x.created_at desc)
      from (select r.request_ref, r.created_at, c.id, c.slug, c.name, c.client_code
              from public.client_requests r join public.clients c on c.id = r.client_id
             where r.request_ref like '%' || v_q || '%' and public.client_seen(c.id, 'view')
             order by r.created_at desc limit 5) x), '[]'::jsonb);
  end if;
  if public.allowed('clients', 'view') then
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('kind', 'feedback', 'ref', x.request_ref, 'id', x.id, 'slug', x.slug,
        'name', x.name, 'code', x.client_code, 'at', x.submitted_at) order by x.submitted_at desc)
      from (select s.request_ref, s.submitted_at, c.id, c.slug, c.name, c.client_code
              from public.feedback_responses s join public.clients c on c.id = s.client_id
             where s.request_ref like '%' || v_q || '%' and public.client_seen(c.id, 'view')
             order by s.submitted_at desc limit 5) x), '[]'::jsonb);
  end if;
  if public.allowed('suppliers', 'view') then
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('kind', 'supplier', 'ref', x.request_ref, 'id', x.id,
        'name', x.name, 'code', x.code, 'at', x.submitted_at) order by x.submitted_at desc)
      from (select f.request_ref, f.submitted_at, s.id, s.name, s.code
              from public.supplier_forms f join public.suppliers s on s.id = f.supplier_id
             where f.request_ref like '%' || v_q || '%'
             order by f.submitted_at desc limit 5) x), '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'rows', v_out);
end $$;
revoke all on function public.request_ref_find(text) from public, anon;
grant execute on function public.request_ref_find(text) to authenticated;

create or replace function public.quote_ref(p_brand text, p_at timestamptz)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v_z text := upper(left(regexp_replace(coalesce(p_brand, ''), '[^A-Za-z]', '', 'g'), 1));
  v_head text;
  v_n int;
begin
  if v_z = '' then v_z := 'X'; end if;
  v_head := public.ref_head('portal') || '/' || public.ref_head('quote') || to_char(p_at at time zone public.agency_tz(), 'YYMM') || '-' || v_z;
  perform pg_advisory_xact_lock(hashtext('quote_ref:' || v_head));
  -- A deleted quotation's reference is kept, so it is never issued again.
  select coalesce(max(substr(x.ref, length(v_head) + 1)::int), 0) + 1 into v_n
    from (select q.ref from public.quotations q
          union all
          select k.ref from public.quotation_refs_kept k) x
   where x.ref like v_head || '%' and substr(x.ref, length(v_head) + 1) ~ '^[0-9]+$';
  return v_head || lpad(v_n::text, 2, '0');
end $$;
revoke all on function public.quote_ref(text, timestamptz) from public, anon, authenticated;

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
         serial = coalesce(serial, public.ref_head('hr') || '/' || upper(btrim(tm.staff_code)) || '/PR' || to_char(period, 'YYMM')),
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

create or replace function public.hiring_doc_serial(p_kind text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_pre text := public.ref_head('hr') || '/' || case p_kind when 'offer' then 'OFR' else 'EMP' end || to_char(now() at time zone public.agency_tz(), 'YYMM');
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

create or replace function public.quote_draft_ref(p_at timestamptz)
returns text language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'BCDFGHJKLMNPQRSTVWXZ';
  v_out text; v_bytes bytea; v_i int; v_b int;
begin
  loop
    v_out := '';
    v_bytes := gen_random_bytes(16);
    for v_i in 0..15 loop
      v_b := get_byte(v_bytes, v_i);
      if v_b < 240 and length(v_out) < 4 then v_out := v_out || substr(alphabet, 1 + (v_b % 20), 1); end if;
    end loop;
    continue when length(v_out) < 4;
    v_out := public.ref_head('portal') || '/' || public.ref_head('quote') || to_char(p_at at time zone public.agency_tz(), 'YYMM') || '-DRAFT-' || v_out;
    exit when not exists (select 1 from public.quotations q where q.ref = v_out);
  end loop;
  return v_out;
end $$;
revoke all on function public.quote_draft_ref(timestamptz) from public, anon, authenticated;

create or replace function public.quotation_edit(p_id uuid, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_q public.quotations;
  v_c public.clients;
  v_on date := public.doc_day_of(p_sel->>'date');
  v_card jsonb;
  v_ref text;
  v_was_ref text;
  v_p jsonb;
  v_fx numeric;
  v_now timestamptz := now();
  v_days int;
  v_v jsonb;
  v_sel jsonb;
  v_was numeric;
  v_is numeric;
  v_cur text;
  v_n int;
  v_doc text;
  v_x jsonb;
  v_b jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-request'); end if;
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  v_card := public.quote_card(v_on, nullif(btrim(coalesce(p_sel->>'card', '')), ''));
  select * into v_q from public.quotations where id = p_id for update;
  if v_q.id is null or not public.client_scope_ok('client', v_q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if v_q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  if v_q.signed_at is not null or v_q.reviewed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if v_q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = v_q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if v_q.sent_out_at is not null or v_q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  -- A quotation a letter or service lines came from keeps its figures
  -- (2026-11-07), as its removal is refused then: Edit makes its revision.
  select count(*) into v_n from public.client_services s where s.quotation_id = v_q.id;
  if v_n > 0 then return jsonb_build_object('error', 'lines', 'count', v_n); end if;
  select d.number into v_doc from public.client_documents d
   where d.lines @> jsonb_build_array(jsonb_build_object('quotation_id', v_q.id::text))
   order by d.created_at limit 1;
  if v_doc is not null then return jsonb_build_object('error', 'letter', 'number', v_doc); end if;
  select * into v_c from public.clients where id = v_q.client_id;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  -- As the team builds it: a colleague is saving, so their edits, names,
  -- descriptions and its one brand are kept on a website request too
  -- (COLLEAGUE'S SAVE ON A WEBSITE REQUEST, 2026-11-27); the public page
  -- itself never adjusts nor sends brands (quotation_make).
  v_sel := p_sel - 'client' - 'date';
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, true), v_fx);
  if v_p ? 'error' then return v_p; end if;
  v_x := public.quote_extras(case when v_q.source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if v_q.source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_was := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  -- Valid for its own days (Build quote's Valid for), website requests
  -- too, else the Business setting (QUOTATION VALID FOR ITS OWN DAYS).
  v_v := public.quote_extras(jsonb_build_object('valid', v_sel->'valid'));
  if v_v ? 'error' then return v_v; end if;
  v_days := coalesce((v_v->>'valid_days')::int, public.app_setting('quote_valid_days', (v_now at time zone public.agency_tz())::date), 30)::int;
  /* A team's quotation dated into another month takes that month's
     reference (it has not been sent); the one it held is kept, never
     issued again. */
  v_ref := v_q.ref; v_was_ref := v_q.ref;
  if v_q.source = 'console' and v_q.ref !~ ('^[A-Z]{1,6}/[A-Z]{1,6}' || to_char(v_on, 'YYMM') || '-') then
    -- A draft moved to another month takes that month's draft reference and
    -- spends no number (QUOTATIONS CONFIRMED, 2026-11-26).
    if v_q.confirmed_at is null then
      v_ref := public.quote_draft_ref(v_now);
    else
      v_ref := public.quote_ref(v_q.brand, v_now);
      insert into public.quotation_refs_kept (ref) values (v_q.ref) on conflict do nothing;
    end if;
  end if;
  update public.quotations
     set ref = v_ref, version = v_card->>'version', version_id = (v_card->>'id')::uuid, selection = v_sel,
         lines = v_p->'lines', totals = v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x,
         -- A team's quotation is dated when it is made ready; a website one
         -- keeps the day it was asked for (its validity runs from its send).
         issued_at = case when v_q.source = 'console' then v_now else issued_at end,
         -- A website quotation already sent runs from the day it was sent.
         valid_until = case when v_q.source <> 'console' and v_q.released_at is not null
                            then (v_q.released_at at time zone public.agency_tz())::date + v_days
                            else (v_now at time zone public.agency_tz())::date + v_days end
   where id = v_q.id
  returning * into v_q;
  v_is := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  v_cur := case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_c.name,
          case when v_ref <> v_was_ref then v_was_ref || ' → ' else '' end || v_q.ref || ' edited · ' ||
          coalesce(v_cur || to_char(v_was, 'FM999,999,990.00'), 'not set') || ' → ' ||
          coalesce(v_cur || to_char(v_is, 'FM999,999,990.00'), 'not set') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref);
end $$;
revoke all on function public.quotation_edit(uuid, jsonb) from public, anon;
grant execute on function public.quotation_edit(uuid, jsonb) to authenticated;

create or replace function public.public_request_ref(p_at timestamptz)
returns text language plpgsql volatile set search_path = public, extensions as $$
declare
  letters constant text := 'BCDFGHJKLMNPQRSTVWXZ';
  mixed constant text := 'BCDFGHJKLMNPQRSTVWXZ23456789';
  deny constant text[] := array['FCK', 'FKN', 'SHT', 'KKK', 'XXX', 'WTF', 'STD', 'NGR', 'PKM', 'BBW', 'DCK', 'CNT', 'PSS', 'TTS'];
  f public.id_formats;
  v_n int; v_w int; v_tier int; v_set text; v_len int; v_deny text; v_held jsonb;
  v_total bigint; v_at bigint; v_step bigint; v_x bigint; v_seen bigint;
  v_out text; v_head text; v_bytes bytea; v_i int;
begin
  -- One draw at a time until the caller's transaction ends, so two
  -- submissions in the same moment never take one number.
  perform pg_advisory_xact_lock(hashtext('public_request_ref'));
  select * into f from public.id_formats where kind = 'request';
  v_n := greatest(3, least(6, coalesce(f.width, 3)));
  v_head := public.ref_head('portal') || '/' || coalesce(nullif(f.prefix, ''), 'REQ') || to_char(p_at at time zone public.agency_tz(), 'YYMM') || '-';
  v_deny := array_to_string(deny, '|');
  -- Every code the month holds, wherever one is held, read once.
  select coalesce(jsonb_object_agg(u.code, true), '{}'::jsonb) into v_held
    from (select substr(h.ref, length(v_head) + 1) as code
            from (select q.ref from public.quotations q
                  union all select q.request_ref from public.quotations q
                  union all select k.ref from public.quotation_refs_kept k
                  union all select d.request_ref from public.client_detail_forms d
                  union all select s.request_ref from public.supplier_forms s
                  union all select c.request_ref from public.hiring_candidates c
                  union all select r.request_ref from public.client_requests r
                  union all select b.request_ref from public.feedback_responses b) h
           where left(h.ref, length(v_head)) = v_head
           group by 1) u;
  -- The tiers: each width from the Settings one to 6, letters, then
  -- letters and digits.
  for v_tier in 0 .. (6 - v_n) * 2 + 1 loop
    v_w := v_n + v_tier / 2;
    v_set := case when v_tier % 2 = 0 then letters else mixed end;
    v_len := length(v_set);
    v_total := power(v_len, v_w)::bigint;
    -- The order: a random first code, a random step prime to the count.
    v_bytes := gen_random_bytes(8);
    v_at := 0; v_step := 0;
    for v_i in 0..3 loop
      v_at := v_at * 256 + get_byte(v_bytes, v_i);
      v_step := v_step * 256 + get_byte(v_bytes, v_i + 4);
    end loop;
    v_at := v_at % v_total;
    v_step := 1 + v_step % (v_total - 1);
    while gcd(v_step, v_total) <> 1 loop v_step := 1 + v_step % (v_total - 1); end loop;
    v_seen := 0;
    while v_seen < v_total loop
      v_seen := v_seen + 1;
      v_out := ''; v_x := v_at;
      for v_i in 1..v_w loop
        v_out := v_out || substr(v_set, 1 + (v_x % v_len)::int, 1);
        v_x := v_x / v_len;
      end loop;
      v_at := (v_at + v_step) % v_total;
      -- A code of letters alone belongs to the tier before.
      continue when v_tier % 2 = 1 and v_out !~ '[2-9]';
      continue when translate(v_out, '256789', 'ZSGTBG') ~ v_deny;
      continue when v_held ? v_out;
      return v_head || v_out;
    end loop;
  end loop;
  raise exception 'public_request_ref: no free number';
end $$;
revoke all on function public.public_request_ref(timestamptz) from public, anon, authenticated;

create or replace function public.doc_series_next(p_kind text)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(d.serial from length(h.head) + 1)::bigint), 0) + 1
    from (select public.ref_head('portal') || '/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-' as head
            from public.id_formats f where f.kind = p_kind) h
    left join public.documents d on upper(d.serial) like h.head || '%'
     and substring(d.serial from length(h.head) + 1) ~ '^[0-9]{1,9}$' $$;
revoke all on function public.doc_series_next(text) from public, anon, authenticated;

create or replace function public.doc_series_ref(p_kind text, p_day date)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v_head text;
  v_n bigint;
  v_ref text;
begin
  select * into f from public.id_formats x where x.kind = p_kind;
  if f.kind is null or f.prefix is null then return null; end if;
  v_head := public.ref_head('portal') || '/' || f.prefix || to_char(p_day, 'YYMM') || '-';
  perform pg_advisory_xact_lock(hashtext('docseries:' || v_head));
  select coalesce(max(substring(d.serial from length(v_head) + 1)::bigint), 0) + 1 into v_n
    from public.documents d
   where upper(d.serial) like v_head || '%' and substring(d.serial from length(v_head) + 1) ~ '^[0-9]{1,9}$';
  loop
    v_ref := v_head || lpad(v_n::text, greatest(coalesce(f.width, 4), length(v_n::text)), '0');
    exit when not public.serial_taken(v_ref);
    v_n := v_n + 1;
  end loop;
  return v_ref;
end $$;
revoke all on function public.doc_series_ref(text, date) from public, anon, authenticated;

create or replace function public.pos_ref_next()
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(p.ref from length(h.head) + 1)::bigint), 0) + 1
    from (select public.ref_head('portal') || '/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-' as head
            from public.id_formats f where f.kind = 'payment') h
    left join public.pos_payments p on upper(p.ref) like h.head || '%'
     and substring(p.ref from length(h.head) + 1) ~ '^[0-9]{1,9}$'
$$;
revoke all on function public.pos_ref_next() from public, anon, authenticated;

create or replace function public.pos_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v_head text;
  v_n bigint;
begin
  select * into f from public.id_formats x where x.kind = 'payment';
  if f.kind is null then return null; end if;
  v_head := public.ref_head('portal') || '/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-';
  perform pg_advisory_xact_lock(hashtext('posref:' || v_head));
  v_n := public.pos_ref_next();
  return v_head || lpad(v_n::text, greatest(coalesce(f.width, 4), length(v_n::text)), '0');
end $$;
revoke all on function public.pos_ref_take() from public, anon, authenticated;

create or replace function public.work_order_ref(p_quote_ref text)
returns text language sql immutable set search_path = public as $$
  select 'WO-' || case when coalesce(p_quote_ref, '') ~ '/[A-Z]{1,6}[0-9]{4}-' then regexp_replace(p_quote_ref, '^.*/[A-Z]{1,6}([0-9]{4}-)', '\1')
                       else regexp_replace(coalesce(p_quote_ref, ''), '[^A-Za-z0-9-]+', '-', 'g') end
$$;
revoke all on function public.work_order_ref(text) from public, anon, authenticated;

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
    v_base := 'ACL/' || upper(btrim(cl.client_code));
  elsif t.family = 'supplier' then
    select * into sp from public.suppliers s where s.id = p_supplier;
    if sp.id is null then return jsonb_build_object('error', 'no-supplier'); end if;
    v_base := case when t.id = 'supplier_sca' then 'AD/SCA/' else 'ASL/' end || upper(btrim(sp.code));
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
     (AD/SCA/{Supplier ID}/{YYMM}{NN}, 2026-10-18); every other letter by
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
    when 'portal' then 'Portal references' when 'hr' then 'HR references' when 'quote' then 'Quotation references' else 'Job reference' end;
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
  -- A reference's head (ADP/, ADHR/) or the quotation's prefix: the prefix
  -- alone; a reference already issued keeps the head it was given.
  if p_kind in ('portal', 'hr', 'quote') then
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
           order by array_position(array['portal', 'hr', 'quote', 'creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

select public.functions_tidy();
