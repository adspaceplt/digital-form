-- ===========================================================================
-- VOICE SCREENING — release 2: the candidate's side (2026-11-29)
-- ===========================================================================
-- WHY: the user's decisions of 29 Nov (docs/VOICE-SETUP.md,
-- docs/rules/hiring.md). Safe to run twice.
--
-- Release 1 opened a screening for HR to send. This band lets the candidate
-- take it on /careers/ and tells them it was sent:
--   * `careers_read` answers `screen`: where the candidate's screening
--     stands at New (`careers_screen_of`), its length, its number of
--     questions and, once moved to written answers, the questions' words
--     alone; never a score, the English assessment, the summary, the
--     transcript, a question's follow-up or its guidance;
--   * `voice_answer` (voice-start's, the service role's): the written
--     answers, once, every question answered, each held to 2,000 letters;
--   * `voice_start` restated: a call still `calling` within its limit is a
--     call that dropped (the page reconnects once): counted as a drop and a
--     new call opened, or written answers after the second;
--   * the consent lines `consent.careers-voice` (the call's consent),
--     `consent.careers-health` (the declaration) and
--     `consent.careers-health-note` (the two lines under it), seeded once;
--   * the screening email: the candidate template `screen` (Settings,
--     Messages: Email templates, Candidates), `voice_mail_prepare` and
--     `voice_mail_done` (the part alone), filed on the screening (`mail`)
--     and in the Email log as `hiring_screen`; `voice_screens_of` restated
--     to read the email's state.
--
-- Restates `careers_read`, `voice_start` and `voice_screens_of`.
--
-- Rollback: restore `careers_read` from its last definition before this
-- band, `voice_start` and `voice_screens_of` from
-- `2026-11-29-voice-screening.sql`; drop `careers_screen_of`,
-- `voice_answer`, `voice_mail_prepare` and `voice_mail_done`; delete the
-- `screen` row of `hiring_email_templates` and the three consent rows
-- (their guard off around it); the two columns and the checks
-- may stay.
-- ===========================================================================

alter table public.hiring_screens add column if not exists mail text;
alter table public.hiring_screens add column if not exists mail_at timestamptz;
alter table public.hiring_screens drop constraint if exists hiring_screens_mail_check;
alter table public.hiring_screens add constraint hiring_screens_mail_check
  check (mail is null or mail in ('sent', 'failed', 'unknown'));

alter table public.hiring_email_templates drop constraint if exists hiring_email_templates_kind_check;
alter table public.hiring_email_templates add constraint hiring_email_templates_kind_check
  check (kind in ('invite', 'confirm', 'rescheduled', 'held', 'moved', 'cancelled', 'pool', 'not', 'missed',
                  'doc', 'doc_again', 'confirmed', 'expired', 'screen'));
insert into public.hiring_email_templates (kind, subject, body) values
  ('screen', 'Voice screening: {position}',
   E'Dear {candidate name},\n\n'
   || E'Thank you for applying for the position of {position}. '
   || E'The next step is a short voice screening in English, on your application page.\n\n'
   || E'You will answer a few questions by speaking. Please use a device with a microphone, in a quiet place. '
   || E'Your voice and the conversation are processed by our screening provider for this screening only.\n\n'
   || E'If you have any questions, please email {contact}.\n\n{button}\n\n{sign-off}')
on conflict (kind) do nothing;

do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen'));
  end if;
end $$;

/* The screening's two lines a candidate agrees to (the template store's
   kind `consent`): the call's consent, the health declaration's words
   as the user gave them (29 Nov), and the two lines under it the user
   approved the same day (one sentence a line, ADspaceWords.note). */
insert into public.templates (key, kind, language, version, body, status, effective_from, sample)
select x.key, 'consent', x.lang, 1, x.body, 'live', date '2026-11-29', false
  from (values
    ('consent.careers-voice', 'en', 'I agree that my voice and this conversation are processed by ElevenLabs, {agency}''s screening provider, for this screening only. My name, email, CV and expected salary are not shared with it.'),
    ('consent.careers-health', 'en', 'I''m choosing written answers for a health reason.'),
    ('consent.careers-health-note', 'en', 'Should the application proceed, the Human Resources team may contact the candidate regarding any support required for the role.'
      || ' All information provided is kept confidential, and the choice of written answers does not affect the assessment of the application.')
  ) as x (key, lang, body)
 where not exists (select 1 from public.templates t where t.key = x.key and t.language = x.lang);

/* Where a candidate's screening stands, as their page reads it: at New
   alone, the latest one not cancelled. `open` (sent, or a call that ended
   early: `again`), `written` (its questions' words alone, `why` a technical
   reason, never the declaration), `done` (a call made, or the written
   answers sent). Never a score, the English assessment, the summary, the
   transcript, a follow-up or guidance (tests/voicesql.js). */
create or replace function public.careers_screen_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; v_state text;
begin
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null or c.removed_at is not null or c.stage <> 'new' then return null; end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by x.sent_at desc limit 1;
  if s.id is null then return null; end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  v_state := case
    when s.state = 'written' and exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then 'done'
    when s.state = 'written' then 'written'
    when s.state in ('done', 'calling') then 'done'
    else 'open' end;
  return jsonb_strip_nulls(jsonb_build_object('state', v_state, 'of', n, 'minutes', (v_set ->> 'limit')::int,
    'again', case when v_state = 'open' and s.drops > 0 then true end,
    'why', case when v_state = 'written' then s.written_why end,
    'questions', case when v_state = 'written' then (select jsonb_agg(q ->> 'q' order by o)
      from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)) end));
