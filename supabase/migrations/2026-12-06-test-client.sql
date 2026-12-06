-- ===========================================================================
-- TEST CLIENT — a client kept for trying the portal is flagged, and leaves
-- every figure and every watch (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, relayed by the coordinator): the sandbox client read
-- "No contact for 1210 days" in Dashboard › Needs you today. A client used
-- for testing is no work to chase and no figure to count.
-- LAYERS (DESIGN.md §7): identity (the flag is a column on the client, set
-- by id, never found by its name or code); no agency value or word.
-- WHAT IT CHANGES
--   * `clients.is_test` (boolean, false), readable by the team. Only
--     `client_test_set(p_client, p_on)` writes it from a page, at Clients
--     Manage, filed `client.edited` (Test client: off → on);
--     `clients_test_guard` refuses any other write from a page
--     (`test-function`), an insert included.
--   * The sandbox client, by its id, is flagged.
--   * Left out of: `morning_watch_read` (a row stored before the flag
--     was set, today's included), `morning_watch_detect` (every kind: tasks, lead
--     follow-ups, next actions, quiet clients, sets waiting, overdue
--     invoices, late reports), `sm_reports_owed` (the reports' due lists),
--     `client_checklists_due`, `ops_months_not_invoiced`,
--     `ops_month_links_missing` and `feedback_figures` (quiet clients).
--     Each is restated from its last definition with `not c.is_test` alone
--     added.
--   * The pages leave it out of the Dashboard's and Analytics' client reads.
-- ORDER: this file, then the pages (the pages ask for the column). An open
-- tab from before reads every client as it did; the lists above leave the
-- test client out at once.
-- ROLLBACK: run the six functions as schema.sql held them before this band
-- (origin/main 245c7bb), then
--   drop function if exists public.client_test_set(uuid, boolean);
--   drop trigger if exists clients_test_guard on public.clients;
--   drop function if exists public.clients_test_guard();
--   alter table public.clients drop column if exists is_test;
-- Safe to run twice.
-- ===========================================================================

alter table public.clients add column if not exists is_test boolean not null default false;
grant select (is_test) on table public.clients to authenticated;

/* Only `client_test_set` writes the flag from a page: it says so for its
   own transaction (`adspace.test`). The owner's own run passes. */
create or replace function public.clients_test_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or current_user <> 'authenticated'
     or coalesce(current_setting('adspace.test', true), '') = 'on' then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.is_test) or (tg_op = 'UPDATE' and new.is_test is distinct from old.is_test) then
    raise exception 'test-function'
      using hint = 'A client is marked as a test client only from its record, at Clients Manage.';
  end if;
  return new;
end $$;
revoke all on function public.clients_test_guard() from public, anon, authenticated;
create or replace trigger clients_test_guard
  before insert or update of is_test on public.clients
  for each row execute function public.clients_test_guard();

create or replace function public.client_test_set(p_client uuid, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.team_members := public.ops_me();
  c public.clients;
begin
  if m.id is null or not public.allowed('clients', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into c from public.clients x where x.id = p_client;
  if c.id is null or not public.client_seen(p_client, 'view') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if c.is_test = coalesce(p_on, false) then
    return jsonb_build_object('ok', true, 'is_test', c.is_test);
  end if;
  perform set_config('adspace.test', 'on', true);
  update public.clients x set is_test = coalesce(p_on, false) where x.id = p_client returning * into c;
  perform set_config('adspace.test', '', true);
  insert into public.activity_log (actor, action, subject, detail, client_id)
  values (coalesce(nullif(m.name, ''), m.email), 'client.edited', c.name,
          case when c.is_test then 'Test client: off → on' else 'Test client: on → off' end, c.id);
  return jsonb_build_object('ok', true, 'is_test', c.is_test);
end $$;
revoke all on function public.client_test_set(uuid, boolean) from public, anon;
grant execute on function public.client_test_set(uuid, boolean) to authenticated;

-- The sandbox client, by its id.
update public.clients set is_test = true
 where id = '86db12e7-67a7-43bb-9f3b-44652abae63b' and not is_test;

create or replace function public.client_checklists_due()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when (public.ops_me()).id is null or not public.allowed('clients.checklists', 'view') then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('client_id', c.id, 'name', c.name, 'slug', c.slug, 'owner', c.owner,
              'kind', k.kind, 'status', coalesce(r.status, 'open'), 'started', r.id is not null,
              'since', coalesce(c.stage_since, c.created_at)) order by coalesce(c.stage_since, c.created_at))
       from public.clients c
       cross join (values ('onboarding'), ('pre_ads')) k(kind)
       left join public.client_checklists r on r.client_id = c.id and r.kind = k.kind
      where c.stage = 'active' and not c.is_test
        and coalesce(r.status, 'open') <> 'signed'
        and (r.id is not null
             or (select min((e->>'at')::timestamptz) from jsonb_array_elements(coalesce(c.stage_log, '[]'::jsonb)) e
                  where e->>'stage' = 'active' and e->>'at' is not null)
                >= ('2026-10-15'::date)::timestamp at time zone public.agency_tz())
        and public.client_scope_ok('client', c.id, 'view')
        and not exists (select 1 from public.ops_engagement_checks x join public.ops_engagements e on e.id = x.engagement_id
                         where e.client_id = c.id and x.key = k.kind and x.state = 'na')), '[]'::jsonb) end
