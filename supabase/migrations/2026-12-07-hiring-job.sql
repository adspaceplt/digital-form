-- ============================================================================
-- HIRING, A JOB OF ITS OWN (2026-12-07)
-- ============================================================================
-- WHY (QR, 2026-12-07: "I need my lead able to see and add applicant ...
-- hiring only, all leads or departments only. no hr letters strictly").
-- Hiring (`team.hiring`) was written only by the grid's People job, whose
-- Edit also writes HR letters (`register.hr`), so a Lead could not be given
-- candidates without HR letters. Hiring becomes the grid's thirteenth job,
-- None or Edit (`team.hiring` is only ever asked at Edit; deleting a
-- candidate stays an admin's), and People no longer writes it.
--
-- WHAT
--   * access_job_keys: `hiring` none -> team.hiring none, work ->
--     team.hiring work (view and manage write as none and work, never
--     offered); `team.hiring` leaves every `people` row.
--   * Every cell takes `hiring` from what its People job wrote: Edit where
--     People was Edit or Manage, else None; an exception on People that
--     moved Hiring keeps it as a Hiring exception. Each cell's group takes
--     its cell. Every colleague's access is then checked against what it
--     was, every key at View, Edit and Manage through allowed_of; any
--     difference undoes the whole file (hiring-moved).
--   * Then the Lead of Creative, Marketing and Sales takes Hiring at Edit,
--     filed team.group_changed as access_cell_set files it; People stays as
--     it is, so no HR letters. Management keeps what it held.
--   * access_cell_set and team_member_exception_set take `hiring` (None or
--     Edit); access_job_word names it.
--   All of it a first run (no `hiring` job yet); a second run restates the
--   three functions alone.
--
-- ORDER: this file, then the pages (the grid draws the Hiring row from the
-- cells it reads; an old tab's grid shows no Hiring row and its People row
-- no longer reads hiring, both harmless; an old tab offers no Hiring cell).
--
-- ROLLBACK (Hiring back into People, the Leads' Hiring gone):
--   update public.access_job_keys set keys = keys || '{"team.hiring": "none"}'::jsonb where job = 'people' and level = 'none';
--   update public.access_job_keys set keys = keys || '{"team.hiring": "work"}'::jsonb where job = 'people' and level in ('work', 'manage');
--   delete from public.access_job_keys where job = 'hiring';
--   update public.access_grid set jobs = jobs - 'hiring';
--   update public.team_members set access_plus = access_plus - 'hiring' where access_plus ? 'hiring';
--   update public.team_roles r set jobs = g.jobs, access = public.access_compose(g.jobs)
--     from public.access_grid g where r.jobs is not null and not coalesce(r.is_admin, false)
--      and r.department = g.department and r.level = g.level;
--   then access_cell_set, team_member_exception_set and access_job_word
--   restated from 2026-12-06-access-grid-edit.sql.
-- ============================================================================

/* A job's words, for the Activity record. */
create or replace function public.access_job_word(p_job text)
returns text language sql immutable set search_path = public as $$
  select case p_job
    when 'clients' then 'Clients' when 'sales' then 'Sales' when 'content' then 'Content and review'
    when 'reports' then 'Reports and ads' when 'creators' then 'Creators' when 'documents' then 'Documents'
    when 'client_money' then 'Client money' when 'payments' then 'Supplier and creator payments'
    when 'people' then 'People' when 'hiring' then 'Hiring' when 'assets' then 'Assets' when 'team_admin' then 'Team admin'
    when 'settings' then 'Settings' when 'ai_on' then 'Use AI' when 'email_on' then 'Send email'
    when 'whatsapp_on' then 'Send WhatsApp' when 'client_scope' then 'Clients they see'
    else p_job end
$$;
revoke all on function public.access_job_word(text) from public, anon, authenticated;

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
               'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    if p_value is null or p_value not in ('none', 'view', 'work', 'manage')
       or (p_key = 'settings' and p_value not in ('none', 'manage'))
       or (p_key = 'hiring' and p_value not in ('none', 'work')) then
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
          '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "hiring": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb)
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
                                    'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    return jsonb_build_object('error', 'bad-key');
  end if;
  if p_level is not null and (p_level not in ('none', 'view', 'work', 'manage')
                              or (p_job = 'settings' and p_level not in ('none', 'manage'))
                              or (p_job = 'hiring' and p_level not in ('none', 'work'))) then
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
            || case when p_level is null or p_level = v_cell then ' (as their level)' else '' end);
  return jsonb_build_object('ok', true, 'access_plus', v_plus);
end $$;
revoke all on function public.team_member_exception_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_member_exception_set(uuid, text, text) to authenticated;

-- First run: Hiring out of People, every colleague as they were, then the Leads.
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_diff text;
  c record;
  v_dept text;
begin
  if exists (select 1 from public.access_job_keys where job = 'hiring') then return; end if;
  if not exists (select 1 from public.access_job_keys where job = 'people') then return; end if;

  /* What every colleague is allowed today, every key at every level. */
  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_before
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;

  insert into public.access_job_keys (job, level, keys) values
    ('hiring', 'none', '{"team.hiring": "none"}'::jsonb),
    ('hiring', 'view', '{"team.hiring": "none"}'::jsonb),
    ('hiring', 'work', '{"team.hiring": "work"}'::jsonb),
    ('hiring', 'manage', '{"team.hiring": "work"}'::jsonb);
  update public.access_job_keys set keys = keys - 'team.hiring' where job = 'people';

  update public.access_grid
     set jobs = jobs || jsonb_build_object('hiring',
           case when coalesce(jobs ->> 'people', 'none') in ('work', 'manage') then 'work' else 'none' end);
  /* An exception on People that moved Hiring keeps it. */
  update public.team_members m
     set access_plus = m.access_plus || jsonb_build_object('hiring',
           case when m.access_plus ->> 'people' in ('work', 'manage') then 'work' else 'none' end)
    from public.team_roles r
   where r.slug = m.role and r.jobs is not null and m.access_plus ? 'people'
     and (m.access_plus ->> 'people' in ('work', 'manage')) is distinct from
         (coalesce(r.jobs ->> 'people', 'none') in ('work', 'manage'));
  update public.team_roles r
     set jobs = g.jobs, access = public.access_compose(g.jobs), updated_at = now()
    from public.access_grid g
   where r.jobs is not null and not coalesce(r.is_admin, false)
     and r.department = g.department and r.level = g.level;
  /* A colleague with exceptions composes afresh (team_role_defaults). */
  update public.team_members m set access_plus = m.access_plus
   where m.access_plus <> '{}'::jsonb;

  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_after
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;
  select string_agg(b.key, ', ') into v_diff
    from jsonb_each(v_before) b
   where (v_after -> b.key) is distinct from b.value;
  if v_diff is null then
    select string_agg(a.key, ', ') into v_diff
      from jsonb_each(v_after) a
     where (v_after -> a.key) is distinct from coalesce(v_before -> a.key, 'false'::jsonb);
  end if;
  if v_diff is not null then
    raise exception 'hiring-moved' using detail = left(v_diff, 2000);
  end if;

  /* The Leads of Creative, Marketing and Sales see and add candidates. */
  for c in select g.department, g.level from public.access_grid g
            where g.level = 'lead' and g.department in ('creative', 'marketing', 'sales')
              and coalesce(g.jobs ->> 'hiring', 'none') = 'none'
  loop
    update public.access_grid x set jobs = x.jobs || '{"hiring": "work"}'::jsonb
     where x.department = c.department and x.level = c.level;
    update public.team_roles r
       set jobs = g.jobs, access = public.access_compose(g.jobs), updated_at = now()
      from public.access_grid g
     where g.department = c.department and g.level = c.level
       and r.jobs is not null and not coalesce(r.is_admin, false)
       and r.department = c.department and r.level = c.level;
    select d.name into v_dept from public.departments d where d.key = c.department;
    insert into public.activity_log (actor, action, subject, detail)
    values ('Portal', 'team.group_changed', coalesce(v_dept, c.department) || ' · ' || initcap(c.level),
            public.access_job_word('hiring') || ': ' || public.access_value_word('none') || ' → ' || public.access_value_word('work'));
  end loop;
end $$;

select public.functions_tidy();
