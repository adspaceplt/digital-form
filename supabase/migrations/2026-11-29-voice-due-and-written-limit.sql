-- ===========================================================================
-- VOICE SCREENING — Complete by and the written answers' time (2026-11-29)
-- ===========================================================================
-- WHY: the user's review of release 2's screenshots (29 Nov). Safe to run
-- twice.
--
--   * Complete by: Send screening sets `due_at`, the end of a day (23:59
--     on the agency's clock) `voice_complete_days` (7, 1 to 30, Settings,
--     Hiring, Time limits) from today, prefilled and changed by HR, never
--     in the past nor past the candidate's link (`bad-due`). After it, a
--     screening not taken reads `expired` everywhere (`voice_screen_state`,
--     derived on every read): voice-start answers `not-open`, the page
--     shows its cover, HR's part reads Expired. `voice_expire` files it
--     (`voice_screen_expire`: the bell to the candidate's owners through
--     `hiring_tell_once`, once) and Send may go again with a new date. The
--     email names the date (`{reply by}` in the `screen` template, the
--     seeded words alone replaced).
--   * Written answers' time limit: `voice_written_minutes` (20, 5 to 120,
--     Settings, Usage and plan), from voice-start's `begin`, which shows
--     the questions; `voice_answer` refuses an answer later than the limit
--     and two minutes (`late`), and takes what was typed at the limit
--     (`p_at_limit`, `written_at_limit`: HR reads Submitted at time limit).
--
--   * Later rounds (the user, 29 Nov, 9:05pm): a screening may be sent at
--     any live stage (New, Invited, Interview, Offer; `voice_candidate_live`),
--     one open at a time, each round with its own date and email; it ends
--     when the candidate is closed, hired or removed (no longer when they
--     move past New), at its Complete by, or by Cancel. The page reads the
--     latest open screening at any live stage, else the latest finished one
--     (an expired one at New alone, so it never hides a later step).
--
--   * The name check (the user, 29 Nov, 9:10pm): the name the candidate
--     says (`name_given`) is compared with the record in the database
--     (`voice_name_match`: case, spaces and punctuation aside, any word in
--     common), HR's alone, nothing rejected by itself; a mismatch's bell
--     reads "name to check", never the name.
--   * Initiative and engagement (9:15pm): its 1 to 5 and its evidence,
--     HR's alone, apart from the advisory score and the English weights.
--   * The call's consent, version 3, in the user's formal words (9:28pm).
--   * Hiring roles (main, 10:05pm) kept, and the user's 10:08pm and 10:10pm
--     choices: the Owner arranges every round as HR does (Send, Cancel,
--     the email); everyone on the candidate reads each round's state and
--     dates; the results are HR's, the Owner's and, once their own
--     scorecard is saved, an Interviewer's; the health declaration and the
--     name check HR's alone; the bell opens Scores for results, the
--     Interview tab for a state change.
--   * The agent's gentle-tone tags ([warm], [calm]) are taken out of its
--     lines before the transcript is stored (`voice_hook`), 9:50pm.
--
-- Restates `careers_screen_of`, `voice_start`, `voice_answer` (a new
-- signature), `voice_mail_prepare`, `voice_screens_of`, `voice_screen_send`
-- (release 2b's, dated, its undated form kept for an open tab),
-- `hiring_screens_notice` (release 2b's, with Expired and a name to
-- check; Hiring roles' role rules kept), `voice_screens_of` (Hiring roles'),
-- `voice_mail_done` (release 2's, the Owner too), `voice_hook` (release 2's), `voice_retention` (the name given
-- goes with the transcript), `voice_screen_cancel`, `voice_expire`,
-- `voice_usage`, `voice_settings_set` and `app_settings_set`.
--
-- ORDER (after release 2b and Hiring roles, both live): the pages first (an old tab's Send
-- still matches the form with no date), then this file, then voice-start and hiring-mail. Before this
-- file a new page's Complete by and timer are read as absent (no date, the
-- questions shown at once as before); between this file and voice-start,
-- the written answers' Start reads "Not sent" (voice-start refuses
-- `begin`): keep the three steps together.
--
-- ROLLBACK, in reverse: redeploy the previous voice-start; re-run, from
-- 2026-11-29-voice-candidate.sql, careers_screen_of, voice_start,
-- voice_answer(text, jsonb), voice_mail_prepare, voice_mail_done and
-- voice_hook; from 2026-11-29-hiring-roles.sql, voice_screens_of and
-- hiring_screens_notice (with its trigger); from
-- 2026-11-29-voice-sets-free-standing.sql, voice_screen_send(uuid, uuid); from 2026-11-29-voice-screening.sql, voice_screen_cancel,
-- voice_expire, voice_retention, voice_usage, voice_settings_set and
-- app_settings_set. Drop voice_answer(text, jsonb, boolean) and
-- voice_screen_send(uuid, uuid, date) first (a new page's Send with a date
-- then fails until the pages are reverted), then voice_screen_expire,
-- voice_screen_state, voice_due_end, voice_candidate_live and
-- voice_name_match. Set every `expired` screening back to `sent` before
-- restoring the old state check. The columns, the two settings, consent
-- version 3 and the template words may stay.
-- ===========================================================================

