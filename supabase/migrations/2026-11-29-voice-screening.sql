-- ===========================================================================
-- VOICE SCREENING — release 1 (2026-11-29)
-- ===========================================================================
-- WHY: the user's decisions of 29 Nov (docs/VOICE-SETUP.md,
-- docs/rules/hiring.md). Safe to run twice.
--
-- A candidate at New may take a short spoken screening in English, by
-- consent, in the browser on /careers/ (release 2 draws it). HR sends it by
-- hand. The voice and the transcript go to ElevenLabs; the candidate's
-- name, email, CV and salary never do: no function here answers them to
-- the three edge functions. A candidate may choose written answers instead
-- only by declaring a health reason, stored as its time alone; a technical
-- failure (no microphone, a call dropped twice, the month's minutes used,
-- the switch off, no result within the wait) moves them to written answers
-- without it. The advisory score, the English assessment and the
-- declaration are HR's alone (the part `team.hiring`), never in a list, an
-- export or anything the candidate reads. Transcripts and answers go after
-- `voice_keep_months` (6), with the declaration; the summary and the scores
-- stay. The month holds `voice_month_minutes` (70) at most, no overage.
--
--   * `voice_agents`: the ElevenLabs agent the calls use (its id, not a
--     secret), one active.
--   * `hiring_screens`: one screening a send, the set version it used
--     (`template_id`, the template store's kind `voice`).
--   * `hiring_screen_answers`: a question's answer, the agent's note of a
--     spoken one (with its 1 to 5 rating) or a written one.
--   * `voice_calls`: one row a call ElevenLabs reported (its conversation id,
--     the webhook's idempotency), its seconds counted to its month; no
--     personal data, kept as usage when its candidate goes.
--   * Sets: one per scorecard (`voice.{scorecard id}`), each save a new
--     dated live version (`voice_set_save`), its JSON the questions in
--     order (each with a follow-up and good-answer guidance), the
--     interviewer's instructions, the opening line, the tone, the time
--     limit and the four English criteria's weights. The seed is in the
--     tests repository, never here.
--
-- Access: RLS on, no policy, no grant on every table, as every hiring
-- table: the page reads through `voice_screens_of` (the part alone), the
-- edge functions through the service role's functions alone.
--
-- Restates `app_settings_set` (the four voice keys, from COUNTRY ON THE
-- AGENCY PROFILE's definition) and `privacy_retention` (the voice retention).
--
-- Rollback: select cron.unschedule('voice-expire'); restore
-- `privacy_retention` from COUNTRY ON THE AGENCY PROFILE
-- (`2026-11-28-country-profile.sql`), as `app_settings_set`; drop the functions below; drop
-- the four tables; delete the four app_settings keys and every `templates`
-- row of kind `voice` (drafts first: a live row is held by its guard, so
-- `alter table public.templates disable trigger templates_guard` around it).
-- ===========================================================================

-- VOICE SCREENING ------------------------------------------------------------

insert into public.app_settings (key, from_date, value)
select k, date '2023-08-14', v
  from (values ('voice_on', 1), ('voice_month_minutes', 70), ('voice_wait_minutes', 30), ('voice_keep_months', 6)) as x (k, v)
 where not exists (select 1 from public.app_settings s where s.key = x.k);

create table if not exists public.voice_agents (
  id            uuid primary key default gen_random_uuid(),
  agent_id      text not null check (agent_id ~ '^[A-Za-z0-9_-]{8,80}$'),
  active        boolean not null default true,
  updated_by_id uuid references public.team_members(id) on delete set null,
  updated_at    timestamptz not null default now()
);
create unique index if not exists voice_agents_active_idx on public.voice_agents (active) where active;

create table if not exists public.hiring_screens (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.hiring_candidates(id) on delete cascade,
  template_id     uuid not null references public.templates(id) on delete restrict,
  state           text not null default 'sent' check (state in ('sent', 'calling', 'done', 'written', 'cancelled')),
  written_why     text check (written_why is null or written_why in ('no-mic', 'dropped', 'cap', 'off', 'timeout')),
  health_at       timestamptz,
  consent_at      timestamptz,
  sent_at         timestamptz not null default now(),
  sent_by_id      uuid references public.team_members(id) on delete set null,
  sent_by         text,
  calls           int not null default 0 check (calls >= 0),
  drops           int not null default 0 check (drops >= 0),
  call_started_at timestamptz,
  limit_s         int check (limit_s is null or limit_s between 60 and 3600),
  token_hash      text unique,
  seconds         int not null default 0 check (seconds >= 0),
  summary         text check (summary is null or char_length(summary) <= 4000),
  score           numeric(3, 1) check (score is null or score between 1 and 5),
  english         jsonb check (english is null or jsonb_typeof(english) = 'object'),
  transcript      jsonb check (transcript is null or jsonb_typeof(transcript) = 'array'),
  transcript_gone_at timestamptz,
  result_at       timestamptz,
  written_at      timestamptz,
  updated_at      timestamptz not null default now(),
  constraint hiring_screens_written_why check (state = 'written' or written_why is null)
);
create index if not exists hiring_screens_candidate_idx on public.hiring_screens (candidate_id, sent_at desc);
create unique index if not exists hiring_screens_open_idx on public.hiring_screens (candidate_id) where state in ('sent', 'calling');

create table if not exists public.hiring_screen_answers (
  id         uuid primary key default gen_random_uuid(),
  screen_id  uuid not null references public.hiring_screens(id) on delete cascade,
  position   int not null check (position between 1 and 10),
  question   text not null check (char_length(question) between 1 and 500),
  answer     text check (answer is null or char_length(answer) <= 4000),
  rating     smallint check (rating is null or rating between 1 and 5),
  source     text not null check (source in ('voice', 'written')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (screen_id, position)
);

create table if not exists public.voice_calls (
  conversation_id text primary key check (char_length(conversation_id) between 1 and 120),
  screen_id       uuid references public.hiring_screens(id) on delete set null,
  month           date not null,
  seconds         int not null default 0 check (seconds >= 0),
  received_at     timestamptz not null default now()
);
create index if not exists voice_calls_month_idx on public.voice_calls (month);

alter table public.voice_agents enable row level security;
alter table public.hiring_screens enable row level security;
alter table public.hiring_screen_answers enable row level security;
alter table public.voice_calls enable row level security;
revoke all on table public.voice_agents from public, anon, authenticated;
revoke all on table public.hiring_screens from public, anon, authenticated;
revoke all on table public.hiring_screen_answers from public, anon, authenticated;
revoke all on table public.voice_calls from public, anon, authenticated;

/* A voice figure in force today (the agency's day). */
create or replace function public.voice_setting(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(public.app_setting(p_key, (now() at time zone public.agency_tz())::date), p_default)
$$;
revoke all on function public.voice_setting(text, numeric) from public, anon, authenticated;

/* The month's seconds: the calls reported, and the limit of each call still
   waiting on its result (reserved, so two calls at once never pass the cap). */
create or replace function public.voice_month_seconds(p_now timestamptz default now())
returns int language sql stable security definer set search_path = public as $$
  select (coalesce((select sum(v.seconds) from public.voice_calls v
                     where v.month = date_trunc('month', p_now at time zone public.agency_tz())::date), 0)
        + coalesce((select sum(s.limit_s) from public.hiring_screens s
                     where s.state = 'calling'
                       and date_trunc('month', s.call_started_at at time zone public.agency_tz())
                         = date_trunc('month', p_now at time zone public.agency_tz())), 0))::int
$$;
revoke all on function public.voice_month_seconds(timestamptz) from public, anon, authenticated;

/* A set's JSON checked whole; null when it holds. */
create or replace function public.voice_set_check(p jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare q jsonb; n int; w int := 0; k text;
begin
  if jsonb_typeof(p) is distinct from 'object' then return 'bad-set'; end if;
  if jsonb_typeof(p -> 'opening') is distinct from 'string' or char_length(btrim(p ->> 'opening')) not between 5 and 500 then return 'bad-opening'; end if;
  if jsonb_typeof(p -> 'rules') is distinct from 'string' or char_length(btrim(p ->> 'rules')) not between 20 and 6000 then return 'bad-rules'; end if;
  if p ? 'tone' and (jsonb_typeof(p -> 'tone') <> 'string' or char_length(p ->> 'tone') > 300) then return 'bad-tone'; end if;
  if jsonb_typeof(p -> 'limit') is distinct from 'number' or (p ->> 'limit')::numeric not between 3 and 30
     or (p ->> 'limit')::numeric <> trunc((p ->> 'limit')::numeric) then return 'bad-limit'; end if;
  if jsonb_typeof(p -> 'questions') is distinct from 'array' then return 'bad-questions'; end if;
  n := jsonb_array_length(p -> 'questions');
  if n not between 1 and 10 then return 'bad-questions'; end if;
  for q in select * from jsonb_array_elements(p -> 'questions') loop
    if jsonb_typeof(q) <> 'object' or jsonb_typeof(q -> 'q') is distinct from 'string'
       or char_length(btrim(q ->> 'q')) not between 5 and 500 then return 'bad-question'; end if;
    if q ? 'follow' and (jsonb_typeof(q -> 'follow') <> 'string' or char_length(q ->> 'follow') > 500) then return 'bad-question'; end if;
    if q ? 'good' and (jsonb_typeof(q -> 'good') <> 'string' or char_length(q ->> 'good') > 1000) then return 'bad-question'; end if;
  end loop;
  if jsonb_typeof(p -> 'english') is distinct from 'object' then return 'bad-weights'; end if;
  foreach k in array array['fluency', 'clarity', 'grammar', 'comprehension'] loop
    if jsonb_typeof(p -> 'english' -> k) is distinct from 'number' or (p -> 'english' ->> k)::numeric not between 0 and 100
       or (p -> 'english' ->> k)::numeric <> trunc((p -> 'english' ->> k)::numeric) then return 'bad-weights'; end if;
    w := w + (p -> 'english' ->> k)::int;
  end loop;
  if w <> 100 or (select count(*) from jsonb_object_keys(p -> 'english')) <> 4 then return 'bad-weights'; end if;
  return null;
end $$;
revoke all on function public.voice_set_check(jsonb) from public, anon, authenticated;

/* The set a candidate meets: their position's scorecard's, else the
   Standard's, the version in force today. */
create or replace function public.voice_set_for(p_candidate uuid)
returns public.templates language sql stable security definer set search_path = public as $$
  select t.* from public.hiring_candidates c
    cross join lateral (
      select x.* from public.hiring_scorecards s
       cross join lateral public.template_in_force('voice.' || s.id::text, 'en', (now() at time zone public.agency_tz())::date) x
       where x.id is not null and (lower(s.position) = lower(c.position) or s.standard)
       order by (lower(s.position) = lower(c.position)) desc
       limit 1) t
   where c.id = p_candidate
$$;
revoke all on function public.voice_set_for(uuid) from public, anon, authenticated;

/* ---- Settings: the sets (the part, as the scorecards) ------------------- */
create or replace function public.voice_sets_read()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'today', v_today, 'sets', coalesce((
    select jsonb_agg(jsonb_build_object('scorecard', s.id, 'position', s.position, 'standard', s.standard,
             'live', case when f.id is not null then jsonb_build_object('id', f.id, 'version', f.version, 'from', f.effective_from,
                        'set', f.body::jsonb, 'by', (select m.name from public.team_members m where m.id = f.published_by_id)) end,
             'planned', (select jsonb_build_object('id', p.id, 'version', p.version, 'from', p.effective_from)
                           from public.templates p where p.key = 'voice.' || s.id::text and p.language = 'en'
                            and p.status = 'live' and p.effective_from > v_today
                          order by p.effective_from, p.version desc limit 1))
           order by s.standard desc, lower(s.position))
      from public.hiring_scorecards s
      left join lateral public.template_in_force('voice.' || s.id::text, 'en', v_today) f on true), '[]'::jsonb));
end $$;
revoke all on function public.voice_sets_read() from public, anon;
grant execute on function public.voice_sets_read() to authenticated;

create or replace function public.voice_set_save(p_scorecard uuid, p_set jsonb, p_from date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  s public.hiring_scorecards;
  v_key text; v_err text; v_ver int; v_last date; v_id uuid; v_set jsonb;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into s from public.hiring_scorecards x where x.id = p_scorecard;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  v_err := public.voice_set_check(p_set);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  /* Kept as typed, the blanks trimmed; nothing else is stored. */
  v_set := jsonb_build_object('opening', btrim(p_set ->> 'opening'), 'rules', btrim(p_set ->> 'rules'),
    'tone', btrim(coalesce(p_set ->> 'tone', '')), 'limit', (p_set ->> 'limit')::int,
    'questions', (select jsonb_agg(jsonb_build_object('q', btrim(q ->> 'q'), 'follow', btrim(coalesce(q ->> 'follow', '')),
                    'good', btrim(coalesce(q ->> 'good', ''))) order by o)
                    from jsonb_array_elements(p_set -> 'questions') with ordinality as x (q, o)),
    'english', jsonb_build_object('fluency', (p_set -> 'english' ->> 'fluency')::int, 'clarity', (p_set -> 'english' ->> 'clarity')::int,
      'grammar', (p_set -> 'english' ->> 'grammar')::int, 'comprehension', (p_set -> 'english' ->> 'comprehension')::int));
  v_key := 'voice.' || s.id::text;
  perform pg_advisory_xact_lock(hashtext(v_key));
  select max(x.effective_from) into v_last from public.templates x where x.key = v_key and x.language = 'en' and x.status = 'live';
  if v_last is not null and p_from < v_last then return jsonb_build_object('error', 'before-planned', 'from', v_last); end if;
  select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x where x.key = v_key and x.language = 'en';
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values (v_key, 'voice', 'en', v_ver, left(s.position, 200), v_set::text, 'live', p_from, me.id, me.id, now())
  returning id into v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || s.position || ' · version ' || v_ver || ' from ' || public.register_day(p_from));
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver, 'from', p_from);
end $$;
revoke all on function public.voice_set_save(uuid, jsonb, date) from public, anon;
grant execute on function public.voice_set_save(uuid, jsonb, date) to authenticated;

/* ---- Settings: the switch, the figures and the agent (Business settings) - */
create or replace function public.voice_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_month date := date_trunc('month', now() at time zone public.agency_tz())::date;
begin
  if not (public.ops_granted('team.settings', 'work') or public.ops_granted('team.hiring', 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'month', v_month,
    'used_s', coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'reserved_s', public.voice_month_seconds() - coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'calls', (select count(*) from public.voice_calls v where v.month = v_month),
    'cap_min', public.voice_setting('voice_month_minutes', 70),
    'wait_min', public.voice_setting('voice_wait_minutes', 30),
    'keep_months', public.voice_setting('voice_keep_months', 6),
    'on', public.voice_setting('voice_on', 1) = 1,
    'agent', (select a.agent_id from public.voice_agents a where a.active));
end $$;
revoke all on function public.voice_usage() from public, anon;
grant execute on function public.voice_usage() to authenticated;

/* The voice figures are Business settings like every other
   (`app_settings_set`, restated from COUNTRY ON THE AGENCY PROFILE's
   definition with the four keys): every seeded setting is one it takes. */
create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then 'SST' when 'term_1_3' then 'Under 3 months' when 'term_4_5' then '3-month commitment'
        when 'term_6_11' then '6-month commitment' when 'term_12_23' then '12-month commitment' when 'term_18_23' then '18-month commitment' when 'term_24' then '24-month commitment'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in MYR' when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days') then ' days'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k = 'quote_wa_day' then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on') then case when v_was = 1 then 'On' else 'Off' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on') then case when v_v = 1 then 'On' else 'Off' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;
revoke all on function public.app_settings_set(date, jsonb) from public, anon;
grant execute on function public.app_settings_set(date, jsonb) to authenticated;

/* The sheet's one save: the figures through `app_settings_set` (checked
   and filed there, from today), then the agent. */
create or replace function public.voice_settings_set(p_values jsonb, p_agent text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_agent text := nullif(btrim(coalesce(p_agent, '')), '');
  v_k text; v_r jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(coalesce(p_values, '{}'::jsonb)) <> 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(coalesce(p_values, '{}'::jsonb)) loop
    if v_k not in ('voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months') then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  if p_agent is not null and v_agent is not null and v_agent !~ '^[A-Za-z0-9_-]{8,80}$' then
    return jsonb_build_object('error', 'bad-agent');
  end if;
  if coalesce(p_values, '{}'::jsonb) <> '{}'::jsonb then
    v_r := public.app_settings_set(v_today, p_values);
    if v_r ? 'error' then return v_r; end if;
  end if;
  if p_agent is not null and v_agent is distinct from (select a.agent_id from public.voice_agents a where a.active) then
    update public.voice_agents set active = false where active;
    if v_agent is not null then
      insert into public.voice_agents (agent_id, updated_by_id) values (v_agent, me.id);
    end if;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Settings', case when v_agent is null then 'Voice screening Agent ID cleared' else 'Voice screening Agent ID changed' end
      || ' · from ' || public.register_day(v_today));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_settings_set(jsonb, text) from public, anon;
grant execute on function public.voice_settings_set(jsonb, text) to authenticated;

/* ---- The candidate's part (HR alone) ------------------------------------ */
create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; v_set public.templates;
begin
  /* HR alone: the part. An Owner or an Interviewer reads nothing. */
  if public.hiring_role(p_candidate) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_set := public.voice_set_for(c.id);
  return jsonb_build_object('ok', true,
    'can_send', c.removed_at is null and c.stage = 'new' and v_set.id is not null
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')),
    'has_set', v_set.id is not null,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening sent at New ends when the candidate moves on (the
           step's link ends with its step), derived on every read. */
        'state', case when s.state in ('sent', 'calling') and (c.stage <> 'new' or c.removed_at is not null) then 'ended' else s.state end,
        'why', s.written_why, 'health', s.health_at is not null, 'health_at', s.health_at,
        'sent_at', s.sent_at, 'sent_by', s.sent_by, 'sent_by_id', s.sent_by_id,
        'set', jsonb_build_object('position', t.subject, 'version', t.version, 'from', t.effective_from,
          'weights', (t.body::jsonb) -> 'english', 'count', jsonb_array_length((t.body::jsonb) -> 'questions')),
        'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
        'summary', s.summary, 'score', s.score, 'english', s.english,
        'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
        'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
            'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
            from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb))
        order by s.sent_at desc)
      from public.hiring_screens s join public.templates t on t.id = s.template_id
     where s.candidate_id = c.id), '[]'::jsonb));
