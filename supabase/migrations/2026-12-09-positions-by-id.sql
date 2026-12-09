-- POSITIONS BY ID (2026-12-09): scorecards and voice sets name a position by its id
--
-- WHY (left open by 2026-12-09-positions-levels.sql, QR's approved audit
-- order, one id per shared thing): an interview scorecard and a voice
-- screening set's "Suggested for" matched a candidate's position by its
-- words (`lower(position)`), so a rename or a second spelling broke the
-- match silently.
--
-- WHAT:
--   * `hiring_scorecards.position_id` (on delete set null: a scorecard
--     outlives its position, then matches nobody and Standard stands in),
--     one scorecard a position (`hiring_scorecards_position_id_idx`). The
--     words stay as what was saved; the list reads the position's name.
--   * `hiring_scorecard_for(uuid)`: the candidate's position's scorecard by
--     id, else Standard (`hiring_score_save`, `hiring_outcome_of` pass
--     `position_id`); the words' form goes.
--   * `hiring_scorecard_save(p_id, p_position_id, p_criteria)`: a position
--     of the list (active, or the one the card holds), `bad-position` else,
--     `taken` where another card holds it; Standard keeps no position.
--   * `voice_set_positions` (set, position): a set's "Suggested for", each a
--     position by id (on delete cascade: a link alone, gone with either
--     side). `voice_suggest_check(uuid, uuid[])`, `voice_set_add(text,
--     uuid[], jsonb)` and `voice_set_save(uuid, jsonb, date, uuid[])` take
--     ids; `voice_set_suggested` matches the candidate's `position_id`;
--     `voice_sets_read` answers each set's positions and the list's as
--     {id, name} (VOICE SCORECARD LINK's scorecard kept, named by the list); `voice_set_remove`'s restore asks the links again.
--   * Today's words become ids where they are a position's exact name, as
--     the positions release linked its records; a word that matches no position is raised as a notice and
--     left (a scorecard keeps it; a set's suggestion goes with the column).
--     Live on 2026-12-09: only the Standard scorecard, no suggestion.
--   * `voice_sets.suggest` goes once nothing reads it.
--
-- ORDER: this file, then the pages at once. An open tab from before calls
-- the old signatures and is refused (This feature is not available yet)
-- until it reloads. Safe to run twice.
--
-- ROLLBACK: add `suggest text[] not null default '{}'` back to voice_sets,
-- filled from the links' names; restate the eleven functions from
-- origin/main's schema.sql (the old signatures), dropping the new ones;
-- drop table public.voice_set_positions; drop index
-- hiring_scorecards_position_id_idx; alter table hiring_scorecards drop
-- column position_id.

alter table public.hiring_scorecards add column if not exists position_id uuid references public.positions(id) on delete set null;
create unique index if not exists hiring_scorecards_position_id_idx on public.hiring_scorecards (position_id) where position_id is not null;

create table if not exists public.voice_set_positions (
  set_id      uuid not null references public.voice_sets(id) on delete cascade,
  position_id uuid not null references public.positions(id) on delete cascade,
  primary key (set_id, position_id)
);
create index if not exists voice_set_positions_position_idx on public.voice_set_positions (position_id);
alter table public.voice_set_positions enable row level security;
revoke all on table public.voice_set_positions from public, anon, authenticated;

-- Today's words as ids, where they are a position's exact name.
update public.hiring_scorecards s set position_id = p.id
  from public.positions p
 where s.position_id is null and not s.standard and p.name = btrim(s.position)
   and not exists (select 1 from public.hiring_scorecards x where x.position_id = p.id);
do $$
declare r record;
begin
  for r in select s.position from public.hiring_scorecards s where not s.standard and s.position_id is null loop
    raise notice 'positions-by-id: scorecard % matches no position', r.position;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'voice_sets' and column_name = 'suggest') then
    execute $q$insert into public.voice_set_positions (set_id, position_id)
      select v.id, p.id from public.voice_sets v cross join unnest(v.suggest) w
        join public.positions p on p.name = btrim(w)
      on conflict do nothing$q$;
    for r in execute $q$select v.name, btrim(w) w from public.voice_sets v cross join unnest(v.suggest) w
              where not exists (select 1 from public.positions p where p.name = btrim(w))$q$ loop
      raise notice 'positions-by-id: voice set % suggested for %, which matches no position', r.name, r.w;
    end loop;
  end if;
end $$;

/* The scorecard a candidate is scored on: their position's, else Standard. */
drop function if exists public.hiring_scorecard_for(text);
create or replace function public.hiring_scorecard_for(p_position_id uuid)
returns public.hiring_scorecards language sql stable security definer set search_path = public as $$
  select * from public.hiring_scorecards s
   where (p_position_id is not null and s.position_id = p_position_id) or s.standard
   order by s.standard limit 1;
$$;
revoke all on function public.hiring_scorecard_for(uuid) from public, anon, authenticated;

create or replace function public.hiring_scorecards_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', s.id,
    'position', coalesce(p.name, s.position), 'position_id', s.position_id,
    'criteria', s.criteria, 'standard', s.standard, 'updated_at', s.updated_at) order by s.standard desc, lower(coalesce(p.name, s.position)))
    from public.hiring_scorecards s left join public.positions p on p.id = s.position_id), '[]'::jsonb));
