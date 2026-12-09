-- ===========================================================================
-- VOICE SCORECARD LINK (2026-12-09)
-- ===========================================================================
-- WHY: QR approved the optional scorecard link (29 Nov, built 9 Dec): a
-- voice screening set may inform an interview scorecard, each question one
-- of its criteria, and the scorecard then shows, beside each criterion, the
-- screening's ratings on its questions as advice (Voice screening: 4/5 on
-- Q2). It never fills a score.
-- WHAT IT CHANGES
--   * `voice_sets.scorecard_id`: the one link, to `hiring_scorecards(id)`,
--     on delete set null (a scorecard deleted leaves the set unlinked).
--   * `voice_set_scorecard(p_id, p_scorecard)`: links or unlinks (null) a
--     set, team.hiring at Work, filed under Templates.
--   * `voice_set_check` / `voice_set_norm`: a question may carry
--     `criterion` (a criterion's name, 60 characters at most), kept only
--     where chosen, so a version saved before reads the same.
--   * `voice_sets_read`: each set's `scorecard` and the `scorecards` list.
--   * `hiring_outcome_of`: `voice`, each criterion's [{q, rating}] from the
--     latest screening rated through a set linked to the candidate's
--     scorecard, for every reader on the candidate (as voice_screens_of).
-- ORDER: this file, then the pages. An old Settings page ignores the new
-- keys and saves a set without criteria (a new version with none, as
-- before); an old record page ignores `voice`. A page before this file
-- reads no link and offers none. Safe to run twice.
-- ROLLBACK: drop function public.voice_set_scorecard(uuid, uuid); run
-- `voice_set_check` from 2026-11-29-voice-screening.sql, `voice_set_norm`
-- and `voice_sets_read` from 2026-11-29-voice-sets-free-standing.sql and
-- `hiring_outcome_of` from 2026-11-29-hiring-roles.sql; then
-- alter table public.voice_sets drop column if exists scorecard_id.
-- ===========================================================================

alter table public.voice_sets add column if not exists scorecard_id uuid references public.hiring_scorecards(id) on delete set null;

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
    /* The scorecard criterion the question informs (VOICE SCORECARD LINK). */
    if q ? 'criterion' and (jsonb_typeof(q -> 'criterion') <> 'string' or char_length(q ->> 'criterion') > 60) then return 'bad-question'; end if;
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

create or replace function public.voice_set_norm(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('opening', btrim(p ->> 'opening'), 'rules', btrim(p ->> 'rules'),
    'tone', btrim(coalesce(p ->> 'tone', '')), 'limit', (p ->> 'limit')::int,
    'questions', (select jsonb_agg(jsonb_build_object('q', btrim(q ->> 'q'), 'follow', btrim(coalesce(q ->> 'follow', '')),
                    'good', btrim(coalesce(q ->> 'good', '')))
                    /* A criterion only where one is chosen, so a version
                       saved before the link reads the same. */
                    || case when btrim(coalesce(q ->> 'criterion', '')) <> ''
                         then jsonb_build_object('criterion', btrim(q ->> 'criterion')) else '{}'::jsonb end order by o)
                    from jsonb_array_elements(p -> 'questions') with ordinality as x (q, o)),
    'english', jsonb_build_object('fluency', (p -> 'english' ->> 'fluency')::int, 'clarity', (p -> 'english' ->> 'clarity')::int,
      'grammar', (p -> 'english' ->> 'grammar')::int, 'comprehension', (p -> 'english' ->> 'comprehension')::int))
$$;
revoke all on function public.voice_set_norm(jsonb) from public, anon, authenticated;

create or replace function public.voice_sets_read()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'today', v_today, 'sets', coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'suggest', to_jsonb(v.suggest),
             'used', (select count(*) from public.hiring_screens s where s.set_id = v.id),
             'scorecard', (select jsonb_build_object('id', k.id, 'position', k.position, 'standard', k.standard, 'criteria', k.criteria)
                             from public.hiring_scorecards k where k.id = v.scorecard_id),
             'live', case when f.id is not null then jsonb_build_object('id', f.id, 'version', f.version, 'from', f.effective_from,
                        'set', f.body::jsonb, 'by', (select m.name from public.team_members m where m.id = f.published_by_id)) end,
             'planned', (select jsonb_build_object('id', p.id, 'version', p.version, 'from', p.effective_from, 'set', p.body::jsonb)
                           from public.templates p where p.key = 'voice.' || v.id::text and p.language = 'en'
                            and p.status = 'live' and p.effective_from > v_today
                          order by p.effective_from desc, p.version desc limit 1))
           order by v.standard desc, lower(v.name))
      from public.voice_sets v
      left join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f on true
     where v.removed_at is null), '[]'::jsonb),
    /* The positions on file, for a suggestion; typed freely beside them. */
    'positions', coalesce((select jsonb_agg(p order by lower(p)) from (
        select distinct on (lower(btrim(x.p))) btrim(x.p) as p from (
          select s.position as p from public.hiring_scorecards s where not s.standard
          union all select c.position from public.hiring_candidates c where c.removed_at is null) x
         order by lower(btrim(x.p))) y), '[]'::jsonb),
    /* The scorecards a set may inform (VOICE SCORECARD LINK). */
    'scorecards', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'position', k.position, 'standard', k.standard)
        order by k.standard desc, lower(k.position)) from public.hiring_scorecards k), '[]'::jsonb));
