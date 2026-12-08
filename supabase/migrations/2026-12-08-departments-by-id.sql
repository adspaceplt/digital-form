-- ===========================================================================
-- DEPARTMENTS BY ID (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026 (the departments audit, release 2, approved): the
-- departments are ONE list (Settings › Portal › Departments, `departments`)
-- and every other place links to it by its id. A colleague's department was
-- stored twice, on their row and on their access group (`team_roles`, through
-- `access_grid`), the two disagreeing for 3 of 14 active colleagues, and
-- `team_member_place` copied one onto the other; `perf_people.department`
-- was empty on every row.
-- LAYERS (DESIGN.md §7): identity (a department is its uuid; every reference
-- a foreign key, on delete restrict; the key stays a slug for display) and
-- presentation (the pages send and read the id).
-- WHAT IT CHANGES
--   * `departments.id` (uuid, primary key); `key` stays unique, read by
--     nothing as a link.
--   * A colleague's one department: `team_members.department_id`
--     (on delete restrict); `team_members.department` goes. Each active
--     colleague keeps their own value (3 mismatches against their group:
--     the person's value kept, QR's rule).
--   * `perf_dept_scores.department_id` (on delete restrict; the key is
--     quarter and department_id); `.department` goes.
--   * `perf_people.department` (empty on every row) goes.
--   * The access group carries no department: `team_roles.department` goes,
--     a grid group links to its cell by `team_roles.grid_cell`
--     (`access_grid.id`, on delete set null); `access_grid.department_id`
--     (on delete restrict) replaces `access_grid.department`. Placing a
--     colleague in a cell no longer writes their department.
--   * The Handbook's audience: `handbook_docs.department_id` (optional, on
--     delete restrict). A required file with an audience asks only that
--     department's colleagues (`handbook_due`, `handbook_acks`);
--     `handbook_audience_set(p_id, p_department)`, at `team.handbook` Work,
--     filed `handbook.edited` Department: All departments → {department}.
--   * Every function naming a department takes and answers its id:
--     `departments_list` (`id` beside the key), `department_save`,
--     `department_delete`, `department_set_active`,
--     `department_ac_code_set`, `perf_dept_save`, `access_cell_set`,
--     `team_member_place` (each a uuid where it took the key);
--     `access_grid_read`, `perf_quarter_calc`, `perf_quarter_confirm`,
--     `perf_json`, `perf_month`, `health_team`, `personnel_export`,
--     `hiring_make_colleague`, `welcome_kit_mine`,
--     `creator_pay_requests_notice`, `team_roles_grid_guard` read the id.
--     `department_delete` also deletes the department's grid cells and
--     their groups, refusing `in-use` where a colleague is in one of them
--     and `admin-only` where a group is not the caller's to delete.
--   * A delete request for a department names it by its id
--     (`delete_kinds`, and any request already made).
--   * The three My Work policies reading `ops_me()` are made again, so their
--     stored column list follows `team_members` without `department`.
-- ORDER: this file, then the pages at once (an open tab from before reads a
-- department as not set, and a save naming one is refused, until it is
-- reloaded). A confirmed quarter's snapshot keeps the key it was made with
-- (the page names it by its name, which the snapshot carries). Safe to run
-- twice.
-- ROLLBACK: add `department text` back to team_members, perf_people,
-- perf_dept_scores, team_roles and access_grid, filled from the ids
-- (`update … set department = d.key from departments d where d.id = …`),
-- restate each function above from schema.sql as it stood before this file,
-- then the pages from before. The ids may stay.

-- 1. The id. The key stays unique, a slug for display.
alter table public.departments add column if not exists id uuid not null default gen_random_uuid();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'departments_key_key' and conrelid = 'public.departments'::regclass) then
    alter table public.departments add constraint departments_key_key unique (key);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'departments_id_key' and conrelid = 'public.departments'::regclass) then
    alter table public.departments add constraint departments_id_key unique (id);
  end if;
end $$;

-- 2. Each reference by id, filled from the key it held.
alter table public.team_members add column if not exists department_id uuid references public.departments(id) on delete restrict;
alter table public.perf_dept_scores add column if not exists department_id uuid references public.departments(id) on delete restrict;
alter table public.access_grid add column if not exists department_id uuid references public.departments(id) on delete restrict;
alter table public.access_grid add column if not exists id uuid not null default gen_random_uuid();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'access_grid_id_key' and conrelid = 'public.access_grid'::regclass) then
    alter table public.access_grid add constraint access_grid_id_key unique (id);
  end if;
end $$;
alter table public.team_roles add column if not exists grid_cell uuid references public.access_grid(id) on delete set null;
alter table public.handbook_docs add column if not exists department_id uuid references public.departments(id) on delete restrict;

do $$ begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'team_members' and column_name = 'department') then
    update public.team_members t set department_id = d.id
      from public.departments d
     where d.key = t.department and t.department_id is null;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'perf_dept_scores' and column_name = 'department') then
    update public.perf_dept_scores s set department_id = d.id
      from public.departments d
     where d.key = s.department and s.department_id is null;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'access_grid' and column_name = 'department') then
    update public.access_grid g set department_id = d.id
      from public.departments d
     where d.key = g.department and g.department_id is null;
  end if;
  /* A grid group links to its cell, never to a department. */
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'team_roles' and column_name = 'department')
     and exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'access_grid' and column_name = 'department') then
    update public.team_roles r set grid_cell = g.id
      from public.access_grid g
     where r.grid_cell is null and r.jobs is not null and not coalesce(r.is_admin, false)
       and g.department = r.department and g.level = r.level;
  end if;
end $$;

-- 3. The guard reads the cell before the department goes from the group.
create or replace function public.team_roles_grid_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare g public.access_grid;
begin
  if new.jobs is null or coalesce(new.is_admin, false) then return new; end if;
  select * into g from public.access_grid x where x.id = new.grid_cell;
  if g.id is null
     or new.level is distinct from g.level
     or new.jobs is distinct from g.jobs
     or coalesce(new.ai_on, false) is distinct from g.ai_on
     or coalesce(new.email_on, false) is distinct from g.email_on
     or coalesce(new.whatsapp_on, false) is distinct from g.whatsapp_on
     or coalesce(new.client_scope, 'all') is distinct from g.client_scope
     or new.access is distinct from public.access_compose(new.jobs)
     or coalesce(new.sensitive_on, false) is distinct from
        (coalesce(new.jobs ->> 'client_money', 'none') <> 'none' or coalesce(new.jobs ->> 'payments', 'none') <> 'none') then
    raise exception 'grid-held' using errcode = '42501',
      hint = 'This group is a level of a department. Change it in Team › Access.';
  end if;
  return new;
end $$;
revoke all on function public.team_roles_grid_guard() from public, anon, authenticated;
drop trigger if exists team_roles_grid_guard on public.team_roles;
create trigger team_roles_grid_guard before insert or update on public.team_roles
  for each row execute function public.team_roles_grid_guard();

-- 4. The text columns go. One department a person, on their own row.
alter table public.team_members drop column if exists department;
alter table public.perf_people drop column if exists department;
alter table public.team_roles drop column if exists department;
alter table public.perf_dept_scores drop column if exists department;
alter table public.access_grid drop column if exists department;
alter table public.perf_dept_scores alter column department_id set not null;
alter table public.access_grid alter column department_id set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'perf_dept_scores_pkey' and conrelid = 'public.perf_dept_scores'::regclass) then
    alter table public.perf_dept_scores add constraint perf_dept_scores_pkey primary key (quarter, department_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'access_grid_pkey' and conrelid = 'public.access_grid'::regclass) then
    alter table public.access_grid add constraint access_grid_pkey primary key (department_id, level);
  end if;
  /* The id is the primary key once nothing links by the key. */
  if exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
              where c.conname = 'departments_pkey' and c.conrelid = 'public.departments'::regclass and a.attname = 'key')
     and not exists (select 1 from pg_constraint c
                      where c.confrelid = 'public.departments'::regclass and c.conindid = 'public.departments_pkey'::regclass) then
    alter table public.departments drop constraint departments_pkey;
    alter table public.departments add constraint departments_pkey primary key (id);
  end if;