end $$;
grant execute on function public.hiring_scorecards_list() to authenticated;

drop function if exists public.hiring_scorecard_save(uuid, text, jsonb);
create or replace function public.hiring_scorecard_save(p_id uuid, p_position_id uuid, p_criteria jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  s public.hiring_scorecards;
  v_pos public.positions;
  v_crit jsonb;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_criteria) is distinct from 'array' then return jsonb_build_object('error', 'bad-criteria'); end if;
  select coalesce(jsonb_agg(to_jsonb(x.t) order by x.n), '[]'::jsonb) into v_crit
    from (select regexp_replace(btrim(e.v), '\s+', ' ', 'g') t, e.n from jsonb_array_elements_text(p_criteria) with ordinality e(v, n)
           where btrim(e.v) <> '') x;
  if jsonb_array_length(v_crit) < 3 or jsonb_array_length(v_crit) > 8
     or exists (select 1 from jsonb_array_elements_text(v_crit) c where char_length(c) < 2 or char_length(c) > 60)
     or (select count(distinct lower(c)) from jsonb_array_elements_text(v_crit) c) <> jsonb_array_length(v_crit) then
    return jsonb_build_object('error', 'bad-criteria');
  end if;
  if p_id is not null then
    select * into s from public.hiring_scorecards where id = p_id for update;
    if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  -- A position of the list: an active one, or the one this card holds.
  if not coalesce(s.standard, false) then
    select * into v_pos from public.positions p
     where p.id = p_position_id and (p.active or p.id is not distinct from s.position_id);
    if v_pos.id is null then return jsonb_build_object('error', 'bad-position'); end if;
    if exists (select 1 from public.hiring_scorecards x where x.position_id = v_pos.id and x.id is distinct from p_id) then
      return jsonb_build_object('error', 'taken');
    end if;
  end if;
  if s.id is null then
    insert into public.hiring_scorecards (position, position_id, criteria, updated_by) values (v_pos.name, v_pos.id, v_crit, me.id) returning * into s;
  elsif s.standard then
    update public.hiring_scorecards set criteria = v_crit, updated_by = me.id, updated_at = now() where id = s.id returning * into s;
  else
    update public.hiring_scorecards set position = v_pos.name, position_id = v_pos.id, criteria = v_crit, updated_by = me.id, updated_at = now()
     where id = s.id returning * into s;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.email, 'team.changed', 'Interview scorecards', s.position || ': ' || (select string_agg(c, ', ') from jsonb_array_elements_text(s.criteria) c));
  return jsonb_build_object('ok', true, 'id', s.id);
