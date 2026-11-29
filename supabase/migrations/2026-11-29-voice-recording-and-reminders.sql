-- ===========================================================================
-- VOICE SCREENING — release 3: recording, retry, reminders (2026-11-29)
-- ===========================================================================
-- WHY: the user's decisions of 29 Nov (MYT). Safe to run twice.
--
--   * Recording, by consent: consent version 4 (a draft here; published
--     when recording goes live, `voice_recording_live`) adds the recording
--     for quality and coaching review, never AI training. voice-start keeps
--     `recording_consent_at` when the page showed it (`voice-record`);
--     voice-hook asks `voice_call_after`, stores a result call's audio at
--     `private/voice/{screen id}.mp3` (`voice_audio_filed`) and deletes the
--     provider's copy of every call (`voice_purged`). HR alone plays it
--     (`voice_recording_key`, through sign-download, each play in the
--     history); `voice_screens_of` answers HR whether one is kept, never
--     its key. Kept `voice_keep_months` (6): `voice_retention` clears the
--     key, the bucket's rule on private/voice/ expires the file.
--   * Declining it: the screening cannot start without the consent; the
--     state `declined` (one open at a time, a declined one included) until
--     the candidate consents, Complete by, or Cancel; never written answers.
--     The bell to HR and the Owner; HR decides.
--   * Technical faults never switch to written answers (`voice_trouble`):
--     no microphone, a call dropped twice, the month's minutes used, voice
--     off, no result in time leave the screening open, the page asking the
--     candidate to try again; HR and the Owner are told when voice cannot
--     run or keeps failing. Written answers come from the health tick alone.
--   * Reminder and expiry emails (`voice_remind_days`, 2; templates
--     `screen_reminder`, `screen_expired`; `voice_mail_claim`,
--     `voice_mail_close`, woken by `voice_expire` through `hiring_mail_kick`).
--   * HR's summary: the agent's `hr_summary` data collection first, else the
--     provider's summary with the candidate's name taken out (`voice_name_strip`).
--   * {reference} is the candidate's request reference in every candidate
--     email (`hiring_mail_ref`); a document's own number is {document
--     reference}.
--
-- Restates `voice_screen_state`, `voice_screen_expire`, `careers_screen_of`,
-- `voice_start` (the choices `voice-record` and `decline`), `voice_start_failed`,
-- `voice_hook`, `voice_mail_prepare`, `voice_screen_send(uuid, uuid, date)`,
-- `voice_screens_of`, `voice_screen_cancel`, `hiring_screens_notice`,
-- `voice_expire`, `voice_retention`, `app_settings_set`,
-- `hiring_email_templates_save` and `template_fields`, each from its last
-- definition on main.
--
-- ORDER: the pages first (a new page reads `declined`, `trouble` and
-- `record` as absent until this file runs, and sends `record` and
-- `decline`, which the old voice-start drops or refuses as a bad request),
-- then this file, then voice-start, voice-hook (with nothing shared),
-- sign-download (with _shared/cors.ts and _shared/agency.ts) and
-- hiring-mail (with _shared/cors.ts, _shared/mail.ts and _shared/agency.ts).
-- Between this file and the new voice-start, a technical fault already
-- reads `retry` (the old function answers it as written answers with its
-- reason; the page then reloads and shows the retry line). Recording stays
-- off until consent version 4 is published, after the agent's Record voice
-- is on and Zero Retention Mode off (handover).
--
-- ROLLBACK, in reverse: unpublish consent version 4 (status 'draft',
-- effective_from null) first, which stops every new recording; redeploy the
-- previous voice-start, voice-hook, sign-download and hiring-mail; re-run,
-- from 2026-11-29-voice-due-and-written-limit.sql, every function this file
-- restates but `template_fields` and `hiring_email_templates_save` (from
-- 2026-11-29-email-redesign.sql and 2026-11-26-interview-missed.sql);
-- set `declined` screenings back to `sent` before restoring the
-- old state check; drop voice_recording_live, voice_trouble,
-- voice_call_after, voice_audio_filed, voice_purged, voice_recording_key,
-- voice_mail_due, voice_mail_claim, voice_mail_close, hiring_mail_ref and
-- voice_name_strip.
-- The columns, the setting, the two templates and the renamed
-- {document reference} may stay (hiring-mail's previous copy then reads
-- {document reference} as typed: rename it back to {reference} in the four
-- document emails with the rollback). Recordings already stored stay in
-- private/voice/ until the bucket's rule expires them.
-- ===========================================================================

/* The recording (with consent version 4), declining it, a technical fault
   the candidate retries, and the reminder and expiry emails. */