$$;
revoke all on function public.client_checklists_due() from public, anon;
grant execute on function public.client_checklists_due() to authenticated;

create or replace function public.ops_months_not_invoiced()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.allowed('clients.billing', 'manage') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('engagement', e.id, 'client', c.id, 'name', c.name, 'slug', c.slug,
             'owner', c.owner, 'period', e.period, 'checked_at', m.checked_at, 'since', w.starts)
             order by e.period, c.name)
      from public.ops_month_invoices m
      join public.ops_engagements e on e.id = m.engagement_id
      join public.clients c on c.id = e.client_id
      cross join lateral public.month_invoice_window(e.period) w
     where m.state = 'none' and e.status <> 'cancelled'
       and (m.checked_at at time zone public.agency_tz())::date > w.starts
       and not c.is_test and public.client_seen(c.id, 'view')), '[]'::jsonb);
end $$;
revoke all on function public.ops_months_not_invoiced() from public, anon;
grant execute on function public.ops_months_not_invoiced() to authenticated;

create or replace function public.ops_month_links_missing()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  out jsonb := '[]'::jsonb;
begin
  if me.id is null then return out; end if;
  if public.allowed('ops', 'view') and public.allowed('clients.services', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'line', 'id', e.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', e.period, 'since', e.created_at)
               order by e.period, c.name)
        from public.ops_engagements e
        join public.clients c on c.id = e.client_id
       where e.service_line_id is null and e.status not in ('completed', 'cancelled')
         and e.period >= '2026-10' and not c.is_test and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  if public.allowed('review.sets', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'set', 'id', b.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', b.period, 'title', b.title, 'since', b.created_at)
               order by b.period, c.name)
        from public.batches b
        join public.clients c on c.id = b.client_id
       where b.engagement_id is null and b.period is not null and b.period >= '2026-10'
         and not c.is_test and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  if public.allowed('reports', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'report', 'id', r.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', to_char(r.period_start, 'YYYY-MM'),
               'report_kind', r.kind, 'brand', r.brand_name, 'since', r.created_at)
               order by r.period_start, c.name)
        from public.sm_reports r
        join public.clients c on c.id = r.client_id
       where r.engagement_id is null and not r.on_request and r.period_start >= date '2026-10-01'
         and not c.is_test and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  return out;
end $$;
revoke all on function public.ops_month_links_missing() from public, anon;
grant execute on function public.ops_month_links_missing() to authenticated;