end $$;
revoke all on function public.hiring_scorecard_save(uuid, uuid, jsonb) from public, anon;
grant execute on function public.hiring_scorecard_save(uuid, uuid, jsonb) to authenticated;

create or replace function public.hiring_score_save(p_id uuid, p_scores jsonb, p_recommend text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  s public.hiring_scorecards;
  v_clean jsonb := '{}'::jsonb;
  v_name text;
  v_was public.hiring_scores;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.stage in ('hired', 'closed') then return jsonb_build_object('error', 'closed'); end if;
  if coalesce(p_recommend, '') not in ('proceed', 'pool', 'not') then return jsonb_build_object('error', 'bad-recommend'); end if;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  if jsonb_typeof(p_scores) is distinct from 'object' then return jsonb_build_object('error', 'bad-score'); end if;
  s := public.hiring_scorecard_for(c.position_id);
  for v_name in select jsonb_array_elements_text(s.criteria) loop
    if jsonb_typeof(p_scores -> v_name) is distinct from 'number' or (p_scores ->> v_name)::numeric not in (1, 2, 3, 4, 5) then
      return jsonb_build_object('error', 'incomplete', 'criterion', v_name);
    end if;
    v_clean := v_clean || jsonb_build_object(v_name, (p_scores ->> v_name)::int);
  end loop;
  select * into v_was from public.hiring_scores where candidate_id = c.id and team_member_id = me.id;
  insert into public.hiring_scores (candidate_id, team_member_id, scores, recommend, note, updated_at)
  values (c.id, me.id, v_clean, p_recommend, nullif(btrim(coalesce(p_note, '')), ''), now())
  on conflict (candidate_id, team_member_id) do update set scores = excluded.scores, recommend = excluded.recommend,
    note = excluded.note, updated_at = now();
  perform public.hiring_log(c.id, 'candidate.scored', case when v_was.candidate_id is null then 'Scores added' else 'Scores changed' end);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_score_save(uuid, jsonb, text, text) to authenticated;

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
  s := public.hiring_scorecard_for(c.position_id);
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
    'scorecard', jsonb_build_object('position', coalesce((select p.name from public.positions p where p.id = s.position_id), s.position),
      'criteria', s.criteria, 'standard', s.standard),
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

/* A set's "Suggested for": positions of the list by id, each once, up to
   20; a position another live set is suggested for is refused
   (`suggest-taken`, with the set's and the position's names). */
drop function if exists public.voice_suggest_check(uuid, text[]);
create or replace function public.voice_suggest_check(p_id uuid, p uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_list uuid[]; v_name text; v_pos text;
begin
  select coalesce(array_agg(x order by o), '{}') into v_list
    from (select distinct on (y) y as x, o from unnest(coalesce(p, '{}'::uuid[])) with ordinality as u (y, o)
           where y is not null order by y, o) z;
  if cardinality(v_list) > 20 then return jsonb_build_object('error', 'bad-suggest'); end if;
  -- Each a position of the list: an active one, or one this set already holds.
  if exists (select 1 from unnest(v_list) x
              where not exists (select 1 from public.positions q where q.id = x
                                  and (q.active or exists (select 1 from public.voice_set_positions l where l.set_id = p_id and l.position_id = x)))) then
    return jsonb_build_object('error', 'bad-suggest');
  end if;
  select v.name, q.name into v_name, v_pos
    from public.voice_set_positions l join public.voice_sets v on v.id = l.set_id join public.positions q on q.id = l.position_id
   where v.removed_at is null and v.id is distinct from p_id and l.position_id = any (v_list)
   limit 1;
  if v_name is not null then return jsonb_build_object('error', 'suggest-taken', 'set', v_name, 'position', v_pos); end if;
  return jsonb_build_object('ok', true, 'list', to_jsonb(v_list));
end $$;
revoke all on function public.voice_suggest_check(uuid, uuid[]) from public, anon, authenticated;

/* A set's links written as the list given. */
create or replace function public.voice_set_positions_put(p_id uuid, p_list uuid[])
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_before uuid[];
begin
  select coalesce(array_agg(l.position_id order by l.position_id), '{}') into v_before from public.voice_set_positions l where l.set_id = p_id;
  if v_before = (select coalesce(array_agg(x order by x), '{}') from unnest(coalesce(p_list, '{}'::uuid[])) x) then return false; end if;
  delete from public.voice_set_positions l where l.set_id = p_id and not l.position_id = any (coalesce(p_list, '{}'::uuid[]));
  insert into public.voice_set_positions (set_id, position_id) select p_id, x from unnest(coalesce(p_list, '{}'::uuid[])) x on conflict do nothing;
  return true;
end $$;
revoke all on function public.voice_set_positions_put(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.voice_set_suggested(p_candidate uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select v.id from public.hiring_candidates c
    join public.voice_sets v on v.removed_at is null
     and (v.standard or exists (select 1 from public.voice_set_positions l where l.set_id = v.id and l.position_id = c.position_id))
   where c.id = p_candidate
     and (public.template_in_force('voice.' || v.id::text, 'en', (now() at time zone public.agency_tz())::date)).id is not null
   order by v.standard, v.name
   limit 1
$$;
revoke all on function public.voice_set_suggested(uuid) from public, anon, authenticated;

create or replace function public.voice_sets_read()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'today', v_today, 'sets', coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard,
             'suggest', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name) order by q.sort, lower(q.name))
                                   from public.voice_set_positions l join public.positions q on q.id = l.position_id
                                  where l.set_id = v.id), '[]'::jsonb),
             'used', (select count(*) from public.hiring_screens s where s.set_id = v.id),
             'scorecard', (select jsonb_build_object('id', k.id, 'position', coalesce(q.name, k.position), 'standard', k.standard, 'criteria', k.criteria)
                             from public.hiring_scorecards k left join public.positions q on q.id = k.position_id where k.id = v.scorecard_id),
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
    /* The positions of the list a set may be suggested for. */
    'positions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'active', q.active) order by q.sort, lower(q.name))
                             from public.positions q), '[]'::jsonb),
    /* The scorecards a set may inform (VOICE SCORECARD LINK). */
    'scorecards', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'position', coalesce(q.name, k.position), 'standard', k.standard)
        order by k.standard desc, lower(coalesce(q.name, k.position)))
        from public.hiring_scorecards k left join public.positions q on q.id = k.position_id), '[]'::jsonb));
