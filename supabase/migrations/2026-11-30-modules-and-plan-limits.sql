-- ===========================================================================
-- MODULES AND PLAN LIMITS (2026-11-30)
-- ===========================================================================
-- WHY: multi-company release 2 (the user, 30 Nov): each company runs its own
-- copy of the portal and the agency keeping its code signs in with the System account. A copy
-- may run without some of the console's sections, and its plan names how
-- much of the paid services it may use. The System account alone switches a
-- module and records the plan's limits (Settings › System).
--
-- WHAT CHANGES
--   * `portal_modules (key, label, sort, needs, is_on, set_by, set_at)`: one
--     row a module that may be switched off, every one on. `needs` is the
--     modules it cannot run without, held as data: switching one on switches
--     on what it needs; switching off one that others need asks first,
--     naming them, and then switches them off with it. The Dashboard,
--     Analytics, the Activity record and Team are never switched off and
--     hold no row: each shows only the modules that are on.
--   * `plan_limits (key, label, sort, value, set_by, set_at)`: voice
--     screening minutes a month, Assistant questions a month, active
--     colleagues. A null value is no limit. Recorded and shown only; nothing
--     enforces them yet.
--   * `module_of(access key)` names the module an access key belongs to
--     (`team.hiring` Hiring, `ops.outstation` Outstation, `activity.reports`
--     Reports); `module_on(module)` is true unless its row says off. Both are
--     closed to callers.
--   * `allowed()` and `ops_granted()` answer false for a key whose module is
--     off, before any admin's answer: every policy and function that asks
--     either refuses that module's reads and writes, the admin's and the
--     System account's alike. `health_check()` (Health's team read) answers
--     `module-off`, `health_mine()` and `bukku_ready()` refuse `module-off`.
--   * `modules_read()`: every colleague is answered the switches (`on`); the
--     System account also the modules, their needs and the plan's limits.
--   * `module_set(p_key, p_on, p_confirm)` and `plan_limit_set(p_key,
--     p_value)`: the System account's alone (`team_members.system`, the
--     caller's own row), re-checked here; each change filed `team.changed`
--     under Features or Plan limits.
--
-- ORDER: this file (connector), then the pages. Every module is on, so the
-- live portal changes nothing at either step. An old open tab never asks
-- `modules_read`; it draws every section as before and meets the
-- database's refusal on a module only once a System account switches one
-- off. Safe to run twice: the seed adds missing rows and never turns a
-- module back on or clears a limit.
--
-- ROLLBACK: `allowed()` from ACCESS CLEAN-UP, `ops_granted()` from its last
-- band before this one, `health_check()`, `health_mine()` and
-- `bukku_ready()` from theirs (each restated without its `module_on` line);
-- then `drop function public.module_set(text, boolean, boolean),
-- public.plan_limit_set(text, integer), public.modules_read(),
-- public.module_on(text), public.module_of(text);` and
-- `drop table public.portal_modules, public.plan_limits;`.
-- ===========================================================================

-- MODULES AND PLAN LIMITS ----------------------------------------------------

create table if not exists public.portal_modules (
  key    text primary key,
  label  text not null,
  sort   integer not null default 0,
  needs  text[] not null default '{}',
  is_on  boolean not null default true,
  set_by uuid references public.team_members(id) on delete set null,
  set_at timestamptz
);
alter table public.portal_modules enable row level security;
revoke all on public.portal_modules from public, anon, authenticated;

create table if not exists public.plan_limits (
  key    text primary key,
  label  text not null,
  sort   integer not null default 0,
  value  integer check (value is null or value between 0 and 10000000),
  set_by uuid references public.team_members(id) on delete set null,
  set_at timestamptz
);
alter table public.plan_limits enable row level security;
revoke all on public.plan_limits from public, anon, authenticated;

/* A first run: a missing module is added on; one already held keeps its
   switch. Its name, place and needs follow this list. */
insert into public.portal_modules (key, label, sort, needs) values
  ('ops',         'My Work',        10, '{clients}'),
  ('review',      'Content Review', 20, '{clients}'),
  ('scripts',     'Video Scripts',  30, '{clients}'),
  ('reports',     'Reports',        40, '{clients}'),
  ('whatsapp',    'Messages',       50, '{}'),
  ('clients',     'Clients',        60, '{}'),
  ('campaigns',   'Creators',       70, '{clients}'),
  ('suppliers',   'Suppliers',      80, '{}'),
  ('register',    'Documents',      90, '{}'),
  ('services',    'Services',      100, '{clients}'),
  ('links',       'Short Links',   110, '{}'),
  ('hiring',      'Hiring',        120, '{}'),
  ('health',      'Health',        130, '{}'),
  ('personnel',   'Personnel',     140, '{}'),
  ('performance', 'Performance',   150, '{}'),
  ('handbook',    'Handbook',      160, '{}'),
  ('outstation',  'Outstation',    170, '{ops}'),
  ('bukku',       'Bukku',         180, '{clients}')
on conflict (key) do update set label = excluded.label, sort = excluded.sort, needs = excluded.needs;

