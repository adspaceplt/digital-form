-- ===========================================================================
-- MODULES ON THE SERVER (2026-11-30)
-- ===========================================================================
-- WHY: multi-company release 3, part C. Release 2 (MODULES AND PLAN LIMITS)
-- put the switch in `allowed()` and `ops_granted()`, so every policy and
-- function asking either refuses a module that is off. What asks neither
-- kept answering: a colleague's own Performance, Health and Personnel
-- pages and letters (`perf_mine_gate`), the Handbook's reads, and a few
-- functions a module's page calls with only a team check.
--
-- WHAT CHANGES
--   * `mine_gate(p_module)`: a colleague's own private pages ask their
--     module, then the code where one guards them (the one copy of
--     `perf_mine_gate`'s check). `perf_mine_gate()` is Performance's; the
--     Health functions ask `health`, Personnel's `personnel`, a colleague's
--     own letters (`my_letters`) `register`. Each answers `module-off`.
--   * Refused `module-off` while their module is off: `perf_rewards_mine`,
--     `handbook_ack`, `handbook_opened` (Handbook), `hiring_decide_by_suggest`,
--     `hiring_mail_gate` (Hiring), `creator_bill_auto_ok`,
--     `reset_creator_code` (Creators), `bukku_send_sent`,
--     `bukku_send_release` (Bukku), `meeting_message_get` (My Work),
--     `override_service_state` (Clients), `wa_templates_read` (Messages).
--     `handbook_due` answers nothing due.
--   * The Handbook's documents and versions are read while it is on
--     (`handbook_docs_read`, `handbook_versions_read`); `module_on` is
--     granted to `authenticated` for those policies and to `service_role`
--     for the edge functions' one read (`_shared/module.ts`).
--
-- LEFT ANSWERING, on purpose: public and client pages' functions (a review,
-- selection, quotation, careers, supplier or details link, /verify/, the
-- Short Links redirect, the client portal), helpers only other functions
-- call, and the closers an edge function calls after a send it has already
-- checked (`*_mail_done`, `*_email_done`).
--
-- ORDER: the pages (no change), this file (connector), then the edge
-- functions. Every module is on, so nothing changes at any step; an old open
-- tab meets `module-off` only once a System account switches a module off,
-- where its sections are already refused by `allowed()`. Safe to run twice.
--
-- ROLLBACK: each function above restated from `supabase/schema.sql` at
-- 8e1b439 (the commit before this release); the two policies as
-- `using (public.is_team())`; then
-- `revoke execute on function public.module_on(text) from authenticated;`
-- and `drop function public.mine_gate(text);` (after `perf_mine_gate` and
-- its callers are restated, since they call it).
-- ===========================================================================

-- MODULES ON THE SERVER ------------------------------------------------------

/* A colleague's own private pages (Performance, Health, Personnel, their
   letters): their module on, then the code where one guards them. One copy
   of the code's gate; perf_mine_gate() is Performance's. */
