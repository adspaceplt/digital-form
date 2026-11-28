-- ===========================================================================
-- CONSENT LINES IN THE TEMPLATE STORE, AND THREE WORDINGS EDITED IN SETTINGS (2026-11-28)
-- ===========================================================================
-- WHY: restructure release 15 (docs/MAP.md §G, layer 3; MAP-INVENTORY D.3
-- #29, #33 to #35, #37, #39, D.4 #44). The consent and privacy lines a
-- supplier, a client, a candidate and a colleague agree to were typed in
-- each page's script; the Health agreement, the client feedback questions
-- and the two client checklists were stored, but nobody could change their
-- words without a migration.
-- WHAT IT CHANGES
--   * `template_fields`: a sender more, `consent` (agency, agency legal
--     name, months, date), every kind before it kept as live (release 12's
--     agency fields, release 14's `hr-document`); `template_fields_all` lists it.
--   * Seed, live from 28 Nov 2026, into the template store (`templates`,
--     kind `consent`), each key only where it holds no version:
--     `consent.supplier` (the supplier form's authorisation, a line an
--     item), `consent.details` (English and 中文), `consent.personnel` (the
--     employee record's declaration, a paragraph a blank line),
--     `consent.careers-pool`, `consent.careers-kept` and
--     `consent.careers-privacy`. The agency's names are fields, filled from
--     the profile; the words are the pages' own, unchanged.
--   * `consent_lines(keys)`: a public page's one read of its consent lines
--     (anon and the team; kind `consent` alone, twelve keys at most), each
--     version in force today in English and, where one is live, 中文, the
--     agency's names filled, any other field kept as `{field}` for the page
--     to fill (`ADspaceTpl.fill`). Joins `open_to_anon`.
--   * Health agreement: `health_wording_read()` (Business settings at
--     Work: the version in force, its lines, how many colleagues agreed to
--     it) and `health_wording_save(version, care, terms)` (Manage): a
--     changed wording is a new version, which asks every colleague to agree
--     again (`health_agreed` reads the latest); `stale` where the version
--     read is no longer the latest.
--   * Client feedback questions: `feedback_questions_read()` and
--     `feedback_questions_save(rows)`: each question's words in English and
--     中文, and a scale's two ends; the account manager's question keeps
--     `{name}`. Every row checked before any is written.
--   * Client checklists: `checklist_templates` (kind, template,
--     updated_at, updated_by_id; RLS on, no policy, no grant), seeded from
--     `checklist_template()` as it stands, which then reads the table.
--     `checklist_wording_read()` and `checklist_wording_save(kind, words,
--     expected)`: the title, revision, lead, each part's title and note and
--     each item's label and detail; the form's shape (parts, items, kinds,
--     choices, columns) is never changed by a save. A client's checklist
--     already started keeps the copy it was started on.
--   * Each save filed `team.changed` under its own subject.
-- ORDER: 2026-10-07-function-hygiene.sql again (`consent_lines` joins
-- `open_to_anon`), this file, then the pages. An open tab of the old pages
-- reads nothing new and types its own lines until it reloads.
-- ROLLBACK: the pages first (they read `consent_lines`); then
--   drop function public.consent_lines(text[]),
--     public.health_wording_read(), public.health_wording_save(int, text[], text[]),
--     public.feedback_questions_read(), public.feedback_questions_save(jsonb),
--     public.checklist_wording_read(), public.checklist_wording_save(text, jsonb, timestamptz);
--   restate `checklist_template` from the CHECKLIST R1.3 band and
--   `template_fields`, `template_fields_all` from the band before this one
--   that last defines them; drop table public.checklist_templates;
--   delete from public.templates where kind = 'consent';
--   (each is a guard's live row: `alter table public.templates disable
--   trigger templates_guard` around the delete); a Health agreement
--   version saved here stays (`delete from public.health_wordings where
--   version > 2` asks nobody again). Safe to run twice.

-- CONSENT SENDER -------------------------------------------------------------

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'sender name', 'agency', 'agency legal name']
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name', 'agency', 'agency legal name']
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name', 'agency', 'agency legal name']
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices', 'agency', 'agency legal name']
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes', 'agency', 'agency legal name']
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link', 'agency', 'agency legal name']
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose']
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button']
    when 'feedback' then array['contact name', 'client name', 'link']
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link']
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

create or replace function public.template_fields_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object(
    'supplier', to_jsonb(public.template_fields('supplier')),
    'client', to_jsonb(public.template_fields('client')),
    'free', to_jsonb(public.template_fields('free')),
    'invoice', to_jsonb(public.template_fields('invoice')),
    'creator-details', to_jsonb(public.template_fields('creator-details')),
    'creator-booking', to_jsonb(public.template_fields('creator-booking')),
    'meeting', to_jsonb(public.template_fields('meeting')),
    'code', to_jsonb(public.template_fields('code')),
    'candidate', to_jsonb(public.template_fields('candidate')),
    'feedback', to_jsonb(public.template_fields('feedback')),
    'quote', to_jsonb(public.template_fields('quote')),
    'hr-document', to_jsonb(public.template_fields('hr-document')),
    'consent', to_jsonb(public.template_fields('consent'))) end $$;
revoke all on function public.template_fields_all() from public, anon;
grant execute on function public.template_fields_all() to authenticated;

-- The pages' own words, each key seeded once, live from the day it moved.
insert into public.templates (key, kind, language, version, body, status, effective_from, sample)
select x.key, 'consent', x.lang, 1, x.body, 'live', date '2026-11-28', false
  from (values
    ('consent.supplier', 'en', 'I / We hereby authorise {agency legal name} to credit all payments due to me / us to the account above.' || chr(10)
      || 'Any amount so credited shall constitute a valid discharge of {agency legal name}’s obligations to me / us.' || chr(10)
      || 'This authorisation shall remain in force until I / we revoke it by written notice to {agency legal name}.' || chr(10)
      || 'I / We shall notify {agency legal name} in writing at least 30 days before any change to my / our particulars, and such notice takes effect upon {agency legal name}’s written acknowledgement of its receipt.' || chr(10)
      || '{agency legal name} may, at its absolute discretion, terminate this arrangement by written notice to my / our last known address or email.' || chr(10)
      || 'I / We hereby declare that all the information provided above is true and correct.'),
    ('consent.details', 'en', 'I confirm that these details are correct and consent to {agency} keeping them for business purposes.'),
    ('consent.details', 'zh', '我确认以上资料无误，并同意 {agency} 保存这些资料作业务用途。'),
    ('consent.personnel', 'en', 'I hereby certify that all information contained in this form is true, correct and complete to the best of my knowledge. '
      || 'I understand that any misrepresentation or omission of facts may be grounds for dismissal.' || chr(10) || chr(10)
      || 'I consent to the collection and processing of my personal data by {agency legal name} for the purposes of my employment, and I authorise the verification of any of the information above.'),
    ('consent.careers-pool', 'en', 'There is no suitable opening for you at this time. {agency} would like to keep your application for {months} months and may contact you about future positions. If you do not agree, your details will be deleted.'),
    ('consent.careers-kept', 'en', '{agency} will keep your application until {date} and may contact you about future positions. Your details will then be deleted.'),
    ('consent.careers-privacy', 'en', 'For your privacy, {agency} will email a six-digit code to your email address before showing the document.')
  ) as x (key, lang, body)
 where not exists (select 1 from public.templates t where t.key = x.key and t.language = x.lang);

/* A public page's consent lines: each key's version in force today, in
   English and, where one is live, 中文; the agency's names filled from the
   profile, any other field kept as {field} for the page to fill. */
create or replace function public.consent_lines(p_keys text[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  v_vals jsonb := jsonb_strip_nulls(jsonb_build_object('agency', public.agency('trading_name'),
    'agency legal name', public.agency('legal_name')));
  v_out jsonb := '{}'::jsonb;
  v_one jsonb;
  v_key text;
  v_lang text;
  v_t public.templates;
begin
  if p_keys is null or cardinality(p_keys) = 0 or cardinality(p_keys) > 12 then
    return jsonb_build_object('error', 'bad-keys');
  end if;
  foreach v_key in array p_keys loop
    v_one := '{}'::jsonb;
    foreach v_lang in array array['en', 'zh'] loop
      v_t := public.template_in_force(v_key, v_lang, v_today);
      if v_t.id is not null and v_t.kind = 'consent' then
        v_one := v_one || jsonb_build_object(v_lang, public.template_fill(v_t.body, v_vals) ->> 'text');
      end if;
    end loop;
    if v_one ? 'en' then v_out := v_out || jsonb_build_object(v_key, v_one); end if;
  end loop;
  return jsonb_build_object('ok', true, 'lines', v_out);
end $$;
revoke all on function public.consent_lines(text[]) from public;
grant execute on function public.consent_lines(text[]) to anon, authenticated;

-- HEALTH AGREEMENT -------------------------------------------------------------

/* The agreement in force: its lines and how many colleagues stand agreed
   to it. Business settings. */
create or replace function public.health_wording_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_w public.health_wordings;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_w from public.health_wordings w where w.version = public.health_wording_now();
  if v_w.version is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'version', v_w.version, 'care', v_w.care, 'terms', v_w.terms,
    'made_at', v_w.made_at,
    'agreed', (select count(*) from public.health_consents c
                where c.withdrawn_at is null and c.wording >= v_w.version));
end $$;
revoke all on function public.health_wording_read() from public, anon;
grant execute on function public.health_wording_read() to authenticated;

/* A changed agreement is a new version: every colleague is asked to agree
   again. Business settings at Manage. */
create or replace function public.health_wording_save(p_version int, p_care text[], p_terms text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_w public.health_wordings;
  v_care jsonb;
  v_terms jsonb;
  v_next int;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('health_wordings'));
  select * into v_w from public.health_wordings w where w.version = public.health_wording_now();
  if p_version is null or v_w.version is distinct from p_version then
    return jsonb_build_object('error', 'stale', 'version', v_w.version, 'care', v_w.care, 'terms', v_w.terms);
  end if;
  select coalesce(jsonb_agg(btrim(x.l) order by x.o), '[]'::jsonb) into v_care
    from unnest(coalesce(p_care, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  select coalesce(jsonb_agg(btrim(x.l) order by x.o), '[]'::jsonb) into v_terms
    from unnest(coalesce(p_terms, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  if jsonb_array_length(v_care) not between 1 and 4 then return jsonb_build_object('error', 'bad-care'); end if;
  if jsonb_array_length(v_terms) not between 1 and 10 then return jsonb_build_object('error', 'bad-terms'); end if;
  if exists (select 1 from jsonb_array_elements_text(v_care || v_terms) x (l) where length(x.l) > 600) then
    return jsonb_build_object('error', 'too-long');
  end if;
  if v_care = v_w.care and v_terms = v_w.terms then
    return jsonb_build_object('ok', true, 'version', v_w.version, 'unchanged', true);
  end if;
  v_next := v_w.version + 1;
  insert into public.health_wordings (version, care, terms, made_at) values (v_next, v_care, v_terms, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Health agreement', 'Version ' || v_next || '. Every colleague will be asked to agree again.');
  return jsonb_build_object('ok', true, 'version', v_next);
end $$;
revoke all on function public.health_wording_save(int, text[], text[]) from public, anon;
grant execute on function public.health_wording_save(int, text[], text[]) to authenticated;

-- CLIENT FEEDBACK QUESTIONS ------------------------------------------------------

/* Every question's words, in the forms' order. Business settings. */
create or replace function public.feedback_questions_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('kind', q.kind, 'key', q.key, 'n', q.n, 'type', q.type, 'band', q.band,
      'manager', q.about_manager, 'text_en', q.text_en, 'text_zh', q.text_zh,
      'low_en', q.low_en, 'low_zh', q.low_zh, 'high_en', q.high_en, 'high_zh', q.high_zh)
      order by array_position(array['quick', 'review'], q.kind), q.n, q.band nulls first)
      from public.feedback_questions q), '[]'::jsonb));
end $$;
revoke all on function public.feedback_questions_read() from public, anon;
grant execute on function public.feedback_questions_read() to authenticated;

/* The questions' words: every row checked before any is written. A
   scale keeps its two ends; the account manager's question keeps {name}. */
create or replace function public.feedback_questions_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_r jsonb;
  v_q public.feedback_questions;
  v_n int := 0;
  v_f text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return jsonb_build_object('error', 'bad-rows');
  end if;
  for v_r in select x from jsonb_array_elements(p_rows) x loop
    select * into v_q from public.feedback_questions q where q.kind = v_r ->> 'kind' and q.key = v_r ->> 'key';
    if v_q.key is null then return jsonb_build_object('error', 'not-found'); end if;
    foreach v_f in array array['text_en', 'text_zh'] loop
      if btrim(coalesce(v_r ->> v_f, '')) = '' then
        return jsonb_build_object('error', 'empty', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
      end if;
      if length(btrim(v_r ->> v_f)) > 300 then
        return jsonb_build_object('error', 'too-long', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
      end if;
    end loop;
    if v_q.about_manager and (position('{name}' in v_r ->> 'text_en') = 0 or position('{name}' in v_r ->> 'text_zh') = 0) then
      return jsonb_build_object('error', 'no-name', 'kind', v_q.kind, 'key', v_q.key);
    end if;
    if v_q.type = 'scale' then
      foreach v_f in array array['low_en', 'low_zh', 'high_en', 'high_zh'] loop
        if btrim(coalesce(v_r ->> v_f, '')) = '' then
          return jsonb_build_object('error', 'empty', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
        end if;
        if length(btrim(v_r ->> v_f)) > 60 then
          return jsonb_build_object('error', 'too-long', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
        end if;
      end loop;
    end if;
  end loop;
  for v_r in select x from jsonb_array_elements(p_rows) x loop
    update public.feedback_questions q
       set text_en = btrim(v_r ->> 'text_en'), text_zh = btrim(v_r ->> 'text_zh'),
           low_en = case when q.type = 'scale' then btrim(v_r ->> 'low_en') else q.low_en end,
           low_zh = case when q.type = 'scale' then btrim(v_r ->> 'low_zh') else q.low_zh end,
           high_en = case when q.type = 'scale' then btrim(v_r ->> 'high_en') else q.high_en end,
           high_zh = case when q.type = 'scale' then btrim(v_r ->> 'high_zh') else q.high_zh end
     where q.kind = v_r ->> 'kind' and q.key = v_r ->> 'key'
       and (q.text_en, q.text_zh, q.low_en, q.low_zh, q.high_en, q.high_zh) is distinct from
           (btrim(v_r ->> 'text_en'), btrim(v_r ->> 'text_zh'),
            case when q.type = 'scale' then btrim(v_r ->> 'low_en') else q.low_en end,
            case when q.type = 'scale' then btrim(v_r ->> 'low_zh') else q.low_zh end,
            case when q.type = 'scale' then btrim(v_r ->> 'high_en') else q.high_en end,
            case when q.type = 'scale' then btrim(v_r ->> 'high_zh') else q.high_zh end);
    if found then v_n := v_n + 1; end if;
  end loop;
  if v_n > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Client feedback questions',
      v_n || case when v_n = 1 then ' question' else ' questions' end || ' changed');
  end if;
  return jsonb_build_object('ok', true, 'changed', v_n);
end $$;
revoke all on function public.feedback_questions_save(jsonb) from public, anon;
grant execute on function public.feedback_questions_save(jsonb) to authenticated;

-- CLIENT CHECKLISTS ----------------------------------------------------------------

create table if not exists public.checklist_templates (
  kind          text primary key check (kind in ('onboarding', 'pre_ads')),
  template      jsonb not null check (jsonb_typeof(template) = 'object'),
  updated_at    timestamptz not null default now(),
  updated_by_id uuid references public.team_members(id) on delete set null
);
alter table public.checklist_templates enable row level security;
revoke all on table public.checklist_templates from public, anon, authenticated;

-- Seeded from the form as it stands, before the form reads the table.
insert into public.checklist_templates (kind, template)
select k.kind, public.checklist_template(k.kind)
  from (values ('onboarding'), ('pre_ads')) as k (kind)
 where not exists (select 1 from public.checklist_templates c where c.kind = k.kind)
   and public.checklist_template(k.kind) is not null;

create or replace function public.checklist_template(p_kind text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select c.template from public.checklist_templates c where c.kind = p_kind
$$;
revoke all on function public.checklist_template(text) from public, anon, authenticated;

/* Both checklists' forms as a new client's starts. Business settings. */
create or replace function public.checklist_wording_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('kind', c.kind, 'template', c.template, 'updated_at', c.updated_at)
      order by array_position(array['onboarding', 'pre_ads'], c.kind))
      from public.checklist_templates c), '[]'::jsonb));
end $$;
revoke all on function public.checklist_wording_read() from public, anon;
grant execute on function public.checklist_wording_read() to authenticated;

/* A checklist's words, laid over its form: the title, the revision, the
   lead, each part's title and note, each item's label and detail. A key
   the form does not hold is ignored; the shape never changes. */
create or replace function public.checklist_wording_save(p_kind text, p_words jsonb, p_expected timestamptz default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_c public.checklist_templates;
  v_t jsonb;
  v_s jsonb;
  v_ws jsonb;
  v_wi jsonb;
  v_i int;
  v_j int;
  v_f text;
  v_v text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_words is null or jsonb_typeof(p_words) <> 'object' then return jsonb_build_object('error', 'bad-words'); end if;
  select * into v_c from public.checklist_templates c where c.kind = p_kind for update;
  if v_c.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and v_c.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'template', v_c.template, 'updated_at', v_c.updated_at);
  end if;
  v_t := v_c.template;
  foreach v_f in array array['title', 'version', 'lead'] loop
    if p_words ? v_f then
      v_v := btrim(coalesce(p_words ->> v_f, ''));
      if v_v = '' and v_f <> 'lead' then return jsonb_build_object('error', 'empty', 'field', v_f); end if;
      if length(v_v) > (case v_f when 'version' then 20 when 'title' then 120 else 500 end) then
        return jsonb_build_object('error', 'too-long', 'field', v_f);
      end if;
      v_t := jsonb_set(v_t, array[v_f], to_jsonb(v_v));
    end if;
  end loop;
  for v_i in 0 .. coalesce(jsonb_array_length(v_t -> 'sections'), 0) - 1 loop
    v_s := v_t -> 'sections' -> v_i;
    v_ws := p_words -> 'sections' -> (v_s ->> 'key');
    if v_ws is null or jsonb_typeof(v_ws) <> 'object' then continue; end if;
    if v_ws ? 'title' then
      v_v := btrim(coalesce(v_ws ->> 'title', ''));
      if v_v = '' then return jsonb_build_object('error', 'empty', 'section', v_s ->> 'key', 'field', 'title'); end if;
      if length(v_v) > 120 then return jsonb_build_object('error', 'too-long', 'section', v_s ->> 'key', 'field', 'title'); end if;
      v_t := jsonb_set(v_t, array['sections', v_i::text, 'title'], to_jsonb(v_v));
    end if;
    if v_ws ? 'note' then
      v_v := btrim(coalesce(v_ws ->> 'note', ''));
      if length(v_v) > 500 then return jsonb_build_object('error', 'too-long', 'section', v_s ->> 'key', 'field', 'note'); end if;
      if v_v = '' then v_t := v_t #- array['sections', v_i::text, 'note'];
      else v_t := jsonb_set(v_t, array['sections', v_i::text, 'note'], to_jsonb(v_v)); end if;
    end if;
    for v_j in 0 .. coalesce(jsonb_array_length(v_s -> 'items'), 0) - 1 loop
      v_wi := v_ws -> 'items' -> (v_s -> 'items' -> v_j ->> 'key');
      if v_wi is null or jsonb_typeof(v_wi) <> 'object' then continue; end if;
      if v_wi ? 'label' then
        v_v := btrim(coalesce(v_wi ->> 'label', ''));
        if v_v = '' then return jsonb_build_object('error', 'empty', 'section', v_s ->> 'key', 'item', v_s -> 'items' -> v_j ->> 'key', 'field', 'label'); end if;
        if length(v_v) > 120 then return jsonb_build_object('error', 'too-long', 'section', v_s ->> 'key', 'item', v_s -> 'items' -> v_j ->> 'key', 'field', 'label'); end if;
        v_t := jsonb_set(v_t, array['sections', v_i::text, 'items', v_j::text, 'label'], to_jsonb(v_v));
      end if;
      if v_wi ? 'detail' and (v_s -> 'items' -> v_j) ? 'detail' then
        v_v := btrim(coalesce(v_wi ->> 'detail', ''));
        if length(v_v) > 500 then return jsonb_build_object('error', 'too-long', 'section', v_s ->> 'key', 'item', v_s -> 'items' -> v_j ->> 'key', 'field', 'detail'); end if;
        v_t := jsonb_set(v_t, array['sections', v_i::text, 'items', v_j::text, 'detail'], to_jsonb(v_v));
      end if;
    end loop;
  end loop;
  if v_t = v_c.template then
    return jsonb_build_object('ok', true, 'unchanged', true, 'updated_at', v_c.updated_at);
  end if;
  update public.checklist_templates c set template = v_t, updated_at = now(), updated_by_id = me.id
   where c.kind = v_c.kind
   returning c.updated_at into v_c.updated_at;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Client checklists', coalesce(v_t ->> 'title', v_c.kind) || ' · Revision ' || coalesce(v_t ->> 'version', ''));
  return jsonb_build_object('ok', true, 'template', v_t, 'updated_at', v_c.updated_at);
end $$;
revoke all on function public.checklist_wording_save(text, jsonb, timestamptz) from public, anon;
grant execute on function public.checklist_wording_save(text, jsonb, timestamptz) to authenticated;

-- END OF CONSENT LINES IN THE TEMPLATE STORE ---------------------------------------

select public.functions_tidy();