insert into public.plan_limits (key, label, sort) values
  ('voice_minutes_month',   'Voice screening minutes per month', 10),
  ('agent_questions_month', 'Assistant questions per month',     20),
  ('active_colleagues',     'Active colleagues',               30)
on conflict (key) do update set label = excluded.label, sort = excluded.sort;

/* The module an access key belongs to; a key of no module (Team, the
   Dashboard, the switches) names itself and is always on. */
create or replace function public.module_of(p_key text)
returns text language sql immutable set search_path = public as $$
  select case
    when k = 'team.hiring' then 'hiring'
    when k = 'team.personnel' then 'personnel'
    when k in ('team.performance', 'team.perfadmin') then 'performance'
    when k = 'team.handbook' then 'handbook'
    when k = 'ops.outstation' then 'outstation'
    when k = 'activity.hr' then 'register'
    when k like 'activity.%' then split_part(k, '.', 2)
    else split_part(k, '.', 1) end
  from (select lower(coalesce(p_key, '')) k) x
$$;
revoke all on function public.module_of(text) from public, anon, authenticated;

create or replace function public.module_on(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select m.is_on from public.portal_modules m where m.key = p_key), true)
$$;
revoke all on function public.module_on(text) from public, anon, authenticated;

create or replace function public.allowed(p_section text, p_level text)
returns boolean
language plpgsql security definer stable set search_path = public as $$
declare
  t public.team_members;
  k text := lower(coalesce(p_section, ''));
  sv text;
  lv text;
begin
  /* A module switched off (MODULES AND PLAN LIMITS) is refused to everyone. */
  if not public.module_on(public.module_of(k)) then return false; end if;
  select * into t from public.team_members x
    where x.auth_user_id = auth.uid() and x.active
      and (x.access_until is null or x.is_admin or x.role = 'admin'
           or public.team_access_ends(x.access_until, x.access_until_time) > now())
    limit 1;
  if t.id is null then return false; end if;
  if t.is_admin or t.role = 'admin' then return true; end if;
  if not public.team_place_ok(false, t.id) then return false; end if;
  /* Sensitive details (GROUP SWITCHES, 2026-11-17). A part that widens its
     section (granted, the access_keys rows of that tier) is never capped. */
  if k in ('clients.billing', 'campaigns.pay', 'suppliers.pay') and not t.sensitive_on then return false; end if;
  lv := t.access ->> k;
  if position('.' in k) > 0 then
    sv := t.access ->> split_part(k, '.', 1);
    if k in ('campaigns.pay', 'suppliers.pay') or lv is null then lv := sv;
    elsif not exists (select 1 from public.access_keys a where a.key = k and a.tier = 'granted')
      and public.level_rank(lv) > public.level_rank(sv) then lv := sv;
    end if;
  end if;
  return public.level_rank(lv) >= public.level_rank(p_level);
end $$;
grant execute on function public.allowed(text, text) to authenticated;

create or replace function public.ops_granted(p_key text, p_level text)
returns boolean
language plpgsql security definer stable set search_path = public as $$
declare t public.team_members;
begin
  /* A module switched off (MODULES AND PLAN LIMITS) is refused to everyone. */
  if not public.module_on(public.module_of(p_key)) then return false; end if;
  select * into t from public.team_members
   where active and auth_user_id = auth.uid() limit 1;
  if t.id is null then return false; end if;
  if t.is_admin or t.role = 'admin' then return true; end if;
  if t.access_until is not null
     and public.team_access_ends(t.access_until, t.access_until_time) <= now() then return false; end if;
  if not public.team_place_ok(false, t.id) then return false; end if;
  /* Creator payments and supplier bank details follow their section where
     Sensitive details is on (GROUP SWITCHES, 2026-11-17). */
  if p_key in ('campaigns.pay', 'suppliers.pay') then
    return t.sensitive_on and public.level_rank(t.access ->> split_part(p_key, '.', 1)) >= public.level_rank(p_level);
  end if;
  return public.level_rank(t.access ->> p_key) >= public.level_rank(p_level);
end $$;
grant execute on function public.ops_granted(text, text) to authenticated;

create or replace function public.health_check(p_token text)
returns text
language plpgsql security definer set search_path = public as $$
declare m public.team_members; n integer;
begin
  if not public.module_on('health') then return 'module-off'; end if;
  m := public.ops_me();
  if m.id is null then return 'not-team'; end if;
  if not (m.is_admin or m.role = 'admin') then return 'denied'; end if;
  if not public.perf_code_set() then return 'no-code'; end if;
  update public.perf_unlocks set expires_at = now() + interval '15 minutes'
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and team_member_id = m.id and expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then return 'code-needed'; end if;
  return null;
end $$;
revoke all on function public.health_check(text) from public, anon, authenticated;

create or replace function public.health_mine()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; c public.health_consents; h date;
begin
  if not public.module_on('health') then return jsonb_build_object('error', 'module-off'); end if;
  g := public.perf_mine_gate();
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
revoke all on function public.health_mine() from public, anon, authenticated;
grant execute on function public.health_mine() to authenticated;