create or replace function public.mine_gate(p_module text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m public.team_members;
begin
  if not public.module_on(p_module) then return jsonb_build_object('error', 'module-off'); end if;
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if public.perf_guarded(m.id) and not public.perf_code_fresh() then
    return jsonb_build_object('error', 'code-needed');
  end if;
  return null;
end $$;
revoke all on function public.mine_gate(text) from public, anon, authenticated;

create or replace function public.perf_mine_gate()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  return public.mine_gate('performance');
end $$;
revoke all on function public.perf_mine_gate() from public, anon, authenticated;

/* Health, Personnel and a colleague's own letters (Documents) ask
   their own module through the same gate. */
create or replace function public.health_talk_ask(p_with uuid, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; t uuid;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  if not public.health_agreed(m.id) then return jsonb_build_object('error', 'no-consent'); end if;
  if p_with is null or p_with = m.id
     or not exists (select 1 from public.team_members x where x.id = p_with and x.active) then
    return jsonb_build_object('error', 'bad-colleague');
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  if exists (select 1 from public.health_talks x
              where x.team_member_id = m.id and x.with_id = p_with and x.status = 'open') then
    return jsonb_build_object('error', 'already-asked');
  end if;
  insert into public.health_talks (team_member_id, with_id, note)
  values (m.id, p_with, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into t;
  perform public.perf_notify(p_with, 'health.talk', m.name || ' would like to talk.', 'health.talk.' || t);
  return public.health_mine();
end $$;

create or replace function public.health_consent(p_on boolean, p_wording integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; n integer; v integer;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  if coalesce(p_on, false) then
    v := public.health_wording_now();
    if p_wording is distinct from v then return jsonb_build_object('error', 'stale-wording', 'version', v); end if;
    insert into public.health_consents (team_member_id, agreed_at, wording, withdrawn_at, updated_at)
    values (m.id, now(), v, null, now())
    on conflict (team_member_id) do update
       set agreed_at = now(), wording = v, withdrawn_at = null, updated_at = now();
    insert into public.health_log (team_member_id, kind, wording) values (m.id, 'agreed', v);
  else
    update public.health_consents set withdrawn_at = now(), updated_at = now()
     where team_member_id = m.id and withdrawn_at is null;
    get diagnostics n = row_count;
    if n = 0 then return jsonb_build_object('error', 'not-agreed'); end if;
    insert into public.health_log (team_member_id, kind) values (m.id, 'withdrawn');
  end if;
  return public.health_mine();
end $$;

create or replace function public.health_checkin_save(p_scores jsonb, p_note text, p_half date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; k text; v numeric; h date;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  if not public.health_agreed(m.id) then return jsonb_build_object('error', 'no-consent'); end if;
  h := public.health_half(public.health_today());
  if p_half is distinct from h then
    return jsonb_build_object('error', 'stale-half', 'half', h, 'half_end', public.health_half_end(h));
  end if;
  if jsonb_typeof(p_scores) is distinct from 'object' then return jsonb_build_object('error', 'incomplete'); end if;
  foreach k in array array['body', 'mind', 'sleep', 'energy', 'workload'] loop
    if jsonb_typeof(p_scores -> k) is distinct from 'number' then
      return jsonb_build_object('error', 'incomplete', 'item', k);
    end if;
    v := (p_scores ->> k)::numeric;
    if v < 1 or v > 5 or v <> trunc(v) then return jsonb_build_object('error', 'bad-score', 'item', k); end if;
  end loop;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  insert into public.health_checkins (team_member_id, half, body, mind, sleep, energy, workload, note)
  values (m.id, h, (p_scores ->> 'body')::smallint, (p_scores ->> 'mind')::smallint,
          (p_scores ->> 'sleep')::smallint, (p_scores ->> 'energy')::smallint,
          (p_scores ->> 'workload')::smallint, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (team_member_id, half) do update
     set body = excluded.body, mind = excluded.mind, sleep = excluded.sleep, energy = excluded.energy,
         workload = excluded.workload, note = excluded.note, updated_at = now();
  return public.health_mine();
end $$;

create or replace function public.health_talk_delete(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; t public.health_talks;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  select * into t from public.health_talks where id = p_id for update;
  if t.id is null or t.team_member_id is distinct from m.id then
    return jsonb_build_object('error', 'not-found');
  end if;
  if t.status <> 'withdrawn' then return jsonb_build_object('error', 'bad-status'); end if;
  delete from public.health_talks where id = t.id;
  return public.health_mine();
end $$;

create or replace function public.health_talk_set(p_id uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; t public.health_talks;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  select * into t from public.health_talks where id = p_id for update;
  if t.id is null or m.id not in (t.team_member_id, t.with_id) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if not ((m.id = t.team_member_id and ((t.status = 'open' and p_status = 'withdrawn')
                                     or (t.status = 'withdrawn' and p_status = 'open')))
       or (m.id = t.with_id and ((t.status = 'open' and p_status = 'done')
                              or (t.status = 'done' and p_status = 'open')))) then
    return jsonb_build_object('error', 'bad-status');
  end if;
  if m.id = t.team_member_id and p_status = 'open' and not public.health_agreed(m.id) then
    return jsonb_build_object('error', 'no-consent');
  end if;
  -- one open talk with a colleague at a time, as asking holds (audit 2026-11-15)
  if m.id = t.team_member_id and p_status = 'open' and exists (
       select 1 from public.health_talks x where x.id <> t.id and x.team_member_id = t.team_member_id
          and x.with_id = t.with_id and x.status = 'open') then
    return jsonb_build_object('error', 'already-asked');
  end if;
  update public.health_talks
     set status = p_status,
         closed_at = case when p_status = 'open' then null else now() end,
         closed_by = case when p_status = 'open' then null else m.id end
   where id = t.id;
  return public.health_mine();
end $$;

create or replace function public.health_mood_save(p_start date, p_mood integer, p_workload integer,
  p_feelings text[], p_influences text[], p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; p jsonb; l jsonb;
  v_feel constant text[] := array['Calm', 'Content', 'Motivated', 'Confident', 'Grateful', 'Hopeful',
    'Tired', 'Stressed', 'Anxious', 'Frustrated', 'Overwhelmed', 'Sad'];
  v_infl constant text[] := array['Workload', 'Clients', 'Colleagues', 'Family', 'Friends', 'Health', 'Sleep', 'Finances'];
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  if not public.health_agreed(m.id) then return jsonb_build_object('error', 'no-consent'); end if;
  p := public.health_period(m.id, public.health_today());
  if p_start is distinct from (p ->> 'start')::date then
    return jsonb_build_object('error', 'stale-period', 'period', p);
  end if;
  if p_mood is null then return jsonb_build_object('error', 'no-mood'); end if;
  if p_mood not between 1 and 7 then return jsonb_build_object('error', 'bad-tag'); end if;
  if p_workload is null then return jsonb_build_object('error', 'no-workload'); end if;
  if p_workload not between 1 and 5 then return jsonb_build_object('error', 'bad-tag'); end if;
  if not (coalesce(p_feelings, '{}') <@ v_feel) or not (coalesce(p_influences, '{}') <@ v_infl) then
    return jsonb_build_object('error', 'bad-tag');
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  l := p -> 'load';
  insert into public.health_moods (team_member_id, period, period_start, mood, workload, feelings, influences, note,
                                   load_minutes, late_minutes, cap_minutes)
  values (m.id, p ->> 'kind', p_start, p_mood, p_workload,
          array(select distinct x from unnest(coalesce(p_feelings, '{}')) x order by x),
          array(select distinct x from unnest(coalesce(p_influences, '{}')) x order by x),
          nullif(btrim(coalesce(p_note, '')), ''),
          (l ->> 'load')::integer, (l ->> 'late')::integer, case when (l ->> 'measured')::boolean then (l ->> 'cap')::integer end)
  on conflict (team_member_id, period, period_start) do update
     set mood = excluded.mood, workload = excluded.workload, feelings = excluded.feelings,
         influences = excluded.influences, note = excluded.note, load_minutes = excluded.load_minutes,
         late_minutes = excluded.late_minutes, cap_minutes = excluded.cap_minutes, updated_at = now();
  return public.health_mine();
end $$;

create or replace function public.health_mine()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; c public.health_consents; h date;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  select * into c from public.health_consents where team_member_id = m.id;
  h := public.health_half(public.health_today());
  return jsonb_build_object(
    'consent', case when c.team_member_id is null then null else jsonb_build_object(
      'agreed_at', c.agreed_at, 'withdrawn_at', c.withdrawn_at, 'wording', c.wording) end,
    'wording', (select jsonb_build_object('version', w.version, 'care', w.care, 'terms', w.terms, 'made_at', w.made_at)
                  from public.health_wordings w where w.version = public.health_wording_now()),
    'half', h, 'half_end', public.health_half_end(h),
    'period', public.health_period(m.id, public.health_today()),
    'moods', coalesce((select jsonb_agg(public.health_mood_json(x) order by x.created_at desc)
                         from (select * from public.health_moods k
                                where k.team_member_id = m.id order by k.created_at desc limit 26) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(public.health_checkin_json(x) order by x.half desc)
                           from (select * from public.health_checkins k
                                  where k.team_member_id = m.id order by k.half desc limit 12) x), '[]'::jsonb),
    'asked', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'with', w.name, 'with_id', t.with_id,
                         'note', t.note, 'status', t.status, 'at', t.created_at, 'closed_at', t.closed_at)
                         order by (t.status = 'open') desc, t.created_at desc)
                         from (select * from public.health_talks x where x.team_member_id = m.id
                                order by (x.status = 'open') desc, x.created_at desc limit 20) t
                         join public.team_members w on w.id = t.with_id), '[]'::jsonb),
    'asked_me', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'from', f.name, 'from_id', t.team_member_id,
                            'note', t.note, 'status', t.status, 'at', t.created_at, 'closed_at', t.closed_at)
                            order by (t.status = 'open') desc, t.created_at desc)
                            from (select * from public.health_talks x where x.with_id = m.id and x.status <> 'withdrawn'
                                   order by (x.status = 'open') desc, x.created_at desc limit 20) t
                            join public.team_members f on f.id = t.team_member_id), '[]'::jsonb),
    'colleagues', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'staff_code', t.staff_code)
                              order by t.staff_code nulls last, t.name)
                              from public.team_members t where t.active and t.id <> m.id), '[]'::jsonb));