/* Complete by, the written answers' clock, and the day a screening not
   taken was filed expired. */
alter table public.hiring_screens add column if not exists due_at timestamptz;
alter table public.hiring_screens add column if not exists written_started_at timestamptz;
alter table public.hiring_screens add column if not exists written_limit_s int;
alter table public.hiring_screens add column if not exists written_at_limit boolean not null default false;
alter table public.hiring_screens add column if not exists expired_at timestamptz;
/* The name check and initiative and engagement (the user, 29 Nov, 9:10pm
   and 9:15pm): HR's alone, never the candidate's page. */
alter table public.hiring_screens add column if not exists name_given text;
alter table public.hiring_screens add column if not exists name_match boolean;
alter table public.hiring_screens add column if not exists initiative smallint;
alter table public.hiring_screens add column if not exists initiative_comment text;
alter table public.hiring_screens drop constraint if exists hiring_screens_name_given_check;
alter table public.hiring_screens add constraint hiring_screens_name_given_check
  check (name_given is null or char_length(name_given) between 1 and 120);
alter table public.hiring_screens drop constraint if exists hiring_screens_initiative_check;
alter table public.hiring_screens add constraint hiring_screens_initiative_check
  check ((initiative is null or initiative between 1 and 5)
     and (initiative_comment is null or char_length(initiative_comment) <= 500));
alter table public.hiring_screens drop constraint if exists hiring_screens_written_limit_check;
alter table public.hiring_screens add constraint hiring_screens_written_limit_check
  check (written_limit_s is null or written_limit_s between 60 and 7200);
alter table public.hiring_screens drop constraint if exists hiring_screens_state_check;
alter table public.hiring_screens add constraint hiring_screens_state_check
  check (state in ('sent', 'calling', 'done', 'written', 'cancelled', 'expired'));
alter table public.hiring_screens drop constraint if exists hiring_screens_written_why;
alter table public.hiring_screens add constraint hiring_screens_written_why
  check (state in ('written', 'expired') or written_why is null);

/* The two figures (Settings, Usage and plan; Settings, Hiring, Time
   limits): the written answers' minutes and the days to complete. */
insert into public.app_settings (key, from_date, value)
select k, date '2023-08-14', v
  from (values ('voice_written_minutes', 18), ('voice_complete_days', 7)) as x (k, v)
 where not exists (select 1 from public.app_settings s where s.key = x.k);

/* The screening email names its Complete by: the seeded words alone are
   replaced, never words HR edited. */
update public.hiring_email_templates
   set body = replace(body, E'for this screening only.\n\nIf you have any questions',
                      E'for this screening only.\n\nPlease complete the screening by {reply by} (Malaysia time).\n\nIf you have any questions')
 where kind = 'screen' and position('{reply by}' in body) = 0
   and body = E'Dear {candidate name},\n\n'
   || E'Thank you for applying for the position of {position}. '
   || E'The next step is a short voice screening in English, on your application page.\n\n'
   || E'You will answer a few questions by speaking. Please use a device with a microphone, in a quiet place. '
   || E'Your voice and the conversation are processed by our screening provider for this screening only.\n\n'
   || E'If you have any questions, please email {contact}.\n\n{button}\n\n{sign-off}';

/* The call's consent in the user's formal words (29 Nov, 9:28pm), version
   3 where it is not yet held; the earlier versions stand as history. */
insert into public.templates (key, kind, language, version, body, status, effective_from, sample)
select 'consent.careers-voice', 'consent', 'en', 3,
       'I consent to my voice and responses in this conversation being processed by {agency}''s screening service provider, solely for the purpose of this screening and in accordance with the Terms of Service.',
       'live', date '2026-11-29', false
 where not exists (select 1 from public.templates t where t.key = 'consent.careers-voice' and t.language = 'en' and t.version = 3);

/* The voice figures are Business settings like every other
   (`app_settings_set`, restated from VOICE SCREENING's definition with
   the written answers' time limit and the days to complete a screening,
   release 2): every seeded setting is one it takes. */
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
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days'];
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
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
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
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Voice screening time'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days') then ' days'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k = 'quote_wa_day' then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes') then ' minutes'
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
    if v_k not in ('voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes') then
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

/* Settings, Usage and plan, with the written answers' time limit. */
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
    'written_min', public.voice_setting('voice_written_minutes', 18),
    'on', public.voice_setting('voice_on', 1) = 1,
    'agent', (select a.agent_id from public.voice_agents a where a.active));
