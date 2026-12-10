-- ===========================================================================
-- THE RETIRED ACCESS SWITCHES DROPPED (2026-12-10)
-- ===========================================================================
-- WHY (QR, 10 Dec 2026; #1768, access release 5): access is a level per
-- module and section (`access`, `jobs`); the eight switches of the first
-- model (`can_clients`, `can_review`, `can_campaigns`, `can_links`,
-- `can_activity`, `can_billing`, `can_remove`, `can_doc_void`) were copied
-- from a group to its colleagues and read by nothing else. Read live on
-- 10 Dec: no page, edge function, view or other function reads them;
-- `clients.reports` and `perf_people.department`, named beside them in the
-- plan, are already gone. Nothing anybody sees or may do changes.
--
-- WHAT CHANGED, in this order
--   1. `team_role_defaults` stops copying them onto a colleague, and
--      `team_roles_guard` holds the Admin group by `is_admin` alone.
--   2. The eight columns dropped from `team_members` and `team_roles`.
--   3. My Work's three policies naming `ops_me()` restated, so their stored
--      text reads the row without the columns (as DEPARTMENTS BY ID did).
--   4. PostgREST told to reload its schema.
--
-- ORDER: a snapshot first (QR's), then this file. The pages read none of
-- the columns, so an open tab meets nothing new; no page ships with it.
--
-- Safe to run twice. Rollback (the values are not brought back; every
-- group's access is its `access` map, which this file does not touch):
--   alter table public.team_roles
--     add column if not exists can_clients boolean not null default true,
--     add column if not exists can_review boolean not null default true,
--     add column if not exists can_campaigns boolean not null default true,
--     add column if not exists can_links boolean not null default true,
--     add column if not exists can_activity boolean not null default false,
--     add column if not exists can_billing boolean not null default true,
--     add column if not exists can_remove boolean not null default false,
--     add column if not exists can_doc_void boolean not null default false;
--   (the same eight on public.team_members), then the two functions as
--   2026-12-09-roles-and-access.sql and schema.sql's ACCESS band left them,
--   and the three policies again.
-- ===========================================================================

-- 1. Nothing copies or reads them.
create or replace function public.team_role_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.team_roles;
  j jsonb;
  h jsonb;
  e record;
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
  new.access        := coalesce(r.access, '{}'::jsonb);
  new.client_scope  := coalesce(r.client_scope, 'all');
  /* The group's switches (GROUP SWITCHES, 2026-11-17); an admin holds all. */
  new.ai_on         := coalesce(r.is_admin, false) or coalesce(r.ai_on, false);
  new.email_on      := coalesce(r.is_admin, false) or coalesce(r.email_on, false);
  new.whatsapp_on   := coalesce(r.is_admin, false) or coalesce(r.whatsapp_on, false);
  new.sensitive_on  := coalesce(r.is_admin, false) or coalesce(r.sensitive_on, false);
  /* Read through to_jsonb, so a database without the columns (a partial
     fixture, a first run) stands. The duties handed over raise a module
     to the giver's level, never lower one (ROLES AND ACCESS, 2026-12-09). */
  j := to_jsonb(r) -> 'jobs';
  /* Called by name at run time: a database built in parts (a suite's,
     a first run) may not hold it yet. */
  h := '{}'::jsonb;
  if new.id is not null and to_regprocedure('public.access_handover_jobs(uuid)') is not null then
    execute 'select public.access_handover_jobs($1)' into h using new.id;
  end if;
  if jsonb_typeof(j) = 'object' and not coalesce(r.is_admin, false)
     and (coalesce(to_jsonb(new) -> 'access_plus', '{}'::jsonb) <> '{}'::jsonb or h <> '{}'::jsonb) then
    j := j || coalesce(to_jsonb(new) -> 'access_plus', '{}'::jsonb);
    for e in select x.key, x.value from jsonb_each_text(h) x loop
      if array_position(array['none', 'view', 'work', 'manage'], e.value)
         > coalesce(array_position(array['none', 'view', 'work', 'manage'], j ->> e.key), 1) then
        j := j || jsonb_build_object(e.key, e.value);
      end if;
    end loop;
    new.access := public.access_compose(j);
    new.sensitive_on := coalesce(j ->> 'client_money', 'none') <> 'none'
                        or coalesce(j ->> 'payments', 'none') <> 'none';
  end if;
  new.updated_at    := now();
  return new;
end $$;

create or replace function public.team_roles_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.slug = 'admin' then
    if tg_op = 'DELETE' or not new.is_admin then
      raise exception 'The Admin group cannot be changed.';
    end if;
  end if;
  if tg_op = 'DELETE' and exists (select 1 from public.team_members where role = old.slug) then
    raise exception 'Move its members to another group first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- 2. The columns.
alter table public.team_members
  drop column if exists can_clients, drop column if exists can_review,
  drop column if exists can_campaigns, drop column if exists can_links,
  drop column if exists can_activity, drop column if exists can_billing,
  drop column if exists can_remove, drop column if exists can_doc_void;
alter table public.team_roles
  drop column if exists can_clients, drop column if exists can_review,
  drop column if exists can_campaigns, drop column if exists can_links,
  drop column if exists can_activity, drop column if exists can_billing,
  drop column if exists can_remove, drop column if exists can_doc_void;

-- 3. My Work's policies read ops_me() afresh, its row now without them.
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

-- 4. The API's view of the tables.
notify pgrst, 'reload schema';

-- END OF THE RETIRED ACCESS SWITCHES DROPPED -----------------------------------
select public.functions_tidy();