end $$;

create or replace function public.personnel_mine()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g jsonb;
begin
  g := public.mine_gate('personnel');
  if g is not null then return g; end if;
  return public.personnel_json((public.ops_me()).id, false);
end $$;

create or replace function public.personnel_file_member(p_member uuid)
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me public.team_members;
begin
  me := public.ops_me();
  if me.id is null then return null; end if;
  if p_member is null then
    if public.mine_gate('personnel') is not null then return null; end if;
    return me.id;
  end if;
  if not public.ops_granted('team.personnel', 'work') then return null; end if;
  if not exists (select 1 from public.team_members t where t.id = p_member and t.erased_at is null) then return null; end if;
  return p_member;
end $$;

create or replace function public.personnel_save_mine(p_data jsonb, p_consent boolean, p_name text, p_expected timestamptz)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare g jsonb; me public.team_members; r public.personnel_records; c jsonb; miss text[];
        v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); what text;
begin
  g := public.mine_gate('personnel');
  if g is not null then return g; end if;
  me := public.ops_me();
  c := public.personnel_clean(public.personnel_kept(me.id, p_data));
  if c ? 'error' then return c; end if;
  miss := public.personnel_missing(c -> 'data');
  if cardinality(miss) > 0 then return jsonb_build_object('error', 'incomplete', 'missing', to_jsonb(miss)); end if;
  if not coalesce(p_consent, false) then return jsonb_build_object('error', 'no-consent'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 then return jsonb_build_object('error', 'bad-name'); end if;
  insert into public.personnel_records (team_member_id) values (me.id) on conflict (team_member_id) do nothing;
  select * into r from public.personnel_records where team_member_id = me.id for update;
  if p_expected is not null and r.updated_at > p_expected + interval '1 millisecond' then
    return jsonb_build_object('error', 'stale', 'record', public.personnel_json(me.id, false));
  end if;
  what := public.personnel_changed(r.data, c -> 'data');
  update public.personnel_records set data = c -> 'data', consent_at = now(), declared_name = v_name,
         declared_at = now(), updated_at = now(), updated_by = me.id
   where team_member_id = me.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, 'colleague'), 'team.edited', me.name,
          'Employee record submitted' || coalesce(': ' || what, ''));
  return public.personnel_json(me.id, false);