alter table public.hiring_screens add column if not exists recording_consent_at timestamptz;
alter table public.hiring_screens add column if not exists declined_at timestamptz;
alter table public.hiring_screens add column if not exists recording_key text;
alter table public.hiring_screens add column if not exists recording_at timestamptz;
alter table public.hiring_screens add column if not exists recording_gone_at timestamptz;
alter table public.hiring_screens add column if not exists trouble text;
alter table public.hiring_screens add column if not exists trouble_at timestamptz;
alter table public.hiring_screens add column if not exists troubles int not null default 0;
alter table public.hiring_screens add column if not exists remind_mail text;
alter table public.hiring_screens add column if not exists remind_mail_at timestamptz;
alter table public.hiring_screens add column if not exists expired_mail text;
alter table public.hiring_screens add column if not exists expired_mail_at timestamptz;
alter table public.hiring_screens drop constraint if exists hiring_screens_recording_key_check;
alter table public.hiring_screens add constraint hiring_screens_recording_key_check
  check (recording_key is null or recording_key ~ '^private/voice/[0-9a-f-]{36}\.mp3$');
alter table public.hiring_screens drop constraint if exists hiring_screens_trouble_check;
alter table public.hiring_screens add constraint hiring_screens_trouble_check
  check ((trouble is null or trouble in ('no-mic', 'dropped', 'cap', 'off', 'timeout')) and troubles >= 0);
alter table public.hiring_screens drop constraint if exists hiring_screens_voice_mails_check;
alter table public.hiring_screens add constraint hiring_screens_voice_mails_check
  check ((remind_mail is null or remind_mail in ('sending', 'sent', 'failed', 'unknown', 'skipped'))
     and (expired_mail is null or expired_mail in ('sending', 'sent', 'failed', 'unknown', 'skipped')));
alter table public.hiring_screens drop constraint if exists hiring_screens_state_check;
alter table public.hiring_screens add constraint hiring_screens_state_check
  check (state in ('sent', 'calling', 'done', 'written', 'cancelled', 'expired', 'declined'));
/* One screening open at a time, a declined one included. */
drop index if exists public.hiring_screens_open_idx;
create unique index if not exists hiring_screens_open_idx on public.hiring_screens (candidate_id) where state in ('sent', 'calling', 'declined');

/* Each call's result and its audio: stored (private/voice/), none, or
   failed; and when the provider's copy was deleted. */
alter table public.voice_calls add column if not exists result boolean;
alter table public.voice_calls add column if not exists audio text;
alter table public.voice_calls add column if not exists purged_at timestamptz;
alter table public.voice_calls drop constraint if exists voice_calls_audio_check;
alter table public.voice_calls add constraint voice_calls_audio_check check (audio is null or audio in ('stored', 'none', 'failed'));

/* A screening already expired is never emailed about it now. */
update public.hiring_screens set expired_mail = 'skipped', expired_mail_at = now() where state = 'expired' and expired_mail is null;

/* The reminder's days before Complete by (Settings, Hiring, Time limits). */
insert into public.app_settings (key, from_date, value)
select 'voice_remind_days', date '2023-08-14', 2
 where not exists (select 1 from public.app_settings s where s.key = 'voice_remind_days');

/* The call's consent, version 4, in the user's words (29 Nov): a draft,
   live only when recording goes live (its publishing turns the recording
   on: `voice_recording_live`). */
insert into public.templates (key, kind, language, version, body, status, effective_from, sample)
select 'consent.careers-voice', 'consent', 'en', 4,
       'I consent to my voice and responses in this conversation being recorded and processed by {agency}''s screening service provider, solely for this screening and for quality and coaching review, in accordance with the Terms of Service.',
       'draft', null, false
 where not exists (select 1 from public.templates t where t.key = 'consent.careers-voice' and t.language = 'en' and t.version = 4);

/* The two automatic screening emails, English alone. */
alter table public.hiring_email_templates drop constraint if exists hiring_email_templates_kind_check;
alter table public.hiring_email_templates add constraint hiring_email_templates_kind_check
  check (kind in ('invite', 'confirm', 'rescheduled', 'held', 'moved', 'cancelled', 'pool', 'not', 'missed',
                  'doc', 'doc_again', 'confirmed', 'expired', 'screen', 'screen_reminder', 'screen_expired'));
insert into public.hiring_email_templates (kind, subject, body) values
  ('screen_reminder', 'Reminder: voice screening for {position}',
   E'Dear {candidate name},\n\nThis is a reminder to complete your voice screening for the position of {position} by {reply by} (Malaysia time).\n\n'
   || E'Please use a device with a microphone, in a quiet place.\n\nIf you have any questions, please email {contact}.\n\n{button}\n\n{sign-off}'),
  ('screen_expired', 'Voice screening expired: {position}',
   E'Dear {candidate name},\n\nYour voice screening for the position of {position} has expired, as it was not completed by {reply by} (Malaysia time).\n\n'
   || E'If you would like to continue with your application, please email {contact}.\n\n{sign-off}')
on conflict (kind) do nothing;

/* {reference} is the candidate's request reference in every candidate
   email (the user, 29 Nov); an offer's or contract's own number is
   {document reference}, renamed where its emails held {reference}. */
update public.hiring_email_templates
   set subject = replace(subject, '{reference}', '{document reference}'), body = replace(body, '{reference}', '{document reference}')
 where kind in ('doc', 'doc_again', 'confirmed', 'expired')
   and position('{document reference}' in subject || body) = 0;