end $$;
revoke all on function public.voice_sets_read() from public, anon;
grant execute on function public.voice_sets_read() to authenticated;

create or replace function public.hiring_outcome_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  s public.hiring_scorecards;
  v_seen boolean;
  v_voice jsonb;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  /* An Interviewer reads the others' scores once their own is saved
     (2026-11-29). */
  v_seen := v_role in ('admin', 'owner') or exists (select 1 from public.hiring_scores y where y.candidate_id = p_id and y.team_member_id = me.id);
  select * into c from public.hiring_candidates where id = p_id;
  s := public.hiring_scorecard_for(c.position);
  /* The voice screening's ratings beside each criterion its questions
     inform: the latest screening rated through a set linked to this
     scorecard, every reader on the candidate (as voice_screens_of);
     advisory, never a score (VOICE SCORECARD LINK). */
  select coalesce(jsonb_object_agg(m.crit, m.items), '{}'::jsonb) into v_voice
    from (select q.q ->> 'criterion' as crit,
                 jsonb_agg(jsonb_build_object('q', q.o, 'rating', a.rating) order by q.o) as items
            from (select h.id, h.template_id from public.hiring_screens h
                    join public.voice_sets v on v.id = h.set_id
                   where h.candidate_id = c.id and v.scorecard_id = s.id and h.state <> 'cancelled'
                     and exists (select 1 from public.hiring_screen_answers x where x.screen_id = h.id and x.rating is not null)
                   order by h.sent_at desc limit 1) h
            join public.templates t on t.id = h.template_id
            cross join lateral jsonb_array_elements(t.body::jsonb -> 'questions') with ordinality as q (q, o)
            join public.hiring_screen_answers a on a.screen_id = h.id and a.position = q.o and a.rating is not null
           where q.q ->> 'criterion' in (select jsonb_array_elements_text(s.criteria))
           group by q.q ->> 'criterion') m;
  return jsonb_build_object('ok', true, 'role', v_role, 'locked', not v_seen, 'voice', v_voice,
    'scorecard', jsonb_build_object('position', s.position, 'criteria', s.criteria, 'standard', s.standard),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'mine', t.id = me.id, 'scores', x.scores,
        'recommend', x.recommend, 'note', x.note, 'updated_at', x.updated_at,
        'total', (select round(avg((v.value)::numeric), 1) from jsonb_each_text(x.scores) v)) order by (t.id <> me.id), x.updated_at)
      from public.hiring_scores x join public.team_members t on t.id = x.team_member_id
       where x.candidate_id = c.id and (v_seen or x.team_member_id = me.id)), '[]'::jsonb),
    /* An Interviewer reads the decision alone, never its note or email. */
    'outcome', case when v_role = 'interviews' then jsonb_strip_nulls(jsonb_build_object('outcome', c.outcome)) else jsonb_strip_nulls(jsonb_build_object('outcome', c.outcome, 'note', c.outcome_note, 'at', c.outcome_at,
      'by', (select t.name from public.team_members t where t.id = c.outcome_by), 'pool_consent', c.pool_consent,
      'pool_until', c.pool_until, 'mail', c.outcome_mail, 'mail_at', c.outcome_mail_at)) end);
end $$;
grant execute on function public.hiring_outcome_of(uuid) to authenticated;

create or replace function public.voice_set_scorecard(p_id uuid, p_scorecard uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v public.voice_sets;
  k public.hiring_scorecards;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v from public.voice_sets x where x.id = p_id and x.removed_at is null for update;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_scorecard is not null then
    select * into k from public.hiring_scorecards x where x.id = p_scorecard;
    if k.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if v.scorecard_id is not distinct from p_scorecard then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.voice_sets set scorecard_id = p_scorecard, updated_at = now() where id = v.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name
          || coalesce(' linked to the ' || case when k.standard then 'Standard' else k.position end || ' scorecard', ' unlinked from its scorecard'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_set_scorecard(uuid, uuid) from public, anon;
grant execute on function public.voice_set_scorecard(uuid, uuid) to authenticated;

-- END OF VOICE SCORECARD LINK ---------------------------------------------------
select public.functions_tidy();