end $$;

create or replace function public.personnel_revealed(p_member uuid, p_field text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members; t public.team_members; g jsonb; v_label text; v_line text;
begin
  if p_member is null then
    g := public.mine_gate('personnel');
    if g is not null then return g; end if;
    me := public.ops_me();
    t := me;
  else
    if not public.ops_granted('team.personnel', 'work') then return jsonb_build_object('error', 'denied'); end if;
    me := public.ops_me();
    select * into t from public.team_members x where x.id = p_member;
    if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_field is null or not (p_field = any (public.personnel_hidden())) then
    return jsonb_build_object('error', 'bad-field');
  end if;
  v_label := public.personnel_fields() -> p_field ->> 1;
  v_line := v_label || ' shown';
  if not exists (select 1 from public.activity_log a
                  where a.action = 'team.revealed' and a.actor_id = me.id and a.member_id = t.id and a.detail = v_line
                    and a.created_at > now() - interval '1 minute') then
    insert into public.activity_log (actor, actor_id, action, subject, member_id, detail)
    values (me.name, me.id, 'team.revealed', t.name, t.id, v_line);
  end if;
  -- The value itself, answered only here, each time filed above.
  return jsonb_build_object('ok', true,
    'value', (select r.data ->> p_field from public.personnel_records r where r.team_member_id = t.id));
end $$;

create or replace function public.my_letters()
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare
  me public.team_members;
  g jsonb;
begin
  g := public.mine_gate('register');
  if g is not null then return g; end if;
  me := public.ops_me();
  return jsonb_build_object('letters', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', d.id, 'serial', d.serial, 'kind', d.kind, 'family', d.family, 'title', d.title,
             'salutation', d.salutation, 'closing', d.closing, 'recipient', d.recipient, 'body', d.body,
             'languages', d.languages, 'signatory', d.signatory, 'signed', d.signed, 'issued_at', d.issued_at,
             'source', d.source, 'file_url', d.file_url, 'shared_at', d.shared_at,
             'void', d.voided_at is not null)
           order by coalesce(d.issued_at, d.created_at::date) desc, d.created_at desc)
      from public.documents d
     where d.member_id = me.id and d.family = 'hr' and d.shared_at is not null
       and not exists (select 1 from public.documents n where n.replaces = d.id and n.voided_at is null)), '[]'::jsonb));
