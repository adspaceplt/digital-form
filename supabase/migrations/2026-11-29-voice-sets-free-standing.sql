-- ===========================================================================
-- VOICE SETS FREE STANDING — release 2b (2026-11-29)
-- ===========================================================================
-- WHY: the user, 29 Nov: "Don't hardcode, die-code and assume this and
-- that. I'm the person who sends them to voice screening." Release 1 keyed
-- each voice screening set to a scorecard (`voice.{scorecard id}`) and
-- chose it silently from the candidate's position. Safe to run twice.
--
--   * `voice_sets`: a set is its own named record. Its versions stay in
--     the template store, kind `voice`, key `voice.{set id}`, each save a
--     new dated version. The Standard is the default and is never removed;
--     any other is removed softly (Undo) and never deleted, so a past
--     screening keeps the version it used. A set may be suggested for one
--     or more positions (`suggest`, as typed; one set a position): a
--     suggestion only.
--   * Release 1's sets move over without loss: each `voice.{uuid}` key
--     becomes the set of that id (its scorecard's position as its name, the
--     Standard's flag kept, a non-Standard scorecard's position as its
--     suggestion), so every version and every screening's `template_id`
--     stands as it was.
--   * `hiring_screens.set_id`: the set HR chose at Send, beside the version
--     (`template_id`). Send takes the set (`voice_screen_send(p_candidate,
--     p_set)`); nothing is chosen for HR. `voice_screens_of` answers the
--     sets to choose from and the one suggested (the candidate's position's,
--     else the Standard).
--   * HR is told in the bell and on their phone (`ops_notifications`,
--     `hiring.voice`) when a screening finishes, moves to written answers or
--     ends without a result: the candidate's name and the state alone, never
--     a score, an answer or the health declaration
--     (`hiring_screens_notice`, after a screening's state moves; a fault
--     never fails the write).
--
-- Restates `voice_screens_of` from release 2's definition
-- (`2026-11-29-voice-candidate.sql`: the email's `mail` and `mail_at` kept).
-- Drops `voice_set_for(uuid)`, `voice_set_save(uuid, jsonb, date)` and
-- `voice_screen_send(uuid)` (a changed signature drops the old one first).
--
-- ORDER: this file (Management API), then the pages. An open console tab
-- meanwhile: its Send and its Settings save answer This feature is not
-- available yet until it reloads; nothing is written.
--
-- ROLLBACK: re-run release 1's definitions of the three dropped functions
-- and `voice_sets_read` (2026-11-29-voice-screening.sql), and release 2's
-- `voice_screens_of` (2026-11-29-voice-candidate.sql);
-- drop trigger hiring_screens_notice on public.hiring_screens; drop the
-- functions below; alter table public.hiring_screens drop column set_id;
-- drop table public.voice_sets. The template rows are untouched either way.
-- ===========================================================================

-- VOICE SETS FREE STANDING ----------------------------------------------------

create table if not exists public.voice_sets (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 2 and 80),
  standard      boolean not null default false,
  suggest       text[] not null default '{}' check (cardinality(suggest) <= 20),
  removed_at    timestamptz,
  removed_by_id uuid references public.team_members(id) on delete set null,
  created_by_id uuid references public.team_members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint voice_sets_standard_kept check (not (standard and removed_at is not null))
);
create unique index if not exists voice_sets_name_idx on public.voice_sets (lower(btrim(name))) where removed_at is null;
create unique index if not exists voice_sets_standard_idx on public.voice_sets (standard) where standard;
alter table public.voice_sets enable row level security;
revoke all on table public.voice_sets from public, anon, authenticated;

/* Release 1's sets, each its own record under the id its key already
   carries. */