end $$;
revoke all on function public.voice_screens_of(uuid) from public, anon;
grant execute on function public.voice_screens_of(uuid) to authenticated;

create or replace function public.voice_screen_send(p_candidate uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); c public.hiring_candidates; v_set public.templates; v_id uuid;
begin
  if me.id is null or public.hiring_role(p_candidate) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage <> 'new' then return jsonb_build_object('error', 'not-new'); end if;
  if exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')) then
    return jsonb_build_object('error', 'open');
  end if;
  v_set := public.voice_set_for(c.id);
  if v_set.id is null then return jsonb_build_object('error', 'no-set'); end if;
  insert into public.hiring_screens (candidate_id, template_id, sent_by_id, sent_by)
  values (c.id, v_set.id, me.id, me.name) returning id into v_id;
  perform public.hiring_log(c.id, 'voice.sent', 'Voice screening sent (' || v_set.subject || ', version ' || v_set.version || ')');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.voice_screen_send(uuid) from public, anon;
grant execute on function public.voice_screen_send(uuid) to authenticated;

/* Cancel a screening not yet taken; its Undo sends it back while the
   candidate is still at New and nothing else is open. */
create or replace function public.voice_screen_cancel(p_id uuid, p_undo boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_id for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.hiring_role(s.candidate_id) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if coalesce(p_undo, false) then
    if s.state <> 'cancelled' or s.calls > 0 then return jsonb_build_object('error', 'not-cancelled'); end if;
    if c.stage <> 'new' or c.removed_at is not null then return jsonb_build_object('error', 'not-new'); end if;
    if exists (select 1 from public.hiring_screens x where x.candidate_id = s.candidate_id and x.state in ('sent', 'calling')) then
      return jsonb_build_object('error', 'open');
    end if;
    update public.hiring_screens set state = 'sent', updated_at = now() where id = s.id;
    perform public.hiring_log(s.candidate_id, 'voice.restored', 'Voice screening cancellation undone');
    return jsonb_build_object('ok', true);
  end if;
  if s.state <> 'sent' then return jsonb_build_object('error', 'not-open'); end if;
  update public.hiring_screens set state = 'cancelled', token_hash = null, updated_at = now() where id = s.id;
  perform public.hiring_log(s.candidate_id, 'voice.cancelled', 'Voice screening cancelled');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_screen_cancel(uuid, boolean) from public, anon;
grant execute on function public.voice_screen_cancel(uuid, boolean) to authenticated;

/* ---- The edge functions' (the service role's alone) --------------------- */

/* A screening moved to written answers for a technical reason. A call's
   token stays until its webhook files what came of it (a result after the
   wait is kept for HR); it opens no tool once the call is no longer
   `calling`. */
create or replace function public.voice_to_written(p_screen uuid, p_why text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  update public.hiring_screens
     set state = 'written', written_why = p_why, written_at = coalesce(written_at, now()), updated_at = now()
   where id = p_screen and state in ('sent', 'calling')
  returning * into s;
  if s.id is not null then
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.written', 'Voice screening moved to written answers');
  end if;
end $$;
revoke all on function public.voice_to_written(uuid, text) from public, anon, authenticated;

/* voice-start: the candidate's choice, by their page's key. Answers what
   the call needs and nothing about the candidate: never a name, email,
   CV or salary (tests/voicesql.js). */
create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
  v_limit int; v_cap int; v_agent text;
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state in ('sent', 'calling') for update;
  if s.id is null or c.stage <> 'new' then return jsonb_build_object('error', 'not-open'); end if;
  select * into t from public.templates x where x.id = s.template_id;
  v_set := t.body::jsonb;
  if p_choice = 'written' then
    /* The declaration alone, its time; never a detail (PDPA). */
    if not coalesce(p_health, false) then return jsonb_build_object('error', 'need-declaration'); end if;
    update public.hiring_screens set state = 'written', health_at = now(), written_at = now(), token_hash = null, updated_at = now()
     where id = s.id;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.written', 'Voice screening moved to written answers');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id);
  end if;
  if p_choice = 'no-mic' then
    perform public.voice_to_written(s.id, 'no-mic');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id, 'why', 'no-mic');
  end if;
  if p_choice is distinct from 'voice' then return jsonb_build_object('error', 'bad-choice'); end if;
  if not coalesce(p_consent, false) then return jsonb_build_object('error', 'need-consent'); end if;
  if s.state = 'calling' then return jsonb_build_object('error', 'calling'); end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'bad-token'); end if;
  select a.agent_id into v_agent from public.voice_agents a where a.active;
  if public.voice_setting('voice_on', 1) <> 1 or v_agent is null then
    perform public.voice_to_written(s.id, 'off');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id, 'why', 'off');
  end if;
  if s.drops >= 2 then
    perform public.voice_to_written(s.id, 'dropped');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id, 'why', 'dropped');
  end if;
  v_limit := (v_set ->> 'limit')::int * 60;
  v_cap := (public.voice_setting('voice_month_minutes', 70) * 60)::int;
  if public.voice_month_seconds() + v_limit > v_cap then
    perform public.voice_to_written(s.id, 'cap');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id, 'why', 'cap');
  end if;
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit,
         token_hash = encode(digest(p_token, 'sha256'), 'hex'), updated_at = now()
   where id = s.id;
  /* The set's words reach the agent through voice-tool's get_screening,
     never the browser: the agent takes no client override. */
  return jsonb_build_object('ok', true, 'mode', 'voice', 'screen', s.id, 'agent', v_agent, 'limit_s', v_limit);
