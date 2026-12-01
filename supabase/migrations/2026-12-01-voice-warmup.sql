-- ===========================================================================
-- VOICE WARM-UP (2026-12-01)
-- ===========================================================================
-- WHY (the user, 1 Dec): candidates are nervous when the voice screening
-- connects. Before any question the interviewer takes them through one calm
-- warm-up: a greeting and a little small talk; who it is (the AI voice
-- screening assistant for the agency) and the role they applied for; that
-- there are no right or wrong answers, they may take their time, it is just
-- a conversation and there is plenty of time; then whether they are ready.
-- One warm-up for every set, never eight copies drifting apart.
--
-- WHAT IT CHANGES
--   * The warm-up is a versioned template of the store, kind `voice`, key
--     `voice.warmup`, English: its interviewer steps (`steps`), the
--     reassurance words (`words`) and its allowance in minutes (`minutes`,
--     0 to 10), with {agency} and {position}. Its words are the tests
--     repository's seed (seed/voice-warmup.json), never this file's.
--   * `voice_warmup_check`, `voice_warmup_norm`, `voice_warmup_read` and
--     `voice_warmup_save`: Settings › Templates › Guides and AI › Voice
--     screening edits it as Warm-up, every set, each save a new dated
--     version, as a set's is.
--   * `hiring_screens.warmup_id`: the warm-up version a screening used,
--     beside `template_id`, recorded at its first call.
--   * `voice_start`: the call's limit is the set's time limit plus the
--     warm-up's allowance (`limit_s`, so the month's cap, the page's clock
--     and the drop check read it as one).
--   * `voice_tool` `get_screening`: the warm-up first (its steps and words,
--     {position} filled with the title the candidate applied for, and its
--     minutes), then the set's opening, instructions and tone.
--
-- Restates `voice_start` (VOICE SCREENING RELEASE 3,
-- 2026-11-30-voice-recording.sql) and `voice_tool` (VOICE SCREENING,
-- 2026-11-29-voice-screening.sql).
--
-- ORDER: this file, then voice-tool, then the pages, then the seed
-- (seed/voice-warmup.sql) and the sets' new openings
-- (prompts/2026-12-01-voice-warmup.sql), both from the tests repository.
-- Until the seed runs there is no warm-up: a call's limit and get_screening
-- read as today. A call started before this file keeps its limit and no
-- warm-up; its result files as before.
--
-- ROLLBACK: restore `voice_start` from 2026-11-30-voice-recording.sql and
-- `voice_tool` from 2026-11-29-voice-screening.sql; drop the four
-- functions below and `voice_warmup_fill`, `voice_warmup_minutes`;
-- alter table public.hiring_screens drop column warmup_id. The warm-up's
-- template rows are live and kept by templates_guard (harmless unread).
-- ===========================================================================

-- VOICE WARM-UP ---------------------------------------------------------------

alter table public.hiring_screens add column if not exists warmup_id uuid references public.templates(id) on delete restrict;

/* A warm-up as typed: its steps, its reassurance words and its minutes.
   Answers the refusal, or null. */
create or replace function public.voice_warmup_check(p jsonb)
returns text language plpgsql immutable set search_path = public as $$
begin
  if jsonb_typeof(p) is distinct from 'object' then return 'bad-warmup'; end if;
  if jsonb_typeof(p -> 'steps') is distinct from 'string' or char_length(btrim(p ->> 'steps')) not between 20 and 4000 then return 'bad-steps'; end if;
  if jsonb_typeof(p -> 'words') is distinct from 'string' or char_length(btrim(p ->> 'words')) not between 10 and 2000 then return 'bad-words'; end if;
  if jsonb_typeof(p -> 'minutes') is distinct from 'number' or (p ->> 'minutes')::numeric not between 0 and 10
     or (p ->> 'minutes')::numeric <> trunc((p ->> 'minutes')::numeric) then return 'bad-minutes'; end if;
  return null;
end $$;
revoke all on function public.voice_warmup_check(jsonb) from public, anon, authenticated;

create or replace function public.voice_warmup_norm(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('steps', btrim(p ->> 'steps'), 'words', btrim(p ->> 'words'), 'minutes', (p ->> 'minutes')::int)
$$;
revoke all on function public.voice_warmup_norm(jsonb) from public, anon, authenticated;

/* A warm-up version's allowance in minutes; none, 0. */
create or replace function public.voice_warmup_minutes(p_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (t.body::jsonb ->> 'minutes')::int from public.templates t where t.id = p_id and t.key = 'voice.warmup'), 0)
$$;
revoke all on function public.voice_warmup_minutes(uuid) from public, anon, authenticated;

/* {position} (any case, spaces inside the braces) as the title the
   candidate applied for; a value is put in whole, never read as a
   pattern. */
create or replace function public.voice_warmup_fill(p_text text, p_position text)
returns text language sql immutable set search_path = public as $$
  select replace(regexp_replace(coalesce(p_text, ''), '\{\s*position\s*\}', '{position}', 'gi'), '{position}', btrim(coalesce(p_position, '')))
$$;
revoke all on function public.voice_warmup_fill(text, text) from public, anon, authenticated;