insert into public.voice_sets (id, name, standard, suggest)
select k.id, left(coalesce(s.position, nullif(btrim(k.subject), ''), 'Standard'), 80), coalesce(s.standard, false),
       case when s.id is not null and not s.standard then array[s.position] else '{}'::text[] end
  from (select distinct on (t.key) substring(t.key from 7)::uuid as id, t.subject
          from public.templates t
         where t.kind = 'voice' and t.key ~ '^voice\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         order by t.key, t.version desc) k
  left join public.hiring_scorecards s on s.id = k.id
 where not exists (select 1 from public.voice_sets v where v.id = k.id)
on conflict do nothing;
insert into public.voice_sets (name, standard)
select 'Standard', true where not exists (select 1 from public.voice_sets v where v.standard);

alter table public.hiring_screens add column if not exists set_id uuid references public.voice_sets(id) on delete restrict;
update public.hiring_screens s set set_id = substring(t.key from 7)::uuid
  from public.templates t
 where t.id = s.template_id and s.set_id is null
   and exists (select 1 from public.voice_sets v where v.id = substring(t.key from 7)::uuid);
create index if not exists hiring_screens_set_idx on public.hiring_screens (set_id);

drop function if exists public.voice_set_for(uuid);
drop function if exists public.voice_set_save(uuid, jsonb, date);
drop function if exists public.voice_screen_send(uuid);

/* A set as stored: kept as typed, the blanks trimmed; nothing else. */
create or replace function public.voice_set_norm(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('opening', btrim(p ->> 'opening'), 'rules', btrim(p ->> 'rules'),
    'tone', btrim(coalesce(p ->> 'tone', '')), 'limit', (p ->> 'limit')::int,
    'questions', (select jsonb_agg(jsonb_build_object('q', btrim(q ->> 'q'), 'follow', btrim(coalesce(q ->> 'follow', '')),
                    'good', btrim(coalesce(q ->> 'good', ''))) order by o)
                    from jsonb_array_elements(p -> 'questions') with ordinality as x (q, o)),
    'english', jsonb_build_object('fluency', (p -> 'english' ->> 'fluency')::int, 'clarity', (p -> 'english' ->> 'clarity')::int,
      'grammar', (p -> 'english' ->> 'grammar')::int, 'comprehension', (p -> 'english' ->> 'comprehension')::int))
$$;
revoke all on function public.voice_set_norm(jsonb) from public, anon, authenticated;

/* The positions a set is suggested for, as typed: trimmed, each once,
   2 to 80 characters, 20 at most, and no position another set holds.
   Answers the list, or the refusal. */
create or replace function public.voice_suggest_check(p_id uuid, p text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_list text[]; v_name text; v_pos text;
begin
  select coalesce(array_agg(x order by o), '{}') into v_list
    from (select distinct on (lower(btrim(y))) btrim(y) as x, o
            from unnest(coalesce(p, '{}'::text[])) with ordinality as u (y, o)
           where btrim(coalesce(y, '')) <> ''
           order by lower(btrim(y)), o) z;
  if cardinality(v_list) > 20 or exists (select 1 from unnest(v_list) x where char_length(x) not between 2 and 80) then
    return jsonb_build_object('error', 'bad-suggest');
  end if;
  select v.name, x into v_name, v_pos
    from public.voice_sets v cross join unnest(v_list) x
   where v.removed_at is null and v.id is distinct from p_id
     and exists (select 1 from unnest(v.suggest) y where lower(btrim(y)) = lower(x))
   limit 1;
  if v_name is not null then return jsonb_build_object('error', 'suggest-taken', 'set', v_name, 'position', v_pos); end if;
  return jsonb_build_object('ok', true, 'list', to_jsonb(v_list));
end $$;
revoke all on function public.voice_suggest_check(uuid, text[]) from public, anon, authenticated;

/* The set suggested for a candidate: the one suggested for their position,
   else the Standard; either only while it has a version in force. HR
   chooses at Send; this is the choice drawn first. */
create or replace function public.voice_set_suggested(p_candidate uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select v.id from public.hiring_candidates c
    join public.voice_sets v on v.removed_at is null
     and (v.standard or exists (select 1 from unnest(v.suggest) y where lower(btrim(y)) = lower(btrim(c.position))))
   where c.id = p_candidate
     and (public.template_in_force('voice.' || v.id::text, 'en', (now() at time zone public.agency_tz())::date)).id is not null
   order by v.standard, v.name
   limit 1
$$;
revoke all on function public.voice_set_suggested(uuid) from public, anon, authenticated;

/* ---- Settings: the sets ----------------------------------------------- */
create or replace function public.voice_sets_read()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'today', v_today, 'sets', coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'suggest', to_jsonb(v.suggest),
             'used', (select count(*) from public.hiring_screens s where s.set_id = v.id),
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
         order by lower(btrim(x.p))) y), '[]'::jsonb));