update public.hiring_email_templates
   set body = E'Reference: {reference}\n\n' || body
 where position('{reference}' in body) = 0;

/* Recording is live once consent version 4 is in force: the page shows it,
   voice-start records it, voice-hook keeps the audio. */
create or replace function public.voice_recording_live()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((public.template_in_force('consent.careers-voice', 'en', (now() at time zone public.agency_tz())::date)).version >= 4, false)
$$;
revoke all on function public.voice_recording_live() from public, anon, authenticated;

/* A technical fault (release 3: no microphone, a call dropped twice, the
   month's minutes used, voice off, no result in time): the screening stays
   open for the candidate to try voice again until its Complete by, never
   written answers by itself; a call in progress gives its token over, so a
   late result still files (voice_hook). HR and the Owner are told when it
   cannot run or keeps failing (hiring_screens_notice). */
create or replace function public.voice_trouble(p_screen uuid, p_why text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  if p_why is null or p_why not in ('no-mic', 'dropped', 'cap', 'off', 'timeout') then return; end if;
  update public.hiring_screens
     set prev_token_hash = case when state = 'calling' then coalesce(token_hash, prev_token_hash) else prev_token_hash end,
         token_hash = case when state = 'calling' then null else token_hash end,
         state = 'sent', trouble = p_why, trouble_at = now(), troubles = troubles + 1, updated_at = now()
   where id = p_screen and state in ('sent', 'calling')
  returning * into s;
  if s.id is not null then
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.trouble', 'Voice screening not completed: ' || case p_why
      when 'no-mic' then 'the microphone could not be used' when 'dropped' then 'the call ended early twice'
      when 'cap' then 'this month''s voice minutes have been used' when 'off' then 'voice screening is not available'
      else 'no result was received in time' end);
  end if;
end $$;
revoke all on function public.voice_trouble(uuid, text) from public, anon, authenticated;

/* voice-hook, after `voice_hook` filed the call (and on a repeat delivery):
   whether its audio is to be kept (consent version 4 given for the
   screening, the call a result, not yet stored, not past retention) and
   whether the provider's copy is still to be deleted. The key is the
   database's, never the function's. */
