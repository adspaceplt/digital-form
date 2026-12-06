-- ============================================================================
-- ACCESS BY DEPARTMENT AND LEVEL, release 1 of 5 (2026-12-06)
-- ============================================================================
-- WHY (QR, 2026-12-06: "User Groups is simply too complex to understand";
-- the mockup on PR #1768 and QR's decisions on it). A colleague's access is
-- their Department and Level: Intern, Executive, Lead, Director, or Admin.
-- The pair is a cell of the grid, and each cell sets twelve plain jobs to
-- none, view, work or manage: Clients, Sales, Content and review, Reports and
-- ads, Creators, Documents, Client money, Supplier and creator payments,
-- People, Assets, Team admin and Settings. Each job at a level writes
-- today's keys (access_job_keys), so allowed(section, level) and every
-- policy stay exactly as they are. A fixed set (Part time: Reports only,
-- Card only) is a group holding its own map, with no jobs.
--
-- This release is the data alone: the two tables, three columns on
-- team_roles, two helpers, the groups for the cells in use, and every
-- colleague moved into one, as the mockup's colleague table shows. The Team
-- page still edits groups as it does today (release 2 draws the grid);
-- campaigns.rate (the client's price below Lead) is release 4.
--
-- Departments are the one list, public.departments (Settings, Portal):
-- the grid references it, as Team and Performance do.
--
-- WHAT
--   * access_job_keys (job, level, keys): RLS on, no policy, no grant.
--   * access_grid (department, level, jobs, ai_on, email_on, whatsapp_on,
--     client_scope): RLS on, no policy, no grant. Seeded once, into an empty
--     table, for the departments that exist.
--   * team_roles.department, .level, .jobs.
--   * access_compose(jobs) -> the access map; access_roles_build() writes
--     each jobs group's access and Sensitive details (on where Client money or
--     Supplier and creator payments is above none). Helpers, closed to every
--     caller.
--   * First run only (no group holds jobs yet): the groups Creative and
--     Marketing Intern, Executive and Lead, Sales Executive (the
--     sales-executive group, kept by its slug), Part time: Reports only (was
--     Ads Specialist) and Card only (was Namecard), each colleague moved by
--     id from the group they hold today. Reports to: an Intern and an
--     Executive to their department's Lead, a Lead and Sales to Admin.
--     The old groups Intern (account) and Team (managers) stay, empty.
--
-- ORDER: this file alone; no page changes. An open tab keeps working: it
-- reads the new groups as ordinary groups.
--
-- ROLLBACK (each colleague back to their group, the new groups and columns gone):
--   update public.team_members set role = 'managers' where id in
--     ('d1c26fde-8c53-470b-888e-843f03762f7c', '53fac227-abd1-49b7-ae1e-2fa4899f1ff8',
--      'f1452bd7-e8aa-4290-a4c3-3d56c084523e', '52f64769-2f82-4193-b8ed-8f3e4fdd56d7',
--      'e16feae0-4dca-4ba4-aba7-c440ff92accd');
--   update public.team_members set role = 'account' where id in
--     ('0269339b-a1e0-4589-9a0e-ff3b0577fc08', 'b82d9c43-3696-449a-bb01-55eef95ad018',
--      '010340f1-d5c4-483b-877c-0809a4fcc0cd');
--   update public.team_roles set name = 'Business Development', jobs = null, level = null, department = null,
--     ai_on = false, email_on = false, whatsapp_on = false, sensitive_on = false, client_scope = 'own',
--     access = '{"ops": "view", "team": "none", "links": "none", "review": "none", "clients": "work", "reports": "none", "scripts": "none", "activity": "none", "overview": "none", "register": "none", "services": "none", "whatsapp": "none", "analytics": "none", "campaigns": "none", "suppliers": "none", "team.scan": "work", "clients.past": "view", "clients.brand": "none", "clients.checklists": "none"}'::jsonb
--     where slug = 'sales-executive';
--   update public.team_roles set name = 'Ads Specialist', level = null, reports_to = 'managers' where slug = 'marketing-ads';
--   update public.team_roles set name = 'Namecard', level = null, reports_to = null where slug = 'namecard';
--   update public.team_roles set name = 'Intern', reports_to = 'managers' where slug = 'account';
--   update public.team_roles set level = null, department = null where slug = 'admin';
--   delete from public.team_roles where slug in ('creative-intern', 'creative-executive', 'creative-lead',
--     'marketing-intern', 'marketing-executive', 'marketing-lead');
--   alter table public.team_roles drop column if exists jobs, drop column if exists level, drop column if exists department;
--   drop function if exists public.access_roles_build();
--   drop function if exists public.access_compose(jsonb);
--   drop table if exists public.access_grid;
--   drop table if exists public.access_job_keys;
-- ============================================================================

create table if not exists public.access_job_keys (
  job   text not null,
  level text not null check (level in ('none', 'view', 'work', 'manage')),
  keys  jsonb not null default '{}'::jsonb,
  primary key (job, level)
);
alter table public.access_job_keys enable row level security;
revoke all on table public.access_job_keys from public, anon, authenticated;

create table if not exists public.access_grid (
  department   text not null references public.departments(key) on update cascade on delete cascade,
  level        text not null check (level in ('intern', 'executive', 'lead', 'director')),
  jobs         jsonb not null,
  ai_on        boolean not null default false,
  email_on     boolean not null default false,
  whatsapp_on  boolean not null default false,
  client_scope text not null default 'all' check (client_scope in ('all', 'own')),
  primary key (department, level)
);
alter table public.access_grid enable row level security;
revoke all on table public.access_grid from public, anon, authenticated;

alter table public.team_roles add column if not exists department text;
alter table public.team_roles add column if not exists level text;
alter table public.team_roles add column if not exists jobs jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_roles_department_fkey') then
    alter table public.team_roles add constraint team_roles_department_fkey
      foreign key (department) references public.departments(key) on update cascade on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'team_roles_level_check') then
    alter table public.team_roles add constraint team_roles_level_check
      check (level is null or level in ('intern', 'executive', 'lead', 'director', 'admin', 'set'));
  end if;