end $$;
revoke all on function public.voice_usage() from public, anon;
grant execute on function public.voice_usage() to authenticated;

/* The end of a day on the agency's clock (23:59:59): a screening's
   Complete by. */
create or replace function public.voice_due_end(p_day date)
returns timestamptz language sql stable set search_path = public as $$
  select (p_day + time '23:59:59') at time zone public.agency_tz()
$$;
revoke all on function public.voice_due_end(date) from public, anon, authenticated;

/* A candidate a screening may be sent to and taken by: not removed, and
   still in the running (New, Invited, Interview or Offer); closed, hired
   or in the talent pool ends it. */
create or replace function public.voice_candidate_live(c public.hiring_candidates)
returns boolean language sql stable set search_path = public as $$
  select c.id is not null and c.removed_at is null and c.stage in ('new', 'invited', 'interview', 'offer')
$$;
revoke all on function public.voice_candidate_live(public.hiring_candidates) from public, anon, authenticated;

/* The name check, in the database (never at the provider): case, spaces
   and punctuation set aside, any word of the record's name among the
   words given is a match; nothing given is null (not given). */
create or replace function public.voice_name_match(p_record text, p_given text)
returns boolean language sql immutable set search_path = public as $$
  select case when btrim(coalesce(p_given, '')) = '' then null
    else exists (select 1
      from regexp_split_to_table(lower(regexp_replace(coalesce(p_record, ''), '[[:punct:][:space:]]+', ' ', 'g')), ' ') r (w)
      join regexp_split_to_table(lower(regexp_replace(p_given, '[[:punct:][:space:]]+', ' ', 'g')), ' ') g (w) on g.w = r.w
     where r.w <> '') end
$$;
revoke all on function public.voice_name_match(text, text) from public, anon, authenticated;

/* Where a screening stands, derived on every read: one not taken by its
   Complete by, written answers not begun by it, or begun and not sent
   within their limit and two minutes, read `expired`; else its state. */
create or replace function public.voice_screen_state(s public.hiring_screens, p_now timestamptz default now())
returns text language sql stable set search_path = public as $$
  select case
    when s.state = 'sent' and s.due_at < p_now then 'expired'
    when s.state = 'written' and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written')
      and ((s.written_started_at is null and s.due_at < p_now)
        or s.written_started_at + make_interval(secs => s.written_limit_s + 120) < p_now) then 'expired'
    else s.state end
$$;
revoke all on function public.voice_screen_state(public.hiring_screens, timestamptz) from public, anon, authenticated;

/* A screening past its Complete by, or its written answers' time, filed
   expired once (its call's token gone); HR is told in the bell by
   `hiring_screens_notice`. */
create or replace function public.voice_screen_expire(p_screen uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen for update;
  if s.id is null or s.state not in ('sent', 'written') or public.voice_screen_state(s) <> 'expired' then return; end if;
  update public.hiring_screens set state = 'expired', expired_at = now(), token_hash = null, updated_at = now() where id = s.id;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  perform public.hiring_log(c.id, 'voice.expired', 'Voice screening expired' ||
    case when s.state = 'sent' then ': not completed by ' || public.register_day((s.due_at at time zone public.agency_tz())::date)
    else ': written answers not submitted within the time limit' end);
end $$;
revoke all on function public.voice_screen_expire(uuid) from public, anon, authenticated;

/* Where a candidate's screening stands, as their page reads it, at any
   live stage: the latest open one, else the latest finished one (an
   expired one at New alone, never hiding a later step). `open` (sent, or a call that ended
   early: `again`), `written` (its time limit; its questions' words alone
   once begun, with when the time ends; `why` a technical reason, never
   the declaration), `done` (a call made, or the written answers sent),
   `expired` (past its Complete by, or the written answers' time, untaken).
   Never a score, the English assessment, the summary, the transcript, a
   follow-up or guidance (tests/voicesql.js). */
create or replace function public.careers_screen_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; v_state text;
begin
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if not coalesce(public.voice_candidate_live(c), false) then return null; end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by (x.state in ('sent', 'calling', 'written') and public.voice_screen_state(x) <> 'expired'
     and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = x.id and a.source = 'written')) desc,
     x.sent_at desc limit 1;
  if s.id is null or (c.stage <> 'new' and public.voice_screen_state(s) = 'expired') then return null; end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  v_state := case
    when public.voice_screen_state(s) = 'expired' then 'expired'
    when s.state = 'written' and exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then 'done'
    when s.state = 'written' then 'written'
    when s.state = 'done' then 'done'
    /* A call open within its limit and two minutes is one the page left
       (a refresh, a closed tab): the call left is offered, as voice_start
       allows it; past that its result or the wait decides. */
    when s.state = 'calling' and s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then 'done'
    else 'open' end;
  return jsonb_strip_nulls(jsonb_build_object('state', v_state, 'of', n, 'minutes', (v_set ->> 'limit')::int,
    'again', case when v_state = 'open' and (s.drops > 0 or s.state = 'calling') then true end,
    'why', case when v_state = 'written' then s.written_why end,
    'due_at', case when v_state in ('open', 'written', 'expired') then s.due_at end,
    'written_minutes', case when v_state = 'written' then coalesce(s.written_limit_s / 60,
      public.voice_setting('voice_written_minutes', 18)::int) end,
    'ends_at', case when v_state = 'written' then s.written_started_at + make_interval(secs => s.written_limit_s) end,
    'questions', case when v_state = 'written' and s.written_started_at is not null then (select jsonb_agg(q ->> 'q' order by o)
      from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)) end));