create or replace function public.voice_call_after(p_conv text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.voice_calls; s public.hiring_screens;
begin
  select * into v from public.voice_calls x where x.conversation_id = p_conv;
  if v.conversation_id is null then return jsonb_build_object('record', false, 'purge', true); end if;
  select * into s from public.hiring_screens x where x.id = v.screen_id;
  return jsonb_build_object('purge', v.purged_at is null,
    'record', s.id is not null and coalesce(v.result, false) and v.audio is null and s.recording_consent_at is not null
      and s.transcript_gone_at is null,
    'key', case when s.id is not null then 'private/voice/' || s.id || '.mp3' end);
end $$;
revoke all on function public.voice_call_after(text) from public, anon, authenticated;
grant execute on function public.voice_call_after(text) to service_role;

/* The call's audio filed: stored under the screening's own key, none (the
   provider had none), or failed. */
create or replace function public.voice_audio_filed(p_conv text, p_state text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v public.voice_calls;
begin
  if p_state is null or p_state not in ('stored', 'none', 'failed') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.voice_calls set audio = p_state where conversation_id = p_conv returning * into v;
  if v.conversation_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_state = 'stored' and v.screen_id is not null then
    update public.hiring_screens set recording_key = 'private/voice/' || id || '.mp3', recording_at = now(), updated_at = now()
     where id = v.screen_id and transcript_gone_at is null;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_audio_filed(text, text) from public, anon, authenticated;
grant execute on function public.voice_audio_filed(text, text) to service_role;

/* The provider's copy of the conversation deleted (release 3). */
create or replace function public.voice_purged(p_conv text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.voice_calls set purged_at = coalesce(purged_at, now()) where conversation_id = p_conv;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_purged(text) from public, anon, authenticated;
grant execute on function public.voice_purged(text) to service_role;

/* sign-download's Play: the recording's key, to HR alone (never the Owner
   or an Interviewer), each play filed in the candidate's history. */
create or replace function public.voice_recording_key(p_screen uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  select * into s from public.hiring_screens x where x.id = p_screen;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if s.recording_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  perform public.hiring_log(s.candidate_id, 'voice.played', 'Voice screening recording played');
  return jsonb_build_object('key', s.recording_key, 'screen', s.id);
end $$;
revoke all on function public.voice_recording_key(uuid) from public, anon;
grant execute on function public.voice_recording_key(uuid) to authenticated;

/* Which automatic email a screening is due, if any: the reminder
   `voice_remind_days` (2) before its Complete by, while not done (sent,
   declined, or written answers not begun), once, never on its first day;
   the expiry email once it expired. */
create or replace function public.voice_mail_due(s public.hiring_screens, p_now timestamptz default now())
returns text language sql stable set search_path = public as $$
  select case
    when s.expired_mail is null and s.state = 'expired' then 'screen_expired'
    when s.remind_mail is null and s.due_at > p_now and s.sent_at < p_now - interval '1 day'
      and public.voice_setting('voice_remind_days', 2) > 0
      and s.due_at - make_interval(days => public.voice_setting('voice_remind_days', 2)::int) <= p_now
      and (s.state in ('sent', 'declined')
        or (s.state = 'written' and s.written_started_at is null
            and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written')))
      then 'screen_reminder'
  end
$$;
revoke all on function public.voice_mail_due(public.hiring_screens, timestamptz) from public, anon, authenticated;

/* hiring-mail's drain: the screening emails due, claimed once each (the
   candidate's link, address and request reference the database's); one
   left sending ten minutes is filed not confirmed. A candidate no longer
   in the running is skipped. */
create or replace function public.voice_mail_claim()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r public.hiring_screens; c public.hiring_candidates; k text; v jsonb := '[]'::jsonb;
begin
  update public.hiring_screens set remind_mail = 'unknown' where remind_mail = 'sending' and remind_mail_at < now() - interval '10 minutes';
  update public.hiring_screens set expired_mail = 'unknown' where expired_mail = 'sending' and expired_mail_at < now() - interval '10 minutes';
  for r in select s.* from public.hiring_screens s
            where (s.remind_mail is null or s.expired_mail is null) and s.state in ('sent', 'declined', 'written', 'expired')
            order by s.due_at limit 50 for update skip locked loop
    k := public.voice_mail_due(r);
    continue when k is null;
    select * into c from public.hiring_candidates x where x.id = r.candidate_id;
    if not coalesce(public.voice_candidate_live(c), false) or c.link_key is null or coalesce(c.email, '') = '' then
      if k = 'screen_reminder' then update public.hiring_screens set remind_mail = 'skipped', remind_mail_at = now() where id = r.id;
      else update public.hiring_screens set expired_mail = 'skipped', expired_mail_at = now() where id = r.id; end if;
      continue;
    end if;
    if k = 'screen_reminder' then update public.hiring_screens set remind_mail = 'sending', remind_mail_at = now() where id = r.id;
    else update public.hiring_screens set expired_mail = 'sending', expired_mail_at = now() where id = r.id; end if;
    v := v || jsonb_build_object('id', r.id, 'kind', k, 'to', c.email, 'name', c.name, 'position', c.position,
      'key', c.link_key, 'request_ref', c.request_ref,
      'reply_by', public.register_day((r.due_at at time zone public.agency_tz())::date) || ', ' || to_char(r.due_at at time zone public.agency_tz(), 'FMHH12:MIam'),
      'contact', public.mail_sender('careers')->>'reply_to', 'system', true);
  end loop;
  return v;
end $$;
revoke all on function public.voice_mail_claim() from public, anon, authenticated;
grant execute on function public.voice_mail_claim() to service_role;

/* A claimed screening email's outcome, filed in the candidate's history. */
create or replace function public.voice_mail_close(p_id uuid, p_kind text, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') or coalesce(p_kind, '') not in ('screen_reminder', 'screen_expired') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if p_kind = 'screen_reminder' then
    update public.hiring_screens set remind_mail = p_status, remind_mail_at = now() where id = p_id and remind_mail = 'sending' returning * into s;
  else
    update public.hiring_screens set expired_mail = p_status, expired_mail_at = now() where id = p_id and expired_mail = 'sending' returning * into s;
  end if;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (s.candidate_id, 'System', 'candidate.email',
    case p_kind when 'screen_reminder' then 'Voice screening reminder' else 'Voice screening expiry notice' end ||
    case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate' || case when coalesce(p_error, '') like 'off:%' then ': ' || btrim(substr(p_error, 5)) else '.' end end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_mail_close(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.voice_mail_close(uuid, text, text, text) to service_role;

/* The candidate's request reference for an email hiring-mail sends, by
   the id it was asked about (a candidate, an interview, a document or a
   screening): {reference} in every candidate email. */
create or replace function public.hiring_mail_ref(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select c.request_ref from public.hiring_candidates c
   where c.id = coalesce((select s.candidate_id from public.hiring_screens s where s.id = p_id),
                         (select i.candidate_id from public.hiring_interviews i where i.id = p_id),
                         (select d.candidate_id from public.hiring_docs d where d.id = p_id), p_id)
$$;
revoke all on function public.hiring_mail_ref(uuid) from public, anon, authenticated;
grant execute on function public.hiring_mail_ref(uuid) to service_role;

/* The provider's summary, as a fallback for HR's own (release 3): the
   candidate's full name, then each word of it, taken out, case aside. */
create or replace function public.voice_name_strip(p_text text, p_name text)
returns text language plpgsql immutable set search_path = public as $$
declare v text := p_text; w text;
begin
  if coalesce(btrim(p_text), '') = '' then return null; end if;
  if coalesce(btrim(p_name), '') = '' then return p_text; end if;
  v := regexp_replace(v, '\m' || regexp_replace(regexp_replace(btrim(p_name), '([.*+?^${}()|\[\]\\])', '\\\1', 'g'), '\s+', '\\s+', 'g') || '\M', 'The candidate', 'gi');
  foreach w in array regexp_split_to_array(btrim(p_name), '\s+') loop
    if char_length(w) >= 2 then
      v := regexp_replace(v, '\m' || regexp_replace(w, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M', 'the candidate', 'gi');
    end if;
  end loop;
  return v;
end $$;
revoke all on function public.voice_name_strip(text, text) from public, anon, authenticated;

/* ---- Restated ---------------------------------------------------------- */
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
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days'];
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
       or (v_k = 'voice_remind_days' and (v_v < 0 or v_v > 29 or v_v <> trunc(v_v)))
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
        when 'voice_remind_days' then 'Voice screening reminder'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'voice_remind_days') then ' days'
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

create or replace function public.voice_screen_state(s public.hiring_screens, p_now timestamptz default now())
returns text language sql stable set search_path = public as $$
  select case
    when s.state in ('sent', 'declined') and s.due_at < p_now then 'expired'
    when s.state = 'written' and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written')
      and ((s.written_started_at is null and s.due_at < p_now)
        or s.written_started_at + make_interval(secs => s.written_limit_s + 120) < p_now) then 'expired'
    else s.state end
$$;
revoke all on function public.voice_screen_state(public.hiring_screens, timestamptz) from public, anon, authenticated;

create or replace function public.voice_screen_expire(p_screen uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen for update;
  if s.id is null or s.state not in ('sent', 'written', 'declined') or public.voice_screen_state(s) <> 'expired' then return; end if;
  update public.hiring_screens set state = 'expired', expired_at = now(), token_hash = null, updated_at = now() where id = s.id;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  perform public.hiring_log(c.id, 'voice.expired', 'Voice screening expired' ||
    case when s.state in ('sent', 'declined') then ': not completed by ' || public.register_day((s.due_at at time zone public.agency_tz())::date)
    else ': written answers not submitted within the time limit' end);
end $$;
revoke all on function public.voice_screen_expire(uuid) from public, anon, authenticated;

create or replace function public.careers_screen_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; v_state text;
begin
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if not coalesce(public.voice_candidate_live(c), false) then return null; end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by (x.state in ('sent', 'calling', 'written', 'declined') and public.voice_screen_state(x) <> 'expired'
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
    /* Declined the recording: the candidate may come back and consent
       until its Complete by (release 3). */
    when s.state = 'declined' then 'declined'
    /* A call open within its limit and two minutes is one the page left
       (a refresh, a closed tab): the call left is offered, as voice_start
       allows it; past that its result or the wait decides. */
    when s.state = 'calling' and s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then 'done'
    else 'open' end;
  return jsonb_strip_nulls(jsonb_build_object('state', v_state, 'of', n, 'minutes', (v_set ->> 'limit')::int,
    'again', case when v_state = 'open' and (s.drops > 0 or s.state = 'calling') then true end,
    'why', case when v_state = 'written' then s.written_why end,
    /* A technical fault, the candidate asked to try voice again (release
       3): never written answers by itself. */
    'trouble', case when v_state = 'open' then s.trouble end,
    /* The call is recorded once consent version 4 is live. */
    'record', case when v_state in ('open', 'declined') and public.voice_recording_live() then true end,
    'due_at', case when v_state in ('open', 'written', 'expired', 'declined') then s.due_at end,
    'written_minutes', case when v_state = 'written' then coalesce(s.written_limit_s / 60,
      public.voice_setting('voice_written_minutes', 18)::int) end,
    'ends_at', case when v_state = 'written' then s.written_started_at + make_interval(secs => s.written_limit_s) end,
    'questions', case when v_state = 'written' and s.written_started_at is not null then (select jsonb_agg(q ->> 'q' order by o)
      from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)) end));
end $$;
revoke all on function public.careers_screen_of(uuid) from public, anon, authenticated;

create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
  v_limit int; v_cap int; v_agent text; v_rec boolean := public.voice_recording_live();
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
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state in ('sent', 'calling', 'declined') for update;
  if s.id is null or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  select * into t from public.templates x where x.id = s.template_id;
  v_set := t.body::jsonb;
  /* Declined the recording (release 3): the screening cannot start
     without it, and it is never a way to written answers; the candidate
     may come back and consent until its Complete by. HR decides. */
  if p_choice = 'decline' then
    if s.state = 'calling' or not public.voice_recording_live() then return jsonb_build_object('error', 'bad-choice'); end if;
    if s.state = 'sent' then
      update public.hiring_screens set state = 'declined', declined_at = now(), updated_at = now() where id = s.id;
      insert into public.hiring_events (candidate_id, actor, action, detail)
      values (c.id, 'System', 'voice.declined', 'Voice screening recording consent declined');
    end if;
    return jsonb_build_object('ok', true, 'mode', 'declined', 'screen', s.id);
  end if;
  if p_choice = 'written' then
    if s.state = 'declined' then return jsonb_build_object('error', 'need-consent'); end if;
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
  /* A technical fault asks the candidate to try voice again (release 3):
     never written answers by itself. */
  if p_choice = 'no-mic' then
    perform public.voice_trouble(s.id, 'no-mic');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'no-mic');
  end if;
  if p_choice is null or p_choice not in ('voice', 'voice-record') then return jsonb_build_object('error', 'bad-choice'); end if;
  /* Recording live (consent version 4): the call starts only from a page
     that showed it (`voice-record`); a page that showed the earlier
     consent reads the page again (`consent-changed`). */
  if v_rec and p_choice <> 'voice-record' then return jsonb_build_object('error', 'consent-changed'); end if;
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
    perform public.voice_trouble(s.id, 'off');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'off');
  end if;
  v_limit := (v_set ->> 'limit')::int * 60;
  v_cap := (public.voice_setting('voice_month_minutes', 70) * 60)::int;
  if public.voice_month_seconds() + v_limit > v_cap then
    perform public.voice_trouble(s.id, 'cap');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'cap');
  end if;
  /* The token before it is kept, so a reconnected call's result is still
     filed (voice_hook). */
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit, trouble = null,
         recording_consent_at = case when v_rec then now() else recording_consent_at end,
         prev_token_hash = coalesce(token_hash, prev_token_hash),
         token_hash = encode(digest(p_token, 'sha256'), 'hex'), updated_at = now()
   where id = s.id;
  /* The set's words reach the agent through voice-tool's get_screening,
     never the browser: the agent takes no client override. */
  return jsonb_build_object('ok', true, 'mode', 'voice', 'screen', s.id, 'agent', v_agent, 'limit_s', v_limit);
end $$;
revoke all on function public.voice_start(text, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.voice_start(text, text, boolean, boolean, text) to service_role;

create or replace function public.voice_start_failed(p_screen uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.hiring_screens set calls = greatest(calls - 1, 0) where id = p_screen and state = 'calling';
  perform public.voice_trouble(p_screen, 'off');
  return jsonb_build_object('ok', true, 'mode', 'retry', 'why', 'off');
end $$;
revoke all on function public.voice_start_failed(uuid) from public, anon, authenticated;
grant execute on function public.voice_start_failed(uuid) to service_role;

create or replace function public.voice_hook(p_token text, p_conv text, p_kind text, p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.hiring_screens; v_secs int; v_n int; v_have int; v_turns jsonb; v_dc jsonb; v_eng jsonb := '{}'::jsonb;
  k text; v_val numeric; v_drop boolean; v_rows int; v_prev boolean := false;
  v_name text; v_match boolean; v_ini smallint; v_ini_c text; v_live boolean; v_sum text;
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
  /* The summary HR reads (release 3): the agent's `hr_summary` (Strengths,
     Concerns, Initiative, English; no name, no provider wording), else
     the provider's summary with the candidate's name taken out. */
  v_sum := nullif(left(btrim(coalesce(v_dc -> 'hr_summary' ->> 'value', '')), 4000), '');
  if v_sum is null then
    v_sum := nullif(left(btrim(coalesce(public.voice_name_strip(p_data -> 'analysis' ->> 'transcript_summary',
      (select c.name from public.hiring_candidates c where c.id = s.candidate_id)), '')), 4000), '');
  end if;
  select jsonb_array_length(t.body::jsonb -> 'questions') into v_n from public.templates t where t.id = s.template_id;
  select count(*) into v_have from public.hiring_screen_answers a where a.screen_id = s.id;
  /* A result arriving after the wait (release 3: the screening back at
     sent, `timeout`) is the call's result, never an earlier call's. */
  if v_prev and s.state = 'sent' and s.trouble = 'timeout' then v_prev := false; end if;
  v_live := s.state = 'calling' or (s.state = 'sent' and s.trouble = 'timeout');
  v_drop := not v_prev and v_live and (p_kind = 'failure' or (v_have < v_n and v_secs < coalesce(s.limit_s, 600) - 15));
  /* Whether the call filed a result (never a drop or an earlier call):
     its recording alone is kept (voice_call_after). */
  update public.voice_calls set result = not v_drop and not v_prev where conversation_id = p_conv;
  if v_prev then
    update public.hiring_screens
       set seconds = seconds + v_secs,
           transcript = case when jsonb_array_length(v_turns) > 0 then coalesce(transcript, '[]'::jsonb) || v_turns else transcript end,
           summary = coalesce(v_sum, summary),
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
         summary = coalesce(v_sum, summary),
         english = case when v_eng <> '{}'::jsonb then v_eng else english end,
           name_given = coalesce(v_name, name_given), name_match = case when v_name is not null then v_match else name_match end,
           initiative = coalesce(v_ini, initiative), initiative_comment = coalesce(v_ini_c, initiative_comment),
         score = coalesce((select round(avg(a.rating), 1) from public.hiring_screen_answers a where a.screen_id = s.id and a.rating is not null), score),
         drops = drops + case when v_drop then 1 else 0 end,
         state = case when not v_live then state when v_drop then 'sent' else 'done' end,
         result_at = case when v_live and not v_drop then now() else result_at end,
         prev_token_hash = case when v_live and s.state = 'sent' then null else prev_token_hash end,
         token_hash = null, updated_at = now()
   where id = s.id;
  if v_live and v_drop then
    if s.drops + 1 >= 2 then perform public.voice_trouble(s.id, 'dropped'); end if;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.dropped', 'Voice screening call ended early');
  elsif v_live then
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (s.candidate_id, 'System', 'voice.done', 'Voice screening completed');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_hook(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.voice_hook(text, text, text, jsonb) to service_role;

create or replace function public.voice_mail_prepare(p_screen uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.state not in ('sent', 'declined') or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  return jsonb_build_object('id', s.id, 'kind', 'screen', 'to', c.email, 'name', c.name, 'position', c.position,
    'ref', c.request_ref, 'key', c.link_key,
    'reply_by', case when s.due_at is not null then public.register_day((s.due_at at time zone public.agency_tz())::date)
      || ', ' || to_char(s.due_at at time zone public.agency_tz(), 'FMHH12:MIam') end, 'contact', public.mail_sender('careers')->>'reply_to',
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.voice_mail_prepare(uuid) from public, anon;
grant execute on function public.voice_mail_prepare(uuid) to authenticated;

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
   where s.candidate_id = c.id and s.state in ('sent', 'written', 'declined') and public.voice_screen_state(s) = 'expired';
  if exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling', 'declined')) then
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
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling', 'declined')
        and public.voice_screen_state(s) <> 'expired'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening open ends when the candidate is closed, hired or
           removed, derived on every read (later rounds, 29 Nov). */
        'state', case when s.state in ('sent', 'calling', 'declined') and not public.voice_candidate_live(c) then 'ended' else public.voice_screen_state(s) end,
        /* Declined the recording, and a technical fault the candidate is
           asked to retry (release 3): a state, read by everyone on the
           candidate. */
        'declined_at', s.declined_at, 'trouble', s.trouble, 'trouble_at', s.trouble_at, 'troubles', s.troubles,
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
          'name_given', s.name_given, 'name_match', s.name_match,
          /* The recording (release 3): HR's alone, whether one is kept,
             never its key or a link (sign-download signs one at Play). */
          'recording', s.recording_key is not null, 'recording_at', s.recording_at,
          'recording_gone_at', s.recording_gone_at, 'recorded', s.recording_consent_at is not null) else '{}'::jsonb end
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
    if exists (select 1 from public.hiring_screens x where x.candidate_id = s.candidate_id and x.state in ('sent', 'calling', 'declined')) then
      return jsonb_build_object('error', 'open');
    end if;
    update public.hiring_screens set state = 'sent', updated_at = now() where id = s.id;
    perform public.hiring_log(s.candidate_id, 'voice.restored', 'Voice screening cancellation undone');
    return jsonb_build_object('ok', true);
  end if;
  if s.state not in ('sent', 'declined') then return jsonb_build_object('error', 'not-open'); end if;
  update public.hiring_screens set state = 'cancelled', token_hash = null, updated_at = now() where id = s.id;
  perform public.hiring_log(s.candidate_id, 'voice.cancelled', 'Voice screening cancelled');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_screen_cancel(uuid, boolean) from public, anon;
grant execute on function public.voice_screen_cancel(uuid, boolean) to authenticated;

create or replace function public.hiring_screens_notice()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.hiring_candidates; v_title text; v_kind text; v_few boolean := false;
begin
  if new.state is not distinct from old.state and new.troubles is not distinct from old.troubles then return null; end if;
  /* A name that does not match the record: "name to check", never the name
     given (the user, 29 Nov). */
  /* Declined the recording, and voice that cannot run or keeps failing
     (release 3): HR and the candidate's Owner, so HR acts (raises the
     month's minutes, asks the candidate); never automatic. */
  if new.state = 'declined' and old.state is distinct from 'declined' then v_kind := 'declined'; v_few := true;
    v_title := 'Voice screening recording consent declined';
  elsif new.troubles > old.troubles and new.trouble is not null and (new.trouble in ('cap', 'off', 'timeout') or new.troubles >= 2) then
    v_kind := 'trouble-' || new.trouble; v_few := true;
    v_title := case when new.trouble in ('cap', 'off') then 'Voice screening cannot run'
      when new.trouble = 'timeout' then 'Voice screening ended without a result' else 'Voice screening failed again' end;
  elsif new.state is not distinct from old.state then return null;
  elsif new.state = 'done' then v_kind := 'done';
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
       and case when v_few then public.hiring_hr_is(tm.id) or exists (select 1 from public.hiring_people p
             where p.candidate_id = c.id and p.team_member_id = tm.id and p.role = 'owner') else
           (tm.is_admin or tm.role = 'admin'
            or ((tm.access_until is null or public.team_access_ends(tm.access_until, tm.access_until_time) > now())
                and public.level_rank(tm.access ->> 'team.hiring') >= public.level_rank('work'))) end
    on conflict (dedupe_key) do nothing;
  exception when others then
    return null;
  end;
  return null;
end $$;
revoke all on function public.hiring_screens_notice() from public, anon, authenticated;

create or replace function public.voice_expire(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; v_wait int := public.voice_setting('voice_wait_minutes', 30)::int;
begin
  for r in select s.id from public.hiring_screens s
            where s.state = 'calling' and s.call_started_at < p_now - make_interval(mins => v_wait) loop
    perform public.voice_trouble(r.id, 'timeout');
    n := n + 1;
  end loop;
  for r in select s.id from public.hiring_screens s
            where s.state in ('sent', 'written', 'declined') and public.voice_screen_state(s, p_now) = 'expired' loop
    perform public.voice_screen_expire(r.id);
    n := n + 1;
  end loop;
  /* A reminder or an expiry email due wakes hiring-mail's drain (release 3). */
  if exists (select 1 from public.hiring_screens s where (s.remind_mail is null or s.expired_mail is null)
               and public.voice_mail_due(s, p_now) is not null) then
    perform public.hiring_mail_kick();
  end if;
  return n;
end $$;
revoke all on function public.voice_expire(timestamptz) from public, anon, authenticated;

create or replace function public.voice_retention(p_now timestamptz default now())
returns int language plpgsql volatile security definer set search_path = public as $$
declare v_keep int := greatest(public.voice_setting('voice_keep_months', 6)::int, 1); v_ids uuid[]; n int;
begin
  select coalesce(array_agg(s.id), '{}') into v_ids from public.hiring_screens s
   where s.transcript_gone_at is null and s.state not in ('sent', 'calling')
     and coalesce(s.result_at, s.written_at, s.updated_at) < p_now - make_interval(months => v_keep);
  delete from public.hiring_screen_answers a where a.screen_id = any(v_ids);
  /* The recording's key goes too; the file itself is expired by the
     bucket's own rule on private/voice/ (docs/S3-STORAGE.md §8). */
  update public.hiring_screens set transcript = null, health_at = null, name_given = null, transcript_gone_at = p_now,
         recording_gone_at = case when recording_key is not null then p_now else recording_gone_at end, recording_key = null, updated_at = now()
   where id = any(v_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.voice_retention(timestamptz) from public, anon, authenticated;

create or replace function public.hiring_email_templates_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  x       jsonb;
  t       public.hiring_email_templates;
  v_bad   jsonb;
  v_moved text[] := '{}';
  v_word  text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- Every row is checked before any is written: a refusal saves none
  -- (review 2026-11-24: rows before it stood saved and unrecorded).
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind' for update;
    if t.kind is null then return jsonb_build_object('error', 'bad-request'); end if;
    if length(btrim(coalesce(x->>'subject', ''))) < 3 or length(x->>'subject') > 200 then
      return jsonb_build_object('error', 'bad-subject', 'kind', t.kind);
    end if;
    if length(btrim(coalesce(x->>'body', ''))) < 10 or length(x->>'body') > 5000 then
      return jsonb_build_object('error', 'bad-body', 'kind', t.kind);
    end if;
    v_bad := public.template_check(coalesce(x->>'subject', '') || ' ' || coalesce(x->>'body', ''), 'candidate');
    if v_bad is not null then return v_bad || jsonb_build_object('kind', t.kind); end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind';
    if (t.on_send, t.subject, t.body) is distinct from
       (coalesce((x->>'on')::boolean, true), btrim(x->>'subject'), btrim(x->>'body')) then
      v_word := case t.kind when 'invite' then 'Interview invitation' when 'confirm' then 'Interview confirmed'
        when 'rescheduled' then 'Interview time changed'
        when 'cancelled' then 'Interview cancelled' when 'held' then 'Thank you for your interview'
        when 'moved' then 'Decision date changed' when 'pool' then 'Talent pool' when 'not' then 'Application unsuccessful'
        when 'missed' then 'Interview missed'
        when 'doc' then 'Employment document' when 'doc_again' then 'Employment document sent again'
        when 'confirmed' then 'Document confirmed' when 'screen' then 'Voice screening invitation'
        when 'screen_reminder' then 'Voice screening reminder' when 'screen_expired' then 'Voice screening expired'
        else 'Document expired' end;
      v_moved := v_moved || (v_word ||
        case when t.on_send is distinct from coalesce((x->>'on')::boolean, true)
             then ': ' || case when t.on_send then 'Sent → Not sent' else 'Not sent → Sent' end
             else ': wording changed' end);
      update public.hiring_email_templates y set on_send = coalesce((x->>'on')::boolean, true), subject = btrim(x->>'subject'),
        body = btrim(x->>'body'), updated_at = now(), updated_by = me.id where y.kind = t.kind;
    end if;
  end loop;
  if cardinality(v_moved) > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Candidate emails', array_to_string(v_moved, ' · '));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_email_templates_save(jsonb) from public, anon;
grant execute on function public.hiring_email_templates_save(jsonb) to authenticated;

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name', 'agency', 'agency legal name']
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
      'document reference', 'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button']
    when 'feedback' then array['contact name', 'client name', 'link']
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link']
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid']
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

select public.functions_tidy();
