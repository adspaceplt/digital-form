-- ===========================================================================
-- A QUOTATION KEEPS ONE NUMBER (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026: once a quotation is issued it keeps one number for
-- life. An edit after issue never adds -R1, -R2 nor makes a copy the client
-- sees; the quotation's date becomes the date of the last saved edit, and
-- each saved edit is an entry in its history (R{n}, date, who, what changed,
-- its PDF as it was), as Bukku's change log. The client's link and /verify/
-- show the latest. This supersedes the -Rn numbering of 2026-11-26.
-- WHAT IT CHANGES
--   * `quotation_versions` (new, written and read by functions alone): one
--     row a version of an issued quotation, its content as it stood.
--   * `quotations.revision`, `revised_at` (the latest version's number and
--     time) and `merged_into` (an old -Rn quotation folded into the one it
--     revised, 2026-12-09-quotation-revisions-folded.sql), each granted.
--   * `quote_version_summary(o, n)`, `quote_version_add(...)` (helpers,
--     closed): what changed between two versions; one version kept.
--   * `quotation_edit`: an issued quotation (a team's confirmed, a website
--     one sent) saves in place as its next revision, its reference kept,
--     `sent` no longer refused; the first revision keeps the quotation as
--     issued as R0; a revision clears the client's change request.
--   * `quotation_confirm`: a draft always takes the month's reference.
--   * `quotation_issued`: a folded quotation is no longer issued on its own.
--   * `verify_find`: a reference or Document ID an earlier version bore
--     finds its quotation.
--   * `quotation_history(p_id)` (new, Clients: Quotations at View): the
--     versions, newest first, with what each PDF needs.
--   * `quotation_replace` and `quote_revision_ref` dropped; the `revision`
--     numbering row deleted (its Settings row goes with the page).
-- ORDER: this file first (the old page meets `sent` no more on Edit, a
-- quotation it would revise is saved in place; its Adjust and send, after
-- making a draft, meets a missing `quotation_replace` and names the draft
-- as not recorded as a revision), then the pages, then
-- 2026-12-09-quotation-revisions-folded.sql. Safe to run twice.
-- ROLLBACK: run `quotation_edit` from 2026-12-09-one-copy-per-setting.sql,
-- `quotation_confirm` and `quotation_replace` and `quote_revision_ref` from
-- 2026-11-28-country-profile.sql and 2026-11-26-quotations-confirmed.sql
-- (their last forms in schema.sql before this band), `quotation_issued`
-- from 2026-11-26-quotations-issued-when-created.sql, `verify_find` from
-- 2026-12-05-document-template-signing.sql; re-insert the `revision`
-- id_formats row (R, 1); then `drop function if exists
-- public.quotation_history(uuid), public.quote_version_add(public.quotations,
-- integer, timestamptz, text, uuid, jsonb), public.quote_version_summary(jsonb,
-- jsonb);` The table and columns may stay (nothing else reads them).
-- ===========================================================================

-- A QUOTATION KEEPS ONE NUMBER -------------------------------------------------

create table if not exists public.quotation_versions (
  id           uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  n            integer not null,
  ref          text not null,
  doc_code     text,
  brand        text,
  version      text,
  version_id   uuid references public.rate_card_versions(id) on delete restrict,
  selection    jsonb,
  lines        jsonb,
  totals       jsonb,
  issued_at    timestamptz,
  valid_until  date,
  made_by      text,
  made_by_id   uuid references public.team_members(id) on delete set null,
  saved_at     timestamptz not null default now(),
  saved_by     text,
  saved_by_id  uuid references public.team_members(id) on delete set null,
  summary      jsonb,
  unique (quotation_id, n)
);
alter table public.quotation_versions enable row level security;
revoke all on table public.quotation_versions from public, anon, authenticated;
create index if not exists quotation_versions_ref_idx on public.quotation_versions (upper(replace(ref, '/', '-')));
create index if not exists quotation_versions_code_idx on public.quotation_versions (doc_code);

alter table public.quotations add column if not exists revision integer not null default 0;
alter table public.quotations add column if not exists revised_at timestamptz;
alter table public.quotations add column if not exists merged_into uuid references public.quotations(id) on delete set null;
grant select (revision, revised_at, merged_into) on table public.quotations to authenticated;

/* What changed between two versions of a quotation, as data the page says
   in words: lines added, removed or changed (by the line's key), the
   monthly and one-time totals, the term, the terms and the validity. */
create or replace function public.quote_version_summary(o jsonb, n jsonb)
returns jsonb language sql immutable set search_path = public as $$
  with ol as (select coalesce(l ->> 'key', l ->> 'label') k, l ->> 'label' label, (l ->> 'amount')::numeric amt,
                     l ->> 'qty' qty, l ->> 'months' months
                from jsonb_array_elements(case when jsonb_typeof(o -> 'lines') = 'array' then o -> 'lines' else '[]'::jsonb end) l),
       nl as (select coalesce(l ->> 'key', l ->> 'label') k, l ->> 'label' label, (l ->> 'amount')::numeric amt,
                     l ->> 'qty' qty, l ->> 'months' months
                from jsonb_array_elements(case when jsonb_typeof(n -> 'lines') = 'array' then n -> 'lines' else '[]'::jsonb end) l)
  select jsonb_strip_nulls(jsonb_build_object(
    'added', (select jsonb_agg(nl.label) from nl where not exists (select 1 from ol where ol.k = nl.k)),
    'removed', (select jsonb_agg(ol.label) from ol where not exists (select 1 from nl where nl.k = ol.k)),
    'changed', (select jsonb_agg(jsonb_build_object('label', nl.label, 'was', ol.amt, 'is', nl.amt,
                  'months', case when ol.months is distinct from nl.months then jsonb_build_object('was', ol.months, 'is', nl.months) end,
                  'qty', case when ol.qty is distinct from nl.qty then jsonb_build_object('was', ol.qty, 'is', nl.qty) end))
                  from nl join ol on ol.k = nl.k
                 where ol.amt is distinct from nl.amt or ol.qty is distinct from nl.qty or ol.months is distinct from nl.months),
    'month', case when (o #>> '{totals,month,incl}') is distinct from (n #>> '{totals,month,incl}')
                  then jsonb_build_object('was', (o #>> '{totals,month,incl}')::numeric, 'is', (n #>> '{totals,month,incl}')::numeric) end,
    'once', case when (o #>> '{totals,once,incl}') is distinct from (n #>> '{totals,once,incl}')
                 then jsonb_build_object('was', (o #>> '{totals,once,incl}')::numeric, 'is', (n #>> '{totals,once,incl}')::numeric) end,
    'term', case when (o #>> '{totals,term}') is distinct from (n #>> '{totals,term}')
                 then jsonb_build_object('was', o #>> '{totals,term}', 'is', n #>> '{totals,term}') end,
    'terms', case when (o #> '{totals,terms}') is distinct from (n #> '{totals,terms}') then true end,
    'valid', case when (o ->> 'valid_until') is distinct from (n ->> 'valid_until')
                  then jsonb_build_object('was', o ->> 'valid_until', 'is', n ->> 'valid_until') end))
$$;
revoke all on function public.quote_version_summary(jsonb, jsonb) from public, anon, authenticated;

/* One version of a quotation kept as it stands, never written twice. */
create or replace function public.quote_version_add(q public.quotations, p_n integer, p_at timestamptz, p_by text, p_by_id uuid, p_summary jsonb)
returns void language sql volatile set search_path = public as $$
  insert into public.quotation_versions (quotation_id, n, ref, doc_code, brand, version, version_id, selection, lines, totals,
                                          issued_at, valid_until, made_by, made_by_id, saved_at, saved_by, saved_by_id, summary)
  values (q.id, p_n, q.ref, q.doc_code, q.brand, q.version, q.version_id, q.selection, q.lines, q.totals,
          q.issued_at, q.valid_until, q.made_by, q.made_by_id, coalesce(p_at, now()), p_by,
          (select m.id from public.team_members m where m.id = p_by_id), p_summary)
  on conflict (quotation_id, n) do nothing
$$;
revoke all on function public.quote_version_add(public.quotations, integer, timestamptz, text, uuid, jsonb) from public, anon, authenticated;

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
  v_old public.quotations;
  v_rev boolean;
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
  -- Once issued it keeps its one number for life: an edit saves into it as
  -- its next revision, kept in its history (QUOTATION KEEPS ONE NUMBER, QR
  -- 2026-12-08); a team's draft and a website request not yet sent are
  -- edited as before.
  v_rev := (v_q.source = 'console' and v_q.confirmed_at is not null) or (v_q.source <> 'console' and v_q.released_at is not null);
  v_old := v_q;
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
  v_days := coalesce((v_v->>'valid_days')::int, public.app_setting_must('quote_valid_days', (v_now at time zone public.agency_tz())::date))::int;
  /* A team's draft dated into another month takes that month's draft
     reference and spends no number (QUOTATIONS CONFIRMED, 2026-11-26); an
     issued quotation keeps its reference whatever its date. */
  v_ref := v_q.ref; v_was_ref := v_q.ref;
  if v_q.source = 'console' and v_q.confirmed_at is null and v_q.ref !~ ('^[A-Z]{1,6}/[A-Z]{1,6}' || to_char(v_on, 'YYMM') || '-') then
    v_ref := public.quote_draft_ref(v_now);
  end if;
  update public.quotations
     set ref = v_ref, version = v_card->>'version', version_id = (v_card->>'id')::uuid, selection = v_sel,
         lines = v_p->'lines', totals = v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x,
         -- A team's quotation is dated by its last saved edit; a website one
         -- keeps the day it was asked for.
         issued_at = case when v_q.source = 'console' then v_now else issued_at end,
         -- Valid from the save: a revision of one already sent runs afresh.
         valid_until = (v_now at time zone public.agency_tz())::date + v_days,
         -- A revision answers the changes the client asked for.
         change_request = case when v_rev then null else change_request end,
         change_requested_at = case when v_rev then null else change_requested_at end
   where id = v_q.id
  returning * into v_q;
  if v_rev then
    -- The quotation as issued is its first entry, kept at the first
    -- revision; each saved edit after is the next, with what changed.
    if not exists (select 1 from public.quotation_versions x where x.quotation_id = v_q.id) then
      perform public.quote_version_add(v_old, 0, coalesce(v_old.confirmed_at, v_old.released_at, v_old.issued_at),
        coalesce(v_old.confirmed_by, v_old.released_by, v_old.made_by), coalesce(v_old.confirmed_by_id, v_old.released_by_id, v_old.made_by_id), null);
    end if;
    select coalesce(max(x.n), 0) + 1 into v_n from public.quotation_versions x where x.quotation_id = v_q.id;
    perform public.quote_version_add(v_q, v_n, now(), me.name, me.id,
      public.quote_version_summary(to_jsonb(v_old), to_jsonb(v_q)));
    update public.quotations set revision = v_n, revised_at = now() where id = v_q.id returning * into v_q;
  end if;
  v_is := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  v_cur := case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_c.name,
          case when v_ref <> v_was_ref then v_was_ref || ' → ' else '' end || v_q.ref ||
          case when v_rev then ' revised · R' || v_q.revision || ' · ' else ' edited · ' end ||
          coalesce(v_cur || to_char(v_was, 'FM999,999,990.00'), 'not set') || ' → ' ||
          coalesce(v_cur || to_char(v_is, 'FM999,999,990.00'), 'not set') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'revision', v_q.revision);
end $$;
revoke all on function public.quotation_edit(uuid, jsonb) from public, anon;
grant execute on function public.quotation_edit(uuid, jsonb) to authenticated;

create or replace function public.quotation_confirm(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  n public.quotations;
  v_ref text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into n from public.quotations x where x.id = p_id for update;
  if n.id is null or n.removed_at is not null or not public.client_scope_ok('client', n.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if n.confirmed_at is not null then return jsonb_build_object('ok', true, 'same', true, 'ref', n.ref); end if;
  if n.source <> 'console' then return jsonb_build_object('error', 'website'); end if;
  if n.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  -- A draft past its valid-until date is never confirmed: its link would
  -- open on "expired" (review J6). Edit sets a new date first.
  if n.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'draft-expired'); end if;
  -- One number for life (QUOTATION KEEPS ONE NUMBER, QR 2026-12-08): a
  -- draft takes the month's reference; an issued quotation is revised in
  -- place, never by a draft of its own.
  v_ref := public.quote_ref(n.brand, n.issued_at);
  update public.quotations set ref = v_ref, confirmed_at = now(), confirmed_by = me.name, revises = null
   where id = n.id returning * into n;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', n.brand, n.ref || ' confirmed');
  return jsonb_build_object('ok', true, 'ref', n.ref);
end $$;
revoke all on function public.quotation_confirm(uuid) from public, anon;
grant execute on function public.quotation_confirm(uuid) to authenticated;

create or replace function public.quotation_issued(q public.quotations)
returns boolean language sql stable set search_path = public as $$
  select q.confirmed_at is not null and q.merged_into is null
$$;
revoke all on function public.quotation_issued(public.quotations) from public, anon;
grant execute on function public.quotation_issued(public.quotations) to authenticated;

create or replace function public.verify_find(p_serial text)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  s text := upper(btrim(coalesce(p_serial, '')));
  sd text;
  d public.documents%rowtype;
  l public.client_documents%rowtype;
  q public.quotations%rowtype;
  h public.hiring_docs%rowtype;
  rv public.perf_reviews%rowtype;
  dl public.perf_deleted%rowtype;
  rp public.sm_report_versions%rowtype;
  vs public.video_scripts%rowtype;
  v_code text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_state text;
  v_rep date;
  v_ref text;
begin
  if length(s) < 3 or length(s) > 40 then return null; end if;
  sd := replace(s, '/', '-');
  select * into d from public.documents x
   where upper(replace(x.serial, '/', '-')) = sd
   order by (upper(x.serial) = s) desc, (x.voided_at is null) desc, x.created_at desc limit 1;
  if d.id is not null then
    return jsonb_build_object('src', 'document', 'id', d.id, 'serial', d.serial,
      'kind', case when d.family = 'hr' then 'HR Letter' else d.kind end,
      'issued', d.issued_at, 'code', d.doc_code,
      'sealed', exists (select 1 from public.document_signing g where g.document_id = d.id and g.file_sha is not null),
      'names', public.verify_names(array[d.recipient ->> 'name',
        (select c.legal_name from public.clients c where c.id = d.client_id),
        (select m.name from public.team_members m where m.id = d.member_id),
        (select coalesce(nullif(to_jsonb(u) ->> 'legal_name', ''), to_jsonb(u) ->> 'name') from public.suppliers u where u.id = d.supplier_id)]),
      'state', case when d.voided_at is null then 'valid' else 'voided' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', d.issued_at),
        jsonb_build_object('step', 'sent', 'day', (select (g.sent_at at time zone public.agency_tz())::date from public.document_signing g where g.document_id = d.id)),
        jsonb_build_object('step', 'signed', 'day', (select coalesce((g.signed ->> 'on')::date, (g.signed_at at time zone public.agency_tz())::date)
          from public.document_signing g where g.document_id = d.id and g.signed_at is not null)),
        jsonb_build_object('step', 'sealed', 'day', (select (g.sealed_at at time zone public.agency_tz())::date from public.document_signing g where g.document_id = d.id)),
        jsonb_build_object('step', 'voided', 'day', (d.voided_at at time zone public.agency_tz())::date))));
  end if;
  select * into l from public.client_documents x
   where upper(replace(x.number, '/', '-')) = sd
   order by (upper(x.number) = s) desc limit 1;
  if l.id is not null then
    select x.issued_at into v_rep
      from public.client_documents x where x.id = l.superseded_by;
    return jsonb_build_object('src', 'letter', 'id', l.id, 'serial', l.number, 'kind', 'Letter of Offer',
      'issued', l.issued_at, 'code', l.doc_code, 'sealed', false,
      'names', public.verify_names(array[coalesce(nullif(l.bill_to ->> 'legal_name', ''), l.bill_to ->> 'name'), l.bill_to ->> 'contact',
        (select c.legal_name from public.clients c where c.id = l.client_id)]),
      'state', case when l.voided_at is not null then 'voided'
                    when l.superseded_by is not null then 'replaced'
                    else 'valid' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', l.issued_at),
        jsonb_build_object('step', 'signed', 'day', (l.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (l.verified_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'replaced', 'day', v_rep),
        jsonb_build_object('step', 'voided', 'day', (l.voided_at at time zone public.agency_tz())::date))));
  end if;
  select * into q from public.quotations x
   where (upper(replace(x.ref, '/', '-')) = sd)
     and public.quotation_issued(x)
   order by (upper(x.ref) = s) desc, x.issued_at desc limit 1;
  /* A reference a quotation bore before it kept one number (an old -R1,
     QUOTATION KEEPS ONE NUMBER, QR 2026-12-08) stands for that quotation. */
  if q.id is null then
    select x.* into q from public.quotation_versions v join public.quotations x on x.id = v.quotation_id
     where upper(replace(v.ref, '/', '-')) = sd and public.quotation_issued(x)
     order by v.n desc limit 1;
  end if;
  if q.id is not null then
    select (min(r.issued_at) at time zone public.agency_tz())::date into v_rep
      from public.quotations r where r.replaces = q.id and r.removed_at is null;
    v_state := case when q.withdrawn_at is not null then 'withdrawn'
                    when q.status = 'not_proceeding' or q.removed_at is not null then 'voided'
                    when v_rep is not null then 'replaced'
                    when q.signed_at is null and q.valid_until is not null and q.valid_until < v_today then 'expired'
                    else 'valid' end;
    return jsonb_build_object('src', 'quotation', 'id', q.id, 'serial', q.ref, 'kind', 'Quotation',
      'issued', (q.issued_at at time zone public.agency_tz())::date, 'code', q.doc_code, 'sealed', q.seal_key is not null,
      'names', public.verify_names(array[q.contact ->> 'name', to_jsonb(q) #>> '{bill_to,legal_name}',
        (select c.legal_name from public.clients c where c.id = q.client_id)]),
      'state', v_state,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (q.issued_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sent', 'day', (q.sent_out_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'signed', 'day', (q.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (q.reviewed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sealed', 'day', (q.sealed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'declined', 'day', (q.declined_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'withdrawn', 'day', q.withdrawn_on),
        jsonb_build_object('step', 'voided', 'day', (q.removed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'replaced', 'day', v_rep),
        jsonb_build_object('step', 'expired', 'day', case when v_state = 'expired' then q.valid_until + 1 end))));
  end if;
  /* An offer or a contract once sent: the version standing first (a
     replacement keeps the reference, the one it replaced void). */
  select * into h from public.hiring_docs x
   where (upper(replace(x.serial, '/', '-')) = sd)
     and x.sent_at is not null and x.state <> 'draft'
   order by (upper(x.serial) = s) desc, (x.state <> 'void') desc, x.sent_at desc limit 1;
  if h.id is not null then
    v_state := case when h.state = 'void' then 'voided'
                    when h.state = 'withdrawn' then 'withdrawn'
                    when h.state = 'declined' then 'declined'
                    when h.state = 'sent' and h.reply_by is not null and h.reply_by < now() then 'expired'
                    else 'valid' end;
    return jsonb_build_object('src', 'hiring', 'id', h.id, 'serial', h.serial, 'kind', 'HR Letter',
      'issued', (h.sent_at at time zone public.agency_tz())::date, 'code', h.doc_code, 'sealed', h.seal_sha is not null,
      'names', public.verify_names(array[(select k.name from public.hiring_candidates k where k.id = h.candidate_id)]),
      'state', v_state,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (h.sent_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'signed', 'day', (h.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (h.confirmed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sealed', 'day', (h.sealed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'declined', 'day', case when h.state = 'declined' then (coalesce(h.answered_at, h.updated_at) at time zone public.agency_tz())::date end),
        jsonb_build_object('step', 'withdrawn', 'day', case when h.state = 'withdrawn' then (h.updated_at at time zone public.agency_tz())::date end),
        jsonb_build_object('step', 'voided', 'day', (h.voided_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'expired', 'day', case when v_state = 'expired' then (h.reply_by at time zone public.agency_tz())::date end))));
  end if;
  select * into rv from public.perf_reviews pr
   where (upper(replace(pr.serial, '/', '-')) = sd)
     and exists (select 1 from public.perf_events pe where pe.review_id = pr.id and pe.kind = 'printed')
   limit 1;
  if rv.id is not null then
    return jsonb_build_object('src', 'perf', 'id', rv.id, 'serial', rv.serial, 'kind', 'HR Letter',
      'issued', (rv.released_at at time zone public.agency_tz())::date, 'code', rv.doc_code, 'sealed', false,
      'names', public.verify_names(array[(select m.name from public.team_members m where m.id = rv.team_member_id)]),
      'state', case when rv.status = 'draft' then 'replaced' else 'valid' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (rv.released_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'acknowledged', 'day', (rv.acknowledged_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'finalised', 'day', (rv.finalised_at at time zone public.agency_tz())::date))));
  end if;
  select * into dl from public.perf_deleted pd
   where pd.printed and (upper(replace(pd.serial, '/', '-')) = sd)
   order by pd.deleted_at desc limit 1;
  if dl.id is not null then
    return jsonb_build_object('src', 'perf_deleted', 'id', dl.id, 'serial', dl.serial, 'kind', 'HR Letter',
      'issued', (dl.released_at at time zone public.agency_tz())::date, 'code', null, 'sealed', false, 'state', 'voided',
      'names', public.verify_names(array[(select m.name from public.team_members m where m.id = dl.team_member_id)]),
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (dl.released_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'voided', 'day', (dl.deleted_at at time zone public.agency_tz())::date))));
  end if;
  /* A report as published and a video script as shared hold no reference
     of their own: the Document ID their foot prints is what /verify/ is
     asked (DOCUMENT ID ON EVERY FOOT, 2026-11-24). */
  v_code := regexp_replace(s, '[^0-9A-Z]', '', 'g');
  if v_code ~ '^[2-9A-Z]{8}$' then
    select * into rp from public.sm_report_versions x where x.doc_code = v_code limit 1;
    if rp.id is not null then
      select (min(n.published_at) at time zone public.agency_tz())::date into v_rep
        from public.sm_report_versions n where n.report_id = rp.report_id and n.version_no > rp.version_no;
      return jsonb_build_object('src', 'report', 'id', rp.id, 'serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true,
        'kind', case when coalesce(rp.snapshot #>> '{report,kind}', (select r.kind from public.sm_reports r where r.id = rp.report_id)) = 'ads'
                     then 'Social Media Advertising Report' else 'Social Media Accounts Report' end,
        'issued', (rp.published_at at time zone public.agency_tz())::date, 'code', rp.doc_code, 'sealed', false,
        'state', case when rp.withdrawn_at is not null then 'withdrawn' when v_rep is not null then 'replaced' else 'valid' end,
        'steps', public.verify_steps(jsonb_build_array(
          jsonb_build_object('step', 'issued', 'day', (rp.published_at at time zone public.agency_tz())::date),
          jsonb_build_object('step', 'replaced', 'day', v_rep),
          jsonb_build_object('step', 'withdrawn', 'day', (rp.withdrawn_at at time zone public.agency_tz())::date))));
    end if;
    /* A quotation by the Document ID its foot prints (QUOTATIONS ISSUED
       WHEN CREATED, 2026-11-26): its reference is what is typed, the code
       found here stands for it, as a report's does. */
    select x.ref into v_ref from public.quotations x where x.doc_code = v_code and public.quotation_issued(x) limit 1;
    -- A Document ID an earlier version printed stands for its quotation.
    if v_ref is null then
      select x.ref into v_ref from public.quotation_versions v join public.quotations x on x.id = v.quotation_id
       where v.doc_code = v_code and public.quotation_issued(x) order by v.n desc limit 1;
    end if;
    if v_ref is not null then
      return public.verify_find(v_ref) || jsonb_build_object('serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true);
    end if;
    select * into vs from public.video_scripts x where x.doc_code = v_code and x.shared_at is not null limit 1;
    if vs.id is not null then
      return jsonb_build_object('src', 'script', 'id', vs.id, 'serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true,
        'kind', 'Video Script',
        'issued', (vs.shared_at at time zone public.agency_tz())::date, 'code', vs.doc_code, 'sealed', false,
        'state', case when vs.status = 'shared' then 'valid' else 'withdrawn' end,
        'steps', public.verify_steps(jsonb_build_array(
          jsonb_build_object('step', 'issued', 'day', (vs.shared_at at time zone public.agency_tz())::date),
          jsonb_build_object('step', 'withdrawn', 'day', case when vs.status <> 'shared' then (vs.updated_at at time zone public.agency_tz())::date end))));
    end if;
  end if;
  return null;
end $$;
revoke all on function public.verify_find(text) from public, anon, authenticated;

/* A quotation's history: every version kept, newest first, each with what
   its PDF needs, for Clients: Quotations at View within the client's
   scope. */
create or replace function public.quotation_history(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q public.quotations;
begin
  if me.id is null or not public.allowed('clients.quotes', 'view') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('n', v.n, 'ref', v.ref, 'doc_code', v.doc_code, 'brand', v.brand, 'version', v.version,
             'selection', v.selection, 'lines', v.lines, 'totals', v.totals, 'issued_at', v.issued_at, 'valid_until', v.valid_until,
             'made_by', v.made_by, 'made_by_id', v.made_by_id, 'saved_at', v.saved_at, 'saved_by', v.saved_by,
             'saved_by_id', v.saved_by_id, 'summary', v.summary) order by v.n desc)
      from public.quotation_versions v where v.quotation_id = q.id), '[]'::jsonb));
end $$;
revoke all on function public.quotation_history(uuid) from public, anon;
grant execute on function public.quotation_history(uuid) to authenticated;

drop function if exists public.quotation_replace(uuid, uuid);
drop function if exists public.quote_revision_ref(uuid);
delete from public.id_formats where kind = 'revision';

-- END OF A QUOTATION KEEPS ONE NUMBER

select public.functions_tidy();