end $$;

/* Functions a module's page calls that ask neither allowed() nor
   ops_granted(): refused while their module is off. */
create or replace function public.perf_rewards_mine()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_id text;
begin
  if not public.module_on('performance') then return jsonb_build_object('error', 'module-off'); end if;
  v_me := public.ops_me();
  if v_me.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if public.perf_guarded(v_me.id) and not public.perf_code_fresh() then
    return jsonb_build_object('error', 'code-needed');
  end if;
  v_id := v_me.id::text;
  return jsonb_build_object(
    'quarters', coalesce((
      select jsonb_agg(jsonb_build_object('quarter', rw.period, 'word', rw.snapshot ->> 'word',
               'confirmed_at', rw.confirmed_at, 'me', me_row - 'rank', 'rules', rw.snapshot -> 'rules',
               'individual', jsonb_build_object('winners', rw.snapshot -> 'individual' -> 'winners',
                                                'reason', rw.snapshot -> 'individual' -> 'reason'),
               'department', (select jsonb_build_object('department', d ->> 'department', 'total', d -> 'total',
                                       'grade', d -> 'grade', 'won', d -> 'won', 'share', d -> 'share')
                                from jsonb_array_elements(rw.snapshot -> 'departments') d
                               where d -> 'members' ? v_id limit 1))
             order by rw.period desc)
        from public.perf_rewards rw
        cross join lateral (select p as me_row from jsonb_array_elements(rw.snapshot -> 'people') p
                             where p ->> 'team_member_id' = v_id limit 1) mine
       where rw.kind = 'quarter'), '[]'::jsonb),
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object('period', rw.period, 'word', rw.snapshot ->> 'word',
               'confirmed_at', rw.confirmed_at, 'me', me_row, 'rules', rw.snapshot -> 'rules',
               'bonus_open', rw.snapshot -> 'bonus' -> 'open', 'trip_open', rw.snapshot -> 'trip' -> 'open')
             order by rw.period desc)
        from public.perf_rewards rw
        cross join lateral (select p as me_row from jsonb_array_elements(rw.snapshot -> 'people') p
                             where p ->> 'team_member_id' = v_id limit 1) mine
       where rw.kind = 'period'), '[]'::jsonb),
    'flex', coalesce((
      select jsonb_agg(jsonb_build_object('period', f.fx ->> 'period', 'month', f.fx ->> 'month',
               'next_month', f.fx ->> 'next_month', 'unlocked', f.fx -> 'unlocked',
               'eligible', (select p -> 'eligible' from jsonb_array_elements(f.fx -> 'people') p
                             where p ->> 'team_member_id' = v_id limit 1))
             order by f.pd desc)
        from (select r.period as pd, public.perf_flex_calc(r.period) as fx
                from public.perf_reviews r
               where r.team_member_id = v_me.id and r.status = 'final') f
       where (f.fx ->> 'decided')::boolean
         and exists (select 1 from jsonb_array_elements(f.fx -> 'people') p where p ->> 'team_member_id' = v_id)), '[]'::jsonb),
    'commissions', coalesce((
      select jsonb_agg(x.j - 'created_by' - 'removed_at' - 'name' - 'staff_code' order by x.mo desc, x.ca desc)
        from (select public.perf_commission_json(c) as j, c.month as mo, c.created_at as ca
                from public.perf_commissions c
               where c.team_member_id = v_me.id and c.removed_at is null) x
       where x.j ->> 'state' <> 'pending'), '[]'::jsonb));