end $$;

-- 5. Every reference a foreign key: a department named anywhere is never deleted.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_members_department_id_fkey') then
    alter table public.team_members add constraint team_members_department_id_fkey
      foreign key (department_id) references public.departments(id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'perf_dept_scores_department_id_fkey') then
    alter table public.perf_dept_scores add constraint perf_dept_scores_department_id_fkey
      foreign key (department_id) references public.departments(id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'access_grid_department_id_fkey') then
    alter table public.access_grid add constraint access_grid_department_id_fkey
      foreign key (department_id) references public.departments(id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'handbook_docs_department_id_fkey') then
    alter table public.handbook_docs add constraint handbook_docs_department_id_fkey
      foreign key (department_id) references public.departments(id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'team_roles_grid_cell_fkey') then
    alter table public.team_roles add constraint team_roles_grid_cell_fkey
      foreign key (grid_cell) references public.access_grid(id) on delete set null;
  end if;
end $$;
create index if not exists team_members_department_id_idx on public.team_members (department_id);

-- 6. The team list reads the id as it read the key.
grant select (department_id) on public.team_members to authenticated;

-- 7. My Work's policies read ops_me() afresh, its row now without the key.
drop policy if exists ops_work_sessions_read on public.ops_work_sessions;
create policy ops_work_sessions_read on public.ops_work_sessions
  for select to authenticated using (
    public.ops_may_see_task(task_id)
    and (team_member_id = (select id from public.ops_me())
         or public.ops_granted('ops.all', 'view')
         or public.ops_granted('ops.time', 'manage')));
drop policy if exists ops_notifications_read on public.ops_notifications;
create policy ops_notifications_read on public.ops_notifications
  for select to authenticated using (team_member_id = (select id from public.ops_me()));
drop policy if exists ops_notifications_mark on public.ops_notifications;
create policy ops_notifications_mark on public.ops_notifications
  for update to authenticated
  using (team_member_id = (select id from public.ops_me()))
  with check (team_member_id = (select id from public.ops_me()));

-- 8. A changed argument drops the one before (PostgREST cannot choose).
drop function if exists public.department_save(text, text, boolean, jsonb);
drop function if exists public.department_delete(text);
drop function if exists public.department_set_active(text, boolean);
drop function if exists public.department_ac_code_set(text, text);
drop function if exists public.perf_dept_save(text, date, text, jsonb);
drop function if exists public.access_cell_set(text, text, text, text);
drop function if exists public.team_member_place(uuid, text, text, text);

-- A delete asked for through a request names the department by its id.
update public.delete_kinds set id_arg = 'p_id', label_key = 'id'
 where kind = 'rpc:department_delete' and id_arg = 'p_key';
update public.delete_requests r set args = jsonb_build_object('p_id', d.id)
  from public.departments d
 where r.kind = 'rpc:department_delete' and r.args ? 'p_key' and d.key = r.args ->> 'p_key';

-- 9. The list and its edits, by id.
create or replace function public.departments_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'key', d.key, 'name', d.name, 'active', d.active, 'in_prize', d.in_prize,
      'criteria', coalesce(d.criteria, '[]'::jsonb), 'ac_code', d.ac_code,
      'members', (select count(*)::int from public.team_members t where t.department_id = d.id and t.active),
      'in_records', exists (select 1 from public.team_members t where t.department_id = d.id)
                    or exists (select 1 from public.perf_dept_scores s where s.department_id = d.id)
                    or exists (select 1 from public.handbook_docs h where h.department_id = d.id)
                    or exists (select 1 from public.team_roles r join public.access_grid g on g.id = r.grid_cell
                                 join public.team_members t on t.role = r.slug
                                where g.department_id = d.id))
      order by d.position, lower(d.name))
    from public.departments d), '[]'::jsonb);
end $$;
revoke all on function public.departments_list() from public, anon;
grant execute on function public.departments_list() to authenticated;

create or replace function public.department_save(p_id uuid, p_name text, p_in_prize boolean, p_criteria jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_old public.departments;
  v_crit jsonb;
  v_key text; v_base text; v_n int := 1;
  v_new uuid;
  v_moves text[] := '{}';
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if char_length(v_name) < 2 or char_length(v_name) > 40 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_id is not null then
    select * into v_old from public.departments d where d.id = p_id for update;
    if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if p_criteria is not null and jsonb_typeof(p_criteria) = 'array' and jsonb_array_length(p_criteria) > 0 then
    v_crit := public.department_criteria_ok(p_criteria);
    if v_crit is null then return jsonb_build_object('error', 'bad-criteria'); end if;
  end if;
  if coalesce(p_in_prize, false) and v_crit is null then return jsonb_build_object('error', 'criteria-needed'); end if;
  if v_old.id is null then
    v_base := left(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), '_'), 20);
    if v_base !~ '^[a-z]' then v_base := 'dept_' || v_base; end if;
    v_base := left(v_base, 20);
    if char_length(v_base) < 2 then v_base := 'dept'; end if;
    v_key := v_base;
    while exists (select 1 from public.departments d where d.key = v_key) loop
      v_n := v_n + 1; v_key := v_base || v_n;
    end loop;
    /* A name already held, in any case, is the unique index's to refuse
       (`departments_name_idx`). */
    begin
      insert into public.departments (key, name, active, in_prize, criteria, position, updated_at, updated_by)
      values (v_key, v_name, true, coalesce(p_in_prize, false), v_crit,
              coalesce((select max(d.position) from public.departments d), 0) + 1, now(),
              (select m.id from public.team_members m where m.id = v_me.id))
      returning id into v_new;
    exception when unique_violation then
      return jsonb_build_object('error', 'taken');
    end;
    insert into public.activity_log (actor, action, subject, detail)
    values (coalesce(v_me.name, 'admin'), 'team.changed', 'Departments',
      'Added: ' || v_name || case when coalesce(p_in_prize, false) then ' · in the department prize' else '' end);
    return jsonb_build_object('ok', true, 'id', v_new, 'key', v_key);
  end if;
  if v_old.name <> v_name then v_moves := v_moves || ('Name: ' || v_old.name || ' → ' || v_name); end if;
  if v_old.in_prize is distinct from coalesce(p_in_prize, false) then
    v_moves := v_moves || ('Department prize: ' || case when v_old.in_prize then 'In' else 'Out' end || ' → '
      || case when coalesce(p_in_prize, false) then 'In' else 'Out' end);
  end if;
  if v_old.criteria is distinct from v_crit then v_moves := v_moves || 'Criteria changed'::text; end if;
  if cardinality(v_moves) = 0 then return jsonb_build_object('ok', true, 'id', v_old.id, 'key', v_old.key); end if;
  begin
    update public.departments d set name = v_name, in_prize = coalesce(p_in_prize, false), criteria = v_crit,
           updated_at = now(), updated_by = (select m.id from public.team_members m where m.id = v_me.id)
     where d.id = v_old.id;
  exception when unique_violation then
    return jsonb_build_object('error', 'taken');
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Departments', v_old.name || ' · ' || array_to_string(v_moves, ' · '));
  return jsonb_build_object('ok', true, 'id', v_old.id, 'key', v_old.key);
