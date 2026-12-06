-- ============================================================================
-- ACCESS BY DEPARTMENT AND LEVEL, release 2 of 5: Team › Access (2026-12-06)
-- ============================================================================
-- WHY (QR, 2026-12-06; the mockup on PR #1768, release 1 on #1771): release
-- 1 put every colleague in a cell of the department grid, but the Team page
-- still edited groups key by key, so an admin editing a cell's group wrote
-- raw keys and its jobs went stale. This release makes the grid the one
-- place a cell is edited, and a colleague's own access is their cell, the
-- fixed set or Admin, plus any exception shown openly on their page.
--
-- WHAT
--   * team_members.reports_to_id (a colleague, on delete set null) and
--     team_members.access_plus (exceptions: {job: level}, each differing
--     from the cell). Read through team_rows() alone; no column grant.
--   * team_role_defaults: a colleague in a jobs group takes access_compose
--     of the cell's jobs with their exceptions over them, and Sensitive
--     details from the two money jobs. Security definer now, since
--     access_compose is closed to a caller.
--   * team_roles_grid_guard: a jobs group's jobs, switches and scope equal
--     its cell, and its access and Sensitive details equal what its jobs
--     write (grid-held). The old group sheet can no longer make them differ.
--   * access_grid_read(): the grid, Team at View.
--   * access_cell_set(department, level, key, value): an admin's. A job
--     (none, view, work, manage; Settings none or manage), ai_on, email_on,
--     whatsapp_on (on, off) or client_scope (all, own). The cell's group
--     takes it in the same statement. Filed team.group_changed.
--   * team_member_place(member, department, level, set): Team Full control,
--     as moving a colleague's group is (denied): a cell, or a group outside
--     the grid (a fixed set, Admin) by its slug; the admin and group guards
--     still hold (an admin's row, an admin group, a new group). A cell
--     without a group gets one on its first colleague. The colleague's
--     department follows the cell. Exceptions equal to the new cell drop.
--     Filed team.changed.
--   * team_member_exception_set(member, job, level): an admin's; a level
--     equal to the cell, or null, removes it. Filed team.changed.
--   * team_member_reports_set(member, to): Team Full control; never oneself or a
--     loop (reports-loop), only a colleague offered for work. Filed
--     team.changed.
--   * feedback_sees_manager: a colleague with Reports to set is seen by
--     that colleague; else by their group's, as before.
--   * First run (no colleague holds reports_to_id): each colleague of a
--     group reporting to a group of one active colleague reports to that
--     colleague; the two in Sales report to the Creative Director, by id
--     (handover on #1771).
--
-- ORDER: pages first (they read the new functions and fall back to the
-- groups list where access_grid_read is missing), then this file. An open
-- tab of the old page meets grid-held only if an admin edits a cell's
-- group there; every other write is unchanged.
--
-- ROLLBACK:
--   drop trigger if exists team_roles_grid_guard on public.team_roles;
--   drop function if exists public.team_roles_grid_guard();
--   drop function if exists public.access_grid_read();
--   drop function if exists public.access_cell_set(text, text, text, text);
--   drop function if exists public.team_member_place(uuid, text, text, text);
--   drop function if exists public.team_member_exception_set(uuid, text, text);
--   drop function if exists public.team_member_reports_set(uuid, uuid);
--   then team_role_defaults and feedback_sees_manager restated from
--   2026-11-28-access-by-account-id.sql's schema forms (before this band),
--   then: alter table public.team_members drop column if exists access_plus,
--   drop column if exists reports_to_id;
-- ============================================================================

alter table public.team_members add column if not exists reports_to_id uuid references public.team_members(id) on delete set null;
alter table public.team_members add column if not exists access_plus jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_members_reports_to_id_fkey') then
    alter table public.team_members add constraint team_members_reports_to_id_fkey
      foreign key (reports_to_id) references public.team_members(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'team_members_access_plus_check') then
    alter table public.team_members add constraint team_members_access_plus_check
      check (jsonb_typeof(access_plus) = 'object');
  end if;
end $$;

/* A role sets the colleague's access when it is chosen. A cell's group
   writes its jobs with the colleague's exceptions over them (ACCESS BY
   DEPARTMENT AND LEVEL, release 2). */
create or replace function public.team_role_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.team_roles;
  j jsonb;
begin
  /* The console's minute stamps when a colleague was last active, and a
     sign-in links its login (ACCESS BY ACCOUNT ID); either alone is no
     change to their record (A COLLEAGUE'S LAST SIGN-IN). */
  if tg_op = 'UPDATE'
     and (new.last_seen_at is distinct from old.last_seen_at or new.auth_user_id is distinct from old.auth_user_id)
     and (to_jsonb(new) - 'last_seen_at' - 'auth_user_id') = (to_jsonb(old) - 'last_seen_at' - 'auth_user_id') then
    return new;
  end if;
  select * into r from public.team_roles where slug = new.role;
  if r.slug is null then
    select * into r from public.team_roles where slug = 'account';
    new.role := 'account';
  end if;
  new.is_admin      := r.is_admin;
  new.can_clients   := r.can_clients;   new.can_review   := r.can_review;
  new.can_campaigns := r.can_campaigns; new.can_links    := r.can_links;
  new.can_activity  := r.can_activity;  new.can_billing  := r.can_billing;
  new.can_remove    := r.can_remove;    new.can_doc_void := r.can_doc_void;
  new.access        := coalesce(r.access, '{}'::jsonb);
  new.client_scope  := coalesce(r.client_scope, 'all');
  /* The group's switches (GROUP SWITCHES, 2026-11-17); an admin holds all. */
  new.ai_on         := coalesce(r.is_admin, false) or coalesce(r.ai_on, false);
  new.email_on      := coalesce(r.is_admin, false) or coalesce(r.email_on, false);
  new.whatsapp_on   := coalesce(r.is_admin, false) or coalesce(r.whatsapp_on, false);
  new.sensitive_on  := coalesce(r.is_admin, false) or coalesce(r.sensitive_on, false);
  /* Read through to_jsonb, so a database without the columns (a partial
     fixture, a first run) stands. */
  j := to_jsonb(r) -> 'jobs';
  if jsonb_typeof(j) = 'object' and not coalesce(r.is_admin, false)
     and coalesce(to_jsonb(new) -> 'access_plus', '{}'::jsonb) <> '{}'::jsonb then
    j := j || (to_jsonb(new) -> 'access_plus');
    new.access := public.access_compose(j);
    new.sensitive_on := coalesce(j ->> 'client_money', 'none') <> 'none'
                        or coalesce(j ->> 'payments', 'none') <> 'none';
  end if;
  new.updated_at    := now();
  return new;
end $$;
revoke all on function public.team_role_defaults() from public, anon, authenticated;
drop trigger if exists team_role_defaults on public.team_members;
create trigger team_role_defaults before insert or update on public.team_members
  for each row execute function public.team_role_defaults();

/* A cell's group is its cell: jobs, switches and scope as the grid holds
   them, access and Sensitive details as its jobs write them. */
create or replace function public.team_roles_grid_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare g public.access_grid;
begin
  if new.jobs is null or coalesce(new.is_admin, false) then return new; end if;
  select * into g from public.access_grid x where x.department = new.department and x.level = new.level;
  if g.department is null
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

/* The grid, for Team at View. */
create or replace function public.access_grid_read()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.allowed('team', 'view') then
    coalesce((select jsonb_agg(jsonb_build_object('department', g.department, 'level', g.level, 'jobs', g.jobs,
                                                  'ai_on', g.ai_on, 'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on,
                                                  'client_scope', g.client_scope)
                               order by g.department, g.level)
                from public.access_grid g), '[]'::jsonb)
  else null end
$$;
revoke all on function public.access_grid_read() from public, anon, authenticated;
grant execute on function public.access_grid_read() to authenticated;

/* A job's words, for the Activity record. */
create or replace function public.access_job_word(p_job text)
returns text language sql immutable set search_path = public as $$
  select case p_job
    when 'clients' then 'Clients' when 'sales' then 'Sales' when 'content' then 'Content and review'
    when 'reports' then 'Reports and ads' when 'creators' then 'Creators' when 'documents' then 'Documents'
    when 'client_money' then 'Client money' when 'payments' then 'Supplier and creator payments'
    when 'people' then 'People' when 'assets' then 'Assets' when 'team_admin' then 'Team admin'
    when 'settings' then 'Settings' when 'ai_on' then 'Use AI' when 'email_on' then 'Send email'
    when 'whatsapp_on' then 'Send WhatsApp' when 'client_scope' then 'Clients they see'
    else p_job end
$$;
revoke all on function public.access_job_word(text) from public, anon, authenticated;

create or replace function public.access_value_word(p_value text)
returns text language sql immutable set search_path = public as $$
  select case p_value
    when 'none' then 'None' when 'view' then 'View' when 'work' then 'Edit' when 'manage' then 'Manage'
    when 'on' then 'On' when 'off' then 'Off' when 'all' then 'All clients' when 'own' then 'Own clients only'
    else coalesce(p_value, 'None') end
$$;
revoke all on function public.access_value_word(text) from public, anon, authenticated;

/* One cell's job, switch or scope, by an admin. */
create or replace function public.access_cell_set(p_department text, p_level text, p_key text, p_value text)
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
  if p_level is null or p_level not in ('intern', 'executive', 'lead', 'director') then
    return jsonb_build_object('error', 'bad-level');
  end if;
  select d.name into v_dept from public.departments d where d.key = p_department;
  if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_key in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
               'payments', 'people', 'assets', 'team_admin', 'settings') then
    if p_value is null or p_value not in ('none', 'view', 'work', 'manage')
       or (p_key = 'settings' and p_value not in ('none', 'manage')) then
      return jsonb_build_object('error', 'bad-value');
    end if;
  elsif p_key in ('ai_on', 'email_on', 'whatsapp_on') then
    if p_value is null or p_value not in ('on', 'off') then return jsonb_build_object('error', 'bad-value'); end if;
  elsif p_key = 'client_scope' then
    if p_value is null or p_value not in ('all', 'own') then return jsonb_build_object('error', 'bad-value'); end if;
  else
    return jsonb_build_object('error', 'bad-key');
  end if;

  insert into public.access_grid (department, level, jobs)
  values (p_department, p_level,
          '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb)
  on conflict (department, level) do nothing;
  select * into g from public.access_grid x where x.department = p_department and x.level = p_level for update;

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
     where x.department = p_department and x.level = p_level
    returning * into g;
    update public.team_roles r
       set jobs = g.jobs, ai_on = g.ai_on, email_on = g.email_on, whatsapp_on = g.whatsapp_on,
           client_scope = g.client_scope, access = public.access_compose(g.jobs),
           sensitive_on = coalesce(g.jobs ->> 'client_money', 'none') <> 'none'
                          or coalesce(g.jobs ->> 'payments', 'none') <> 'none',
           updated_at = now()
     where r.jobs is not null and r.department = p_department and r.level = p_level
       and not coalesce(r.is_admin, false);
    get diagnostics n = row_count;
  exception when others then
    if sqlerrm = 'scope-activity' then return jsonb_build_object('error', 'scope-activity'); end if;
    raise;
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_dept || ' · ' || initcap(p_level),
          public.access_job_word(p_key) || ': ' || public.access_value_word(v_was) || ' → ' || public.access_value_word(p_value));
  return jsonb_build_object('ok', true, 'groups', n,
    'cell', jsonb_build_object('department', g.department, 'level', g.level, 'jobs', g.jobs, 'ai_on', g.ai_on,
                               'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on, 'client_scope', g.client_scope));
end $$;
revoke all on function public.access_cell_set(text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_cell_set(text, text, text, text) to authenticated;

/* A colleague placed in a cell, a fixed set or Admin, at Team Full control.
   A cell without a group gets one now (an admin's, by its guard). */
create or replace function public.team_member_place(p_member uuid, p_department text, p_level text, p_set text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  g public.access_grid;
  r public.team_roles;
  was public.team_roles;
  v_dept text;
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
    if p_level is null or p_level not in ('intern', 'executive', 'lead', 'director') then
      return jsonb_build_object('error', 'bad-level');
    end if;
    select d.name into v_dept from public.departments d where d.key = p_department;
    if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into g from public.access_grid x where x.department = p_department and x.level = p_level;
    if g.department is null then return jsonb_build_object('error', 'no-cell'); end if;
    select * into r from public.team_roles x
     where x.jobs is not null and x.department = p_department and x.level = p_level
       and not coalesce(x.is_admin, false)
     order by x.position, x.slug limit 1;
    if r.slug is null then
      v_slug := p_department || '-' || p_level;
      if exists (select 1 from public.team_roles x where x.slug = v_slug) then
        v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
      end if;
      insert into public.team_roles (slug, name, position, department, level, jobs, ai_on, email_on,
                                     whatsapp_on, client_scope, access, sensitive_on)
      values (v_slug, v_dept || ' · ' || initcap(p_level),
              coalesce((select max(x.position) from public.team_roles x), 0) + 1,
              g.department, g.level, g.jobs, g.ai_on, g.email_on, g.whatsapp_on, g.client_scope,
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
     set role = r.slug, access_plus = v_plus,
         department = coalesce(r.department, x.department)
   where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name, 'Access: ' || coalesce(was.name, 'None') || ' → ' || r.name);
  return jsonb_build_object('ok', true, 'role', r.slug);
end $$;
revoke all on function public.team_member_place(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_member_place(uuid, text, text, text) to authenticated;

/* An exception on one colleague, over their cell, by an admin. */
create or replace function public.team_member_exception_set(p_member uuid, p_job text, p_level text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  r public.team_roles;
  v_cell text;
  v_was text;
  v_plus jsonb;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_job is null or p_job not in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
                                    'payments', 'people', 'assets', 'team_admin', 'settings') then
    return jsonb_build_object('error', 'bad-key');
  end if;
  if p_level is not null and (p_level not in ('none', 'view', 'work', 'manage')
                              or (p_job = 'settings' and p_level not in ('none', 'manage'))) then
    return jsonb_build_object('error', 'bad-value');
  end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into r from public.team_roles x where x.slug = m.role;
  if r.jobs is null or coalesce(r.is_admin, false) then return jsonb_build_object('error', 'no-cell'); end if;
  v_cell := coalesce(r.jobs ->> p_job, 'none');
  v_was := m.access_plus ->> p_job;
  v_plus := case when p_level is null or p_level = v_cell then m.access_plus - p_job
                 else m.access_plus || jsonb_build_object(p_job, p_level) end;
  if v_plus = m.access_plus then return jsonb_build_object('ok', true, 'same', true); end if;
  /* Own clients only is never given with the Activity record, which is not
     scoped (team_roles_scope_guard holds the group; this the colleague). */
  if coalesce(r.client_scope, 'all') = 'own'
     and exists (select 1 from jsonb_each_text(public.access_compose(r.jobs || v_plus)) e
                  where (e.key = 'activity' or e.key like 'activity.%') and e.value <> 'none') then
    return jsonb_build_object('error', 'scope-activity');
  end if;
  update public.team_members x set access_plus = v_plus where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name,
          'Exception: ' || public.access_job_word(p_job) || ': '
            || public.access_value_word(coalesce(v_was, v_cell)) || ' → '
            || public.access_value_word(coalesce(case when p_level = v_cell then null else p_level end, v_cell))
            || case when p_level is null or p_level = v_cell then ' (as the cell)' else '' end);
  return jsonb_build_object('ok', true, 'access_plus', v_plus);
end $$;
revoke all on function public.team_member_exception_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_member_exception_set(uuid, text, text) to authenticated;

/* Who a colleague reports to, at Team Full control: a colleague offered for work,
   never round to the colleague. */
create or replace function public.team_member_reports_set(p_member uuid, p_to uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  v_to text;
  v_was text;
  cur uuid;
  i int := 0;
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_to is not null then
    if p_to = m.id then return jsonb_build_object('error', 'reports-loop'); end if;
    if not public.team_choosable(p_to) then return jsonb_build_object('error', 'not-found'); end if;
    cur := p_to;
    while cur is not null and i < 100 loop
      select x.reports_to_id into cur from public.team_members x where x.id = cur;
      if cur = m.id then return jsonb_build_object('error', 'reports-loop'); end if;
      i := i + 1;
    end loop;
    select x.name into v_to from public.team_members x where x.id = p_to;
  end if;
  if m.reports_to_id is not distinct from p_to then return jsonb_build_object('ok', true, 'same', true); end if;
  select x.name into v_was from public.team_members x where x.id = m.reports_to_id;
  update public.team_members x set reports_to_id = p_to where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name, 'Reports to: ' || coalesce(v_was, 'Not set') || ' → ' || coalesce(v_to, 'Not set'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_member_reports_set(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_member_reports_set(uuid, uuid) to authenticated;

/* May the caller read a colleague's own score as account manager: the
   colleague, the colleague they report to (else a colleague of the group
   theirs reports to), Clients at Manage, an admin. */
create or replace function public.feedback_sees_manager(p_member uuid)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text;
  v_to uuid;
begin
  if me.id is null or p_member is null then return false; end if;
  if me.id = p_member or me.is_admin or public.allowed('clients', 'manage') then return true; end if;
  select m.role, m.reports_to_id into v_role, v_to from public.team_members m where m.id = p_member;
  if v_to is not null then return v_to = me.id; end if;
  return exists (select 1 from public.team_roles r where r.slug = v_role and r.reports_to = me.role);
end $$;
revoke all on function public.feedback_sees_manager(uuid) from public, anon, authenticated;

-- First run: Reports to on each colleague.
do $$ begin
  if exists (select 1 from public.team_members where reports_to_id is not null) then return; end if;
  update public.team_members m set reports_to_id = (
           select l.id from public.team_members l
            where l.role = r.reports_to and l.active and l.removed_at is null and not coalesce(l.system, false))
    from public.team_roles r
   where r.slug = m.role and r.reports_to is not null and m.removed_at is null
     and (select count(*) from public.team_members l
           where l.role = r.reports_to and l.active and l.removed_at is null and not coalesce(l.system, false)) = 1;
  update public.team_members m set reports_to_id = 'bd05c430-e926-425a-8f4f-4a307d5bc045'::uuid
   where m.id in ('3d8afb3e-f8c9-4089-bd62-2467c08e9163'::uuid, 'f90adab9-da05-4d2a-9832-9322db0e2496'::uuid)
     and exists (select 1 from public.team_members x where x.id = 'bd05c430-e926-425a-8f4f-4a307d5bc045'::uuid);
end $$;

select public.functions_tidy();
