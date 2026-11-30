-- ===========================================================================
-- VOICE SCREENING RESULTS FOR EVERYONE ON THE CANDIDATE (2026-11-30)
-- ===========================================================================
-- WHY (the user, 30 Nov): "You should have access to the voice screening
-- results ... so they can base on that to further evaluate them through
-- the physical or online interview." An Interviewer read no result until
-- their own scorecard was saved, so they went into the interview without
-- it. The results stay on the Scores tab (the coordinator, 30 Nov, as
-- decided 29 Nov). Safe to run twice.
--
-- WHAT IT CHANGES
--   * `voice_screens_of`: each round's results (calls, seconds, the advisory
--     score, English, initiative, the summary, answers, transcript and the
--     written-answer facts) go to everyone on the candidate, HR, the Owner
--     and every Interviewer, scorecard saved or not; the `locked` key goes.
--     The health declaration, the name check and the recording stay HR's
--     alone. Colleagues' scorecards and sheets keep their lock
--     (`hiring_outcome_of`, `hiring_sheets_of`: unchanged).
--
-- Restates `voice_screens_of` (VOICE SCREENING RELEASE 3's band,
-- 2026-11-30-voice-recording.sql).
--
-- ORDER: the pages, then this file; no edge function changes. Before it is
-- applied, the new page draws the results wherever the function sends them
-- (an Interviewer without a scorecard still sees none, as today). An old
-- open tab after it: Scores draws the results for an Interviewer without a
-- scorecard (no `locked` key), as the new page does.
--
-- ROLLBACK: restore `voice_screens_of` from 2026-11-30-voice-recording.sql
-- (the `v_locked` declaration, its key and the results' case).

/* ---- The candidate's voice screening, by role (Hiring roles, 29 Nov):
   every round, newest first. Everyone on the candidate reads each round's
   state and dates (the Interview tab) and its results (the Scores tab),
   whether or not their own scorecard is saved (the user, 30 Nov); HR and the Owner
   arrange them (the sets, Send's dates); the health declaration, the name
   check and the recording are HR's alone. ---------- */
create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_sets jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_role text := public.hiring_role(p_candidate);
  v_hr boolean := v_role = 'admin';
  v_manage boolean := v_role in ('admin', 'owner');
begin
  if v_role is null then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* The sets that may be sent: each with a version in force. */
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'version', f.version,
           'count', jsonb_array_length(f.body::jsonb -> 'questions'), 'limit', (f.body::jsonb ->> 'limit')::int)
           order by v.standard desc, lower(v.name)), '[]'::jsonb)
    into v_sets
    from public.voice_sets v
    cross join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f
   where v.removed_at is null and f.id is not null;
  return jsonb_build_object('ok', true,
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
        /* The results: everyone on the candidate (the user, 30 Nov). */
        || jsonb_build_object(
          'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
          'written_started_at', s.written_started_at, 'written_limit_s', s.written_limit_s, 'at_limit', s.written_at_limit,
          'summary', s.summary, 'score', s.score, 'english', s.english,
          'initiative', s.initiative, 'initiative_comment', s.initiative_comment,
          'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
          'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
              'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
              from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb))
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

-- END OF VOICE SCREENING RESULTS FOR EVERYONE ON THE CANDIDATE -----------

select public.functions_tidy();