end $$;
revoke all on function public.department_save(uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.department_save(uuid, text, boolean, jsonb) to authenticated;

/* A department goes only where nothing names it; its grid cells go with it
   once no colleague is in one of their groups. */
create or replace function public.department_delete(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.departments; v_n int;
begin
  if not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.departments d where d.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select count(*)::int into v_n from public.team_members t where t.department_id = p_id;
  if v_n > 0 or exists (select 1 from public.perf_dept_scores s where s.department_id = p_id)
     or exists (select 1 from public.handbook_docs h where h.department_id = p_id)
     or exists (select 1 from public.team_roles r join public.access_grid g on g.id = r.grid_cell
                  join public.team_members t on t.role = r.slug
                 where g.department_id = p_id) then
    return jsonb_build_object('error', 'in-use', 'members', v_n);
  end if;
  /* Its cells' groups hold nobody (above): they go with their cells, a
     group being an admin's to delete (team_roles_admin_guard). */
  begin
    delete from public.team_roles r
     where r.grid_cell in (select g.id from public.access_grid g where g.department_id = p_id);
  exception when insufficient_privilege then
    return jsonb_build_object('error', 'admin-only');
  end;
  delete from public.access_grid g where g.department_id = p_id;
  delete from public.departments d where d.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Departments', 'Removed: ' || v_old.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.department_delete(uuid) from public, anon;
grant execute on function public.department_delete(uuid) to authenticated;

create or replace function public.department_set_active(p_id uuid, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.departments;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.departments d where d.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.active = coalesce(p_on, false) then return jsonb_build_object('ok', true); end if;
  update public.departments d set active = coalesce(p_on, false), updated_at = now(),
         updated_by = (select m.id from public.team_members m where m.id = v_me.id)
   where d.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Departments',
    v_old.name || ' · ' || case when p_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.department_set_active(uuid, boolean) from public, anon;
grant execute on function public.department_set_active(uuid, boolean) to authenticated;

create or replace function public.department_ac_code_set(p_id uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.team_members; d public.departments; v text := nullif(upper(btrim(coalesce(p_code, ''))), '');
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  me := public.ops_me();
  select * into d from public.departments x where x.id = p_id for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v is not null and v !~ '^[A-Z0-9]{2,10}$' then return jsonb_build_object('error', 'bad-code'); end if;
  if v is not null and exists (select 1 from public.departments x where x.ac_code = v and x.id <> p_id) then
    return jsonb_build_object('error', 'taken');
  end if;
  if d.ac_code is not distinct from v then return jsonb_build_object('ok', true); end if;
  update public.departments x set ac_code = v, updated_at = now(), updated_by = me.id where x.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, 'admin'), 'team.changed', 'Departments',
          d.name || ' · AutoCount code: ' || coalesce(d.ac_code, 'not set') || ' → ' || coalesce(v, 'not set'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.department_ac_code_set(uuid, text) from public, anon;
grant execute on function public.department_ac_code_set(uuid, text) to authenticated;
-- 10. The grid by id. A group is its cell's; a colleague's department is
--     their own and placing them never writes it.
create or replace function public.access_grid_read()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.allowed('team', 'view') then
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'department', g.department_id, 'level', g.level, 'jobs', g.jobs,
                                                  'ai_on', g.ai_on, 'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on,
                                                  'client_scope', g.client_scope)
                               order by d.position, lower(d.name), g.level)
                from public.access_grid g join public.departments d on d.id = g.department_id), '[]'::jsonb)
  else null end
$$;
revoke all on function public.access_grid_read() from public, anon, authenticated;
grant execute on function public.access_grid_read() to authenticated;

create or replace function public.team_member_place(p_member uuid, p_department uuid, p_level text, p_set text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  g public.access_grid;
  r public.team_roles;
  was public.team_roles;
  v_dept public.departments;
  v_slug text;
  v_plus jsonb;
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into was from public.team_roles x where x.slug = m.role;
  if p_set is not null then
    select * into r from public.team_roles x where x.slug = p_set and x.jobs is null;
    if r.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  else
    if p_level is null or not exists (select 1 from public.levels l where l.key = p_level and l.active) then
      return jsonb_build_object('error', 'bad-level');
    end if;
    select * into v_dept from public.departments d where d.id = p_department;
    if v_dept.id is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into g from public.access_grid x where x.department_id = p_department and x.level = p_level;
    if g.id is null then return jsonb_build_object('error', 'no-cell'); end if;
    select * into r from public.team_roles x
     where x.jobs is not null and x.grid_cell = g.id
       and not coalesce(x.is_admin, false)
     order by x.position, x.slug limit 1;
    if r.slug is null then
      v_slug := v_dept.key || '-' || p_level;
      if exists (select 1 from public.team_roles x where x.slug = v_slug) then
        v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
      end if;
      insert into public.team_roles (slug, name, position, grid_cell, level, jobs, ai_on, email_on,
                                     whatsapp_on, client_scope, access, sensitive_on)
      values (v_slug, v_dept.name || ' · ' || coalesce((select l.name from public.levels l where l.key = p_level), p_level),
              coalesce((select max(x.position) from public.team_roles x), 0) + 1,
              g.id, g.level, g.jobs, g.ai_on, g.email_on, g.whatsapp_on, g.client_scope,
              public.access_compose(g.jobs),
              coalesce(g.jobs ->> 'client_money', 'none') <> 'none' or coalesce(g.jobs ->> 'payments', 'none') <> 'none')
      returning * into r;
    end if;
  end if;
  if r.slug = m.role then return jsonb_build_object('ok', true, 'same', true, 'role', r.slug); end if;
  /* An exception equal to the new cell is no exception; a set or Admin
     holds none. */
  v_plus := case when r.jobs is null then '{}'::jsonb else
    coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each_text(m.access_plus) e
               where e.value is distinct from coalesce(r.jobs ->> e.key, 'none')), '{}'::jsonb) end;
  if coalesce(r.client_scope, 'all') = 'own' and v_plus <> '{}'::jsonb
     and exists (select 1 from jsonb_each_text(public.access_compose(r.jobs || v_plus)) e
                  where (e.key = 'activity' or e.key like 'activity.%') and e.value <> 'none') then
    return jsonb_build_object('error', 'scope-activity');
  end if;
  update public.team_members x
     set role = r.slug, access_plus = v_plus
   where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name, 'Access: ' || coalesce(was.name, 'None') || ' → ' || r.name);
  return jsonb_build_object('ok', true, 'role', r.slug);
