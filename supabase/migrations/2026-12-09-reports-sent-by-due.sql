-- ===========================================================================
-- REPORTS SENT BY THEIR DUE DAY (2026-12-09)
-- ===========================================================================
-- WHY: QR, 9 Dec 2026: a month's report is sent to the client by the 7th of
-- the month after (`report_due_days` after the period) by the client's
-- person in charge. One not marked as sent by then is urgent in Morning
-- watch and in the daily email; one still in review or confirmed is not
-- late; one published and not sent is (November stood with two such and
-- nothing said). The daily email also lists what else now waits on a
-- colleague after the builds of 5 to 8 Dec.
-- WHAT IT CHANGES
--   * `sm_reports_owed_items(p_period)` (new, closed to every caller): the
--     owed reports as plain data with no access check; late is past due and
--     not started, a draft, or published and not sent (`unsent`).
--   * `sm_reports_owed`: the same gate (Reports Full Access), reading it.
--   * `morning_watch_kind_ok`: a late report at Reports Work.
--   * `morning_watch_detect`: the client's person in charge is told of
--     each late report, first and never cut by the seven; a late report
--     task of theirs is said once, as its report.
--   * `team_mail_detect`: a late report under Urgent (Not sent where
--     published); to approve, a recognition (Performance Work), a supplier
--     waiting for approval (Suppliers Work), a delete request (admins); as
--     tasks, an asset past its day back (its holder), the yearly asset
--     check past its day (Assets Work), last month's self-rating while open,
--     a scorecard owed after an interview (the candidate's owner and
--     interviewers alone), a signed document not yet sealed (who issued it).
-- ORDER: the pages first (js/overview.js reads `unsent`, absent before:
-- no change but the words), then this file, then `team-mail` and
-- `mail-preview` with `_shared/mailrender.ts` (the Urgent heading; before
-- them an urgent item is listed under no heading, so this file waits on
-- nothing but the emails' order). Safe to run twice.
-- ROLLBACK: run `sm_reports_owed` from 2026-10-07-reports-owed.sql (its
-- last form in schema.sql before this band), `morning_watch_kind_ok` and
-- `morning_watch_detect` from their last form before this band,
-- `team_mail_detect` from 2026-12-06-team-mail-fixes.sql, then
-- `drop function if exists public.sm_reports_owed_items(text);`.
-- ===========================================================================

-- REPORTS SENT BY THEIR DUE DAY ----------------------------------------------

/* Every report a month of the period asks for, and each made for it no
   month asked for, as plain data with no access check (closed to every
   caller): `sm_reports_owed` gates it for the Dashboard, Morning watch
   reads it as the client's person in charge. A report is late once its due
   day (`report_due_days` after the period) has passed while it is not
   started, a draft, or published and not marked as sent (`unsent`); one in
   review or confirmed is not late (QR, 2026-12-09). */
create or replace function public.sm_reports_owed_items(p_period text default null)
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
          'unsent', r.status = 'published' and r.sent_on is null,
          'late', now() > v_due and (r.status = 'draft' or (r.status = 'published' and r.sent_on is null)));
      end loop;
      if not v_found then
        v_items := v_items || jsonb_build_object(
          'client_id', e.client_id, 'client', e.client_name, 'slug', e.client_slug, 'kind', k,
          'brand', null, 'report_id', null, 'status', 'none', 'sent_on', null,
          'asked', true, 'task_id', v_task, 'assignee', v_assignee, 'due', v_due, 'unsent', false, 'late', now() > v_due);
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
      'unsent', r.status = 'published' and r.sent_on is null,
      'late', now() > v_due and (r.status = 'draft' or (r.status = 'published' and r.sent_on is null)));
  end loop;

  return jsonb_build_object('period', v_period, 'items', v_items);
end $$;
revoke all on function public.sm_reports_owed_items(text) from public, anon, authenticated;