create or replace function public.sm_reports_owed(p_period text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_period   text := coalesce(nullif(btrim(p_period), ''),
                       to_char(date_trunc('month', now() at time zone public.agency_tz()) - interval '1 month', 'YYYY-MM'));
  v_items    jsonb := '[]'::jsonb;
  v_seen     uuid[] := '{}';
  v_task     uuid;
  v_tdue     timestamptz;
  v_assignee text;
  v_due      timestamptz;
  v_found    boolean;
  e          record;
  k          text;
  r          record;
begin
  if not public.allowed('reports', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if v_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('error', 'bad-period'); end if;

  -- Every report a month of the period asks for, found or not started.
  for e in
    select x.id, x.client_id, x.reports, s.starts, s.ends, c.name as client_name, c.slug as client_slug
      from public.ops_engagements x
      join public.clients c on c.id = x.client_id
     cross join lateral public.ops_month_span(x.period, x.start_day) s
     where x.period = v_period and x.status <> 'cancelled' and cardinality(x.reports) > 0
       and not c.is_test and public.client_row_seen_by(c.stage, c.owner, c.owner_id, c.sales_by, 'view')
     order by c.name
  loop
    foreach k in array e.reports loop
      v_task := null; v_tdue := null; v_assignee := null;
      select x.id, x.current_final_due_at, m.name into v_task, v_tdue, v_assignee
        from public.ops_tasks x
        left join public.ops_task_assignees a
          on a.task_id = x.id and a.responsibility = 'owner' and a.ended_at is null
        left join public.team_members m on m.id = a.team_member_id
       where x.engagement_id = e.id and x.source_type = 'report_' || k
         and x.cancelled_at is null and x.archived_at is null
       order by x.created_at desc limit 1;
      v_due := coalesce(v_tdue,
        ((e.ends + public.app_setting('report_due_days', e.ends)::integer)::timestamp + time '23:59') at time zone public.agency_tz());
      v_found := false;
      for r in
        select y.id, y.status, y.sent_on, b.name as brand_name
          from public.sm_reports y
          left join public.client_brands b on b.id = y.brand_id
         where y.client_id = e.client_id and y.kind = k and not y.on_request
           and y.period_end between e.starts and e.ends
         order by b.name nulls first, y.period_start
      loop
        v_found := true;
        v_seen := v_seen || r.id;
        v_items := v_items || jsonb_build_object(
          'client_id', e.client_id, 'client', e.client_name, 'slug', e.client_slug, 'kind', k,
          'brand', r.brand_name, 'report_id', r.id, 'status', r.status, 'sent_on', r.sent_on,
          'asked', true, 'task_id', v_task, 'assignee', v_assignee, 'due', v_due,
          'late', r.status <> 'published' and now() > v_due);
      end loop;
      if not v_found then
        v_items := v_items || jsonb_build_object(
          'client_id', e.client_id, 'client', e.client_name, 'slug', e.client_slug, 'kind', k,
          'brand', null, 'report_id', null, 'status', 'none', 'sent_on', null,
          'asked', true, 'task_id', v_task, 'assignee', v_assignee, 'due', v_due, 'late', now() > v_due);
      end if;
    end loop;
  end loop;

  -- Every report made for the period that no month's tick asked for: it
  -- belongs to the month whose span holds its last day, else to the
  -- calendar month of that day.
  for r in
    select y.id, y.client_id, y.kind, y.status, y.sent_on, y.period_end,
           c.name as client_name, c.slug as client_slug, b.name as brand_name
      from public.sm_reports y
      join public.clients c on c.id = y.client_id
      left join public.client_brands b on b.id = y.brand_id
     where not (y.id = any (v_seen)) and not y.on_request
       and coalesce((select x.period from public.ops_engagements x
                      cross join lateral public.ops_month_span(x.period, x.start_day) s
                      where x.client_id = y.client_id and x.status <> 'cancelled'
                        and y.period_end between s.starts and s.ends
                      order by x.period desc limit 1),
                    to_char(y.period_end, 'YYYY-MM')) = v_period
       and not c.is_test and public.client_row_seen_by(c.stage, c.owner, c.owner_id, c.sales_by, 'view')
     order by c.name, y.kind, b.name nulls first
  loop
    v_due := ((r.period_end + public.app_setting('report_due_days', r.period_end)::integer)::timestamp + time '23:59') at time zone public.agency_tz();
    v_items := v_items || jsonb_build_object(
      'client_id', r.client_id, 'client', r.client_name, 'slug', r.client_slug, 'kind', r.kind,
      'brand', r.brand_name, 'report_id', r.id, 'status', r.status, 'sent_on', r.sent_on,
      'asked', false, 'task_id', null, 'assignee', null, 'due', v_due,
      'late', r.status <> 'published' and now() > v_due);
  end loop;

  return jsonb_build_object('period', v_period, 'items', v_items);
end $$;
revoke all on function public.sm_reports_owed(text) from public, anon, authenticated;
grant execute on function public.sm_reports_owed(text) to authenticated;

create or replace function public.feedback_figures(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_from  timestamptz;
  v_to    timestamptz;
  v_prev  timestamptz;
  v_quiet int;
begin
  if me.id is null or not public.allowed('clients', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then return jsonb_build_object('error', 'bad-period'); end if;
  v_from := p_from::timestamp at time zone public.agency_tz();
  v_to   := (p_to + 1)::timestamp at time zone public.agency_tz();
  v_prev := (p_from - (p_to - p_from + 1))::timestamp at time zone public.agency_tz();
  v_quiet := coalesce(public.app_setting('feedback_quiet_months', (now() at time zone public.agency_tz())::date), 6)::int;
  return jsonb_build_object('ok', true,
    'rating', (select round(avg(s.score)::numeric, 1) from public.feedback_responses s
                where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'rating_n', (select count(*) from public.feedback_responses s
                  where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'nps', (select round(100.0 * (count(*) filter (where s.band = 'high') - count(*) filter (where s.band = 'low')) / nullif(count(*), 0))
              from public.feedback_responses s
             where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'nps_n', (select count(*) from public.feedback_responses s
               where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to and public.client_seen(s.client_id, 'view')),
    'low_open', (select count(*) from public.feedback_responses s
                  left join public.ops_tasks t on t.id = s.followup_task_id
                  where s.band = 'low' and t.completed_at is null and public.client_seen(s.client_id, 'view')),
    'low_oldest', (select min(s.submitted_at) from public.feedback_responses s
                    left join public.ops_tasks t on t.id = s.followup_task_id
                    where s.band = 'low' and t.completed_at is null and public.client_seen(s.client_id, 'view')),
    'quiet_months', v_quiet,
    'quiet', (select count(*) from public.clients c
               where c.stage = 'active' and not c.is_test and public.client_seen(c.id, 'view')
                 and not exists (select 1 from public.feedback_requests r where r.client_id = c.id
                                  and r.created_at >= (now() - make_interval(months => v_quiet)))),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.manager_id, 'name', p.manager_name,
               'requested', p.requested, 'answered', p.answered, 'rating', p.rating, 'nps', p.nps,
               'manager_score', case when public.feedback_sees_manager(p.manager_id) then p.mgr end,
               'manager_max', case when public.feedback_sees_manager(p.manager_id) then
                 (select x.scale_max from public.feedback_questions x where x.kind = 'quick' and x.key = 'manager') end,
               'manager_before', case when public.feedback_sees_manager(p.manager_id) then p.mgr_before end)
             order by p.manager_name)
        from (
          select r.manager_id, max(r.manager_name) as manager_name,
                 count(*) filter (where r.created_at >= v_from and r.created_at < v_to) as requested,
                 count(s.id) filter (where s.submitted_at >= v_from and s.submitted_at < v_to) as answered,
                 round(avg(s.score) filter (where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to)::numeric, 1) as rating,
                 round(100.0 * (count(*) filter (where s.kind = 'review' and s.band = 'high' and s.submitted_at >= v_from and s.submitted_at < v_to)
                              - count(*) filter (where s.kind = 'review' and s.band = 'low' and s.submitted_at >= v_from and s.submitted_at < v_to))
                       / nullif(count(*) filter (where s.kind = 'review' and s.submitted_at >= v_from and s.submitted_at < v_to), 0)) as nps,
                 round(avg(s.manager_score) filter (where s.kind = 'quick' and s.submitted_at >= v_from and s.submitted_at < v_to)::numeric, 1) as mgr,
                 round(avg(s.manager_score) filter (where s.kind = 'quick' and s.submitted_at >= v_prev and s.submitted_at < v_from)::numeric, 1) as mgr_before
            from public.feedback_requests r
            left join public.feedback_responses s on s.request_id = r.id
           where r.manager_id is not null and public.client_seen(r.client_id, 'view')
             and r.created_at >= v_prev and r.created_at < v_to
           group by r.manager_id
        ) p
       where p.requested > 0 or p.answered > 0), '[]'::jsonb));
end $$;
revoke all on function public.feedback_figures(date, date) from public, anon;
grant execute on function public.feedback_figures(date, date) to authenticated;

create or replace function public.morning_watch_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_quiet integer := greatest(coalesce(public.app_setting('watch_quiet_days', v_today), 14)::integer, 1);
  v_wait integer := greatest(coalesce(public.app_setting('watch_wait_days', v_today), 3)::integer, 1);
  v_items jsonb := '[]'::jsonb;
  v_owed jsonb;
  v_tasks uuid[] := '{}';
begin
  if v_me.id is null then return '[]'::jsonb; end if;
  if public.morning_watch_kind_ok('task_late') then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb), coalesce(array_agg(x.tid), '{}') into v_items, v_tasks from (
      select t.id as tid, jsonb_build_object('key', 'task:' || t.id, 'kind', case when public.ops_task_late(t.id) then 'task_late' else 'task_today' end,
        'id', t.id, 'title', left(coalesce(t.code || ' ', '') || t.title, 160), 'client', c.name, 'client_id', t.client_id,
        'days', case when public.ops_task_late(t.id) and t.current_final_due_at is not null
                     then greatest(v_today - (t.current_final_due_at at time zone public.agency_tz())::date, 0) else 0 end,
        'due', (t.current_final_due_at at time zone public.agency_tz())::date,
        'open', jsonb_build_object('kind', 'task', 'id', t.id)) as j
        from public.ops_tasks t
        join public.ops_task_assignees a on a.task_id = t.id and a.team_member_id = v_me.id
         and a.responsibility = 'owner' and a.ended_at is null
        left join public.clients c on c.id = t.client_id
       where t.completed_at is null and not coalesce(c.is_test, false) and t.cancelled_at is null and t.archived_at is null
         and (public.ops_task_late(t.id)
              or (t.current_final_due_at at time zone public.agency_tz())::date = v_today)) x;
  end if;
  if public.morning_watch_kind_ok('lead_followup') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'lead:' || c.id, 'kind', 'lead_followup',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'stage', c.stage,
        'days', floor(extract(epoch from now() - c.stage_since - make_interval(hours => l.hrs)) / 86400)::integer,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select case
          when c.stage = 'lead' then coalesce(public.app_setting(case when c.vic_at is not null then 'vic_lead_followup_hours' else 'lead_followup_hours' end, v_today), 0)
          else coalesce(public.app_setting(case when c.vic_at is not null then 'vic_proposal_followup_days' else 'proposal_followup_days' end, v_today), 0) * 24
        end::integer as hrs) l
     where c.stage in ('lead', 'proposal') and not c.is_test and (c.sales_by = v_me.id or c.owner_id = v_me.id)
       and c.stage_since is not null and l.hrs > 0 and c.stage_since + make_interval(hours => l.hrs) <= now()), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('next_action') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'touch:' || x.id, 'kind', 'next_action',
        'id', x.id, 'title', left(x.next_action, 160), 'client', c.name, 'client_id', c.id,
        'days', v_today - x.next_at, 'due', x.next_at,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.client_touches x join public.clients c on c.id = x.client_id
     where x.by_whom_id = v_me.id and not c.is_test and x.archived_at is null and x.done_at is null
       and x.next_action is not null and x.next_at <= v_today), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('client_quiet') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'quiet:' || c.id, 'kind', 'client_quiet',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'days', v_today - q.last_day,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select greatest((select max(x.happened_at) from public.client_touches x
                                            where x.client_id = c.id and x.archived_at is null),
                                          (c.stage_since at time zone public.agency_tz())::date) as last_day) q
     where c.stage = 'active' and not c.is_test and c.owner_id = v_me.id and q.last_day is not null
       and q.last_day <= v_today - v_quiet), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('set_waiting') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'set:' || b.id, 'kind', 'set_waiting',
        'id', b.id, 'title', b.title, 'client', c.name, 'client_id', c.id,
        'days', v_today - (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date,
        'posts', w.n_posts, 'decided', w.n_approved + w.n_changes,
        'open', jsonb_build_object('kind', 'set', 'id', b.id, 'client_id', c.id)))
      from public.review_sets_waiting() w
      join public.batches b on b.id = w.set_id
      join public.clients c on c.id = b.client_id
     where c.owner_id = v_me.id and not c.is_test
       and (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date <= v_today - v_wait), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('invoice_overdue') then
    /* Read from the one book (2026-12-01, CASH FLOW): a client's invoice
       whether its contact is linked to the client or to one of its
       companies, overdue by the one rule (`payments_due`). */
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'invoice:' || d.doc_id, 'kind', 'invoice_overdue',
        'id', d.doc_id, 'title', coalesce(nullif(d.number, ''), 'Invoice'), 'client', c.name, 'client_id', c.id,
        'days', v_today - d.overdue_from, 'due', d.overdue_from, 'amount', d.overdue, 'currency', d.currency,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'billing')))
      from public.payments_book(v_today) d
      join public.clients c on c.id = d.client_id
     where d.source = 'client' and d.overdue > 0 and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('report_late') then
    v_owed := public.sm_reports_owed(null);
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'report:' || coalesce(r ->> 'report_id', (r ->> 'client_id') || ':' || (r ->> 'kind')),
        'kind', 'report_late', 'id', r ->> 'report_id', 'title', case r ->> 'kind' when 'ads' then 'Advertising Report' else 'Accounts Report' end,
        'client', c.name, 'client_id', c.id,
        'days', greatest(v_today - ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date, 0),
        'open', case when r ->> 'report_id' is not null then jsonb_build_object('kind', 'report', 'id', r ->> 'report_id')
                     when r ->> 'task_id' is not null then jsonb_build_object('kind', 'task', 'id', r ->> 'task_id')
                     else jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug) end))
      from jsonb_array_elements(case when jsonb_typeof(v_owed -> 'items') = 'array' then v_owed -> 'items' else '[]'::jsonb end) r
      join public.clients c on c.id = (r ->> 'client_id')::uuid
     where (r ->> 'late')::boolean and not c.is_test and c.owner_id = v_me.id
       and not (coalesce(r ->> 'task_id', '') <> '' and (r ->> 'task_id')::uuid = any (v_tasks))), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(i order by
      case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
      (i ->> 'days')::integer desc nulls last, i ->> 'key')
    from (select i from jsonb_array_elements(v_items) i
           order by case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                    (i ->> 'days')::integer desc nulls last, i ->> 'key'
           limit 7) s), '[]'::jsonb);