end $$;
revoke all on function public.voice_sets_read() from public, anon;
grant execute on function public.voice_sets_read() to authenticated;

/* Add a set (or a copy of one, the page sending its words): its first
   version from today. */
create or replace function public.voice_set_add(p_name text, p_suggest text[], p_set jsonb)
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
  insert into public.voice_sets (name, suggest, created_by_id)
  values (v_name, array(select jsonb_array_elements_text(v_sug -> 'list')), me.id) returning id into v_id;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('voice.' || v_id::text, 'voice', 'en', 1, v_name, public.voice_set_norm(p_set)::text, 'live', v_today, me.id, me.id, now())
  returning id into v_tid;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v_name || ' added');
  return jsonb_build_object('ok', true, 'id', v_id, 'version', 1, 'from', v_today);
end $$;
revoke all on function public.voice_set_add(text, text[], jsonb) from public, anon;
grant execute on function public.voice_set_add(text, text[], jsonb) to authenticated;

/* Save a set: its words a new dated version (none when they are the
   latest version's already), and its suggestions. */
create or replace function public.voice_set_save(p_id uuid, p_set jsonb, p_from date, p_suggest text[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v public.voice_sets;
  v_key text; v_err text; v_ver int; v_last date; v_id uuid; v_set jsonb; v_sug jsonb; v_list text[]; v_new boolean;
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
  v_list := array(select jsonb_array_elements_text(v_sug -> 'list'));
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
  if v_list is distinct from v.suggest then
    update public.voice_sets set suggest = v_list, updated_at = now() where id = v.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name
            || coalesce(' suggested for ' || nullif(array_to_string(v_list, ', '), ''), ' no longer suggested for a position'));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver, 'from', case when v_new then p_from end, 'same', not v_new);
end $$;
revoke all on function public.voice_set_save(uuid, jsonb, date, text[]) from public, anon;
grant execute on function public.voice_set_save(uuid, jsonb, date, text[]) to authenticated;

create or replace function public.voice_set_rename(p_id uuid, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); v public.voice_sets; v_name text := btrim(coalesce(p_name, ''));
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v from public.voice_sets x where x.id = p_id and x.removed_at is null for update;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if char_length(v_name) not between 2 and 80 then return jsonb_build_object('error', 'bad-set-name'); end if;
  if v.name = v_name then return jsonb_build_object('ok', true, 'same', true); end if;
  if exists (select 1 from public.voice_sets x where x.removed_at is null and x.id <> v.id and lower(btrim(x.name)) = lower(v_name)) then
    return jsonb_build_object('error', 'set-name-taken');
  end if;
  update public.voice_sets set name = v_name, updated_at = now() where id = v.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Templates', 'Voice screening: ' || v.name || ' renamed ' || v_name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_set_rename(uuid, text) from public, anon;
grant execute on function public.voice_set_rename(uuid, text) to authenticated;

/* Remove a set (soft: its versions and every screening that used it stay);
   its Undo brings it back while its name and suggestions are still free.
   The Standard is never removed. */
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
    v_sug := public.voice_suggest_check(v.id, v.suggest);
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