/* ---- Settings: the warm-up, every set's ------------------------------- */
create or replace function public.voice_warmup_read()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date; f public.templates;
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  f := public.template_in_force('voice.warmup', 'en', v_today);
  return jsonb_build_object('ok', true, 'today', v_today,
    'live', case when f.id is not null then jsonb_build_object('id', f.id, 'version', f.version, 'from', f.effective_from,
              'set', f.body::jsonb, 'by', (select m.name from public.team_members m where m.id = f.published_by_id)) end,
    'planned', (select jsonb_build_object('id', p.id, 'version', p.version, 'from', p.effective_from, 'set', p.body::jsonb)
                  from public.templates p where p.key = 'voice.warmup' and p.language = 'en'
                   and p.status = 'live' and p.effective_from > v_today
                 order by p.effective_from desc, p.version desc limit 1));
end $$;
revoke all on function public.voice_warmup_read() from public, anon;
grant execute on function public.voice_warmup_read() to authenticated;

/* Save the warm-up: a new dated version (none when its words are the
   latest version's already). A screening keeps the version it used. */
create or replace function public.voice_warmup_save(p_set jsonb, p_from date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_err text; v_ver int; v_last date; v_id uuid; v_set jsonb;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_err := public.voice_warmup_check(p_set);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_set := public.voice_warmup_norm(p_set);
  perform pg_advisory_xact_lock(hashtext('voice_sets'));
  if exists (select 1 from public.templates x where x.key = 'voice.warmup' and x.language = 'en' and x.status = 'live'
              and x.body::jsonb = v_set
              and x.version = (select max(y.version) from public.templates y where y.key = 'voice.warmup' and y.language = 'en')) then
    return jsonb_build_object('ok', true, 'same', true);
  end if;
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  select max(x.effective_from) into v_last from public.templates x where x.key = 'voice.warmup' and x.language = 'en' and x.status = 'live';
  if v_last is not null and p_from < v_last then return jsonb_build_object('error', 'before-planned', 'from', v_last); end if;
  select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x where x.key = 'voice.warmup' and x.language = 'en';
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('voice.warmup', 'voice', 'en', v_ver, 'Warm-up', v_set::text, 'live', p_from, me.id, me.id, now())
  returning id into v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: Warm-up · version ' || v_ver || ' from ' || public.register_day(p_from));
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver, 'from', p_from, 'same', false);
end $$;
revoke all on function public.voice_warmup_save(jsonb, date) from public, anon;
grant execute on function public.voice_warmup_save(jsonb, date) to authenticated;

/* voice-start: the candidate's choice, by their page's key (VOICE
   SCREENING RELEASE 3), the call's limit now the set's time limit and the
   warm-up's allowance, the warm-up recorded on the screening. */
create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
  v_limit int; v_cap int; v_agent text; v_rec boolean := public.voice_recording_live(); v_warm uuid;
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
  /* The warm-up the call uses (kept from the first call), its allowance
     added to the set's answering time: the warm-up never takes the
     candidate's time to answer. */
  v_warm := coalesce(s.warmup_id, (public.template_in_force('voice.warmup', 'en', (now() at time zone public.agency_tz())::date)).id);
  v_limit := ((v_set ->> 'limit')::int + public.voice_warmup_minutes(v_warm)) * 60;
  v_cap := (public.voice_setting('voice_month_minutes', 70) * 60)::int;
  if public.voice_month_seconds() + v_limit > v_cap then
    perform public.voice_trouble(s.id, 'cap');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'cap');
  end if;
  /* The token before it is kept, so a reconnected call's result is still
     filed (voice_hook). */
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit, trouble = null,
         warmup_id = v_warm,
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

/* voice-tool: the agent's tools during a call, by the call's token: the
   warm-up, then the set's opening, instructions and tone (get_screening),
   each question in turn (next_question), each answer (record_answer).
   Answers the set's and the warm-up's words alone, the role's title the
   one candidate fact (the user, 1 Dec). */
create or replace function public.voice_tool(p_token text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare s public.hiring_screens; v_set jsonb; n int; v_pos int; q jsonb; v_note text; v_rate int; v_warm jsonb; v_role text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'not-open'); end if;
  select * into s from public.hiring_screens x
   where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') and x.state = 'calling' for update;
  if s.id is null then return jsonb_build_object('error', 'not-open'); end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if p_action = 'get_screening' then
    /* The warm-up first: its steps and words, the role the candidate
       applied for (its title alone, from their application) in place of
       {position}, and its own minutes beside the answering time. */
    select t.body::jsonb into v_warm from public.templates t where t.id = s.warmup_id;
    select c.position into v_role from public.hiring_candidates c where c.id = s.candidate_id;
    return jsonb_build_object('ok', true,
      'warmup', case when v_warm is not null then jsonb_build_object(
        'steps', public.voice_warmup_fill(v_warm ->> 'steps', v_role),
        'words', public.voice_warmup_fill(v_warm ->> 'words', v_role),
        'minutes', (v_warm ->> 'minutes')::int) end,
      'opening', v_set ->> 'opening', 'rules', v_set ->> 'rules',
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

-- END OF VOICE WARM-UP ------------------------------------------------------

select public.functions_tidy();