end $$;
revoke all on function public.careers_screen_of(uuid) from public, anon, authenticated;

create or replace function public.careers_read(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_contact text := public.mail_sender('careers')->>'reply_to';
  c public.hiring_candidates;
  i public.hiring_interviews;
  m public.hiring_interviews;
  v_state text;
  v_missed jsonb;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() and not (c.stage = 'pool' and c.pool_consent = 'yes') then
    return jsonb_build_object('error', 'expired', 'contact', v_contact);
  end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state <> 'replaced'
   order by invited_at desc limit 1;
  v_state := case when i.id is null then null else public.hiring_interview_state(i) end;
  /* Interview missed (2026-11-26): its time, while no later interview has
     been confirmed and the candidate is still in the running, or where it
     closed the application. */
  select * into m from public.hiring_interviews where candidate_id = c.id and state = 'missed'
   order by invited_at desc limit 1;
  v_missed := case when m.id is not null
      and not exists (select 1 from public.hiring_interviews j where j.candidate_id = c.id and j.invited_at > m.invited_at and j.state = 'confirmed')
      and ((c.stage in ('new', 'invited', 'interview') and c.outcome is null) or public.hiring_closed_missed(c.id) = m.id)
    then jsonb_strip_nulls(jsonb_build_object('at', m.slots[m.picked], 'closed', case when c.outcome = 'not' then true end)) end;
  return jsonb_strip_nulls(jsonb_build_object('missed', v_missed,
    /* The voice screening at New (VOICE SCREENING, release 2). */
    'screen', public.careers_screen_of(c.id))) || jsonb_build_object('ok', true, 'contact', v_contact, 'name', c.name, 'position', c.position, 'stage',
    case when c.stage = 'new' or (c.stage = 'pool' and c.outcome is null) then 'received' else c.stage end, 'received_at', c.created_at,
    'request_ref', c.request_ref,
    'pool_declined', case when c.outcome = 'pool' and c.pool_consent = 'no' then true end,
    'pool', case when c.stage = 'pool' and c.outcome = 'pool' then jsonb_strip_nulls(jsonb_build_object('consent', c.pool_consent,
      'until', c.pool_until, 'months', coalesce(public.app_setting('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int, 12))) end,
    'interview', case when i.id is null or c.stage in ('pool', 'closed') or i.state = 'missed' then null
      /* Cancelled: the state alone, never its time or link (2026-11-20). */
      when i.state = 'cancelled' then case when c.stage in ('new', 'invited', 'interview') and c.outcome is null
        then jsonb_build_object('state', 'cancelled') end
      /* A time chosen, not yet confirmed: the time, its length and online or
         at the office alone, never the note or a link (2026-11-22). */
      when v_state = 'picked' then jsonb_strip_nulls(jsonb_build_object('state', v_state, 'minutes', i.minutes, 'mode', i.mode,
        'at', i.slots[i.picked]))
      else jsonb_strip_nulls(jsonb_build_object(
      'state', v_state, 'slots', case when v_state = 'invited' then to_jsonb(i.slots) end, 'minutes', i.minutes,
      'mode', i.mode, 'note', i.note, 'at', case when i.picked is not null then i.slots[i.picked] end,
      'reply_by', case when v_state = 'invited' then i.reply_by end,
      'link', case when i.state = 'confirmed' and i.held_at is null then i.meeting_link end,
      /* Moved by the team (2026-11-22): the time it held before, while the
         interview is confirmed and not yet held. */
      'was', case when i.state = 'confirmed' and i.held_at is null then i.moved_from end,
      'held', case when i.held_at is not null then true end,
      'decide_by', case when i.held_at is not null and c.outcome is null then c.decide_by end,
      /* Past it with no decision: the careers mailbox to contact (2026-11-20). */
      'contact', case when i.held_at is not null and c.outcome is null and c.decide_by <= now() then v_contact end)) end,
    'docs', case when c.stage in ('offer', 'hired') then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', d.id, 'kind', d.kind,
        'serial', d.serial, 'state', case when d.state = 'sent' and d.reply_by <= now() then 'expired' else d.state end,
        'sent_at', d.sent_at, 'reply_by', d.reply_by, 'signed_at', d.signed_at)) order by d.sent_at)
      from public.hiring_docs d where d.candidate_id = c.id and d.state in ('sent', 'signed', 'confirmed', 'declined')), '[]'::jsonb) end);