/* ---- The candidate's part (HR alone) ------------------------------------ */
create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; v_sets jsonb; v_today date := (now() at time zone public.agency_tz())::date;
begin
  /* HR alone: the part. An Owner or an Interviewer reads nothing. */
  if public.hiring_role(p_candidate) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* The sets HR may send: each with a version in force. */
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'version', f.version,
           'count', jsonb_array_length(f.body::jsonb -> 'questions'), 'limit', (f.body::jsonb ->> 'limit')::int)
           order by v.standard desc, lower(v.name)), '[]'::jsonb)
    into v_sets
    from public.voice_sets v
    cross join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f
   where v.removed_at is null and f.id is not null;
  return jsonb_build_object('ok', true,
    'can_send', c.removed_at is null and c.stage = 'new' and jsonb_array_length(v_sets) > 0
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')),
    'has_set', jsonb_array_length(v_sets) > 0,
    'sets', v_sets,
    'suggested', public.voice_set_suggested(c.id),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening sent at New ends when the candidate moves on (the
           step's link ends with its step), derived on every read. */
        'state', case when s.state in ('sent', 'calling') and (c.stage <> 'new' or c.removed_at is not null) then 'ended' else s.state end,
        'why', s.written_why, 'health', s.health_at is not null, 'health_at', s.health_at,
        'sent_at', s.sent_at, 'sent_by', s.sent_by, 'sent_by_id', s.sent_by_id,
        'mail', s.mail, 'mail_at', s.mail_at,
        'set', jsonb_build_object('id', s.set_id, 'name', coalesce(v.name, t.subject), 'position', coalesce(v.name, t.subject),
          'version', t.version, 'from', t.effective_from,
          'weights', (t.body::jsonb) -> 'english', 'count', jsonb_array_length((t.body::jsonb) -> 'questions')),
        'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
        'summary', s.summary, 'score', s.score, 'english', s.english,
        'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
        'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
            'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
            from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb))
        order by s.sent_at desc)
      from public.hiring_screens s join public.templates t on t.id = s.template_id
      left join public.voice_sets v on v.id = s.set_id
     where s.candidate_id = c.id), '[]'::jsonb));
end $$;
revoke all on function public.voice_screens_of(uuid) from public, anon;
grant execute on function public.voice_screens_of(uuid) to authenticated;

/* Send: the set HR chose, its version in force today, both kept on the
   screening. */
create or replace function public.voice_screen_send(p_candidate uuid, p_set uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me(); c public.hiring_candidates; v public.voice_sets; t public.templates; v_id uuid;
begin
  if me.id is null or public.hiring_role(p_candidate) is distinct from 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage <> 'new' then return jsonb_build_object('error', 'not-new'); end if;
  if exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')) then
    return jsonb_build_object('error', 'open');
  end if;
  if p_set is null then return jsonb_build_object('error', 'pick-set'); end if;
  select * into v from public.voice_sets x where x.id = p_set and x.removed_at is null;
  if v.id is null then return jsonb_build_object('error', 'no-set'); end if;
  t := public.template_in_force('voice.' || v.id::text, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'no-set'); end if;
  insert into public.hiring_screens (candidate_id, set_id, template_id, sent_by_id, sent_by)
  values (c.id, v.id, t.id, me.id, me.name) returning id into v_id;
  perform public.hiring_log(c.id, 'voice.sent', 'Voice screening sent (' || v.name || ', version ' || t.version || ')');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.voice_screen_send(uuid, uuid) from public, anon;
grant execute on function public.voice_screen_send(uuid, uuid) to authenticated;

/* ---- HR told: finished, written answers, or no result ------------------- */
create or replace function public.hiring_screens_notice()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.hiring_candidates; v_title text; v_kind text;
begin
  if new.state is not distinct from old.state then return null; end if;
  if new.state = 'done' then v_kind := 'done'; v_title := 'Voice screening completed';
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
           'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id || '&ctab=interview',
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

-- END OF VOICE SETS FREE STANDING ---------------------------------------------

select public.functions_tidy();