end $$;
revoke all on function public.team_member_place(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_member_place(uuid, uuid, text, text) to authenticated;
create or replace function public.access_cell_set(p_department uuid, p_level text, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  g public.access_grid;
  v_jobs jsonb;
  v_was text;
  v_dept text;
  n int;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_level is null or not exists (select 1 from public.levels l where l.key = p_level and l.active) then
    return jsonb_build_object('error', 'bad-level');
  end if;
  select d.name into v_dept from public.departments d where d.id = p_department;
  if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_key in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
               'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    if p_value is null or p_value not in ('none', 'view', 'work', 'manage')
       or (p_key = 'settings' and p_value not in ('none', 'manage'))
       or (p_key = 'hiring' and p_value not in ('none', 'work', 'manage')) then
      return jsonb_build_object('error', 'bad-value');
    end if;
  elsif p_key in ('ai_on', 'email_on', 'whatsapp_on') then
    if p_value is null or p_value not in ('on', 'off') then return jsonb_build_object('error', 'bad-value'); end if;
  elsif p_key = 'client_scope' then
    if p_value is null or p_value not in ('all', 'own') then return jsonb_build_object('error', 'bad-value'); end if;
  else
    return jsonb_build_object('error', 'bad-key');
  end if;

  insert into public.access_grid (department_id, level, jobs)
  values (p_department, p_level,
          '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "hiring": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb)
  on conflict (department_id, level) do nothing;
  select * into g from public.access_grid x where x.department_id = p_department and x.level = p_level for update;

  v_was := case p_key
    when 'ai_on' then case when g.ai_on then 'on' else 'off' end
    when 'email_on' then case when g.email_on then 'on' else 'off' end
    when 'whatsapp_on' then case when g.whatsapp_on then 'on' else 'off' end
    when 'client_scope' then g.client_scope
    else coalesce(g.jobs ->> p_key, 'none') end;
  if v_was = p_value then return jsonb_build_object('ok', true, 'same', true); end if;

  v_jobs := case when p_key in ('ai_on', 'email_on', 'whatsapp_on', 'client_scope') then g.jobs
                 else g.jobs || jsonb_build_object(p_key, p_value) end;
  begin
    update public.access_grid x
       set jobs = v_jobs,
           ai_on = case when p_key = 'ai_on' then p_value = 'on' else x.ai_on end,
           email_on = case when p_key = 'email_on' then p_value = 'on' else x.email_on end,
           whatsapp_on = case when p_key = 'whatsapp_on' then p_value = 'on' else x.whatsapp_on end,
           client_scope = case when p_key = 'client_scope' then p_value else x.client_scope end
     where x.department_id = p_department and x.level = p_level
    returning * into g;
    update public.team_roles r
       set jobs = g.jobs, ai_on = g.ai_on, email_on = g.email_on, whatsapp_on = g.whatsapp_on,
           client_scope = g.client_scope, access = public.access_compose(g.jobs),
           sensitive_on = coalesce(g.jobs ->> 'client_money', 'none') <> 'none'
                          or coalesce(g.jobs ->> 'payments', 'none') <> 'none',
           updated_at = now()
     where r.jobs is not null and r.grid_cell = g.id
       and not coalesce(r.is_admin, false);
    get diagnostics n = row_count;
  exception when others then
    if sqlerrm = 'scope-activity' then return jsonb_build_object('error', 'scope-activity'); end if;
    raise;
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_dept || ' · ' || coalesce((select l.name from public.levels l where l.key = p_level), p_level),
          public.access_job_word(p_key) || ': ' || public.access_value_word(v_was) || ' → ' || public.access_value_word(p_value));
  return jsonb_build_object('ok', true, 'groups', n,
    'cell', jsonb_build_object('id', g.id, 'department', g.department_id, 'level', g.level, 'jobs', g.jobs, 'ai_on', g.ai_on,
                               'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on, 'client_scope', g.client_scope));
end $$;
revoke all on function public.access_cell_set(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.access_cell_set(uuid, text, text, text) to authenticated;

-- 11. Performance, Personnel, Health, Hiring and the welcome kit read the id.
create or replace function public.perf_dept_save(p_token text, p_quarter date, p_department uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_err text; v_me public.team_members; v_q date; v_c jsonb; v_i integer; v_v jsonb; v_n numeric[] := '{}';
  v_max constant numeric[] := array[25, 25, 20, 15, 15]; v_was public.perf_dept_scores; v_crit boolean;
  v_changed jsonb := '[]'::jsonb; v_old numeric[];
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  /* The department prize is decided by an admin alone: a member scoring
     another department could swing it. */
  if not public.perf_is_admin() then return jsonb_build_object('error', 'admin-only'); end if;
  v_me := public.ops_me();
  v_q := date_trunc('quarter', p_quarter)::date;
  if v_q is null or v_q < date '2026-07-01' then return jsonb_build_object('error', 'before-first'); end if;
  if p_department is null or not exists (select 1 from public.departments k
                                          where k.id = p_department and k.active and k.in_prize) then
    return jsonb_build_object('error', 'bad-department');
  end if;
  /* Nobody scores their own department: its members share its prize. */
  if v_me.department_id is not distinct from p_department then
    return jsonb_build_object('error', 'own-department');
  end if;
  if exists (select 1 from public.perf_rewards where kind = 'quarter' and period = v_q) then
    return jsonb_build_object('error', 'confirmed');
  end if;
  v_c := p_payload -> 'criteria';
  if v_c is null or jsonb_typeof(v_c) <> 'array' then return jsonb_build_object('error', 'bad-payload'); end if;
  if jsonb_array_length(v_c) <> 5 then return jsonb_build_object('error', 'bad-payload'); end if;
  for v_i in 1..5 loop
    v_v := v_c -> (v_i - 1);
    if jsonb_typeof(v_v) <> 'number' then
      return jsonb_build_object('error', 'bad-score', 'index', v_i, 'max', v_max[v_i]);
    end if;
    if (v_v #>> '{}')::numeric not between 0 and v_max[v_i]
       or round((v_v #>> '{}')::numeric, 1) <> (v_v #>> '{}')::numeric then
      return jsonb_build_object('error', 'bad-score', 'index', v_i, 'max', v_max[v_i]);
    end if;
    v_n := v_n || (v_v #>> '{}')::numeric;
  end loop;
  v_crit := coalesce((p_payload ->> 'critical')::boolean, false);
  select * into v_was from public.perf_dept_scores where quarter = v_q and department_id = p_department for update;
  insert into public.perf_dept_scores (quarter, department_id, c1, c2, c3, c4, c5, critical, entered_by, updated_at)
  values (v_q, p_department, v_n[1], v_n[2], v_n[3], v_n[4], v_n[5], v_crit, v_me.id, now())
  on conflict (quarter, department_id) do update set
    c1 = excluded.c1, c2 = excluded.c2, c3 = excluded.c3, c4 = excluded.c4, c5 = excluded.c5,
    critical = excluded.critical, entered_by = excluded.entered_by, updated_at = now();
  v_old := array[v_was.c1, v_was.c2, v_was.c3, v_was.c4, v_was.c5];
  for v_i in 1..5 loop
    if v_old[v_i] is distinct from v_n[v_i] then
      v_changed := v_changed || jsonb_build_array(jsonb_build_object('key', 'c' || v_i, 'from', v_old[v_i], 'to', v_n[v_i]));
    end if;
  end loop;
  if v_was.critical is distinct from v_crit then
    v_changed := v_changed || jsonb_build_array(jsonb_build_object('key', 'critical', 'from', v_was.critical, 'to', v_crit));
  end if;
  if jsonb_array_length(v_changed) > 0 then
    perform public.perf_log(null, null, 'dept_scored',
      jsonb_build_object('key', v_q::text, 'department', p_department, 'changed', v_changed));
  end if;
  return public.perf_quarter(p_token, v_q);
end $$;
revoke all on function public.perf_dept_save(text, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.perf_dept_save(text, date, uuid, jsonb) to authenticated;

create or replace function public.perf_quarter_calc(p_quarter date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q date := date_trunc('quarter', p_quarter)::date;
  v_qe date := (date_trunc('quarter', p_quarter) + interval '3 months')::date;
  v_people jsonb; v_wins integer; v_each numeric; v_ind jsonb;
  v_depts jsonb; v_dwins integer; v_both boolean; v_why text; v_dp jsonb;
  v_open integer; v_missing integer; v_ended boolean := public.perf_today() >= (date_trunc('quarter', p_quarter) + interval '3 months')::date;
  v_ip numeric := public.perf_setting('prize_individual', date_trunc('quarter', p_quarter)::date);
  v_dpool numeric := public.perf_setting('prize_department', date_trunc('quarter', p_quarter)::date);
  v_dmin numeric := public.perf_setting('prize_department_min_total', date_trunc('quarter', p_quarter)::date);
begin
  with m as (
    select t.id as mid, t.name as mname, t.staff_code as mcode, t.department_id as mdept, t.active as mactive,
           public.perf_reviewed(t.id) as monlist, f.nmonths, f.nfinal, f.mean, f.emonth,
           (select count(*)::int from public.perf_reviews o
             where o.team_member_id = t.id and o.status <> 'final'
               and o.period >= v_q and o.period < v_qe) as nopen,
           exists (select 1 from public.perf_breaches b
                    where b.team_member_id = t.id and b.voided_at is null and b.severity = 4
                      and b.period >= v_q and b.period < v_qe) as ml4
      from public.team_members t
      cross join lateral (
        select count(*)::int as nmonths, (count(*) filter (where x.st = 'final'))::int as nfinal,
               round(avg((x.res ->> 'final')::numeric), 2) as mean,
               coalesce(bool_or(x.res ->> 'grade' = 'E'), false) as emonth
          from (select coalesce(r.result, public.perf_calc(r)) as res, r.status as st
                  from public.perf_reviews r
                 where r.team_member_id = t.id and r.status <> 'draft'
                   and r.period >= v_q and r.period < v_qe) x) f
     where f.nmonths > 0 or (t.active and public.perf_reviewed(t.id))
  ), e as (
    select m.*, array_remove(array[
             case when m.nmonths = 0 then 'no-month' end,
             case when m.emonth then 'e-month' end,
             case when m.ml4 then 'critical-breach' end,
             case when not m.mactive then 'inactive' end,
             case when not m.monlist then 'not-reviewed' end], null) as why
      from m
  ), w as (
    select e.*, cardinality(e.why) = 0 as ok,
           coalesce(cardinality(e.why) = 0
                    and e.mean = max(e.mean) filter (where cardinality(e.why) = 0) over (), false) as won
      from e
  ), p as (
    select w.*, count(*) filter (where w.won) over () as nwon,
           case when w.nmonths > 0 then rank() over (order by w.mean desc nulls last) end as mrank
      from w
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'team_member_id', p.mid, 'name', p.mname, 'staff_code', p.mcode, 'department', p.mdept,
           'active', p.mactive, 'reviewed', p.monlist, 'months', p.nmonths, 'finals', p.nfinal, 'open', p.nopen,
           'rank', p.mrank, 'average', p.mean,
           'grade', case when p.nmonths > 0 then public.perf_grade_at(p.mean, v_q) end,
           'e_month', p.emonth, 'l4', p.ml4, 'eligible', p.ok, 'reasons', to_jsonb(p.why),
           'prize', case when p.won then floor(v_ip * 100 / p.nwon) / 100 else 0 end)
         order by p.mean desc nulls last, p.mname), '[]'::jsonb),
         coalesce(max(p.nwon), 0)
    into v_people, v_wins
    from p;
  v_each := case when v_wins > 0 then floor(v_ip * 100 / v_wins) / 100 end;
  v_ind := jsonb_build_object('pool', v_ip, 'winners', v_wins, 'each', v_each,
    'paid', coalesce(v_each * v_wins, 0), 'remainder', v_ip - coalesce(v_each * v_wins, 0),
    'reason', case when v_wins = 0 then 'nobody-eligible' end);

  with d as (
    select k.id as dep, k.name as dname, k.criteria as dnames, s.c1, s.c2, s.c3, s.c4, s.c5, coalesce(s.critical, false) as crit,
           s.c1 + s.c2 + s.c3 + s.c4 + s.c5 as total, s.quarter is not null as entered,
           row_number() over (order by k.position, lower(k.name)) as ord
      from public.departments k
      left join public.perf_dept_scores s on s.quarter = v_q and s.department_id = k.id
     where k.active and k.in_prize
  ), x as (
    select d.*, bool_and(d.entered) over () as bothin,
           coalesce(d.total = max(d.total) over (), false) as istop
      from d
  ), y as (
    select x.*, (x.bothin and x.istop and x.total >= v_dmin and not x.crit) as won,
           coalesce((select array_agg(t.id order by t.name) from public.team_members t
                      where t.active and t.department_id = x.dep and public.perf_reviewed(t.id)), '{}'::uuid[]) as mems
      from x
  ), z as (
    select y.*, count(*) filter (where y.won) over () as nwon,
           case when y.won then floor((v_dpool * 100) / count(*) filter (where y.won) over ()) end as sharec
      from y
  )
  select jsonb_agg(jsonb_build_object(
           'department', z.dep, 'name', z.dname, 'names', coalesce(z.dnames, '[]'::jsonb), 'entered', z.entered,
           'criteria', case when z.entered then jsonb_build_array(z.c1, z.c2, z.c3, z.c4, z.c5) end,
           'total', z.total, 'grade', case when z.entered then public.perf_grade_at(z.total, v_q) end,
           'critical', z.crit, 'top', z.bothin and z.istop,
           'qualifies', z.entered and z.total >= v_dmin and not z.crit, 'won', z.won,
           'share', coalesce(z.sharec / 100, 0), 'members', to_jsonb(z.mems))
         order by z.ord),
         coalesce(max(z.nwon), 0), bool_and(z.bothin),
         case when bool_and(z.bothin) and max(z.nwon) = 0 then
           case when bool_or(z.istop and z.total >= v_dmin and z.crit) then 'critical-issue' else 'below-b' end end
    into v_depts, v_dwins, v_both, v_why
    from z;
  v_dp := jsonb_build_object('pool', v_dpool, 'winners', v_dwins,
    'paid', case when v_dwins > 0 then floor((v_dpool * 100) / v_dwins) * v_dwins / 100 else 0 end,
    'remainder', case when v_dwins > 0 then v_dpool - floor((v_dpool * 100) / v_dwins) * v_dwins / 100 else v_dpool end,
    'reason', case when v_depts is null then 'no-departments' when not v_both then 'scores-needed' else v_why end);

  -- a leaver's draft, which can never be released, holds nothing (audit 2026-11-15)
  select count(*)::int into v_open
    from public.perf_reviews r join public.team_members t on t.id = r.team_member_id
   where r.status <> 'final' and r.period >= v_q and r.period < v_qe
     and not (r.status = 'draft' and not t.active);
  select count(*)::int into v_missing
    from public.team_members t
    cross join generate_series(v_q, (v_qe - interval '1 month')::date, interval '1 month') g(mo)
   where t.active and public.perf_reviewed(t.id)
     and (g.mo + interval '1 month')::date <= public.perf_today()
     and date_trunc('month', t.created_at at time zone public.agency_tz())::date <= g.mo::date
     and not exists (select 1 from public.perf_reviews r where r.team_member_id = t.id and r.period = g.mo::date);

  return jsonb_build_object('quarter', v_q, 'word', public.perf_quarter_word(v_q),
    'ended', v_ended, 'provisional', not v_ended or v_open > 0 or v_missing > 0,
    'people', v_people, 'individual', v_ind,
    'departments', coalesce(v_depts, '[]'::jsonb), 'department_prize', v_dp,
    'open_months', v_open, 'missing_months', v_missing,
    'rules', jsonb_build_object('individual', v_ip, 'department', v_dpool, 'min_total', v_dmin,
      'grades', jsonb_build_object('A', public.perf_setting('grade_a', v_q), 'B', public.perf_setting('grade_b', v_q),
                                   'C', public.perf_setting('grade_c', v_q), 'D', public.perf_setting('grade_d', v_q))));
end $$;
revoke all on function public.perf_quarter_calc(date) from public, anon, authenticated;

create or replace function public.perf_quarter_confirm(p_token text, p_quarter date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_err text; v_me public.team_members; v_q date; v_snap jsonb; v_x jsonb; v_open integer;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  v_q := date_trunc('quarter', p_quarter)::date;
  if v_q is null or v_q < date '2026-07-01' then return jsonb_build_object('error', 'before-first'); end if;
  if exists (select 1 from public.perf_rewards where kind = 'quarter' and period = v_q) then
    return public.perf_quarter(p_token, v_q);
  end if;
  if public.perf_today() < (v_q + interval '3 months')::date then
    return jsonb_build_object('error', 'quarter-open');
  end if;
  select count(*)::int into v_open
    from public.perf_reviews r join public.team_members t on t.id = r.team_member_id
   where r.status <> 'final' and r.period >= v_q and r.period < (v_q + interval '3 months')::date
     and not (r.status = 'draft' and not t.active);
  if v_open > 0 then
    return jsonb_build_object('error', 'months-open', 'count', v_open);
  end if;
  if exists (select 1 from public.departments k
              where k.active and k.in_prize
                and not exists (select 1 from public.perf_dept_scores s where s.quarter = v_q and s.department_id = k.id)) then
    return jsonb_build_object('error', 'dept-scores-needed');
  end if;
  v_snap := public.perf_quarter_calc(v_q);
  insert into public.perf_rewards (kind, period, snapshot, confirmed_by) values ('quarter', v_q, v_snap, v_me.id)
  on conflict (kind, period) do nothing;
  -- two confirms at once: the second files and tells nobody (2026-11-24)
  if not found then return public.perf_quarter(p_token, v_q); end if;
  perform public.perf_log(null, null, 'quarter_confirmed', jsonb_build_object('key', v_q::text,
    'winners', v_snap -> 'individual' -> 'winners', 'departments', v_snap -> 'department_prize' -> 'winners'));
  for v_x in select * from jsonb_array_elements(v_snap -> 'people') loop
    if (v_x ->> 'active')::boolean then
      perform public.perf_notify((v_x ->> 'team_member_id')::uuid, 'perf.quarter',
        'Your ' || public.perf_quarter_word(v_q) || ' quarterly outcome is ready.',
        'perf.quarter.' || v_q || '.' || (v_x ->> 'team_member_id') || '.' || extract(epoch from now())::bigint);
    end if;
  end loop;
  return public.perf_quarter(p_token, v_q);
end $$;
revoke all on function public.perf_quarter_confirm(text, date) from public, anon;
grant execute on function public.perf_quarter_confirm(text, date) to authenticated;

create or replace function public.perf_json(r public.perf_reviews, p_full boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m public.team_members; pp public.perf_people; out jsonb;
begin
  select * into m from public.team_members where id = r.team_member_id;
  select * into pp from public.perf_people where team_member_id = r.team_member_id;
  out := jsonb_build_object(
    'id', r.id, 'team_member_id', r.team_member_id, 'period', r.period,
    'month', public.perf_month_word(r.period), 'status', r.status,
    'member', jsonb_build_object('name', m.name, 'staff_code', m.staff_code,
      'designation', m.designation, 'department', m.department_id,
      'role_family', m.role_family, 'runs_ads', coalesce(pp.runs_ads, false)),
    'scores', jsonb_build_object('output', r.s_output, 'accuracy', r.s_accuracy,
      'delivery', r.s_delivery, 'client', r.s_client, 'comms', r.s_comms,
      'initiative', r.s_initiative),
    'self', public.perf_self_json(r.team_member_id, r.period),
    'rates', jsonb_build_object('posting', r.r_posting, 'timeline', r.r_timeline,
      'satisfaction', r.r_satisfaction, 'pacing', r.r_pacing, 'sla', r.r_sla),
    'notes', r.notes, 'improvement', r.improvement, 'review_by', r.review_by,
    'evaluated_on', r.evaluated_on,
    'reward_step', r.reward_step, 'serial', r.serial,
    'reviewer', (select name from public.team_members where id = r.reviewer_id),
    'released_at', r.released_at, 'dispute_until', r.dispute_until,
    'dispute_open', r.status = 'released' and r.dispute_until > now()
                    and not exists (select 1 from public.perf_disputes d
                                     where d.review_id = r.id and d.version = r.version),
    'opened_at', case when r.opened_at >= r.released_at then r.opened_at end,
    'acknowledged_at', r.acknowledged_at, 'finalised_at', r.finalised_at,
    'finalised_by', (select name from public.team_members where id = r.finalised_by),
    'final_auto', r.status = 'final' and r.finalised_by is null,
    'version', r.version, 'rev', r.rev,
    'result', public.perf_calc(r),
    'breaches', public.perf_breaches_json(r.team_member_id, r.period, false),
    'disputes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'item', d.item, 'breach_id', d.breach_id, 'reason', d.reason,
        'breach_what', (select b.what from public.perf_breaches b where b.id = d.breach_id),
        'raised_at', d.raised_at, 'decision', d.decision, 'response', d.response,
        'before_value', d.before_value, 'after_value', d.after_value,
        'decided_by', (select name from public.team_members where id = d.decided_by),
        'decided_at', d.decided_at) order by d.raised_at)
        from public.perf_disputes d where d.review_id = r.id and d.version = r.version), '[]'::jsonb));
  if p_full then
    out := out || jsonb_build_object(
      'voided', (select coalesce(jsonb_agg(x), '[]'::jsonb)
                   from jsonb_array_elements(public.perf_breaches_json(r.team_member_id, r.period, true)) x
                  where x ->> 'voided_at' is not null),
      'ops', public.perf_ops_rate(r.team_member_id, r.period),
      'events', coalesce((select jsonb_agg(jsonb_build_object(
          'kind', e.kind, 'detail', e.detail, 'at', e.created_at,
          'by', coalesce((select name from public.team_members where id = e.actor_id), e.actor_email))
          order by e.created_at desc)
          from public.perf_events e
         where e.review_id = r.id
            or (e.review_id is null and e.kind = 'self.saved' and e.team_member_id = r.team_member_id
                and e.detail ->> 'period' = r.period::text)), '[]'::jsonb));
  end if;
  return out;
end $$;
revoke all on function public.perf_json(public.perf_reviews, boolean) from public, anon, authenticated;

create or replace function public.perf_month(p_token text, p_period date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare err text; m public.team_members; p date := date_trunc('month', p_period)::date;
begin
  err := public.perf_check(p_token, 'view');
  if err is not null then return jsonb_build_object('error', err); end if;
  m := public.ops_me();
  return jsonb_build_object(
    'period', p, 'month', public.perf_month_word(p),
    'people', coalesce((select jsonb_agg(x order by x ->> 'name') from (
      select jsonb_build_object(
        'team_member_id', t.id, 'name', t.name, 'staff_code', t.staff_code, 'active', t.active,
        'designation', t.designation,
        'department', t.department_id, 'role_family', t.role_family,
        'runs_ads', coalesce(pp.runs_ads, false),
        'reviewed', public.perf_reviewed(t.id),
        'breaches', (select count(*) from public.perf_breaches b
                      where b.team_member_id = t.id and b.period = p and b.voided_at is null),
        'review', case when r.id is null then null else jsonb_build_object(
          'id', r.id, 'status', r.status, 'result', public.perf_calc(r),
          'open_disputes', (select count(*) from public.perf_disputes d
                             where d.review_id = r.id and d.version = r.version and d.decision is null),
          'dispute_until', r.dispute_until) end) as x
        from public.team_members t
        left join public.perf_people pp on pp.team_member_id = t.id
        left join public.perf_reviews r on r.team_member_id = t.id and r.period = p
       where t.id <> m.id
         and (t.active or (r.id is not null and r.status <> 'draft'))) q), '[]'::jsonb));
end $$;
revoke all on function public.perf_month(text, date) from public, anon, authenticated;
grant execute on function public.perf_month(text, date) to authenticated;

create or replace function public.health_team(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; h date; e text; d date := public.health_today(); w0 date;
begin
  m := public.ops_me();
  e := public.health_check(p_token);
  if e is not null then return jsonb_build_object('error', e); end if;
  h := public.health_half(d);
  w0 := public.health_week(d) - 77;
  return jsonb_build_object('half', h, 'half_end', public.health_half_end(h), 'today', d,
    'people', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'staff_code', t.staff_code, 'designation', t.designation,
        'department', t.department_id, 'role', t.role,
        'consent', case when c.team_member_id is null then null else jsonb_build_object(
          'agreed_at', c.agreed_at, 'withdrawn_at', c.withdrawn_at,
          'current', c.wording >= public.health_wording_now()) end,
        'period', public.health_period(t.id, d) - 'current'
                  || jsonb_build_object('current', case when public.health_agreed(t.id)
                       then public.health_period(t.id, d) -> 'current' end),
        'moods', case when public.health_agreed(t.id) then coalesce((
            select jsonb_agg(public.health_mood_json(x) order by x.created_at desc)
              from (select * from public.health_moods k
                     where k.team_member_id = t.id and k.updated_at >= c.agreed_at
                     order by k.created_at desc limit 26) x), '[]'::jsonb) else '[]'::jsonb end,
        'checkins', case when public.health_agreed(t.id) then coalesce((
            select jsonb_agg(public.health_checkin_json(x) order by x.half desc)
              from (select * from public.health_checkins k
                     where k.team_member_id = t.id and k.updated_at >= c.agreed_at
                     order by k.half desc limit 12) x), '[]'::jsonb) else '[]'::jsonb end)
        order by t.staff_code nulls last, t.name)
        from public.team_members t
        left join public.health_consents c on c.team_member_id = t.id
       where t.active), '[]'::jsonb),
    /* What the team reads together never names a colleague: a week, or a
       band, of fewer than 3 check-ins is sent without its average. */
    'trend', (select jsonb_agg(jsonb_build_object('week', wk.w, 'n', coalesce(s.n, 0),
                'avg', case when coalesce(s.n, 0) >= 3 then s.avg end) order by wk.w)
                from generate_series(w0, public.health_week(d), interval '7 days') wk0(x)
                cross join lateral (select wk0.x::date as w) wk
                left join (select public.health_week(greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date)) as w,
                                  count(*)::integer as n, round(avg(k.mood), 1) as avg
                             from public.health_moods k
                             join public.health_consents c2 on c2.team_member_id = k.team_member_id
                             join public.team_members t2 on t2.id = k.team_member_id and t2.active
                            where public.health_agreed(k.team_member_id) and k.updated_at >= c2.agreed_at
                              and greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date) >= w0
                            group by 1) s on s.w = wk.w),
    'bands', (select jsonb_agg(jsonb_build_object('band', b.band, 'n', coalesce(s.n, 0),
                'avg', case when coalesce(s.n, 0) >= 3 then s.avg end) order by b.band)
                from (values (1), (2), (3)) b(band)
                left join (select case when k.load_minutes * 100.0 < k.cap_minutes * 50 then 1
                                       when k.load_minutes * 100.0 < k.cap_minutes * coalesce(public.app_setting('health_near_pct', d), 90) then 2
                                       else 3 end as band,
                                  count(*)::integer as n, round(avg(k.mood), 1) as avg
                             from public.health_moods k
                             join public.health_consents c2 on c2.team_member_id = k.team_member_id
                             join public.team_members t2 on t2.id = k.team_member_id and t2.active
                            where public.health_agreed(k.team_member_id) and k.updated_at >= c2.agreed_at
                              and k.cap_minutes > 0 and k.load_minutes is not null
                              and greatest(k.period_start, (k.created_at at time zone public.agency_tz())::date) >= w0
                            group by 1) s on s.band = b.band),
    'talks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'from', f.name, 'from_id', k.team_member_id, 'with', w.name, 'with_id', k.with_id,
        'status', k.status, 'at', k.created_at, 'closed_at', k.closed_at)
        order by (k.status = 'open') desc, k.created_at desc)
        from public.health_talks k
        join public.team_members f on f.id = k.team_member_id
        join public.team_members w on w.id = k.with_id
       where k.status <> 'withdrawn' and k.created_at > now() - interval '90 days'
         and public.health_agreed(k.team_member_id)), '[]'::jsonb));