end $$;
revoke all on function public.voice_start(text, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.voice_start(text, text, boolean, boolean, text) to service_role;

/* voice-start, when ElevenLabs would not give a signed link: written. */
create or replace function public.voice_start_failed(p_screen uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.hiring_screens set calls = greatest(calls - 1, 0) where id = p_screen and state = 'calling';
  perform public.voice_to_written(p_screen, 'off');
  return jsonb_build_object('ok', true, 'mode', 'written', 'why', 'off');
end $$;
revoke all on function public.voice_start_failed(uuid) from public, anon, authenticated;
grant execute on function public.voice_start_failed(uuid) to service_role;

/* voice-tool: the agent's tools during a call, by the call's token: the
   set's opening, instructions and tone (get_screening), each question in
   turn (next_question), each answer (record_answer). Answers the set's
   words alone. */
create or replace function public.voice_tool(p_token text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare s public.hiring_screens; v_set jsonb; n int; v_pos int; q jsonb; v_note text; v_rate int;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'not-open'); end if;
  select * into s from public.hiring_screens x
   where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') and x.state = 'calling' for update;
  if s.id is null then return jsonb_build_object('error', 'not-open'); end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if p_action = 'get_screening' then
    return jsonb_build_object('ok', true, 'opening', v_set ->> 'opening', 'rules', v_set ->> 'rules',
      'tone', nullif(v_set ->> 'tone', ''), 'of', n, 'limit_minutes', (v_set ->> 'limit')::int);
  elsif p_action = 'next_question' then
    select coalesce(max(a.position), 0) + 1 into v_pos from public.hiring_screen_answers a where a.screen_id = s.id;
    if v_pos > n then return jsonb_build_object('ok', true, 'done', true, 'of', n); end if;
    q := v_set -> 'questions' -> (v_pos - 1);
    return jsonb_build_object('ok', true, 'done', false, 'position', v_pos, 'of', n,
      'question', q ->> 'q', 'follow_up', nullif(q ->> 'follow', ''), 'guidance', nullif(q ->> 'good', ''));
  elsif p_action = 'record_answer' then
    v_pos := case when jsonb_typeof(p_args -> 'position') = 'number' then (p_args ->> 'position')::numeric::int end;
    if v_pos is null or v_pos not between 1 and n then return jsonb_build_object('error', 'bad-position'); end if;
    v_note := left(btrim(coalesce(p_args ->> 'note', '')), 4000);
    v_rate := case when jsonb_typeof(p_args -> 'rating') = 'number' and (p_args ->> 'rating')::numeric between 1 and 5
                   then round((p_args ->> 'rating')::numeric)::int end;
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, v_pos, v_set -> 'questions' -> (v_pos - 1) ->> 'q', nullif(v_note, ''), v_rate, 'voice')
    on conflict (screen_id, position) do update set answer = excluded.answer, rating = excluded.rating, updated_at = now();
    return jsonb_build_object('ok', true, 'position', v_pos, 'of', n);
  end if;
  return jsonb_build_object('error', 'bad-action');
end $$;
revoke all on function public.voice_tool(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.voice_tool(text, text, jsonb) to service_role;

/* voice-hook: ElevenLabs' post-call webhook, once a conversation
   (`voice_calls`). A call that ended short of its questions and its limit
   is a drop: the first lets the candidate call again, the second moves
   them to written answers. A result arriving after the wait is kept for HR
   and leaves the written answers standing. */
create or replace function public.voice_hook(p_token text, p_conv text, p_kind text, p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.hiring_screens; v_secs int; v_n int; v_have int; v_turns jsonb; v_dc jsonb; v_eng jsonb := '{}'::jsonb;
  k text; v_val numeric; v_drop boolean; v_rows int;
begin
  if p_conv is null or char_length(p_conv) not between 1 and 120 then return jsonb_build_object('error', 'bad-request'); end if;
  v_secs := greatest(coalesce(case when jsonb_typeof(p_data -> 'metadata' -> 'call_duration_secs') = 'number'
                                   then (p_data -> 'metadata' ->> 'call_duration_secs')::numeric end, 0), 0)::int;
  if p_token is not null and p_token ~ '^[A-Za-z0-9_-]{32,128}$' then
    select * into s from public.hiring_screens x where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') for update;
  end if;
  insert into public.voice_calls (conversation_id, screen_id, month, seconds)
  values (p_conv, s.id, date_trunc('month', coalesce(s.call_started_at, now()) at time zone public.agency_tz())::date, v_secs)
  on conflict (conversation_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('ok', true, 'same', true); end if;
  if s.id is null then return jsonb_build_object('ok', true, 'unknown', true); end if;
  /* The transcript: who spoke and what, nothing else. */
  select coalesce(jsonb_agg(jsonb_build_object('role', case when x ->> 'role' = 'agent' then 'agent' else 'candidate' end,
           'text', left(x ->> 'message', 4000)) order by o), '[]'::jsonb)
    into v_turns
    from jsonb_array_elements(case when jsonb_typeof(p_data -> 'transcript') = 'array' then p_data -> 'transcript' else '[]'::jsonb end)
         with ordinality as t (x, o)
   where coalesce(x ->> 'message', '') <> '' and o <= 400;
  v_dc := case when jsonb_typeof(p_data -> 'analysis' -> 'data_collection_results') = 'object' then p_data -> 'analysis' -> 'data_collection_results' else '{}'::jsonb end;
  foreach k in array array['fluency', 'clarity', 'grammar', 'comprehension'] loop
    v_val := case when (v_dc -> k ->> 'value') ~ '^\s*[1-5](\.0+)?\s*$' then (v_dc -> k ->> 'value')::numeric end;
    if v_val is not null then v_eng := v_eng || jsonb_build_object(k, v_val::int); end if;
  end loop;
  if coalesce(v_dc -> 'english_comment' ->> 'value', '') <> '' then
    v_eng := v_eng || jsonb_build_object('comment', left(btrim(v_dc -> 'english_comment' ->> 'value'), 500));
  end if;
  select jsonb_array_length(t.body::jsonb -> 'questions') into v_n from public.templates t where t.id = s.template_id;
  select count(*) into v_have from public.hiring_screen_answers a where a.screen_id = s.id;
  v_drop := s.state = 'calling' and (p_kind = 'failure' or (v_have < v_n and v_secs < coalesce(s.limit_s, 600) - 15));
  update public.hiring_screens
     set seconds = seconds + v_secs,
         transcript = case when jsonb_array_length(v_turns) > 0 then coalesce(transcript, '[]'::jsonb) || v_turns else transcript end,
         summary = coalesce(nullif(left(btrim(coalesce(p_data -> 'analysis' ->> 'transcript_summary', '')), 4000), ''), summary),
         english = case when v_eng <> '{}'::jsonb then v_eng else english end,
         score = coalesce((select round(avg(a.rating), 1) from public.hiring_screen_answers a where a.screen_id = s.id and a.rating is not null), score),
         drops = drops + case when v_drop then 1 else 0 end,
         state = case when s.state <> 'calling' then state when v_drop then 'sent' else 'done' end,
         result_at = case when s.state = 'calling' and not v_drop then now() else result_at end,
         token_hash = null, updated_at = now()
   where id = s.id;
  if s.state = 'calling' and v_drop then
    if s.drops + 1 >= 2 then perform public.voice_to_written(s.id, 'dropped'); end if;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.dropped', 'Voice screening call ended early');
  elsif s.state = 'calling' then
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.done', 'Voice screening completed');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_hook(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.voice_hook(text, text, text, jsonb) to service_role;

/* A call with no result within the wait moves to written answers
   (pg_cron `voice-expire`, every fifteen minutes). */
create or replace function public.voice_expire(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; v_wait int := public.voice_setting('voice_wait_minutes', 30)::int;
begin
  for r in select s.id from public.hiring_screens s
            where s.state = 'calling' and s.call_started_at < p_now - make_interval(mins => v_wait) loop
    perform public.voice_to_written(r.id, 'timeout');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.voice_expire(timestamptz) from public, anon, authenticated;

/* Transcripts, answers and the health declaration after the months kept;
   the summary and the scores stay (decision 6). */
create or replace function public.voice_retention(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare v_keep int := greatest(public.voice_setting('voice_keep_months', 6)::int, 1); v_ids uuid[]; n int;
begin
  select coalesce(array_agg(s.id), '{}') into v_ids from public.hiring_screens s
   where s.transcript_gone_at is null and s.state not in ('sent', 'calling')
     and coalesce(s.result_at, s.written_at, s.updated_at) < p_now - make_interval(months => v_keep);
  delete from public.hiring_screen_answers a where a.screen_id = any(v_ids);
  update public.hiring_screens set transcript = null, health_at = null, transcript_gone_at = p_now, updated_at = now()
   where id = any(v_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.voice_retention(timestamptz) from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: voice calls with no result stay open until it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'voice-expire';
  perform cron.schedule('voice-expire', '7,22,37,52 * * * *', 'select public.voice_expire()');
end $$;

/* The monthly retention (PDPA 2010) runs the voice screening's too. */
create or replace function public.privacy_retention(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_wa integer := 0; v_act integer := 0; v_hc integer := 0; v_hl integer := 0; v_lt integer := 0; v_vt integer := 0; v_vd integer := 0; v_vc integer := 0; v_hm integer := 0; v_qc integer := 0;
  v_fh integer := 0; v_qh integer := 0; v_vn integer := 0; v_vs integer := 0;
  v_today date := (p_now at time zone public.agency_tz())::date;
  v_keep integer := coalesce(public.app_setting('health_keep_months', (p_now at time zone public.agency_tz())::date), 24)::integer;
  v_left integer := coalesce(public.app_setting('health_leaver_months', (p_now at time zone public.agency_tz())::date), 6)::integer;
  v_act_routine integer := greatest(coalesce(public.app_setting('activity_routine_months', (p_now at time zone public.agency_tz())::date), 3)::integer, 1);
  v_act_keep integer := greatest(coalesce(public.app_setting('activity_keep_months', (p_now at time zone public.agency_tz())::date), 36)::integer, 12);
  v_act_r integer := 0;
  v_gone uuid[];
begin
  update public.wa_outbox o
     set to_number = '', to_name = null, params = '[]'::jsonb, button = null
   where o.created_at < p_now - interval '12 months'
     and o.state not in ('queued', 'sending')
     and (o.to_number <> '' or o.to_name is not null or o.params <> '[]'::jsonb or o.button is not null);
  get diagnostics v_wa = row_count;
  /* The Activity record by kind (ACTIVITY KEPT BY KIND, 2026-11-28): a
     routine entry (`activity_routine`) after the routine months, every
     entry after the key months, each a setting. */
  delete from public.activity_log a
   where public.activity_routine(a.action) and a.created_at < p_now - make_interval(months => v_act_routine);
  get diagnostics v_act_r = row_count;
  delete from public.activity_log a where a.created_at < p_now - make_interval(months => v_act_keep);
  get diagnostics v_act = row_count;
  v_act := v_act + v_act_r;
  delete from public.health_checkins k where k.half < v_today - make_interval(months => v_keep);
  get diagnostics v_hc = row_count;
  delete from public.health_moods k where k.period_start < v_today - make_interval(months => v_keep);
  get diagnostics v_hm = row_count;
  v_hc := v_hc + v_hm;
  select coalesce(array_agg(m.id), '{}') into v_gone from public.team_members m
   where not m.active and coalesce(m.removed_at, m.expired_at, m.inactive_at) < p_now - make_interval(months => v_left);
  if array_length(v_gone, 1) > 0 then
    delete from public.health_checkins k where k.team_member_id = any(v_gone);
    get diagnostics v_hl = row_count;
    delete from public.health_moods k where k.team_member_id = any(v_gone);
    get diagnostics v_hm = row_count;
    v_hl := v_hl + v_hm;
    delete from public.health_talks t where t.team_member_id = any(v_gone) or t.with_id = any(v_gone);
    delete from public.health_log l where l.team_member_id = any(v_gone);
    delete from public.health_consents c where c.team_member_id = any(v_gone);
  end if;
  -- A caller's address against a link's passcode, once it has had nothing
  -- to say for 30 days and holds no lock (audit 2026-10-18, item 14).
  delete from public.link_tries t
   where greatest(t.last_at, coalesce(t.ok_at, t.last_at)) < p_now - interval '30 days'
     and coalesce(t.locked_until, t.last_at) < p_now;
  get diagnostics v_lt = row_count;
  -- A caller's address against /verify/, once its hour began 30 days ago.
  delete from public.verify_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vt = row_count;
  -- And against /verify/'s details (VERIFY DETAILS, 2026-11-20).
  delete from public.verify_detail_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vd = row_count;
  -- And a check's address hash, 30 days after its day; the document's
  -- total stays (VERIFY CHECKS COUNTED, 2026-11-21).
  delete from public.verify_checks v where v.day < v_today - 30;
  get diagnostics v_vc = row_count;
  -- A caller's hourly count on /feedback/ and /quote/, a day after its
  -- hour (ADDRESSES LET GO, 2026-11-25): the count is read for the hour
  -- alone, so nothing older is needed.
  delete from public.feedback_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_fh = row_count;
  delete from public.quote_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_qh = row_count;
  -- And against /verify/'s name check, once its count began 30 days ago
  -- and it holds no lock.
  delete from public.verify_name_caller_tries v
   where v.since < p_now - interval '30 days'
     and coalesce(v.locked_until, v.since) < p_now;
  get diagnostics v_vn = row_count;
  -- And where a colleague copied a quotation's link, 30 days after the copy
  -- (QUOTATION COPIER'S OPENING, 2026-11-25).
  update public.quotation_link_copies c set ip = null where c.ip is not null and c.at < p_now - interval '30 days';
  get diagnostics v_qc = row_count;
  -- A voice screening's transcript, answers and health declaration after
  -- `voice_keep_months` (VOICE SCREENING, 2026-11-29); the summary and
  -- the scores stay.
  v_vs := public.voice_retention(p_now);
  return jsonb_build_object('whatsapp_cleared', v_wa, 'activity_removed', v_act, 'activity_routine_removed', v_act_r,
    'health_checkins_removed', v_hc + v_hl, 'health_leavers', coalesce(array_length(v_gone, 1), 0),
    'link_tries_removed', v_lt, 'verify_tries_removed', v_vt, 'verify_detail_tries_removed', v_vd,
    'verify_checks_removed', v_vc, 'quotation_copiers_cleared', v_qc, 'feedback_hits_removed', v_fh, 'quote_hits_removed', v_qh,
    'verify_name_tries_removed', v_vn, 'voice_transcripts_removed', v_vs);
end $$;
revoke all on function public.privacy_retention(timestamptz) from public, anon, authenticated;

-- END OF VOICE SCREENING -----------------------------------------------------

select public.functions_tidy();