/* The reports a month asks for, at Reports Full Access (the Dashboard). */
create or replace function public.sm_reports_owed(p_period text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.allowed('reports', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  return public.sm_reports_owed_items(p_period);
end $$;
revoke all on function public.sm_reports_owed(text) from public, anon, authenticated;
grant execute on function public.sm_reports_owed(text) to authenticated;

/* Whether a kind of item may be read by the caller now: its module on and
   its section at the level the screen that holds it asks. */
create or replace function public.morning_watch_kind_ok(p_kind text)
returns boolean
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'task_late' then public.module_on('ops') and public.allowed('ops', 'view')
    when 'task_today' then public.module_on('ops') and public.allowed('ops', 'view')
    when 'lead_followup' then public.module_on('clients') and public.allowed('clients.leads', 'view')
    when 'next_action' then public.module_on('clients') and public.allowed('clients.calls', 'view')
    when 'client_quiet' then public.module_on('clients') and public.allowed('clients', 'view')
    when 'set_waiting' then public.module_on('review') and public.allowed('review.sets', 'view')
    when 'invoice_overdue' then public.module_on('bukku') and public.module_on('clients') and public.allowed('clients.billing', 'manage')
    when 'report_late' then public.module_on('reports') and public.allowed('reports', 'work')
    else false end
$$;
revoke all on function public.morning_watch_kind_ok(text) from public, anon, authenticated;

/* What needs the caller today, as plain data: a report owed past its due
   day first and always, then seven at most, the latest first. */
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
  v_rep jsonb;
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
    v_owed := public.sm_reports_owed_items(null);
    v_rep := coalesce((select jsonb_agg(jsonb_build_object('key', 'report:' || coalesce(r ->> 'report_id', (r ->> 'client_id') || ':' || (r ->> 'kind')),
        'kind', 'report_late', 'id', r ->> 'report_id', 'title', case r ->> 'kind' when 'ads' then 'Advertising Report' else 'Accounts Report' end,
        'client', c.name, 'client_id', c.id, 'task', r ->> 'task_id', 'unsent', coalesce((r ->> 'unsent')::boolean, false),
        'due', ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date,
        'days', greatest(v_today - ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date, 0),
        'open', case when r ->> 'report_id' is not null then jsonb_build_object('kind', 'report', 'id', r ->> 'report_id')
                     when r ->> 'task_id' is not null then jsonb_build_object('kind', 'task', 'id', r ->> 'task_id')
                     else jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug) end))
      from jsonb_array_elements(case when jsonb_typeof(v_owed -> 'items') = 'array' then v_owed -> 'items' else '[]'::jsonb end) r
      join public.clients c on c.id = (r ->> 'client_id')::uuid
     where (r ->> 'late')::boolean and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
    /* A late report task of the caller's is said once, as its report. */
    v_items := coalesce((select jsonb_agg(i) from jsonb_array_elements(v_items) i
                          where not (i ->> 'kind' in ('task_late', 'task_today')
                                     and exists (select 1 from jsonb_array_elements(v_rep) x where x ->> 'task' = i ->> 'id'))), '[]'::jsonb) || v_rep;
  end if;
  /* A report owed past its due day leads, and is never cut by the seven:
     the client's person in charge sends it by then (QR, 2026-12-09). */
  return coalesce((select jsonb_agg(i order by n)
    from (select i, row_number() over (order by case when i ->> 'kind' = 'report_late' then 0 else 1 end,
                   case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as n,
                 row_number() over (partition by i ->> 'kind' = 'report_late'
                   order by case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as k
            from jsonb_array_elements(v_items) i) s
   where s.i ->> 'kind' = 'report_late' or s.k <= 7), '[]'::jsonb);
end $$;
revoke all on function public.morning_watch_detect() from public, anon, authenticated;

create or replace function public.team_mail_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_items jsonb := '[]'::jsonb;
  v_watch jsonb;
  v_lm date := (date_trunc('month', now() at time zone public.agency_tz()) - interval '1 month')::date;
begin
  if me.id is null then return '[]'::jsonb; end if;
  /* To sign or acknowledge: the one copy the ten-minute urgent check reads alone. */
  v_items := public.team_mail_ack_detect();
  /* To approve: a due date change asked of the caller. */
  if public.morning_watch_kind_ok('task_late') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'due:' || q.id,
        'group', 'approve', 'title', 'New due date for ' || left(coalesce(t.code || ' ', '') || t.title, 140) || ' from ' || coalesce(a.name, 'a colleague'),
        'since', q.asked_at,
        'note', 'Requested ' || public.team_mail_day((q.asked_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=work&open=' || t.id) order by q.asked_at)
      from public.ops_due_requests q
      join public.ops_tasks t on t.id = q.task_id
      left join public.team_members a on a.id = q.asked_by
     where q.state = 'asked' and q.decider_id = me.id), '[]'::jsonb);
  end if;
  /* What else waits on the caller since the builds of 5 to 8 Dec (QR,
     2026-12-09), each asked of its module and access as the screen that
     holds it asks, and each to whom it waits on alone. */
  /* To approve: a recognition another colleague gave, at Performance Work. */
  if public.module_on('performance') and public.allowed('team.performance', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'recognition:' || r.id,
        'group', 'approve', 'title', 'Recognition for ' || coalesce(m.name, 'a colleague') || ' from ' || coalesce(g.name, 'a colleague'),
        'since', r.created_at,
        'note', 'Given ' || public.team_mail_day(r.given_on),
        'url', '/admin/?s=team&tab=performance') order by r.created_at)
      from public.perf_recognitions r
      left join public.team_members m on m.id = r.team_member_id
      left join public.team_members g on g.id = r.giver_id
     where r.status = 'waiting' and r.giver_id <> me.id and r.team_member_id <> me.id), '[]'::jsonb);
  end if;
  /* To approve: a supplier waiting for approval, at Suppliers Work. */
  if public.module_on('suppliers') and public.allowed('suppliers', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'supplier:' || x.id,
        'group', 'approve', 'title', 'Supplier ' || x.name,
        'since', x.updated_at,
        'note', 'Waiting for approval since ' || public.team_mail_day((x.updated_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=suppliers&supplier=' || x.id) order by x.updated_at)
      from public.suppliers x where x.status = 'pending'), '[]'::jsonb);
  end if;
  /* To approve: a delete request another colleague made, for an admin. */
  if me.is_admin or me.role = 'admin' then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'delreq:' || q.id,
        'group', 'approve', 'title', 'Delete request: ' || coalesce(nullif(btrim(q.label), ''), q.kind),
        'since', q.created_at,
        'note', 'Requested ' || public.team_mail_day((q.created_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=settings&tab=portal&open=delreq') order by q.created_at)
      from public.delete_requests q where q.state in ('open', 'approving') and q.requested_by <> me.id), '[]'::jsonb);
  end if;
  /* Tasks: an asset the caller holds, past the day it was due back. */
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'assetback:' || x.id,
      'group', 'task', 'title', 'Return ' || t.name || ' (' || t.ref || ')', 'late', true,
      'note', 'Due back ' || public.team_mail_day(x.due_back),
      'url', '/admin/?s=mine&view=assets') order by x.due_back)
    from public.asset_assignments x join public.assets t on t.id = x.asset_id
   where x.member_id = me.id and x.returned_on is null and x.due_back < v_today), '[]'::jsonb);
  /* Tasks: the yearly asset check past its day and not closed, at Assets Work. */
  if public.allowed('team.assets', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'assetcheck:' || c.id,
        'group', 'task', 'title', 'Yearly asset check ' || c.year, 'late', true,
        'note', 'Due ' || public.team_mail_day(c.due_on),
        'url', '/admin/?s=team&tab=assets&aview=check') order by c.year)
      from public.asset_checks c where c.closed_at is null and c.due_on < v_today), '[]'::jsonb);
  end if;
  /* Tasks: last month's self-rating, while it is open to the caller. */
  if public.module_on('performance') and not coalesce(me.system, false)
     and not exists (select 1 from public.perf_self_ratings x where x.team_member_id = me.id and x.period = v_lm)
     and public.perf_self_open(me.id, v_lm) is null then
    v_items := v_items || jsonb_build_array(jsonb_build_object('key', 'selfrating:' || v_lm,
      'group', 'task', 'title', 'Self-rating for ' || to_char(v_lm, 'FMMonth YYYY'),
      'url', '/admin/?s=mine&view=reviews'));
  end if;
  /* Tasks: a scorecard owed by the caller as the candidate's owner or
     interviewer, once their interview has ended (hiring's own people alone). */
  if public.module_on('hiring') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'score:' || c.id,
        'group', 'task', 'title', 'Scorecard for ' || c.name || ', ' || c.position,
        'note', 'Interviewed ' || public.team_mail_day((i.ends at time zone public.agency_tz())::date),
        'url', '/admin/?s=team&tab=hiring&candidate=' || c.id || '&ctab=scores') order by i.ends)
      from public.hiring_people p
      join public.hiring_candidates c on c.id = p.candidate_id
      cross join lateral (select max(v.slots[v.picked] + make_interval(mins => v.minutes)) as ends
                            from public.hiring_interviews v
                           where v.candidate_id = c.id and v.state = 'confirmed' and v.picked is not null) i
     where p.team_member_id = me.id and c.stage = 'interview' and i.ends <= now()
       and not exists (select 1 from public.hiring_scores s where s.candidate_id = c.id and s.team_member_id = me.id)), '[]'::jsonb);
  end if;
  /* Tasks: a document the caller issued, signed by the client, its sealed
     copy not yet made where its template keeps one. */
  if public.module_on('register') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'seal:' || d.id,
        'group', 'task', 'title', coalesce(nullif(btrim(d.title), ''), 'Document') || ' (' || d.serial || ')',
        'note', 'Signed ' || public.team_mail_day((g.signed_at at time zone public.agency_tz())::date) || ', not sealed',
        'url', '/admin/?s=register') order by g.signed_at)
      from public.documents d join public.document_signing g on g.document_id = d.id
     where coalesce(d.issued_by_id, g.sent_by_id) = me.id and d.voided_at is null
       and g.signed_at is not null and g.sealed_at is null
       and coalesce((d.body -> 'template' ->> 'sealed')::boolean, false)
       and public.register_may(d.family, 'work')), '[]'::jsonb);
  end if;
  /* Morning watch's items: a report not sent by its due day urgent, then
     tasks late or due today, then the clients'. */
  v_watch := public.morning_watch_detect();
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', i ->> 'key',
      'group', case when i ->> 'kind' = 'report_late' then 'urgent' when i ->> 'kind' in ('task_late', 'task_today') then 'task' else 'client' end,
      'title', case when coalesce(i ->> 'client', '') <> '' and i ->> 'client' is distinct from i ->> 'title'
                    then (i ->> 'client') || ': ' || (i ->> 'title') else i ->> 'title' end,
      'late', i ->> 'kind' in ('task_late', 'invoice_overdue', 'report_late') or (i ->> 'kind' in ('next_action', 'lead_followup') and d.n > 0),
      'note', case i ->> 'kind'
        when 'task_late' then case when d.n > 0 then 'Late ' || d.w else 'Late' end
        when 'task_today' then 'Due today'
        when 'next_action' then case when d.n > 0 then 'Follow-up ' || d.w || ' overdue' else 'Follow-up due today' end
        when 'lead_followup' then case when d.n > 0 then 'Follow-up ' || d.w || ' overdue' else 'Follow-up due today' end
        when 'client_quiet' then 'No contact for ' || d.w
        when 'set_waiting' then 'Waiting on the client ' || d.w
        when 'invoice_overdue' then d.w || ' overdue'
        when 'report_late' then case when coalesce((i ->> 'unsent')::boolean, false) then 'Not sent · ' else '' end
                             || case when d.n > 0 then 'Late ' || d.w else 'Late' end
        else '' end,
      'url', case o ->> 'kind'
        when 'task' then '/admin/?s=work&open=' || (o ->> 'id')
        when 'set' then '/admin/?s=review&client=' || coalesce(o ->> 'client_id', '') || '&set=' || (o ->> 'id')
        when 'report' then '/admin/?s=reports&report=' || (o ->> 'id')
        else '/admin/?s=clients&client=' || coalesce(o ->> 'slug', o ->> 'id') || coalesce('&tab=' || (o ->> 'tab'), '') end)
      order by w.n)
    from jsonb_array_elements(case when jsonb_typeof(v_watch) = 'array' then v_watch else '[]'::jsonb end) with ordinality as w (i, n)
    cross join lateral (select w.i -> 'open' as o) x
    /* A day count as the Dashboard says it: 1 day, 4 days. */
    cross join lateral (select coalesce((w.i ->> 'days')::integer, 0) as n,
      coalesce((w.i ->> 'days')::integer, 0) || case when coalesce((w.i ->> 'days')::integer, 0) = 1 then ' day' else ' days' end as w) d), '[]'::jsonb);
  /* The caller's other unread notifications, newest first, eight at most. */
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'notice:' || n.id,
      'group', 'notice', 'title', left(n.title || coalesce(': ' || nullif(btrim(n.body), ''), ''), 200),
      'since', n.created_at, 'url', public.ops_notification_url(n)) order by n.created_at desc)
    from (select x.* from public.ops_notifications x
           where x.team_member_id = me.id and x.read_at is null and x.hidden_at is null
             and x.kind not in (select k.kind from public.team_mail_ack_kinds k)
           order by x.created_at desc limit 8) n), '[]'::jsonb);
  return v_items;
end $$;
revoke all on function public.team_mail_detect() from public, anon, authenticated;

-- END OF REPORTS SENT BY THEIR DUE DAY ---------------------------------------

select public.functions_tidy();