end $$;

-- Each job at each level: the keys it writes. A seed is a first run.
do $$ begin
  if exists (select 1 from public.access_job_keys) then return; end if;
  insert into public.access_job_keys (job, level, keys) values
    ('clients', 'none', '{"clients": "none", "whatsapp": "none"}'::jsonb),
    ('clients', 'view', '{"clients": "view", "whatsapp": "none"}'::jsonb),
    ('clients', 'work', '{"clients": "work", "whatsapp": "none"}'::jsonb),
    ('clients', 'manage', '{"clients": "manage", "whatsapp": "manage"}'::jsonb),
    ('sales', 'none', '{"clients.leads": "none", "clients.past": "none", "clients.quotes": "none", "clients.services": "none", "clients.requests": "none", "clients.documents": "none", "services": "none"}'::jsonb),
    ('sales', 'view', '{"clients.leads": "view", "clients.past": "view", "clients.quotes": "view", "clients.services": "view", "clients.requests": "view", "clients.documents": "view", "services": "view"}'::jsonb),
    ('sales', 'work', '{"clients.leads": "work", "clients.past": "work", "clients.quotes": "work", "clients.services": "work", "clients.requests": "work", "clients.documents": "work", "services": "view"}'::jsonb),
    ('sales', 'manage', '{"clients.leads": "work", "clients.past": "work", "clients.quotes": "manage", "clients.services": "manage", "clients.requests": "manage", "clients.documents": "manage", "services": "manage"}'::jsonb),
    ('content', 'none', '{"ops": "none", "review": "none", "scripts": "none", "links": "none"}'::jsonb),
    ('content', 'view', '{"ops": "view", "review": "view", "scripts": "view", "links": "view"}'::jsonb),
    ('content', 'work', '{"ops": "work", "review": "work", "scripts": "work", "links": "work", "ops.all": "view"}'::jsonb),
    ('content', 'manage', '{"ops": "manage", "review": "manage", "scripts": "manage", "links": "manage", "ops.all": "view", "ops.reports": "view", "ops.time": "manage", "ops.workflows": "work", "ops.override": "work"}'::jsonb),
    ('reports', 'none', '{"reports": "none"}'::jsonb),
    ('reports', 'view', '{"reports": "view"}'::jsonb),
    ('reports', 'work', '{"reports": "work", "reports.whitelabel": "work"}'::jsonb),
    ('reports', 'manage', '{"reports": "manage", "reports.whitelabel": "work", "reports.transfer": "work"}'::jsonb),
    ('creators', 'none', '{"campaigns": "none"}'::jsonb),
    ('creators', 'view', '{"campaigns": "view"}'::jsonb),
    ('creators', 'work', '{"campaigns": "work"}'::jsonb),
    ('creators', 'manage', '{"campaigns": "manage"}'::jsonb),
    ('documents', 'none', '{"register": "none"}'::jsonb),
    ('documents', 'view', '{"register": "view"}'::jsonb),
    ('documents', 'work', '{"register": "work"}'::jsonb),
    ('documents', 'manage', '{"register": "manage"}'::jsonb),
    ('client_money', 'none', '{"clients.billing": "none", "campaigns.finance": "none"}'::jsonb),
    ('client_money', 'view', '{"clients.billing": "view", "campaigns.finance": "view"}'::jsonb),
    ('client_money', 'work', '{"clients.billing": "work", "campaigns.finance": "work"}'::jsonb),
    ('client_money', 'manage', '{"clients.billing": "manage", "campaigns.finance": "manage"}'::jsonb),
    ('payments', 'none', '{"suppliers": "none"}'::jsonb),
    ('payments', 'view', '{"suppliers": "view"}'::jsonb),
    ('payments', 'work', '{"suppliers": "work"}'::jsonb),
    ('payments', 'manage', '{"suppliers": "manage"}'::jsonb),
    ('people', 'none', '{"register.hr": "none", "team.hiring": "none", "team.performance": "none", "team.personnel": "none", "ops.outstation": "none"}'::jsonb),
    ('people', 'view', '{"register.hr": "view", "ops.outstation": "view"}'::jsonb),
    ('people', 'work', '{"register.hr": "work", "team.hiring": "work", "ops.outstation": "view"}'::jsonb),
    ('people', 'manage', '{"register.hr": "manage", "team.hiring": "work", "team.performance": "manage", "team.personnel": "work", "ops.outstation": "view"}'::jsonb),
    ('assets', 'none', '{"team.scan": "none"}'::jsonb),
    ('assets', 'view', '{"team.scan": "none"}'::jsonb),
    ('assets', 'work', '{"team.scan": "work"}'::jsonb),
    ('assets', 'manage', '{"team.scan": "work"}'::jsonb),
    ('team_admin', 'none', '{"team": "none", "activity": "none", "overview": "none", "analytics": "none"}'::jsonb),
    ('team_admin', 'view', '{"team": "view", "activity": "view"}'::jsonb),
    ('team_admin', 'work', '{"team": "work", "activity": "view", "team.announce": "work", "team.notice": "work"}'::jsonb),
    ('team_admin', 'manage', '{"team": "manage", "activity": "view", "team.announce": "work", "team.notice": "work", "team.invite": "work", "team.sessions": "work", "team.handbook": "work", "team.analytics": "work"}'::jsonb),
    ('settings', 'none', '{}'::jsonb),
    ('settings', 'view', '{}'::jsonb),
    ('settings', 'work', '{}'::jsonb),
    ('settings', 'manage', '{"team.settings": "work", "team.upgrade": "work", "team.perfadmin": "work", "ops.numbering": "work", "register.types": "work", "reports.meta": "work", "reports.ai": "work", "clients.vic": "work", "campaigns.files_delete": "work"}'::jsonb);
