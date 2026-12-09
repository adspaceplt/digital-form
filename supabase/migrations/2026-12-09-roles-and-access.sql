-- ===========================================================================
-- ROLES AND ACCESS (2026-12-09)
-- ===========================================================================
-- WHY: QR, 8 and 9 Dec 2026 (the access mockups approved: modules by role
-- template, Hand over duties, hiring notices to the candidate's people).
-- Access is set by a role, a template of the thirteen modules every agency
-- can edit, never by a department's level: the department grid's cells
-- become roles, the cells holding the same access one role, and a
-- colleague's role is chosen on their record.
-- LAYERS (DESIGN.md §7): identity (a role is its slug; a hand-over links
-- both colleagues by id, on delete cascade) and presentation (Settings ›
-- People › Roles and access, a colleague's record).
-- WHAT IT CHANGES
--   * A role's modules are its own (`team_roles.jobs`): trigger
--     `team_roles_grid_guard` goes, `team_roles_jobs_compose` writes a
--     role's access and Sensitive details from its modules on every write,
--     and `access_role_set(p_slug, p_key, p_value)` (an admin's) changes one
--     module, tool or Clients they see, filed `team.group_changed`.
--     `access_role_add(p_name, p_from)` (an admin's) makes a role, copying
--     another's modules or none. `access_cell_set` refuses `moved`.
--   * `team_member_place(member, null, null, slug)` places a colleague in
--     any role (a fixed set, Admin for the super admin, or a role of
--     modules); its exceptions are kept where they still differ.
--   * The cells holding the same access become one role, every colleague's
--     access unchanged (checked below, the file refused otherwise):
--     Creative and Marketing Intern -> Intern; Creative and Marketing Lead
--     -> Head of Department; Creative and Marketing Executive -> Executive,
--     Marketing's two colleagues keeping Reports at Manage as an exception;
--     Sales Executive -> Business Development; Part time: Reports only ->
--     Part-time: Reports; Card only -> Namecard only; Admin -> Director.
--     A new role HR (People, Hiring and Team at Manage) holds nobody. The
--     empty Team group goes; the empty Intern group (`account`, the
--     fallback) is No access.
--   * Hand over duties: `access_handovers` (from, to, the modules handed
--     over, from a day, until a day or until ended). While one runs, the
--     colleague it is handed to holds each module at the higher of their
--     own level and the giver's (`access_handover_jobs`, read by
--     `team_role_defaults`). `access_handover_start` and
--     `access_handover_end` (an admin's; one End ends every duty at once),
--     `access_handovers_read(p_member)` (Team at View). Each start and end
--     is filed `team.changed` and both colleagues are told; what the
--     colleague does in a module handed over is filed "On behalf of
--     {name}" (`activity_log_on_behalf`). `access_handovers_daily()` (at
--     the agency's midnight) applies the day's starts and ends, and tells
--     every admin every 14 days while one runs with no end.
--   * Hiring: every notice about a candidate reaches the candidate's Owner,
--     their interview panel and whoever follows them (`hiring_follows`,
--     `hiring_follow_set(p_candidate, p_on)`), never everyone at Hiring
--     (`hiring_tell`, `hiring_tell_once`); `hiring_following()` answers
--     the candidates the caller follows.
--   * `access_job_word`: Client money reads Billing and invoices.
-- ORDER: pages first (Settings › People reads `access_role_set`; an old
--   tab's grid meets `moved`), then this file.
-- SAFE TO RUN TWICE: create or replace; every merge and rename guarded on
--   what it finds; the check runs each time.
-- ROLLBACK: the merged roles are not split again by a file: restore the
--   grid with `2026-12-09-departments-by-id.sql`'s `team_roles_grid_guard`
--   and its `access_cell_set`; `drop table public.access_handovers,
--   public.hiring_follows`; restate `team_role_defaults`, `hiring_tell`,
--   `hiring_tell_once` and `access_job_word` from
--   `origin/main` before this file.
-- ===========================================================================

-- 1. Words.
create or replace function public.access_job_word(p_job text)
returns text language sql immutable set search_path = public as $$
  select case p_job
    when 'clients' then 'Clients' when 'sales' then 'Sales' when 'content' then 'Content and review'
    when 'reports' then 'Reports and ads' when 'creators' then 'Creators' when 'documents' then 'Documents'
    when 'client_money' then 'Billing and invoices' when 'payments' then 'Supplier and creator payments'
    when 'people' then 'People' when 'hiring' then 'Hiring' when 'assets' then 'Assets' when 'team_admin' then 'Team admin'
    when 'settings' then 'Settings' when 'ai_on' then 'Use AI' when 'email_on' then 'Send email'
    when 'whatsapp_on' then 'Send WhatsApp' when 'client_scope' then 'Clients they see'
    else p_job end
$$;
revoke all on function public.access_job_word(text) from public, anon, authenticated;

-- 2. Hand over duties.
create table if not exists public.access_handovers (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references public.team_members(id) on delete cascade,
  to_id       uuid not null references public.team_members(id) on delete cascade,
  duties      text[] not null,
  starts_on   date not null,
  ends_on     date,
  ended_at    timestamptz,
  ended_by    text,
  ended_by_id uuid references public.team_members(id) on delete set null,
  made_by     text,
  made_by_id  uuid references public.team_members(id) on delete set null,
  reminded_on date,
  created_at  timestamptz not null default now(),
  constraint access_handovers_two check (from_id <> to_id),
  constraint access_handovers_dates check (ends_on is null or ends_on >= starts_on)
);
create index if not exists access_handovers_to_idx on public.access_handovers (to_id) where ended_at is null;
create index if not exists access_handovers_from_idx on public.access_handovers (from_id);
alter table public.access_handovers enable row level security;
revoke all on public.access_handovers from public, anon, authenticated;

/* What the duties handed to a colleague give them today: each module at the
   highest level a giver holds it at (a giver's own role and exceptions,
   never what was handed to the giver; an admin giver holds each at Manage). */
create or replace function public.access_handover_jobs(p_member uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.job, x.lv), '{}'::jsonb)
    from (select d.job,
                 (array['none', 'view', 'work', 'manage'])[max(array_position(array['none', 'view', 'work', 'manage'],
                   case when coalesce(g.is_admin, false) then 'manage'
                        else coalesce((coalesce(r.jobs, '{}'::jsonb) || coalesce(g.access_plus, '{}'::jsonb)) ->> d.job, 'none') end))] as lv
            from public.access_handovers h
            join public.team_members g on g.id = h.from_id
            left join public.team_roles r on r.slug = g.role
            cross join lateral unnest(h.duties) d(job)
           where h.to_id = p_member and h.ended_at is null
             and h.starts_on <= (now() at time zone public.agency_tz())::date
             and (h.ends_on is null or h.ends_on >= (now() at time zone public.agency_tz())::date)
           group by d.job) x
   where x.lv <> 'none'
$$;
revoke all on function public.access_handover_jobs(uuid) from public, anon, authenticated;

create table if not exists public.hiring_follows (
  candidate_id   uuid not null references public.hiring_candidates(id) on delete cascade,
  team_member_id uuid not null references public.team_members(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (candidate_id, team_member_id)
);
alter table public.hiring_follows enable row level security;
revoke all on public.hiring_follows from public, anon, authenticated;

-- 3. A colleague's access: their role's modules, their exceptions, then
--    the duties handed to them.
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
drop trigger if exists team_role_defaults on public.team_members;
create trigger team_role_defaults before insert or update on public.team_members
  for each row execute function public.team_role_defaults();

-- 4. A role's modules are its own; its access is written from them.
/* The grid's guard is taken off its table; the function stays for the
   earlier bands that make the trigger before this one runs. */
drop trigger if exists team_roles_grid_guard on public.team_roles;

create or replace function public.team_roles_jobs_compose()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.jobs is null or coalesce(new.is_admin, false) then return new; end if;
  new.access := public.access_compose(new.jobs);
  new.sensitive_on := coalesce(new.jobs ->> 'client_money', 'none') <> 'none'
                      or coalesce(new.jobs ->> 'payments', 'none') <> 'none';
  return new;
end $$;
revoke all on function public.team_roles_jobs_compose() from public, anon, authenticated;
drop trigger if exists team_roles_jobs_compose on public.team_roles;
create trigger team_roles_jobs_compose before insert or update on public.team_roles
  for each row execute function public.team_roles_jobs_compose();

/* Two roles never share a name (the merge above leaves none shared). */
create unique index if not exists team_roles_name_key on public.team_roles ((lower(btrim(name))));

/* One module, tool or Clients they see of one role, by an admin. */
create or replace function public.access_role_set(p_slug text, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.team_roles;
  v_was text;
  n int;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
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
  select * into r from public.team_roles x where x.slug = p_slug for update;
  if r.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  if r.jobs is null or coalesce(r.is_admin, false) then return jsonb_build_object('error', 'fixed'); end if;
  v_was := case p_key
    when 'ai_on' then case when r.ai_on then 'on' else 'off' end
    when 'email_on' then case when r.email_on then 'on' else 'off' end
    when 'whatsapp_on' then case when r.whatsapp_on then 'on' else 'off' end
    when 'client_scope' then coalesce(r.client_scope, 'all')
    else coalesce(r.jobs ->> p_key, 'none') end;
  if v_was = p_value then return jsonb_build_object('ok', true, 'same', true); end if;
  begin
    update public.team_roles x
       set jobs = case when p_key in ('ai_on', 'email_on', 'whatsapp_on', 'client_scope') then x.jobs
                       else x.jobs || jsonb_build_object(p_key, p_value) end,
           ai_on = case when p_key = 'ai_on' then p_value = 'on' else x.ai_on end,
           email_on = case when p_key = 'email_on' then p_value = 'on' else x.email_on end,
           whatsapp_on = case when p_key = 'whatsapp_on' then p_value = 'on' else x.whatsapp_on end,
           client_scope = case when p_key = 'client_scope' then p_value else x.client_scope end,
           updated_at = now()
     where x.slug = r.slug
    returning * into r;
  exception when others then
    if sqlerrm = 'scope-activity' then return jsonb_build_object('error', 'scope-activity'); end if;
    raise;
  end;
  select count(*)::int into n from public.team_members t where t.role = r.slug and t.removed_at is null;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', r.name,
          public.access_job_word(p_key) || ': ' || public.access_value_word(v_was) || ' → ' || public.access_value_word(p_value));
  return jsonb_build_object('ok', true, 'members', n,
    'role', jsonb_build_object('slug', r.slug, 'name', r.name, 'jobs', r.jobs, 'ai_on', r.ai_on, 'email_on', r.email_on,
                               'whatsapp_on', r.whatsapp_on, 'client_scope', r.client_scope));
end $$;
revoke all on function public.access_role_set(text, text, text) from public, anon, authenticated;
grant execute on function public.access_role_set(text, text, text) to authenticated;

/* A new role, by an admin: another role's modules, tools and Clients they
   see, or none of them. */
create or replace function public.access_role_add(p_name text, p_from text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  f public.team_roles;
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if v_name = '' or length(v_name) > 60 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_from is not null then
    select * into f from public.team_roles x where x.slug = p_from and x.jobs is not null and not coalesce(x.is_admin, false);
    if f.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  v_slug := left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 40);
  if v_slug = '' then v_slug := 'role'; end if;
  if exists (select 1 from public.team_roles x where x.slug = v_slug) then
    v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
  end if;
  begin
    insert into public.team_roles (slug, name, position, jobs, ai_on, email_on, whatsapp_on, client_scope)
    values (v_slug, v_name, coalesce((select max(x.position) from public.team_roles x), 0) + 1,
            coalesce(f.jobs, '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "hiring": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb),
            coalesce(f.ai_on, false), coalesce(f.email_on, false), coalesce(f.whatsapp_on, false), coalesce(f.client_scope, 'all'));
  exception when unique_violation then
    return jsonb_build_object('error', 'taken');
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_name, 'Role added' || coalesce(' from ' || f.name, ''));
  return jsonb_build_object('ok', true, 'slug', v_slug);
end $$;
revoke all on function public.access_role_add(text, text) from public, anon, authenticated;
grant execute on function public.access_role_add(text, text) to authenticated;

/* A role renamed, by an admin; two roles never share a name. */
create or replace function public.access_role_rename(p_slug text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.team_roles;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if v_name = '' or length(v_name) > 60 then return jsonb_build_object('error', 'bad-name'); end if;
  select * into r from public.team_roles x where x.slug = p_slug for update;
  if r.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  if r.name = v_name then return jsonb_build_object('ok', true, 'same', true); end if;
  begin
    update public.team_roles x set name = v_name, updated_at = now() where x.slug = r.slug;
  exception when unique_violation then
    return jsonb_build_object('error', 'taken');
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_name, 'Name: ' || r.name || ' → ' || v_name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.access_role_rename(text, text) from public, anon, authenticated;
grant execute on function public.access_role_rename(text, text) to authenticated;

/* The grid is no longer edited: an old tab is told where access is now. */
create or replace function public.access_cell_set(p_department uuid, p_level text, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  return jsonb_build_object('error', 'moved');
end $$;
revoke all on function public.access_cell_set(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.access_cell_set(uuid, text, text, text) to authenticated;

create or replace function public.team_member_place(p_member uuid, p_department uuid, p_level text, p_set text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  r public.team_roles;
  was public.team_roles;
  v_plus jsonb;
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into was from public.team_roles x where x.slug = m.role;
  /* A role by its slug; a department's level is no longer a place
     (ROLES AND ACCESS, 2026-12-09). */
  if p_set is null then return jsonb_build_object('error', 'moved'); end if;
  select * into r from public.team_roles x where x.slug = p_set;
  if r.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  if r.slug = m.role then return jsonb_build_object('ok', true, 'same', true, 'role', r.slug); end if;
  /* An exception equal to the new role is no exception; a set or Admin
     holds none. */
  v_plus := case when r.jobs is null or coalesce(r.is_admin, false) then '{}'::jsonb else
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
  values (me.name, 'team.changed', m.name, 'Role: ' || coalesce(was.name, 'None') || ' → ' || r.name);
  return jsonb_build_object('ok', true, 'role', r.slug);
end $$;
revoke all on function public.team_member_place(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_member_place(uuid, uuid, text, text) to authenticated;

-- 5. The cells holding the same access become one role; every colleague's
--    access, tools, client scope and Reports to stand as they were.
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_diff text;
begin
  if not exists (select 1 from public.team_roles where slug in ('marketing-intern', 'marketing-lead', 'marketing-executive', 'managers'))
     and exists (select 1 from public.team_roles where slug = 'admin' and name = 'Director') then
    return;
  end if;
  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
         || coalesce((select jsonb_object_agg(x.id::text || '|tools',
                        jsonb_build_array(x.is_admin, x.ai_on, x.email_on, x.whatsapp_on, x.sensitive_on, x.client_scope))
                        from public.team_members x where x.removed_at is null), '{}'::jsonb)
         || coalesce((select jsonb_object_agg(v.id::text || '|fb|' || t.id::text,
                        coalesce(t.reports_to_id = v.id, (select rr.reports_to from public.team_roles rr where rr.slug = t.role) = v.role, false))
                        from public.team_members v cross join public.team_members t
                       where v.removed_at is null and t.removed_at is null), '{}'::jsonb)
    into v_before
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;

  /* The fallback group holds nobody: it gives nothing. */
  update public.team_roles
     set name = 'No access', access = '{}'::jsonb, ai_on = false, email_on = false, whatsapp_on = false,
         sensitive_on = false, client_scope = 'all', updated_at = now()
   where slug = 'account' and not exists (select 1 from public.team_members t where t.role = 'account');
  update public.team_roles set reports_to = null where reports_to = 'managers';
  delete from public.team_roles r where r.slug = 'managers' and not exists (select 1 from public.team_members t where t.role = 'managers');

  /* A colleague whose group reports to a group about to be merged keeps
     that one manager as their own Reports to, so merging never shows their
     feedback to the other group's colleagues. */
  update public.team_members t
     set reports_to_id = (select l.id from public.team_members l where l.role = g.reports_to and l.active
                            and l.removed_at is null and not coalesce(l.system, false) limit 1)
    from public.team_roles g
   where g.slug = t.role and t.reports_to_id is null and t.removed_at is null
     and g.reports_to in ('creative-intern', 'marketing-intern', 'creative-executive', 'marketing-executive',
                          'creative-lead', 'marketing-lead')
     and (select count(*) from public.team_members l where l.role = g.reports_to and l.active
            and l.removed_at is null and not coalesce(l.system, false)) = 1;

  /* Each pair, where both hold the same modules, tools and scope. */
  if exists (select 1 from public.team_roles a join public.team_roles b on b.slug = 'marketing-intern'
              where a.slug = 'creative-intern' and a.jobs = b.jobs and a.ai_on is not distinct from b.ai_on
                and a.email_on is not distinct from b.email_on and a.whatsapp_on is not distinct from b.whatsapp_on
                and a.client_scope is not distinct from b.client_scope) then
    update public.team_roles set reports_to = 'creative-lead' where reports_to = 'marketing-lead' and slug = 'marketing-intern';
    update public.team_members set role = 'creative-intern' where role = 'marketing-intern';
    update public.team_roles set reports_to = null where reports_to = 'marketing-intern';
    delete from public.team_roles where slug = 'marketing-intern';
  end if;
  if exists (select 1 from public.team_roles a join public.team_roles b on b.slug = 'marketing-executive'
              where a.slug = 'creative-executive' and (a.jobs - 'reports') = (b.jobs - 'reports')
                and a.ai_on is not distinct from b.ai_on and a.email_on is not distinct from b.email_on
                and a.whatsapp_on is not distinct from b.whatsapp_on and a.client_scope is not distinct from b.client_scope) then
    /* Marketing's executives keep their Reports level as an exception. */
    update public.team_members t
       set role = 'creative-executive',
           access_plus = case when (b.jobs ->> 'reports') is distinct from (a.jobs ->> 'reports')
                              then t.access_plus || jsonb_build_object('reports', b.jobs ->> 'reports') else t.access_plus end
      from public.team_roles a, public.team_roles b
     where a.slug = 'creative-executive' and b.slug = 'marketing-executive' and t.role = 'marketing-executive';
    update public.team_roles set reports_to = null where reports_to = 'marketing-executive';
    delete from public.team_roles where slug = 'marketing-executive';
  end if;
  if exists (select 1 from public.team_roles a join public.team_roles b on b.slug = 'marketing-lead'
              where a.slug = 'creative-lead' and a.jobs = b.jobs and a.ai_on is not distinct from b.ai_on
                and a.email_on is not distinct from b.email_on and a.whatsapp_on is not distinct from b.whatsapp_on
                and a.client_scope is not distinct from b.client_scope
                and a.reports_to is not distinct from b.reports_to) then
    update public.team_roles set reports_to = 'creative-lead' where reports_to = 'marketing-lead';
    update public.team_members set role = 'creative-lead' where role = 'marketing-lead';
    delete from public.team_roles where slug = 'marketing-lead';
  end if;

  /* A role is no department's: names read as a role. */
  update public.team_roles set grid_cell = null where grid_cell is not null;
  update public.team_roles set name = 'Intern' where slug = 'creative-intern' and name <> 'Intern';
  update public.team_roles set name = 'Executive' where slug = 'creative-executive' and name <> 'Executive';
  update public.team_roles set name = 'Head of Department' where slug = 'creative-lead' and name <> 'Head of Department';
  update public.team_roles set name = 'Business Development' where slug = 'sales-executive' and name <> 'Business Development';
  update public.team_roles set name = 'Part-time: Reports' where slug = 'marketing-ads' and name <> 'Part-time: Reports';
  update public.team_roles set name = 'Namecard only' where slug = 'namecard' and name <> 'Namecard only';
  update public.team_roles set name = 'Director' where slug = 'admin' and name <> 'Director';
  insert into public.team_roles (slug, name, position, jobs, ai_on, email_on, whatsapp_on, client_scope)
  select 'hr', 'HR', coalesce((select max(x.position) from public.team_roles x), 0) + 1,
         '{"clients": "none", "sales": "none", "content": "work", "reports": "none", "creators": "none", "documents": "view", "client_money": "none", "payments": "none", "people": "manage", "hiring": "manage", "assets": "work", "team_admin": "manage", "settings": "none"}'::jsonb,
         true, true, false, 'all'
   where not exists (select 1 from public.team_roles x where x.slug = 'hr' or lower(x.name) = 'hr');

  /* Every colleague composes afresh. */
  update public.team_members m set access_plus = m.access_plus where m.removed_at is null;

  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
         || coalesce((select jsonb_object_agg(x.id::text || '|tools',
                        jsonb_build_array(x.is_admin, x.ai_on, x.email_on, x.whatsapp_on, x.sensitive_on, x.client_scope))
                        from public.team_members x where x.removed_at is null), '{}'::jsonb)
         || coalesce((select jsonb_object_agg(v.id::text || '|fb|' || t.id::text,
                        coalesce(t.reports_to_id = v.id, (select rr.reports_to from public.team_roles rr where rr.slug = t.role) = v.role, false))
                        from public.team_members v cross join public.team_members t
                       where v.removed_at is null and t.removed_at is null), '{}'::jsonb)
    into v_after
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;
  select string_agg(a.key, ', ') into v_diff from jsonb_each(v_after) a where (v_before -> a.key) is distinct from a.value;
  if v_diff is null then
    select string_agg(b.key, ', ') into v_diff from jsonb_each(v_before) b where not (v_after ? b.key);
  end if;
  if v_diff is not null then
    raise exception 'roles-moved' using detail = left(v_diff, 2000);
  end if;
end $$;

-- 6. Hand over duties, by an admin.
create or replace function public.access_handover_start(p_from uuid, p_to uuid, p_duties text[], p_starts date, p_ends date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  f public.team_members;
  t public.team_members;
  rt public.team_roles;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_duties text[];
  v_id uuid;
  v_words text;
  v_when text;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_from is null or p_to is null or p_from = p_to then return jsonb_build_object('error', 'same'); end if;
  if not public.team_choosable(p_from) or not public.team_choosable(p_to) then return jsonb_build_object('error', 'not-found'); end if;
  select array_agg(distinct d order by d) into v_duties from unnest(coalesce(p_duties, '{}'::text[])) d;
  if v_duties is null or cardinality(v_duties) = 0 then return jsonb_build_object('error', 'no-duties'); end if;
  if exists (select 1 from unnest(v_duties) d where d not in ('clients', 'sales', 'content', 'reports', 'creators', 'documents',
               'client_money', 'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings')) then
    return jsonb_build_object('error', 'bad-key');
  end if;
  if p_starts is null or p_starts < v_today then return jsonb_build_object('error', 'past'); end if;
  if p_ends is not null and p_ends < p_starts then return jsonb_build_object('error', 'bad-dates'); end if;
  select * into f from public.team_members x where x.id = p_from;
  select * into t from public.team_members x where x.id = p_to;
  select * into rt from public.team_roles x where x.slug = t.role;
  /* Duties raise a role's modules: a colleague on a fixed set or an admin
     holds none to raise. */
  if rt.jobs is null or coalesce(rt.is_admin, false) then return jsonb_build_object('error', 'fixed'); end if;
  insert into public.access_handovers (from_id, to_id, duties, starts_on, ends_on, made_by, made_by_id)
  values (p_from, p_to, v_duties, p_starts, p_ends, me.name, me.id)
  returning id into v_id;
  /* The colleague takes the duties at once where they start today. */
  update public.team_members x set access_plus = x.access_plus where x.id = p_to;
  select string_agg(public.access_job_word(d), ', ' order by d) into v_words from unnest(v_duties) d;
  v_when := public.register_day(p_starts) || ' to ' || coalesce(public.register_day(p_ends), 'no end date');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', f.name, 'Duties handed over to ' || t.name || ', ' || v_when || ': ' || v_words);
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select x.id, 'team.handover', x.title, v_words || ' · ' || v_when,
         'https://' || public.agency('portal_domain') || '/admin/?s=team&member=' || p_from
    from (values (p_to, f.name || '''s duties are handed over to you'), (p_from, 'Your duties are handed over to ' || t.name)) x(id, title)
   where x.id <> me.id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.access_handover_start(uuid, uuid, text[], date, date) from public, anon, authenticated;
grant execute on function public.access_handover_start(uuid, uuid, text[], date, date) to authenticated;

/* One act ends every duty of a hand-over at once; access returns as it was. */
create or replace function public.access_handover_end(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  h public.access_handovers;
  v_from text;
  v_to text;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  select * into h from public.access_handovers x where x.id = p_id for update;
  if h.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if h.ended_at is not null then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.access_handovers x set ended_at = now(), ended_by = me.name, ended_by_id = me.id where x.id = h.id;
  update public.team_members x set access_plus = x.access_plus where x.id = h.to_id;
  select name into v_from from public.team_members where id = h.from_id;
  select name into v_to from public.team_members where id = h.to_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', v_from, 'Handover to ' || v_to || ' ended');
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select x.id, 'team.handover', x.title, null,
         'https://' || public.agency('portal_domain') || '/admin/?s=team&member=' || h.from_id
    from (values (h.to_id, 'Handover from ' || v_from || ' ended'), (h.from_id, 'Handover to ' || v_to || ' ended')) x(id, title)
   where x.id <> me.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.access_handover_end(uuid) from public, anon, authenticated;
grant execute on function public.access_handover_end(uuid) to authenticated;

/* A colleague's hand-overs, given and taken, running or planned, and the
   ended ones of the last 90 days. */
create or replace function public.access_handovers_read(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.allowed('team', 'view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', h.id, 'from_id', h.from_id, 'from', f.name, 'to_id', h.to_id, 'to', t.name,
                                        'duties', to_jsonb(h.duties), 'starts_on', h.starts_on, 'ends_on', h.ends_on,
                                        'ended_at', h.ended_at, 'ended_by', h.ended_by, 'made_by', h.made_by,
                                        'state', case when h.ended_at is not null or (h.ends_on is not null and h.ends_on < v_today) then 'ended'
                                                      when h.starts_on > v_today then 'planned' else 'running' end)
                     order by h.starts_on desc, h.created_at desc)
      from public.access_handovers h
      join public.team_members f on f.id = h.from_id
      join public.team_members t on t.id = h.to_id
     where (h.from_id = p_member or h.to_id = p_member)
       and (h.ended_at is null or h.ended_at > now() - interval '90 days')
       and (h.ends_on is null or h.ends_on > v_today - 90)), '[]'::jsonb));
end $$;
revoke all on function public.access_handovers_read(uuid) from public, anon;
grant execute on function public.access_handovers_read(uuid) to authenticated;

/* At the agency's midnight: the day's starts and ends take effect, and
   every admin is told every 14 days while a hand-over runs with no end. */
create or replace function public.access_handovers_daily()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  n int := 0;
begin
  update public.team_members x set access_plus = x.access_plus
   where x.id in (select h.to_id from public.access_handovers h
                   where h.starts_on = v_today or h.ends_on = v_today - 1);
  get diagnostics n = row_count;
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  select a.id, 'team.handover', 'Handover still active: ' || f.name || ' to ' || t.name,
         'Handed over since ' || public.register_day(h.starts_on) || ', with no end date.',
         'https://' || public.agency('portal_domain') || '/admin/?s=team&member=' || h.from_id,
         'handover:' || h.id || ':' || v_today || ':' || a.id
    from public.access_handovers h
    join public.team_members f on f.id = h.from_id
    join public.team_members t on t.id = h.to_id
    join public.team_members a on a.is_admin and a.active and a.removed_at is null and not coalesce(a.system, false)
   where h.ended_at is null and h.ends_on is null and h.starts_on < v_today
     and (v_today - h.starts_on) % 14 = 0
  on conflict (dedupe_key) do nothing;
  update public.access_handovers h set reminded_on = v_today
   where h.ended_at is null and h.ends_on is null and h.starts_on < v_today and (v_today - h.starts_on) % 14 = 0;
  return n;
end $$;
revoke all on function public.access_handovers_daily() from public, anon, authenticated;

/* What a colleague does in a module handed to them is filed on behalf of
   the colleague who handed it over. */
create or replace function public.activity_log_on_behalf()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me public.team_members;
  v_sec text;
  v_from text;
begin
  if auth.uid() is null or new.action = 'team.changed' then return new; end if;
  me := public.ops_me();
  if me.id is null then return new; end if;
  if not exists (select 1 from public.access_handovers h where h.to_id = me.id and h.ended_at is null) then return new; end if;
  v_sec := public.activity_section(new.action);
  if v_sec is null then return new; end if;
  select string_agg(distinct f.name, ', ') into v_from
    from public.access_handovers h
    join public.team_members f on f.id = h.from_id
   where h.to_id = me.id and h.ended_at is null
     and h.starts_on <= (now() at time zone public.agency_tz())::date
     and (h.ends_on is null or h.ends_on >= (now() at time zone public.agency_tz())::date)
     and exists (select 1 from public.access_job_keys k
                  where k.job = any (h.duties) and k.level = 'manage' and k.keys ? v_sec);
  if v_from is not null then
    new.detail := concat_ws(' · ', nullif(new.detail, ''), 'On behalf of ' || v_from);
  end if;
  return new;
end $$;
revoke all on function public.activity_log_on_behalf() from public, anon, authenticated;
drop trigger if exists activity_log_on_behalf on public.activity_log;
create trigger activity_log_on_behalf before insert on public.activity_log
  for each row execute function public.activity_log_on_behalf();

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: hand-overs start and end when a colleague is next saved.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'access-handovers';
  perform cron.schedule('access-handovers', '2 * * * *', 'select public.access_handovers_daily() where public.agency_hour_is(0)');
end $$;

-- 7. Hiring: the candidate's own people, and whoever follows them.
create or replace function public.hiring_follow_set(p_candidate uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.module_on('hiring') then return jsonb_build_object('error', 'module-off'); end if;
  if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.hiring_candidates c where c.id = p_candidate and c.removed_at is null) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if coalesce(p_on, false) then
    insert into public.hiring_follows (candidate_id, team_member_id) values (p_candidate, me.id) on conflict do nothing;
  else
    delete from public.hiring_follows f where f.candidate_id = p_candidate and f.team_member_id = me.id;
  end if;
  return jsonb_build_object('ok', true, 'following', coalesce(p_on, false));
end $$;
revoke all on function public.hiring_follow_set(uuid, boolean) from public, anon;
grant execute on function public.hiring_follow_set(uuid, boolean) to authenticated;

/* The candidates the caller follows. */
create or replace function public.hiring_following()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(f.candidate_id) from public.hiring_follows f
                     where f.team_member_id = (public.ops_me()).id), '[]'::jsonb)
$$;
revoke all on function public.hiring_following() from public, anon;
grant execute on function public.hiring_following() to authenticated;

create or replace function public.hiring_tell(p_candidate uuid, p_kind text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* Every step reaches the candidate's Owner, their interview panel
        and whoever follows them, never everyone at Hiring (QR, 8 Dec 2026). */
     and (exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id)
          or exists (select 1 from public.hiring_follows f where f.candidate_id = p_candidate and f.team_member_id = t.id));
end $$;
revoke all on function public.hiring_tell(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.hiring_tell_once(p_candidate uuid, p_kind text, p_title text, p_body text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate,
         p_key || ':' || t.id
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* Every step reaches the candidate's Owner, their interview panel
        and whoever follows them, never everyone at Hiring (QR, 8 Dec 2026). */
     and (exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id)
          or exists (select 1 from public.hiring_follows f where f.candidate_id = p_candidate and f.team_member_id = t.id))
  on conflict (dedupe_key) do nothing;
end $$;
revoke all on function public.hiring_tell_once(uuid, text, text, text, text) from public, anon, authenticated;

select public.functions_tidy();