create or replace function public.bukku_ready()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when (public.ops_me()).id is null then jsonb_build_object('error', 'denied')
    when not public.module_on('bukku') then jsonb_build_object('error', 'module-off')
    else jsonb_build_object('ok', true, 'connected', exists (
      select 1 from public.job_beats b where b.job = 'bukku-nightly' and b.ran_at > now() - interval '3 days')) end
$$;
revoke all on function public.bukku_ready() from public, anon;
grant execute on function public.bukku_ready() to authenticated;

/* Which modules are on, for every colleague; the modules, their needs and
   the plan's limits for the System account alone. */
create or replace function public.modules_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true,
    'on', coalesce((select jsonb_object_agg(m.key, m.is_on) from public.portal_modules m), '{}'::jsonb),
    'system', coalesce(me.system, false))
    || case when not coalesce(me.system, false) then '{}'::jsonb else jsonb_build_object(
      'modules', coalesce((select jsonb_agg(jsonb_build_object('key', m.key, 'label', m.label, 'on', m.is_on,
          'needs', to_jsonb(m.needs), 'set_at', m.set_at, 'set_by', b.name) order by m.sort)
        from public.portal_modules m left join public.team_members b on b.id = m.set_by), '[]'::jsonb),
      'limits', coalesce((select jsonb_agg(jsonb_build_object('key', l.key, 'label', l.label, 'value', l.value,
          'set_at', l.set_at, 'set_by', b.name) order by l.sort)
        from public.plan_limits l left join public.team_members b on b.id = l.set_by), '[]'::jsonb)) end;
end $$;
revoke all on function public.modules_read() from public, anon;
grant execute on function public.modules_read() to authenticated;

/* Switch a module (the System account alone). On: with every module it
   needs. Off: a module others need is refused `needed`, naming them, until
   the caller confirms; then they go off with it. */
create or replace function public.module_set(p_key text, p_on boolean, p_confirm boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_keys text[];
  v_by   text[];
  v_on   boolean := coalesce(p_on, false);
begin
  if me.id is null or not coalesce(me.system, false) then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.portal_modules m where m.key = p_key) then
    return jsonb_build_object('error', 'bad-key');
  end if;
  if v_on then
    with recursive need(k) as (
      select p_key
      union
      select unnest(m.needs) from public.portal_modules m join need on m.key = need.k)
    select array_agg(m.key order by m.sort) into v_keys
      from need join public.portal_modules m on m.key = need.k where not m.is_on;
  else
    with recursive dep(k) as (
      select p_key
      union
      select m.key from public.portal_modules m join dep on dep.k = any (m.needs))
    select array_agg(m.key order by m.sort) into v_by
      from dep join public.portal_modules m on m.key = dep.k where m.is_on and m.key <> p_key;
    if v_by is not null and not coalesce(p_confirm, false) then
      return jsonb_build_object('error', 'needed', 'by', to_jsonb(v_by));
    end if;
    select array_agg(m.key order by m.sort) into v_keys
      from public.portal_modules m where m.is_on and (m.key = p_key or m.key = any (coalesce(v_by, '{}')));
  end if;
  if v_keys is null then return jsonb_build_object('ok', true, 'changed', '[]'::jsonb); end if;
  update public.portal_modules m set is_on = v_on, set_by = me.id, set_at = now() where m.key = any (v_keys);
  insert into public.activity_log (actor, action, subject, detail)
  select me.name, 'team.changed', 'Features',
         string_agg(m.label, ', ' order by m.sort) || ': ' || case when v_on then 'Off → On' else 'On → Off' end
    from public.portal_modules m where m.key = any (v_keys);
  return jsonb_build_object('ok', true, 'changed', to_jsonb(v_keys));
end $$;
revoke all on function public.module_set(text, boolean, boolean) from public, anon;
grant execute on function public.module_set(text, boolean, boolean) to authenticated;

/* Record one of the plan's limits (the System account alone); null is no
   limit. */
create or replace function public.plan_limit_set(p_key text, p_value integer)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_row public.plan_limits;
begin
  if me.id is null or not coalesce(me.system, false) then return jsonb_build_object('error', 'denied'); end if;
  select * into v_row from public.plan_limits l where l.key = p_key;
  if v_row.key is null then return jsonb_build_object('error', 'bad-key'); end if;
  if p_value is not null and (p_value < 0 or p_value > 10000000) then
    return jsonb_build_object('error', 'bad-value');
  end if;
  if v_row.value is not distinct from p_value then return jsonb_build_object('ok', true); end if;
  update public.plan_limits l set value = p_value, set_by = me.id, set_at = now() where l.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Plan limits',
          v_row.label || ': ' || coalesce(to_char(v_row.value, 'FM999,999,990'), 'No limit') || ' → ' ||
          coalesce(to_char(p_value, 'FM999,999,990'), 'No limit'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.plan_limit_set(text, integer) from public, anon;
grant execute on function public.plan_limit_set(text, integer) to authenticated;

-- END OF MODULES AND PLAN LIMITS ---------------------------------------------

select public.functions_tidy();