end $$;
revoke all on function public.careers_screen_of(uuid) from public, anon, authenticated;

/* voice-start: the candidate's choice, by their page's key. Answers what
   the call needs and nothing about the candidate: never a name, email,
   CV or salary (tests/voicesql.js). A call still `calling` within its
   limit (and two minutes) is one that dropped, the page reconnecting
   once (release 2): counted as a drop, then a new call, or written
   answers after the second. `begin` starts the written answers' clock
   (once; the questions are shown from then); a screening past its
   Complete by opens nothing. */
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
  if p_choice = 'begin' then
    select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
     order by x.sent_at desc limit 1 for update;
    if s.id is null or not public.voice_candidate_live(c) or s.state <> 'written' or public.voice_screen_state(s) <> 'written' then
      return jsonb_build_object('error', 'not-open');
    end if;
    if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
      return jsonb_build_object('error', 'answered');
    end if;
    if s.written_started_at is null then
      update public.hiring_screens
         set written_started_at = now(), written_limit_s = public.voice_setting('voice_written_minutes', 18)::int * 60, updated_at = now()
       where id = s.id returning * into s;
    end if;
    select x.body::jsonb into v_set from public.templates x where x.id = s.template_id;
    return jsonb_build_object('ok', true, 'mode', 'written', 'ends_at', s.written_started_at + make_interval(secs => s.written_limit_s),
      'questions', (select jsonb_agg(q ->> 'q' order by o) from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)));
  end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state in ('sent', 'calling') for update;
  if s.id is null or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  select * into t from public.templates x where x.id = s.template_id;
  v_set := t.body::jsonb;
  if p_choice = 'written' then
    /* The declaration alone, its time; never a detail (PDPA). */
    if not coalesce(p_health, false) then return jsonb_build_object('error', 'need-declaration'); end if;
    /* A call the page left still files its result (voice_hook). */
    update public.hiring_screens set state = 'written', health_at = now(), written_at = now(),
           prev_token_hash = coalesce(token_hash, prev_token_hash), token_hash = null, updated_at = now()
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
  if s.state = 'calling' then
    if s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then
      return jsonb_build_object('error', 'calling');
    end if;
    /* The call dropped and the page reconnects: a drop, its token kept
       until the next call replaces it. */
    update public.hiring_screens set state = 'sent', drops = drops + 1, updated_at = now() where id = s.id returning * into s;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.dropped', 'Voice screening call ended early');
  end if;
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
  /* The token before it is kept, so a reconnected call's result is still
     filed (voice_hook). */
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit,
         prev_token_hash = coalesce(token_hash, prev_token_hash),
         token_hash = encode(digest(p_token, 'sha256'), 'hex'), updated_at = now()
   where id = s.id;
  /* The set's words reach the agent through voice-tool's get_screening,
     never the browser: the agent takes no client override. */
  return jsonb_build_object('ok', true, 'mode', 'voice', 'screen', s.id, 'agent', v_agent, 'limit_s', v_limit);