end $$;

create or replace function public.handbook_ack(p_doc uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.handbook_docs;
  r  public.handbook_reads;
begin
  if not public.module_on('handbook') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.handbook_docs h where h.id = p_doc and h.archived_at is null;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into r from public.handbook_reads x
   where x.member_id = me.id and x.doc_id = d.id and x.version_no = d.current_version for update;
  if r.opened_at is null then return jsonb_build_object('error', 'not-opened'); end if;
  if r.acked_at is null then
    update public.handbook_reads x set acked_at = now()
     where x.member_id = me.id and x.doc_id = d.id and x.version_no = d.current_version;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.handbook_opened(p_doc uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.handbook_docs;
begin
  if not public.module_on('handbook') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.handbook_docs h where h.id = p_doc and h.archived_at is null;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  insert into public.handbook_reads (member_id, doc_id, version_no, opened_at)
  values (me.id, d.id, d.current_version, now())
  on conflict (member_id, doc_id, version_no) do update
    set opened_at = coalesce(public.handbook_reads.opened_at, excluded.opened_at);
  return jsonb_build_object('ok', true, 'version', d.current_version);
end $$;

create or replace function public.hiring_decide_by_suggest()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if not public.module_on('hiring') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'at', public.hiring_decide_by_at(now(), null), 'latest', public.hiring_decide_by_at(now(), 30),
    'days', coalesce(public.app_setting('hiring_decision_days', (now() at time zone public.agency_tz())::date)::int, 7));
end $$;

create or replace function public.creator_bill_auto_ok(p_option uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_state text;
begin
  if not public.module_on('campaigns') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.creator_bill_auto_on() then return jsonb_build_object('error', 'auto-off'); end if;
  select o.state into v_state from public.campaign_options o where o.id = p_option;
  if v_state is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_state <> 'completed' then return jsonb_build_object('error', 'not-completed'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.reset_creator_code(p_creator uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  fresh text;
begin
  if not public.module_on('campaigns') then return jsonb_build_object('error', 'module-off'); end if;
  if not public.is_team() then
    return jsonb_build_object('error', 'not-allowed');
  end if;
  fresh := public.new_creator_code();
  update creators set access_code = fresh, code_issued_at = now() where id = p_creator;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('code', fresh);
end $$;

create or replace function public.bukku_send_sent(p_kind text, p_id uuid, p_code text, p_contact bigint)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if not public.module_on('bukku') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  update public.bukku_send_claims c
     set sent_code = coalesce(left(nullif(btrim(coalesce(p_code, '')), ''), 40), c.sent_code),
         made_contact = coalesce(p_contact, c.made_contact)
   where c.kind = p_kind and c.record_id = p_id and c.claimed_by = me.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.bukku_send_release(p_kind text, p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if not public.module_on('bukku') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  update public.bukku_send_claims c set claimed_at = null, sent_code = null, made_contact = null
   where c.kind = p_kind and c.record_id = p_id and c.claimed_by = me.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.meeting_message_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t public.meeting_message_template;
begin
  if not public.module_on('ops') then return jsonb_build_object('error', 'module-off'); end if;
  if (public.ops_me()).id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.meeting_message_template x where x.id = 1;
  return jsonb_build_object('ok', true, 'body', t.body, 'updated_at', t.updated_at,
    'updated_by', (select m.name from public.team_members m where m.id = t.updated_by));
end $$;

create or replace function public.override_service_state(p_service uuid, p_state text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who text := lower(auth.jwt() ->> 'email');
  cs  public.client_services%rowtype;
  cl  public.clients%rowtype;
  adm boolean;
begin
  if not public.module_on('clients') then return jsonb_build_object('error', 'module-off'); end if;
  select coalesce(t.is_admin, t.role = 'admin', false) into adm
    from public.team_members t where t.auth_user_id = auth.uid() and t.active limit 1;
  if not coalesce(adm, false) then return jsonb_build_object('error', 'not-allowed'); end if;
  if p_state not in ('enquired', 'quoted', 'confirmed') then
    return jsonb_build_object('error', 'bad-state');
  end if;
  if coalesce(btrim(p_reason), '') = '' then return jsonb_build_object('error', 'reason-required'); end if;
  select * into cs from public.client_services where id = p_service and archived_at is null;
  if cs.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if cs.state = p_state then return jsonb_build_object('ok', true, 'repeat', true); end if;
  update public.client_services set state = p_state where id = p_service;
  select * into cl from public.clients where id = cs.client_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (who, 'service.override', cl.name,
          cs.label || ' · ' || cs.state || ' to ' || p_state || ' · ' || btrim(p_reason));
  return jsonb_build_object('ok', true);
end $$;

/* The Handbook has nothing due while it is off. */
create or replace function public.handbook_due()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.module_on('handbook') then return jsonb_build_object('ok', true, 'due', '[]'::jsonb); end if;
  if me.is_admin or me.role = 'admin' or coalesce(me.system, false) then
    return jsonb_build_object('ok', true, 'due', '[]'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'due', coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'version', d.current_version,
             'opened', r.opened_at is not null) order by d.title)
      from public.handbook_docs d
      left join public.handbook_reads r
        on r.member_id = me.id and r.doc_id = d.id and r.version_no = d.current_version
     where d.required and d.archived_at is null
       and (d.current_version > 0 or d.link_url is not null)
       and r.acked_at is null), '[]'::jsonb));
end $$;

create or replace function public.hiring_mail_gate(p_kinds text[])
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (public.is_team() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then jsonb_build_object('error', 'denied')
    when not public.module_on('hiring') then jsonb_build_object('error', 'module-off')
    else jsonb_build_object('ok', true, 'auto', public.auto_send_on('email'),
      'hand', case when public.is_team() then public.send_ok('email') else false end,
      'tpl', coalesce((select jsonb_object_agg(t.kind, jsonb_build_object('on', t.on_send, 'subject', t.subject, 'body', t.body))
        from public.hiring_email_templates t where t.kind = any (coalesce(p_kinds, '{}'::text[]))), '{}'::jsonb)) end
$$;

create or replace function public.wa_templates_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or (public.ops_me()).id is null then jsonb_build_object('error', 'denied')
    when not public.module_on('whatsapp') then jsonb_build_object('error', 'module-off')
    else jsonb_build_object('templates', coalesce((select jsonb_agg(jsonb_build_object(
      'purpose', t.purpose, 'name', t.name, 'lang', t.lang, 'params', t.params, 'active', t.active,
      'set_by', t.set_by, 'set_at', t.set_at) order by array_position(array['report', 'feedback', 'reminder', 'creator'], t.purpose))
      from public.wa_templates t), '[]'::jsonb)) end
$$;

/* The switch, asked by the Handbook's policies (as the caller) and by the
   edge functions (_shared/module.ts, as the service role). */
grant execute on function public.module_on(text) to authenticated, service_role;

/* The Handbook's documents and versions, read by every colleague while it is on. */
drop policy if exists handbook_docs_read on public.handbook_docs;
create policy handbook_docs_read on public.handbook_docs for select to authenticated using (public.is_team() and public.module_on('handbook'));
drop policy if exists handbook_versions_read on public.handbook_versions;
create policy handbook_versions_read on public.handbook_versions for select to authenticated using (public.is_team() and public.module_on('handbook'));

-- END OF MODULES ON THE SERVER ---------------------------------------------

select public.functions_tidy();