end $$;
revoke all on function public.health_team(text) from public, anon, authenticated;
grant execute on function public.health_team(text) to authenticated;

create or replace function public.personnel_export(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; me public.team_members; rows jsonb; n integer; today date := public.personnel_today();
begin
  e := public.personnel_check(p_token);
  if e is not null then return jsonb_build_object('error', e); end if;
  me := public.ops_me();
  select coalesce(jsonb_agg(jsonb_build_object(
      'member', t.id, 'code', t.staff_code, 'name', t.name, 'designation', t.designation, 'email', t.email,
      'department', t.department_id, 'department_code', d.ac_code, 'active', t.active,
      'data', coalesce(r.data, '{}'::jsonb), 'join_date', r.join_date,
      'confirm_date', public.personnel_confirm_date(r.join_date, r.probation_months),
      'employee_status', r.employee_status, 'employee_type', r.employee_type, 'contract_end', r.contract_end,
      'superior_code', (select u.staff_code from public.team_members u where u.id = r.superior_id),
      'basic_rate', case
        when s.confirmed is not null and (public.personnel_confirm_date(r.join_date, r.probation_months) is null
             or public.personnel_confirm_date(r.join_date, r.probation_months) <= today) then s.confirmed
        else coalesce(s.probation, s.confirmed) end)
      order by t.staff_code nulls last, t.name), '[]'::jsonb), count(*)
    into rows, n
    from public.team_members t
    left join public.personnel_records r on r.team_member_id = t.id
    left join public.personnel_salaries s on s.team_member_id = t.id
    left join public.departments d on d.id = t.department_id
   where t.active and not coalesce(t.system, false) and t.removed_at is null;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, 'admin'), 'team.changed', 'AutoCount HRMS', 'Downloaded for AutoCount: ' || n || ' colleagues');
  return jsonb_build_object('ok', true, 'rows', rows,
    'settings', (select jsonb_object_agg(x.key, x.value) from public.personnel_settings x));