end $$;
revoke all on function public.voice_start(text, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.voice_start(text, text, boolean, boolean, text) to service_role;

/* voice-hook: ElevenLabs' post-call webhook, once a conversation
   (`voice_calls`). A call that ended short of its questions and its limit
   is a drop: the first lets the candidate call again, the second moves
   them to written answers. A result arriving after the wait is kept for HR
   and leaves the written answers standing. A call the page reconnected
   from (release 2) is matched by the token kept before it
   (`prev_token_hash`): its transcript, summary, scores and seconds are
   filed, and the call in progress is left as it stands. The name given
   (checked against the record here) and initiative and engagement are
   kept for HR alone (the user, 29 Nov). */
create or replace function public.voice_hook(p_token text, p_conv text, p_kind text, p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.hiring_screens; v_secs int; v_n int; v_have int; v_turns jsonb; v_dc jsonb; v_eng jsonb := '{}'::jsonb;
  k text; v_val numeric; v_drop boolean; v_rows int; v_prev boolean := false;
  v_name text; v_match boolean; v_ini smallint; v_ini_c text;
begin
  if p_conv is null or char_length(p_conv) not between 1 and 120 then return jsonb_build_object('error', 'bad-request'); end if;
  v_secs := greatest(coalesce(case when jsonb_typeof(p_data -> 'metadata' -> 'call_duration_secs') = 'number'
                                   then (p_data -> 'metadata' ->> 'call_duration_secs')::numeric end, 0), 0)::int;
  if p_token is not null and p_token ~ '^[A-Za-z0-9_-]{32,128}$' then
    select * into s from public.hiring_screens x where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') for update;
    if s.id is null then
      select * into s from public.hiring_screens x where x.prev_token_hash = encode(digest(p_token, 'sha256'), 'hex') for update;
      v_prev := s.id is not null;
    end if;
  end if;
  insert into public.voice_calls (conversation_id, screen_id, month, seconds)
  values (p_conv, s.id, date_trunc('month', coalesce(s.call_started_at, now()) at time zone public.agency_tz())::date, v_secs)
  on conflict (conversation_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('ok', true, 'same', true); end if;
  if s.id is null then return jsonb_build_object('ok', true, 'unknown', true); end if;
  /* The transcript: who spoke and what, nothing else. */
  select coalesce(jsonb_agg(jsonb_build_object('role', case when x ->> 'role' = 'agent' then 'agent' else 'candidate' end,
           /* An agent line's gentle-tone tags ([warm], [calm]) taken out, so
              HR reads it clean (the user, 29 Nov). */
           'text', left(case when x ->> 'role' = 'agent'
             then btrim(regexp_replace(regexp_replace(x ->> 'message', '\[[A-Za-z]+( [A-Za-z]+)?\]', '', 'g'), '\s{2,}', ' ', 'g'))
             else x ->> 'message' end, 4000)) order by o), '[]'::jsonb)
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
  /* The name given, compared with the record here (HR's alone), and
     initiative and engagement with its evidence: never on the page. */
  v_name := nullif(left(btrim(coalesce(v_dc -> 'name_given' ->> 'value', '')), 120), '');
  v_match := case when v_name is not null then public.voice_name_match((select c.name from public.hiring_candidates c where c.id = s.candidate_id), v_name) end;
  v_ini := case when (v_dc -> 'initiative' ->> 'value') ~ '^\s*[1-5](\.0+)?\s*$' then (v_dc -> 'initiative' ->> 'value')::numeric::smallint end;
  v_ini_c := nullif(left(btrim(coalesce(v_dc -> 'initiative_comment' ->> 'value', '')), 500), '');
  select jsonb_array_length(t.body::jsonb -> 'questions') into v_n from public.templates t where t.id = s.template_id;
  select count(*) into v_have from public.hiring_screen_answers a where a.screen_id = s.id;
  v_drop := not v_prev and s.state = 'calling' and (p_kind = 'failure' or (v_have < v_n and v_secs < coalesce(s.limit_s, 600) - 15));
  if v_prev then
    update public.hiring_screens
       set seconds = seconds + v_secs,
           transcript = case when jsonb_array_length(v_turns) > 0 then coalesce(transcript, '[]'::jsonb) || v_turns else transcript end,
           summary = coalesce(nullif(left(btrim(coalesce(p_data -> 'analysis' ->> 'transcript_summary', '')), 4000), ''), summary),
           english = case when v_eng <> '{}'::jsonb then v_eng else english end,
           name_given = coalesce(v_name, name_given), name_match = case when v_name is not null then v_match else name_match end,
           initiative = coalesce(v_ini, initiative), initiative_comment = coalesce(v_ini_c, initiative_comment),
           prev_token_hash = null, updated_at = now()
     where id = s.id;
    return jsonb_build_object('ok', true, 'earlier', true);
  end if;
  update public.hiring_screens
     set seconds = seconds + v_secs,
         transcript = case when jsonb_array_length(v_turns) > 0 then coalesce(transcript, '[]'::jsonb) || v_turns else transcript end,
         summary = coalesce(nullif(left(btrim(coalesce(p_data -> 'analysis' ->> 'transcript_summary', '')), 4000), ''), summary),
         english = case when v_eng <> '{}'::jsonb then v_eng else english end,
           name_given = coalesce(v_name, name_given), name_match = case when v_name is not null then v_match else name_match end,
           initiative = coalesce(v_ini, initiative), initiative_comment = coalesce(v_ini_c, initiative_comment),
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

drop function if exists public.voice_answer(text, jsonb);
/* voice-start's `answer`: the written answers, by the page's key, once,
   within the time limit begun by `begin` and two minutes, checked whole
   before anything is written: every question answered, each held to 2,000
   letters, unless sent at the limit (`p_at_limit`), when what was typed is
   taken as it stands. An answer the agent noted in a call that dropped
   gives way to the written one. */
create or replace function public.voice_answer(p_key text, p_answers jsonb, p_at_limit boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; k int; v text;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
  v_limit boolean := coalesce(p_at_limit, false);
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
   order by x.sent_at desc limit 1 for update;
  if s.id is null or not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-open'); end if;
  if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
    return jsonb_build_object('error', 'answered');
  end if;
  if s.written_started_at is null then return jsonb_build_object('error', 'not-started'); end if;
  /* The limit and two minutes' grace for the page's last send. */
  if now() > s.written_started_at + make_interval(secs => s.written_limit_s + 120) then return jsonb_build_object('error', 'late'); end if;
  if v_limit and now() < s.written_started_at + make_interval(secs => s.written_limit_s - 120) then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) <> n then
    return jsonb_build_object('error', 'bad-request');
  end if;
  for k in 0 .. n - 1 loop
    if jsonb_typeof(p_answers -> k) is distinct from 'string' then return jsonb_build_object('error', 'bad-request'); end if;
    v := btrim(p_answers ->> k);
    if v = '' and not v_limit then return jsonb_build_object('error', 'empty', 'position', k + 1); end if;
    if char_length(v) > 2000 then return jsonb_build_object('error', 'too-long', 'position', k + 1); end if;
  end loop;
  for k in 0 .. n - 1 loop
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, k + 1, v_set -> 'questions' -> k ->> 'q', nullif(btrim(p_answers ->> k), ''), null, 'written')
    on conflict (screen_id, position) do update
      set question = excluded.question, answer = excluded.answer, rating = null, source = 'written', updated_at = now();
  end loop;
  update public.hiring_screens set written_at_limit = v_limit, updated_at = now() where id = s.id;
  perform public.hiring_log(c.id, 'voice.answered', case when v_limit then 'Written answers submitted at the time limit' else 'Written answers received' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_answer(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.voice_answer(text, jsonb, boolean) to service_role;

/* The screening email (hiring-mail `screen`): asked as the caller, the
   part alone, while the screening is open, the candidate live, before its Complete
   by; the address, the name, the link and the Complete by (`reply_by`,
   the agency's clock) are the database's. */
create or replace function public.voice_mail_prepare(p_screen uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.state <> 'sent' or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  return jsonb_build_object('id', s.id, 'kind', 'screen', 'to', c.email, 'name', c.name, 'position', c.position,
    'ref', c.request_ref, 'key', c.link_key,
    'reply_by', case when s.due_at is not null then public.register_day((s.due_at at time zone public.agency_tz())::date)
      || ', ' || to_char(s.due_at at time zone public.agency_tz(), 'FMHH12:MIam') end, 'contact', public.mail_sender('careers')->>'reply_to',
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.voice_mail_prepare(uuid) from public, anon;
grant execute on function public.voice_mail_prepare(uuid) to authenticated;


/* The screening email's outcome, filed by HR or the candidate's Owner. */
create or replace function public.voice_mail_done(p_screen uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  select * into s from public.hiring_screens x where x.id = p_screen for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_screens set mail = p_status, mail_at = now(), updated_at = now() where id = s.id;
  perform public.hiring_log(s.candidate_id, 'candidate.email', 'Voice screening invitation' ||
    case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_mail_done(uuid, text, text) from public, anon;
grant execute on function public.voice_mail_done(uuid, text, text) to authenticated;

/* Send without a date (a tab opened before Complete by): the prefilled day. */
create or replace function public.voice_screen_send(p_candidate uuid, p_set uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  return public.voice_screen_send(p_candidate, p_set, null::date);
end $$;
revoke all on function public.voice_screen_send(uuid, uuid) from public, anon;
grant execute on function public.voice_screen_send(uuid, uuid) to authenticated;

/* Send: the set HR chose, its version in force today, both kept on the
   screening; Complete by, prefilled `voice_complete_days` from today and
   changed by HR (`p_due`; null takes the prefilled day), ending 23:59 that
   day on the agency's clock; at any live stage, a later round included. */
create or replace function public.voice_screen_send(p_candidate uuid, p_set uuid, p_due date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me(); c public.hiring_candidates; v public.voice_sets; t public.templates; v_id uuid;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_due date := coalesce(p_due, v_today + public.voice_setting('voice_complete_days', 7)::int);
begin
  /* HR and the candidate's Owner arrange every round (the user, 29 Nov, 10:10pm). */
  if me.id is null or coalesce(public.hiring_role(p_candidate), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-live'); end if;
  /* Never in the past, nor past the candidate's link. */
  if v_due < v_today or v_due > v_today + coalesce(public.app_setting('hiring_link_days', v_today)::int, 30) then
    return jsonb_build_object('error', 'bad-due');
  end if;
  /* One past its Complete by is filed expired, so HR may send again. */
  perform public.voice_screen_expire(s.id) from public.hiring_screens s
   where s.candidate_id = c.id and s.state in ('sent', 'written') and public.voice_screen_state(s) = 'expired';
  if exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')) then
    return jsonb_build_object('error', 'open');
  end if;
  if p_set is null then return jsonb_build_object('error', 'pick-set'); end if;
  select * into v from public.voice_sets x where x.id = p_set and x.removed_at is null;
  if v.id is null then return jsonb_build_object('error', 'no-set'); end if;
  t := public.template_in_force('voice.' || v.id::text, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'no-set'); end if;
  insert into public.hiring_screens (candidate_id, set_id, template_id, sent_by_id, sent_by, due_at)
  values (c.id, v.id, t.id, me.id, me.name, public.voice_due_end(v_due)) returning id into v_id;
  perform public.hiring_log(c.id, 'voice.sent', 'Voice screening sent (' || v.name || ', version ' || t.version || '), complete by ' || public.register_day(v_due));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.voice_screen_send(uuid, uuid, date) from public, anon;
grant execute on function public.voice_screen_send(uuid, uuid, date) to authenticated;

/* ---- The candidate's voice screening, by role (Hiring roles, 29 Nov):
   every round, newest first. Everyone on the candidate reads each round's
   state and dates (the Interview tab); HR and the Owner arrange them (the
   sets, Send's dates); the results (the Scores tab) are read by HR, the
   Owner and, once their own scorecard is saved, an Interviewer (`locked`);
   the health declaration and the name check are HR's alone. ---------- */
create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  v_sets jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_role text := public.hiring_role(p_candidate);
  v_hr boolean := v_role = 'admin';
  v_manage boolean := v_role in ('admin', 'owner');
  v_locked boolean;
begin
  if v_role is null then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_locked := v_role = 'interviews' and not exists (select 1 from public.hiring_scores y where y.candidate_id = c.id and y.team_member_id = me.id);
  /* The sets that may be sent: each with a version in force. */
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'version', f.version,
           'count', jsonb_array_length(f.body::jsonb -> 'questions'), 'limit', (f.body::jsonb ->> 'limit')::int)
           order by v.standard desc, lower(v.name)), '[]'::jsonb)
    into v_sets
    from public.voice_sets v
    cross join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f
   where v.removed_at is null and f.id is not null;
  return jsonb_build_object('ok', true, 'locked', v_locked,
    'can_send', v_manage and public.voice_candidate_live(c) and jsonb_array_length(v_sets) > 0
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')
        and public.voice_screen_state(s) <> 'expired'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening open ends when the candidate is closed, hired or
           removed, derived on every read (later rounds, 29 Nov). */
        'state', case when s.state in ('sent', 'calling') and not public.voice_candidate_live(c) then 'ended' else public.voice_screen_state(s) end,
        'why', s.written_why,
        'sent_at', s.sent_at, 'sent_by', s.sent_by, 'sent_by_id', s.sent_by_id,
        'mail', s.mail, 'mail_at', s.mail_at, 'due_at', s.due_at, 'expired_at', s.expired_at,
        'set', jsonb_build_object('id', s.set_id, 'name', coalesce(v.name, t.subject), 'position', coalesce(v.name, t.subject),
          'version', t.version, 'from', t.effective_from,
          'weights', (t.body::jsonb) -> 'english', 'count', jsonb_array_length((t.body::jsonb) -> 'questions')))
        /* The results: never to an Interviewer before their own scorecard. */
        || case when not v_locked then jsonb_build_object(
          'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
          'written_started_at', s.written_started_at, 'written_limit_s', s.written_limit_s, 'at_limit', s.written_at_limit,
          'summary', s.summary, 'score', s.score, 'english', s.english,
          'initiative', s.initiative, 'initiative_comment', s.initiative_comment,
          'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
          'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
              'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
              from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb)) else '{}'::jsonb end
        /* The health declaration and the name check: HR's alone. */
        || case when v_hr then jsonb_build_object('health', s.health_at is not null, 'health_at', s.health_at,
          'name_given', s.name_given, 'name_match', s.name_match) else '{}'::jsonb end
        order by s.sent_at desc)
      from public.hiring_screens s join public.templates t on t.id = s.template_id
      left join public.voice_sets v on v.id = s.set_id
     where s.candidate_id = c.id), '[]'::jsonb))
    || case when v_manage then jsonb_build_object('has_set', jsonb_array_length(v_sets) > 0, 'sets', v_sets,
         'suggested', public.voice_set_suggested(c.id),
         /* Send's Complete by: prefilled, never before today nor past the link. */
         'due_default', v_today + public.voice_setting('voice_complete_days', 7)::int,
         'due_max', v_today + coalesce(public.app_setting('hiring_link_days', v_today)::int, 30)) else '{}'::jsonb end;
end $$;
revoke all on function public.voice_screens_of(uuid) from public, anon;
grant execute on function public.voice_screens_of(uuid) to authenticated;

/* Cancel a screening not yet taken; its Undo sends it back while the
   candidate is still live (any stage in the running, later rounds) and
   nothing else is open; the earlier rounds' results stand. */
create or replace function public.voice_screen_cancel(p_id uuid, p_undo boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_id for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if coalesce(p_undo, false) then
    if s.state <> 'cancelled' or s.calls > 0 then return jsonb_build_object('error', 'not-cancelled'); end if;
    if not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-live'); end if;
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

/* ---- HR told: finished (a name to check said so), written answers, no
   result, or expired ------------------------------------------------------ */
create or replace function public.hiring_screens_notice()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.hiring_candidates; v_title text; v_kind text;
begin
  if new.state is not distinct from old.state then return null; end if;
  /* A name that does not match the record: "name to check", never the name
     given (the user, 29 Nov). */
  if new.state = 'done' then v_kind := 'done';
    v_title := case when new.name_match is false then 'Voice screening completed, name to check' else 'Voice screening completed' end;
  elsif new.state = 'expired' then v_kind := 'expired'; v_title := 'Voice screening expired';
  elsif new.state = 'written' and new.written_why = 'timeout' then v_kind := 'timeout'; v_title := 'Voice screening ended without a result';
  elsif new.state = 'written' then v_kind := 'written'; v_title := 'Voice screening moved to written answers';
  else return null;
  end if;
  begin
    select * into c from public.hiring_candidates x where x.id = new.candidate_id;
    /* The candidate's name and the state alone: never a score, an answer
       or why a screening moved to written answers (the health declaration). */
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select tm.id, 'hiring.voice', v_title || ' · ' || c.name, null,
           'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id
             /* Results on Scores; a state change on the Interview tab (the user, 29 Nov, 10:08pm). */
             || case when v_kind = 'done' then '&ctab=scores' else '&ctab=interview' end,
           'hiring.voice:' || new.id || ':' || v_kind || ':' || tm.id
      from public.team_members tm
     where tm.active and tm.removed_at is null and not coalesce(tm.system, false)
       /* The part, as `ops_granted` reads it for HR's own reads: never the
          section's level standing in for it. */
       and (tm.is_admin or tm.role = 'admin'
            or ((tm.access_until is null or public.team_access_ends(tm.access_until, tm.access_until_time) > now())
                and public.level_rank(tm.access ->> 'team.hiring') >= public.level_rank('work')))
    on conflict (dedupe_key) do nothing;
  exception when others then
    return null;
  end;
  return null;
end $$;
revoke all on function public.hiring_screens_notice() from public, anon, authenticated;
drop trigger if exists hiring_screens_notice on public.hiring_screens;
create trigger hiring_screens_notice after update on public.hiring_screens
  for each row execute function public.hiring_screens_notice();

/* A call with no result within the wait moves to written answers, and a
   screening past its Complete by or its written answers' time is filed
   expired (pg_cron `voice-expire`, every fifteen minutes). */
create or replace function public.voice_expire(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; v_wait int := public.voice_setting('voice_wait_minutes', 30)::int;
begin
  for r in select s.id from public.hiring_screens s
            where s.state = 'calling' and s.call_started_at < p_now - make_interval(mins => v_wait) loop
    perform public.voice_to_written(r.id, 'timeout');
    n := n + 1;
  end loop;
  for r in select s.id from public.hiring_screens s
            where s.state in ('sent', 'written') and public.voice_screen_state(s, p_now) = 'expired' loop
    perform public.voice_screen_expire(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.voice_expire(timestamptz) from public, anon, authenticated;

/* Transcripts, answers, the health declaration and the name given after
   the months kept; the summary and the scores stay (decision 6; the name
   check, 29 Nov). */
create or replace function public.voice_retention(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare v_keep int := greatest(public.voice_setting('voice_keep_months', 6)::int, 1); v_ids uuid[]; n int;
begin
  select coalesce(array_agg(s.id), '{}') into v_ids from public.hiring_screens s
   where s.transcript_gone_at is null and s.state not in ('sent', 'calling')
     and coalesce(s.result_at, s.written_at, s.updated_at) < p_now - make_interval(months => v_keep);
  delete from public.hiring_screen_answers a where a.screen_id = any(v_ids);
  update public.hiring_screens set transcript = null, health_at = null, name_given = null, transcript_gone_at = p_now, updated_at = now()
   where id = any(v_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.voice_retention(timestamptz) from public, anon, authenticated;

select public.functions_tidy();