end $$;

-- The grid, for the departments this install holds. A seed is a first run.
do $$ begin
  if exists (select 1 from public.access_grid) then return; end if;
  insert into public.access_grid (department, level, jobs, ai_on, email_on, whatsapp_on, client_scope)
  select v.department, v.level, v.jobs, v.ai_on, v.email_on, v.whatsapp_on, v.client_scope
    from (values
      ('creative', 'intern', '{"clients": "view", "sales": "none", "content": "work", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, false, false, 'all'),
      ('creative', 'executive', '{"clients": "work", "sales": "none", "content": "work", "reports": "work", "creators": "work", "documents": "work", "client_money": "none", "payments": "work", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('creative', 'lead', '{"clients": "work", "sales": "work", "content": "manage", "reports": "manage", "creators": "manage", "documents": "work", "client_money": "manage", "payments": "work", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('creative', 'director', '{"clients": "manage", "sales": "manage", "content": "manage", "reports": "manage", "creators": "manage", "documents": "manage", "client_money": "manage", "payments": "manage", "people": "view", "assets": "manage", "team_admin": "view", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('marketing', 'intern', '{"clients": "view", "sales": "none", "content": "work", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, false, false, 'all'),
      ('marketing', 'executive', '{"clients": "work", "sales": "none", "content": "work", "reports": "manage", "creators": "work", "documents": "work", "client_money": "none", "payments": "work", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('marketing', 'lead', '{"clients": "work", "sales": "work", "content": "manage", "reports": "manage", "creators": "manage", "documents": "work", "client_money": "manage", "payments": "work", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('marketing', 'director', '{"clients": "manage", "sales": "manage", "content": "manage", "reports": "manage", "creators": "manage", "documents": "manage", "client_money": "manage", "payments": "manage", "people": "view", "assets": "manage", "team_admin": "view", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('sales', 'intern', '{"clients": "work", "sales": "none", "content": "view", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, false, false, false, 'own'),
      ('sales', 'executive', '{"clients": "work", "sales": "work", "content": "view", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, false, false, false, 'own'),
      ('sales', 'lead', '{"clients": "manage", "sales": "manage", "content": "view", "reports": "view", "creators": "view", "documents": "work", "client_money": "work", "payments": "view", "people": "none", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('sales', 'director', '{"clients": "manage", "sales": "manage", "content": "manage", "reports": "view", "creators": "view", "documents": "manage", "client_money": "manage", "payments": "manage", "people": "view", "assets": "manage", "team_admin": "view", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('management', 'intern', '{"clients": "view", "sales": "none", "content": "view", "reports": "none", "creators": "none", "documents": "view", "client_money": "none", "payments": "none", "people": "view", "assets": "work", "team_admin": "none", "settings": "none"}'::jsonb, true, false, false, 'all'),
      ('management', 'executive', '{"clients": "view", "sales": "none", "content": "view", "reports": "view", "creators": "view", "documents": "work", "client_money": "work", "payments": "work", "people": "work", "assets": "work", "team_admin": "view", "settings": "none"}'::jsonb, true, true, false, 'all'),
      ('management', 'lead', '{"clients": "work", "sales": "view", "content": "work", "reports": "work", "creators": "work", "documents": "manage", "client_money": "manage", "payments": "manage", "people": "manage", "assets": "manage", "team_admin": "work", "settings": "none"}'::jsonb, true, true, true, 'all'),
      ('management', 'director', '{"clients": "manage", "sales": "manage", "content": "manage", "reports": "manage", "creators": "manage", "documents": "manage", "client_money": "manage", "payments": "manage", "people": "manage", "assets": "manage", "team_admin": "manage", "settings": "none"}'::jsonb, true, true, true, 'all')
    ) v(department, level, jobs, ai_on, email_on, whatsapp_on, client_scope)
   where exists (select 1 from public.departments d where d.key = v.department);
end $$;

/* The access map a set of jobs writes: each job's keys at its level, a job
   not named at none. */
create or replace function public.access_compose(p_jobs jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    from public.access_job_keys k
    cross join lateral jsonb_each(k.keys) e
   where k.level = coalesce(p_jobs ->> k.job, 'none')
$$;
revoke all on function public.access_compose(jsonb) from public, anon, authenticated;

/* Every jobs group's access and Sensitive details, written from its jobs
   where they differ; the group's colleagues take it through team_role_sync.
   A fixed set (no jobs) is left as it stands. */
create or replace function public.access_roles_build()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.team_roles r
     set access = x.access, sensitive_on = x.sensitive_on, updated_at = now()
    from (select g.slug, public.access_compose(g.jobs) as access,
                 coalesce(g.jobs ->> 'client_money', 'none') <> 'none'
                   or coalesce(g.jobs ->> 'payments', 'none') <> 'none' as sensitive_on
            from public.team_roles g where g.jobs is not null) x
   where r.slug = x.slug
     and (r.access is distinct from x.access or r.sensitive_on is distinct from x.sensitive_on);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.access_roles_build() from public, anon, authenticated;

-- First run: the groups for the cells in use, and each colleague moved.
do $$
declare
  c record;
  lv_name text;
begin
  if exists (select 1 from public.team_roles where jobs is not null) then return; end if;
  for c in select g.*, d.name as dept_name
             from public.access_grid g join public.departments d on d.key = g.department
            where (g.department, g.level) in (('creative', 'intern'), ('creative', 'executive'), ('creative', 'lead'),
                                              ('marketing', 'intern'), ('marketing', 'executive'), ('marketing', 'lead'),
                                              ('sales', 'executive'))
  loop
    lv_name := case c.level when 'intern' then 'Intern' when 'executive' then 'Executive'
                            when 'lead' then 'Lead' else 'Director' end;
    insert into public.team_roles (slug, name, position, department, level, jobs,
                                   ai_on, email_on, whatsapp_on, client_scope)
    values (c.department || '-' || c.level, c.dept_name || ' · ' || lv_name,
            case c.department when 'creative' then 10 when 'marketing' then 20 else 30 end
              + case c.level when 'intern' then 1 when 'executive' then 2 else 3 end,
            c.department, c.level, c.jobs, c.ai_on, c.email_on, c.whatsapp_on, c.client_scope)
    on conflict (slug) do update
      set name = excluded.name, position = excluded.position, department = excluded.department,
          level = excluded.level, jobs = excluded.jobs, ai_on = excluded.ai_on,
          email_on = excluded.email_on, whatsapp_on = excluded.whatsapp_on,
          client_scope = excluded.client_scope;
  end loop;
  perform public.access_roles_build();

  update public.team_roles set name = 'Part time: Reports only', level = 'set' where slug = 'marketing-ads';
  update public.team_roles set name = 'Card only', level = 'set' where slug = 'namecard';
  update public.team_roles set level = 'admin',
         department = (select d.key from public.departments d where d.key = 'management')
   where slug = 'admin';

  update public.team_roles set reports_to = 'creative-lead'
   where slug in ('creative-intern', 'creative-executive')
     and exists (select 1 from public.team_roles x where x.slug = 'creative-lead');
  update public.team_roles set reports_to = 'marketing-lead'
   where slug in ('marketing-intern', 'marketing-executive', 'marketing-ads')
     and exists (select 1 from public.team_roles x where x.slug = 'marketing-lead');
  update public.team_roles set reports_to = 'admin'
   where slug in ('creative-lead', 'marketing-lead', 'sales-executive', 'namecard');

  -- Each colleague, by id, from the group they hold today.
  update public.team_members m set role = v.slug
    from (values ('d1c26fde-8c53-470b-888e-843f03762f7c'::uuid, 'managers', 'creative-lead'),
                 ('53fac227-abd1-49b7-ae1e-2fa4899f1ff8'::uuid, 'managers', 'marketing-lead'),
                 ('f1452bd7-e8aa-4290-a4c3-3d56c084523e'::uuid, 'managers', 'creative-executive'),
                 ('52f64769-2f82-4193-b8ed-8f3e4fdd56d7'::uuid, 'managers', 'creative-executive'),
                 ('e16feae0-4dca-4ba4-aba7-c440ff92accd'::uuid, 'managers', 'marketing-executive'),
                 ('0269339b-a1e0-4589-9a0e-ff3b0577fc08'::uuid, 'account', 'creative-intern'),
                 ('b82d9c43-3696-449a-bb01-55eef95ad018'::uuid, 'account', 'marketing-intern'),
                 ('010340f1-d5c4-483b-877c-0809a4fcc0cd'::uuid, 'account', 'marketing-executive')
         ) v(id, was, slug)
   where m.id = v.id and m.role = v.was
     and exists (select 1 from public.team_roles r where r.slug = v.slug);
end $$;

select public.functions_tidy();