end $$;
revoke all on function public.personnel_export(text) from public, anon;
grant execute on function public.personnel_export(text) to authenticated;

create or replace function public.hiring_make_colleague(p_id uuid, p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  ctr public.hiring_docs;
  v jsonb := coalesce(p_values, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v->>'email', '')));
  v_role text := btrim(coalesce(v->>'role', ''));
  v_staff text := upper(btrim(coalesce(v->>'staff_code', '')));
  v_dept uuid;
  v_pos text := btrim(coalesce(v->>'designation', ''));
  v_pid uuid;
  v_day date;
  v_dm uuid;
  v_mobile text;
  v_type text;
  v_et public.employment_types;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  /* A sign-in is made as Add member makes one: Team Full Access too. */
  if not public.allowed('team', 'manage') then return jsonb_build_object('error', 'team-access'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.member_id is not null then return jsonb_build_object('ok', true, 'id', c.member_id, 'again', true); end if;
  select * into ctr from public.hiring_docs where candidate_id = c.id and kind = 'contract' and state = 'confirmed'
   order by confirmed_at desc limit 1;
  if ctr.id is null or not exists (select 1 from public.hiring_docs d where d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed') then
    return jsonb_build_object('error', 'not-ready');
  end if;
  begin
    v_day := nullif(v->>'first_day', '')::date;
    v_dm := nullif(v->>'dm', '')::uuid;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  v_dept := case when btrim(coalesce(v->>'department', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then btrim(v->>'department')::uuid end;
  if char_length(v_email) not between 5 and 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if not exists (select 1 from public.team_roles r where r.slug = v_role) then return jsonb_build_object('error', 'bad-role'); end if;
  if v_staff !~ '^[A-Z0-9]{3,8}$' then return jsonb_build_object('error', 'bad-staff'); end if;
  if not exists (select 1 from public.departments d where d.id = v_dept and d.active) then return jsonb_build_object('error', 'bad-department'); end if;
  -- A position of the list (POSITIONS AND LEVELS, 2026-12-08).
  if nullif(v->>'position_id', '') is not null then
    begin
      select x.id, x.name into v_pid, v_pos from public.positions x where x.id = (v->>'position_id')::uuid;
    exception when others then v_pid := null;
    end;
    if v_pid is null then return jsonb_build_object('error', 'bad-position'); end if;
  end if;
  if char_length(v_pos) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  if v_day is null or v_day < date '2023-08-14' or v_day > date '2099-12-31' then return jsonb_build_object('error', 'bad-day'); end if;
  if v_dm is null or not exists (select 1 from public.team_members t where t.id = v_dm and t.active) then return jsonb_build_object('error', 'bad-dm'); end if;
  if exists (select 1 from public.team_members t where lower(t.email) = v_email and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'email');
  end if;
  if exists (select 1 from public.team_members t where t.staff_code = v_staff and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'staff_code');
  end if;
  if exists (select 1 from public.team_members t where lower(t.name) = lower(c.name) and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'name');
  end if;
  v_mobile := case when char_length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) between 8 and 15 then btrim(c.phone) end;
  begin
    insert into public.team_members (name, email, role, staff_code, designation, position_id, department_id, mobile, active)
    values (c.name, v_email, v_role, v_staff, v_pos, v_pid, v_dept, v_mobile, true)
    returning id into v_id;
  exception
    when unique_violation then return jsonb_build_object('error', 'taken');
    when raise_exception or insufficient_privilege then return jsonb_build_object('error', 'refused', 'reason', sqlerrm);
  end;
  v_type := ctr.terms->>'type';
  select * into v_et from public.employment_types e where e.key = v_type;
  insert into public.personnel_records (team_member_id, join_date, employment_type_id, employee_status, employee_type, probation_months,
                                        contract_end, superior_id, updated_by)
  values (v_id, v_day, v_et.id, v_et.ac_status, v_et.ac_type,
    coalesce(nullif(ctr.terms->>'probation_months', '')::int, 0),
    nullif(ctr.terms->>'end', '')::date, v_dm, me.id)
  on conflict (team_member_id) do nothing;
  insert into public.team_welcome (member_id, first_day, dm_id, made_by) values (v_id, v_day, v_dm, me.id)
  on conflict (member_id) do nothing;
  insert into public.team_onboarding (member_id) values (v_id) on conflict (member_id) do nothing;
  update public.hiring_candidates set stage = 'hired', member_id = v_id, hired_at = now(), last_step_at = now(), updated_at = now()
   where id = c.id;
  perform public.hiring_log(c.id, 'candidate.hired', v_staff || ' · first day ' || public.register_day(v_day));
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.added', c.name, v_email || ' · ' || coalesce((select r.name from public.team_roles r where r.slug = v_role), v_role)
    || ' · made from a candidate');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.hiring_make_colleague(uuid, jsonb) from public, anon;
grant execute on function public.hiring_make_colleague(uuid, jsonb) to authenticated;

create or replace function public.welcome_kit_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  w public.team_welcome;
  dm public.team_members;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into w from public.team_welcome where member_id = me.id;
  if w.member_id is null or w.acked_at is not null then return jsonb_build_object('ok', true, 'due', false); end if;
  select * into dm from public.team_members where id = w.dm_id;
  return jsonb_build_object('ok', true, 'due', true, 'kit', jsonb_strip_nulls(jsonb_build_object(
    'name', me.name, 'first_day', w.first_day, 'staff_code', me.staff_code,
    'department_name', (select d.name from public.departments d where d.id = me.department_id),
    'designation', me.designation, 'email', me.email,
    'dm', case when dm.id is not null then jsonb_strip_nulls(jsonb_build_object('name', dm.name, 'mobile', dm.mobile)) end,
    'sections', (select k.sections from public.welcome_kit k where k.id = 1))));
end $$;
revoke all on function public.welcome_kit_mine() from public, anon;
grant execute on function public.welcome_kit_mine() to authenticated;

-- 12. A creator's payment details reach Marketing's colleagues by its id.
create or replace function public.creator_pay_requests_notice()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.creators;
begin
  if new.status is distinct from 'pending' then return null; end if;
  begin
    select * into c from public.creators x where x.id = new.creator_id;
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select tm.id, 'creator.details', 'Payment details to review · ' || coalesce(c.name, new.ref),
           new.ref || ' · Sent on the creator page',
           'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=payments&row=' || new.id,
           'creator.details:' || new.id || ':' || tm.id
      from public.team_members tm
     where tm.active and tm.removed_at is null and not coalesce(tm.system, false)
       and tm.department_id = (select d.id from public.departments d where d.key = 'marketing')
       and (tm.is_admin or tm.role = 'admin'
            or public.level_rank(coalesce(tm.access ->> 'campaigns.creators', tm.access ->> 'campaigns')) >= 1)
    on conflict (dedupe_key) do nothing;
  exception when others then
    return null;
  end;
  return null;
end $$;
revoke all on function public.creator_pay_requests_notice() from public, anon, authenticated;

-- 13. The Handbook's audience: a required file for one department asks
--     that department's colleagues alone.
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
       and (d.department_id is null or d.department_id = me.department_id)
       and (d.current_version > 0 or d.link_url is not null)
       and r.acked_at is null), '[]'::jsonb));