end $$;
revoke all on function public.careers_read(text) from public;
grant execute on function public.careers_read(text) to anon, authenticated;

/* voice-start: the candidate's choice, by their page's key. Answers what
   the call needs and nothing about the candidate: never a name, email,
   CV or salary (tests/voicesql.js). A call still `calling` within its
   limit (and two minutes) is one that dropped, the page reconnecting
   once (release 2): counted as a drop, then a new call, or written
   answers after the second. */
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
    if s.state = 'calling' then return jsonb_build_object('error', 'calling'); end if;
    update public.hiring_screens set state = 'written', health_at = now(), written_at = now(), token_hash = null, updated_at = now()
     where id = s.id;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.written', 'Voice screening moved to written answers');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id);
  end if;
  if p_choice = 'no-mic' then
    if s.state = 'calling' then return jsonb_build_object('error', 'calling'); end if;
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

/* voice-start's `answer`: the written answers, by the page's key, once,
   every question answered, each held to 2,000 letters, checked whole
   before anything is written. An answer the agent noted in a call that
   dropped gives way to the written one. */
create or replace function public.voice_answer(p_key text, p_answers jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; k int; v text;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by x.sent_at desc limit 1 for update;
  if s.id is null or c.stage <> 'new' or s.state <> 'written' then return jsonb_build_object('error', 'not-open'); end if;
  if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
    return jsonb_build_object('error', 'answered');
  end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) <> n then
    return jsonb_build_object('error', 'bad-request');
  end if;
  for k in 0 .. n - 1 loop
    if jsonb_typeof(p_answers -> k) is distinct from 'string' then return jsonb_build_object('error', 'bad-request'); end if;
    v := btrim(p_answers ->> k);
    if v = '' then return jsonb_build_object('error', 'empty', 'position', k + 1); end if;
    if char_length(v) > 2000 then return jsonb_build_object('error', 'too-long', 'position', k + 1); end if;
  end loop;
  for k in 0 .. n - 1 loop
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, k + 1, v_set -> 'questions' -> k ->> 'q', btrim(p_answers ->> k), null, 'written')
    on conflict (screen_id, position) do update
      set question = excluded.question, answer = excluded.answer, rating = null, source = 'written', updated_at = now();
  end loop;
  update public.hiring_screens set updated_at = now() where id = s.id;
  perform public.hiring_log(c.id, 'voice.answered', 'Written answers received');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_answer(text, jsonb) from public, anon, authenticated;
grant execute on function public.voice_answer(text, jsonb) to service_role;

/* The screening email (hiring-mail `screen`): asked as the caller, the
   part alone, while the screening is open at New; the address, the name
   and the link are the database's. */
create or replace function public.voice_mail_prepare(p_screen uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.hiring_role(s.candidate_id) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.state <> 'sent' or c.stage <> 'new' then return jsonb_build_object('error', 'not-open'); end if;
  return jsonb_build_object('id', s.id, 'kind', 'screen', 'to', c.email, 'name', c.name, 'position', c.position,
    'ref', c.request_ref, 'key', c.link_key, 'contact', public.mail_sender('careers')->>'reply_to',
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.voice_mail_prepare(uuid) from public, anon;
grant execute on function public.voice_mail_prepare(uuid) to authenticated;

create or replace function public.voice_mail_done(p_screen uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  select * into s from public.hiring_screens x where x.id = p_screen for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.hiring_role(s.candidate_id) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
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

/* ---- The candidate's part (HR alone), with the email's state ------------ */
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
        'mail', s.mail, 'mail_at', s.mail_at,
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

select public.functions_tidy();