end $$;
revoke all on function public.voice_sets_read() from public, anon;
grant execute on function public.voice_sets_read() to authenticated;

drop function if exists public.voice_set_add(text, text[], jsonb);
create or replace function public.voice_set_add(p_name text, p_suggest uuid[], p_set jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_err text; v_sug jsonb; v_id uuid; v_tid uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if char_length(v_name) not between 2 and 80 then return jsonb_build_object('error', 'bad-set-name'); end if;
  v_err := public.voice_set_check(p_set);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  perform pg_advisory_xact_lock(hashtext('voice_sets'));
  if exists (select 1 from public.voice_sets v where v.removed_at is null and lower(btrim(v.name)) = lower(v_name)) then
    return jsonb_build_object('error', 'set-name-taken');
  end if;
  v_sug := public.voice_suggest_check(null, p_suggest);
  if v_sug ? 'error' then return v_sug; end if;
  insert into public.voice_sets (name, created_by_id) values (v_name, me.id) returning id into v_id;
  perform public.voice_set_positions_put(v_id, array(select (jsonb_array_elements_text(v_sug -> 'list'))::uuid));
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('voice.' || v_id::text, 'voice', 'en', 1, v_name, public.voice_set_norm(p_set)::text, 'live', v_today, me.id, me.id, now())
  returning id into v_tid;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v_name || ' added');
  return jsonb_build_object('ok', true, 'id', v_id, 'version', 1, 'from', v_today);