end $$;
revoke all on function public.handbook_due() from public, anon;
grant execute on function public.handbook_due() to authenticated;

create or replace function public.handbook_acks(p_doc uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d public.handbook_docs;
begin
  if (public.ops_me()).id is null or not public.ops_granted('team.handbook', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into d from public.handbook_docs h where h.id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'version', d.current_version, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('name', m.name, 'opened_at', r.opened_at, 'acked_at', r.acked_at)
             order by (r.acked_at is null) desc, m.name)
      from public.team_members m
      left join public.handbook_reads r
        on r.member_id = m.id and r.doc_id = d.id and r.version_no = d.current_version
     where m.active and m.removed_at is null and not m.is_admin
       and coalesce(m.role, '') <> 'admin' and not coalesce(m.system, false)
       and (d.department_id is null or m.department_id = d.department_id)), '[]'::jsonb));
end $$;
revoke all on function public.handbook_acks(uuid) from public, anon;
grant execute on function public.handbook_acks(uuid) to authenticated;

create or replace function public.handbook_audience_set(p_id uuid, p_department uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.handbook_docs;
  v_from text;
  v_to text;
begin
  if me.id is null or not public.ops_granted('team.handbook', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.handbook_docs h where h.id = p_id for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_department is not null and not exists (select 1 from public.departments x where x.id = p_department and x.active) then
    return jsonb_build_object('error', 'bad-department');
  end if;
  if d.department_id is not distinct from p_department then return jsonb_build_object('ok', true, 'changed', false); end if;
  select x.name into v_from from public.departments x where x.id = d.department_id;
  select x.name into v_to from public.departments x where x.id = p_department;
  update public.handbook_docs h set department_id = p_department, updated_at = now() where h.id = d.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'handbook.edited', d.title,
          'Department: ' || coalesce(v_from, 'All departments') || ' → ' || coalesce(v_to, 'All departments'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.handbook_audience_set(uuid, uuid) from public, anon;
grant execute on function public.handbook_audience_set(uuid, uuid) to authenticated;

-- END OF DEPARTMENTS BY ID

select public.functions_tidy();