end $$;
revoke all on function public.morning_watch_detect() from public, anon, authenticated;

create or replace function public.morning_watch_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_max integer := coalesce(public.app_setting('watch_refresh_day', v_today), 3)::integer;
  v_row public.morning_watch;
  v_items jsonb;
begin
  if v_me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not coalesce(public.morning_watch_on(), false) then return jsonb_build_object('ok', true, 'on', false); end if;
  select * into v_row from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today;
  v_items := case when v_row.id is null then public.morning_watch_detect() else v_row.items end;
  return jsonb_build_object('ok', true, 'on', true, 'day', v_today,
    'state', coalesce(v_row.state, 'none'), 'made_at', v_row.made_at, 'drafted_at', v_row.drafted_at,
    'at', coalesce(public.app_setting('watch_at', v_today), 741),
    'left', greatest(v_max - coalesce(v_row.refreshes, 0), 0),
    'items', (select coalesce(jsonb_agg(i order by n), '[]'::jsonb) from jsonb_array_elements(v_items) with ordinality e(i, n)
               where public.morning_watch_kind_ok(i ->> 'kind')
                 and not exists (select 1 from public.clients c where c.is_test and c.id::text = i ->> 'client_id')));
end $$;
revoke all on function public.morning_watch_read() from public, anon;
grant execute on function public.morning_watch_read() to authenticated;

select public.functions_tidy();