end $$;
revoke all on function public.voice_set_add(text, uuid[], jsonb) from public, anon;
grant execute on function public.voice_set_add(text, uuid[], jsonb) to authenticated;

drop function if exists public.voice_set_save(uuid, jsonb, date, text[]);
create or replace function public.voice_set_save(p_id uuid, p_set jsonb, p_from date, p_suggest uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v public.voice_sets;
  v_key text; v_err text; v_ver int; v_last date; v_id uuid; v_set jsonb; v_sug jsonb; v_list uuid[]; v_new boolean; v_words text;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v from public.voice_sets x where x.id = p_id and x.removed_at is null;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_err := public.voice_set_check(p_set);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_set := public.voice_set_norm(p_set);
  v_key := 'voice.' || v.id::text;
  perform pg_advisory_xact_lock(hashtext('voice_sets'));
  v_sug := public.voice_suggest_check(v.id, p_suggest);
  if v_sug ? 'error' then return v_sug; end if;
  v_list := array(select (jsonb_array_elements_text(v_sug -> 'list'))::uuid);
  v_new := not exists (select 1 from public.templates x where x.key = v_key and x.language = 'en' and x.status = 'live'
                        and x.body::jsonb = v_set
                        and x.version = (select max(y.version) from public.templates y where y.key = v_key and y.language = 'en'));
  if v_new then
    if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
    select max(x.effective_from) into v_last from public.templates x where x.key = v_key and x.language = 'en' and x.status = 'live';
    if v_last is not null and p_from < v_last then return jsonb_build_object('error', 'before-planned', 'from', v_last); end if;
    select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x where x.key = v_key and x.language = 'en';
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                  created_by_id, published_by_id, published_at)
    values (v_key, 'voice', 'en', v_ver, left(v.name, 200), v_set::text, 'live', p_from, me.id, me.id, now())
    returning id into v_id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name || ' · version ' || v_ver || ' from ' || public.register_day(p_from));
  end if;
  if public.voice_set_positions_put(v.id, v_list) then
    update public.voice_sets set updated_at = now() where id = v.id;
    select string_agg(q.name, ', ' order by q.sort, lower(q.name)) into v_words from public.positions q where q.id = any (v_list);
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name
            || coalesce(' suggested for ' || nullif(v_words, ''), ' no longer suggested for a position'));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver, 'from', case when v_new then p_from end, 'same', not v_new);
end $$;
revoke all on function public.voice_set_save(uuid, jsonb, date, uuid[]) from public, anon;
grant execute on function public.voice_set_save(uuid, jsonb, date, uuid[]) to authenticated;

create or replace function public.voice_set_remove(p_id uuid, p_undo boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); v public.voice_sets; v_sug jsonb;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('voice_sets'));
  select * into v from public.voice_sets x where x.id = p_id for update;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v.standard then return jsonb_build_object('error', 'standard-set'); end if;
  if coalesce(p_undo, false) then
    if v.removed_at is null then return jsonb_build_object('ok', true, 'same', true); end if;
    if exists (select 1 from public.voice_sets x where x.removed_at is null and lower(btrim(x.name)) = lower(btrim(v.name))) then
      return jsonb_build_object('error', 'set-name-taken');
    end if;
    v_sug := public.voice_suggest_check(v.id, array(select l.position_id from public.voice_set_positions l where l.set_id = v.id));
    if v_sug ? 'error' then return v_sug; end if;
    update public.voice_sets set removed_at = null, removed_by_id = null, updated_at = now() where id = v.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name || ' restored');
    return jsonb_build_object('ok', true);
  end if;
  if v.removed_at is not null then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.voice_sets set removed_at = now(), removed_by_id = me.id, updated_at = now() where id = v.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name || ' removed');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_set_remove(uuid, boolean) from public, anon;
grant execute on function public.voice_set_remove(uuid, boolean) to authenticated;

-- Nothing reads a set's words now.
alter table public.voice_sets drop column if exists suggest;

-- END OF POSITIONS BY ID -----------------------------------------------------
select public.functions_tidy();
