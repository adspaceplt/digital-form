-- ===========================================================================
-- MORNING WATCH (2026-12-01)
-- ===========================================================================
-- WHY: the user, 1 Dec 2026, approved "Morning watch": each working morning
-- the Dashboard's Me tab shows a short Needs you today list for the
-- colleague, each item with a suggested next action they confirm with one
-- tap. The portal suggests and the person decides: nothing is sent or saved
-- without the person's own confirm.
--
-- WHAT IT CHANGES
--   * `morning_watch`: one row a colleague a working day (what needs them,
--     in order, and Claude's suggestion for each), RLS on, read by its own
--     colleague alone (`morning watch own`); written by these functions
--     alone. Kept 30 days (`privacy_retention`).
--   * Five Business settings (`app_settings`, from a date): Morning watch
--     on (`watch_on`, 1), its time in the agency's zone (`watch_at`, HHMM,
--     7:41am), a client quiet after (`watch_quiet_days`, 14), a content set
--     waiting on the client after (`watch_wait_days`, 3) and Refresh a
--     colleague may press a day (`watch_refresh_day`, 3);
--     `app_settings_set` takes and words them.
--   * `morning_watch_detect()`: plain data, never AI, as the colleague
--     calling it: their tasks late or due today (`ops_task_late`, the one
--     late rule), the clients they are in charge of with no call, visit or
--     message for `watch_quiet_days`, their leads past the follow-up limit
--     (the Clients list's limits, a VIC's own), their follow-ups due or late,
--     their clients' content sets waiting on the client over
--     `watch_wait_days` (`review_sets_waiting`), invoices overdue on their
--     clients (Bukku, at Billing Manage) and last month's reports late on
--     their clients (`sm_reports_owed`, at Reports Manage). Each kind asks
--     `allowed()` and `module_on()` (`morning_watch_kind_ok`) as it reads
--     and again as the row is read, so a module turned off or access taken
--     away hides its items at once. Seven at most, late first.
--   * `morning_watch_due()` (pg_cron `morning-watch`, every ten minutes):
--     on a working day (`is_working_day`) from `watch_at`, once a day
--     (`job_beats`), for every active colleague whose group has AI on with
--     an Assistant allowance, as that colleague: detects and stores, then
--     wakes `morning-watch`, which asks Claude for one suggestion an item.
--   * `morning_watch_claim(p_id)` / `morning_watch_done(…)`: the edge
--     function's (service role) claim of rows to draft, with the prompt
--     (`ai.morning-watch.system`, the template store) rendered as the
--     colleague, and its answer kept. A run asking Claude is an Assistant
--     question (`ai_drafts` purpose `agent`, kind `watch`), so it counts
--     where Assistant questions are counted (the day's allowance and the
--     plan's month), never blocked by the month yet.
--   * `morning_watch_refresh()`: the card's Refresh, the colleague's own,
--     `watch_refresh_day` a day (`refresh-limit`), detects again.
--   * `morning_watch_read()`: the card's one read: today's row, else the
--     items as they stand now (no suggestions), whether it is on, and the
--     refreshes left.
--
-- ORDER: the pages (the card reads `missing-fn` as unavailable and draws
-- nothing), then this file, then the edge function `morning-watch` (its
-- secrets: ANTHROPIC_API_KEY, WATCH_MODEL), then the prompt seed
-- (digital-form-tests prompts/2026-12-01-morning-watch-v1.sql). Before the
-- function is deployed the morning run stores what it found and the wake
-- meets nothing: the card lists the items with Open alone. Before the
-- prompt, the function refuses `ai-not-set-up` and the same holds.
-- Safe to run twice.
-- ROLLBACK: unschedule `morning-watch`; drop the six functions and the
-- table; delete the five settings' rows; run `app_settings_set` and
-- `privacy_retention` from 2026-11-30-feedback-second-channel.sql and
-- 2026-11-30-voice-results-everyone.sql (their last bands) again. The
-- pages read `missing-fn` and draw nothing.
-- ===========================================================================

-- MORNING WATCH -------------------------------------------------------------

create table if not exists public.morning_watch (
  id             uuid primary key default gen_random_uuid(),
  team_member_id uuid not null references public.team_members(id) on delete cascade,
  day            date not null,
  items          jsonb not null default '[]'::jsonb,
  state          text not null default 'detected',
  prompt_version integer,
  press_id       uuid references public.ai_drafts(id) on delete set null,
  refreshes      integer not null default 0,
  made_at        timestamptz not null default now(),
  drafted_at     timestamptz,
  constraint morning_watch_state check (state in ('detected', 'drafting', 'drafted', 'failed')),
  constraint morning_watch_one_a_day unique (team_member_id, day)
);
create index if not exists morning_watch_day_idx on public.morning_watch (day);
alter table public.morning_watch enable row level security;
revoke all on table public.morning_watch from public, anon, authenticated;
grant select on table public.morning_watch to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'morning_watch' and policyname = 'morning watch own') then
    create policy "morning watch own" on public.morning_watch for select to authenticated
      using (team_member_id = (select (public.ops_me()).id));
  end if;
end $$;

insert into public.app_settings (key, from_date, value)
select k.key, date '2023-08-14', k.value
  from (values ('watch_on', 1), ('watch_at', 741), ('watch_quiet_days', 14), ('watch_wait_days', 3),
               ('watch_refresh_day', 3)) k(key, value)
 where not exists (select 1 from public.app_settings s where s.key = k.key);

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
    when 'report_late' then public.module_on('reports') and public.allowed('reports', 'manage')
    else false end
$$;
revoke all on function public.morning_watch_kind_ok(text) from public, anon, authenticated;

/* What needs the caller today, as plain data: seven at most, the latest
   first, then what is due today, then the rest by how long it has waited.
   Each item: its key (kind and record), the record's name, its client, why
   (late, quiet, waiting) and its days, and what opens it. */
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
       where t.completed_at is null and t.cancelled_at is null and t.archived_at is null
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
     where c.stage in ('lead', 'proposal') and (c.sales_by = v_me.id or c.owner_id = v_me.id)
       and c.stage_since is not null and l.hrs > 0 and c.stage_since + make_interval(hours => l.hrs) <= now()), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('next_action') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'touch:' || x.id, 'kind', 'next_action',
        'id', x.id, 'title', left(x.next_action, 160), 'client', c.name, 'client_id', c.id,
        'days', v_today - x.next_at, 'due', x.next_at,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.client_touches x join public.clients c on c.id = x.client_id
     where x.by_whom_id = v_me.id and x.archived_at is null and x.done_at is null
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
     where c.stage = 'active' and c.owner_id = v_me.id and q.last_day is not null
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
     where c.owner_id = v_me.id
       and (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date <= v_today - v_wait), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('invoice_overdue') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'invoice:' || d.doc_id, 'kind', 'invoice_overdue',
        'id', d.doc_id, 'title', coalesce(d.number, 'Invoice'), 'client', c.name, 'client_id', c.id,
        'days', v_today - d.due_date, 'due', d.due_date,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'billing')))
      from public.bukku_docs d
      join public.bukku_links k on k.kind = 'client' and k.contact_id = d.contact_id
      join public.clients c on c.id = k.record_id
     where d.kind = 'invoice' and not d.gone and d.balance > 0 and d.due_date < v_today
       and c.owner_id = v_me.id), '[]'::jsonb);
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
     where (r ->> 'late')::boolean and c.owner_id = v_me.id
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

/* Whether Morning watch runs for the caller: switched on, their group's AI
   on and an Assistant allowance left to them. */
create or replace function public.morning_watch_on()
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_setting('watch_on', (now() at time zone public.agency_tz())::date), 1) = 1
     and coalesce(m.ai_on, false) and m.active and not coalesce(m.system, false)
     and coalesce(public.ai_cap(m.id, 'agent'), 0) > 0
    from (select (public.ops_me()).*) m
   where m.id is not null
$$;
revoke all on function public.morning_watch_on() from public, anon, authenticated;

/* The caller's row for today, detected afresh; its suggestions wait for
   the edge function. */
create or replace function public.morning_watch_store(p_refresh boolean)
returns public.morning_watch
language plpgsql volatile security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_items jsonb := public.morning_watch_detect();
  v_row public.morning_watch;
begin
  insert into public.morning_watch as w (team_member_id, day, items, state, refreshes)
  values (v_me.id, v_today, v_items, case when jsonb_array_length(v_items) = 0 then 'drafted' else 'detected' end,
          case when p_refresh then 1 else 0 end)
  on conflict (team_member_id, day) do update
     set items = excluded.items, state = excluded.state, press_id = null, prompt_version = null,
         made_at = now(), drafted_at = null, refreshes = w.refreshes + case when p_refresh then 1 else 0 end
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.morning_watch_store(boolean) from public, anon, authenticated;

create or replace function public.morning_watch_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 150000)'
    using public.project_url() || '/functions/v1/morning-watch', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  return;
end $$;
revoke all on function public.morning_watch_kick() from public, anon, authenticated;

/* The morning run: once a working day from the time set, as each colleague
   it is on for; a colleague who pressed Refresh first keeps their row. */
create or replace function public.morning_watch_due()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_at numeric := coalesce(public.app_setting('watch_at', v_today), 741);
  v_was text := current_setting('request.jwt.claims', true);
  m record;
  n integer := 0;
begin
  if coalesce(public.app_setting('watch_on', v_today), 1) <> 1 or not public.is_working_day(v_today) then return 0; end if;
  if to_char(now() at time zone public.agency_tz(), 'HH24MI')::numeric < v_at then return 0; end if;
  if exists (select 1 from public.job_beats b where b.job = 'morning-watch'
              and (b.ran_at at time zone public.agency_tz())::date = v_today) then
    /* Rows the function has not answered yet (a wake lost, a run cut short)
       wake it again, for two hours after the morning run. */
    if exists (select 1 from public.job_beats b where b.job = 'morning-watch' and b.ran_at > now() - interval '2 hours')
       and exists (select 1 from public.morning_watch w where w.day = v_today and jsonb_array_length(w.items) > 0
                    and (w.state = 'detected' or (w.state = 'drafting' and w.made_at < now() - interval '10 minutes'))) then
      perform public.morning_watch_kick();
    end if;
    return 0;
  end if;
  perform public.job_beat('morning-watch', true, null);
  for m in select t.id, t.email, t.auth_user_id from public.team_members t
            where t.active and coalesce(t.ai_on, false) and not coalesce(t.system, false) and t.auth_user_id is not null
              and not exists (select 1 from public.morning_watch w where w.team_member_id = t.id and w.day = v_today)
            order by t.id loop
    perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
    if coalesce(public.morning_watch_on(), false) then
      perform public.morning_watch_store(false);
      n := n + 1;
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
  perform public.job_beat('morning-watch', true, n || ' colleagues');
  if n > 0 then perform public.morning_watch_kick(); end if;
  return n;
end $$;
revoke all on function public.morning_watch_due() from public, anon, authenticated;

/* The card's Refresh: the caller's own, so many a day. */
create or replace function public.morning_watch_refresh()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_max integer := coalesce(public.app_setting('watch_refresh_day', v_today), 3)::integer;
  v_row public.morning_watch;
begin
  if v_me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not coalesce(public.morning_watch_on(), false) then return jsonb_build_object('error', 'off'); end if;
  perform pg_advisory_xact_lock(hashtext('morning_watch:' || v_me.id));
  if coalesce((select w.refreshes from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today), 0) >= v_max then
    return jsonb_build_object('error', 'refresh-limit', 'limit', v_max);
  end if;
  if exists (select 1 from public.morning_watch w where w.team_member_id = v_me.id and w.day = v_today
              and w.state = 'drafting' and w.made_at > now() - interval '3 minutes') then
    return jsonb_build_object('error', 'busy');
  end if;
  v_row := public.morning_watch_store(true);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'items', jsonb_array_length(v_row.items),
    'left', greatest(v_max - v_row.refreshes, 0));
end $$;
revoke all on function public.morning_watch_refresh() from public, anon;
grant execute on function public.morning_watch_refresh() to authenticated;

/* The edge function's claim (service role): one row named, else up to ten
   detected today; each counted as an Assistant question and sent with the
   prompt rendered as its colleague. A row not answered in ten minutes is
   claimed again. */
create or replace function public.morning_watch_claim(p_id uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was text := current_setting('request.jwt.claims', true);
  r record;
  v_p jsonb;
  v_press uuid;
  v_out jsonb := '[]'::jsonb;
begin
  for r in select w.id, w.items, w.team_member_id, t.email, t.auth_user_id, t.name
             from public.morning_watch w join public.team_members t on t.id = w.team_member_id
            where w.day = v_today and (p_id is null or w.id = p_id)
              and (w.state = 'detected' or (w.state = 'drafting' and w.made_at < now() - interval '10 minutes'))
              and jsonb_array_length(w.items) > 0 and t.active
            order by w.made_at limit 10 for update of w skip locked loop
    perform set_config('request.jwt.claims', jsonb_build_object('email', r.email, 'sub', r.auth_user_id, 'role', 'authenticated')::text, true);
    if not coalesce(public.morning_watch_on(), false) then
      update public.morning_watch w set state = 'failed' where w.id = r.id;
      continue;
    end if;
    v_p := public.template_render('ai.morning-watch.system', 'en');
    if coalesce((v_p ->> 'ok')::boolean, false) is not true or coalesce(v_p ->> 'text', '') = '' then
      update public.morning_watch w set state = 'failed' where w.id = r.id;
      v_out := v_out || jsonb_build_object('id', r.id, 'error', 'ai-not-set-up');
      continue;
    end if;
    perform pg_advisory_xact_lock(hashtext('ai_draft_claim'));
    insert into public.ai_drafts (team_member_id, purpose, kind, agent_steps)
    values (r.team_member_id, 'agent', 'watch', 1) returning id into v_press;
    update public.morning_watch w set state = 'drafting', press_id = v_press, made_at = now(),
      prompt_version = (v_p ->> 'version')::integer where w.id = r.id;
    v_out := v_out || jsonb_build_object('id', r.id, 'press', v_press, 'prompt', v_p ->> 'text', 'version', (v_p ->> 'version')::integer,
      'today', v_today, 'colleague', split_part(coalesce(r.name, ''), ' ', 1),
      'items', (select coalesce(jsonb_agg(i - 'open' - 'client_id'), '[]'::jsonb) from jsonb_array_elements(r.items) i));
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
  return v_out;
end $$;
revoke all on function public.morning_watch_claim(uuid) from public, anon, authenticated;
grant execute on function public.morning_watch_claim(uuid) to service_role;

/* Claude's answer kept on the row it was claimed for: each item's
   suggestion by its key (any other key is left out), the press closed with
   its tokens. A failed answer keeps the items, with Open alone. */
create or replace function public.morning_watch_done(p_id uuid, p_press uuid, p_ok boolean, p_drafts jsonb,
  p_in integer, p_out integer, p_model text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_row public.morning_watch;
begin
  select * into v_row from public.morning_watch w where w.id = p_id and w.press_id = p_press and w.state = 'drafting' for update;
  if v_row.id is null then return jsonb_build_object('error', 'not-claimed'); end if;
  update public.ai_drafts d set outcome = case when p_ok then 'drafted' else 'failed' end,
    input_tokens = greatest(coalesce(p_in, 0), 0), output_tokens = greatest(coalesce(p_out, 0), 0), model = left(p_model, 80)
   where d.id = p_press;
  update public.morning_watch w set
    state = case when p_ok then 'drafted' else 'failed' end,
    drafted_at = now(),
    items = case when p_ok and jsonb_typeof(p_drafts) = 'object' then
      (select coalesce(jsonb_agg(case when jsonb_typeof(p_drafts -> (i ->> 'key')) = 'object'
                                      then i || jsonb_build_object('next', p_drafts -> (i ->> 'key')) else i end
                                 order by n), '[]'::jsonb)
         from jsonb_array_elements(v_row.items) with ordinality e(i, n))
      else v_row.items end
   where w.id = v_row.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.morning_watch_done(uuid, uuid, boolean, jsonb, integer, integer, text) from public, anon, authenticated;
grant execute on function public.morning_watch_done(uuid, uuid, boolean, jsonb, integer, integer, text) to service_role;

/* The card's read: today's row, its items held to what the caller may read
   now; with no row yet, what needs them as it stands, with no suggestion. */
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
               where public.morning_watch_kind_ok(i ->> 'kind')));
end $$;
revoke all on function public.morning_watch_read() from public, anon;
grant execute on function public.morning_watch_read() to authenticated;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: Morning watch runs when it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'morning-watch';
  perform cron.schedule('morning-watch', '4-59/10 * * * *', 'select public.morning_watch_due()');
end $$;

/* Business settings take Morning watch's five figures (MORNING WATCH,
   2026-12-01): its switch, its time (a jittered minute, :11 or :41), and
   its three limits. */
create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'feedback_reuse_minutes', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'feedback_reuse_minutes' and (v_v < 0 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'voice_remind_days' and (v_v < 1 or v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then 'SST' when 'term_1_3' then 'Under 3 months' when 'term_4_5' then '3-month commitment'
        when 'term_6_11' then '6-month commitment' when 'term_12_23' then '12-month commitment' when 'term_18_23' then '18-month commitment' when 'term_24' then '24-month commitment'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'feedback_reuse_minutes' then 'Same feedback request by email within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in MYR' when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Voice screening time'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;
revoke all on function public.app_settings_set(date, jsonb) from public, anon;
grant execute on function public.app_settings_set(date, jsonb) to authenticated;

create or replace function public.privacy_retention(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_wa integer := 0; v_act integer := 0; v_hc integer := 0; v_hl integer := 0; v_lt integer := 0; v_vt integer := 0; v_vd integer := 0; v_vc integer := 0; v_hm integer := 0; v_qc integer := 0;
  v_fh integer := 0; v_qh integer := 0; v_vn integer := 0; v_vs integer := 0; v_mw integer := 0;
  v_today date := (p_now at time zone public.agency_tz())::date;
  v_keep integer := coalesce(public.app_setting('health_keep_months', (p_now at time zone public.agency_tz())::date), 24)::integer;
  v_left integer := coalesce(public.app_setting('health_leaver_months', (p_now at time zone public.agency_tz())::date), 6)::integer;
  v_act_routine integer := greatest(coalesce(public.app_setting('activity_routine_months', (p_now at time zone public.agency_tz())::date), 3)::integer, 1);
  v_act_keep integer := greatest(coalesce(public.app_setting('activity_keep_months', (p_now at time zone public.agency_tz())::date), 36)::integer, 12);
  v_act_r integer := 0;
  v_gone uuid[];
begin
  update public.wa_outbox o
     set to_number = '', to_name = null, params = '[]'::jsonb, button = null
   where o.created_at < p_now - interval '12 months'
     and o.state not in ('queued', 'sending')
     and (o.to_number <> '' or o.to_name is not null or o.params <> '[]'::jsonb or o.button is not null);
  get diagnostics v_wa = row_count;
  /* The Activity record by kind (ACTIVITY KEPT BY KIND, 2026-11-28): a
     routine entry (`activity_routine`) after the routine months, every
     entry after the key months, each a setting. */
  delete from public.activity_log a
   where public.activity_routine(a.action) and a.created_at < p_now - make_interval(months => v_act_routine);
  get diagnostics v_act_r = row_count;
  delete from public.activity_log a where a.created_at < p_now - make_interval(months => v_act_keep);
  get diagnostics v_act = row_count;
  v_act := v_act + v_act_r;
  delete from public.health_checkins k where k.half < v_today - make_interval(months => v_keep);
  get diagnostics v_hc = row_count;
  delete from public.health_moods k where k.period_start < v_today - make_interval(months => v_keep);
  get diagnostics v_hm = row_count;
  v_hc := v_hc + v_hm;
  select coalesce(array_agg(m.id), '{}') into v_gone from public.team_members m
   where not m.active and coalesce(m.removed_at, m.expired_at, m.inactive_at) < p_now - make_interval(months => v_left);
  if array_length(v_gone, 1) > 0 then
    delete from public.health_checkins k where k.team_member_id = any(v_gone);
    get diagnostics v_hl = row_count;
    delete from public.health_moods k where k.team_member_id = any(v_gone);
    get diagnostics v_hm = row_count;
    v_hl := v_hl + v_hm;
    delete from public.health_talks t where t.team_member_id = any(v_gone) or t.with_id = any(v_gone);
    delete from public.health_log l where l.team_member_id = any(v_gone);
    delete from public.health_consents c where c.team_member_id = any(v_gone);
  end if;
  -- A caller's address against a link's passcode, once it has had nothing
  -- to say for 30 days and holds no lock (audit 2026-10-18, item 14).
  delete from public.link_tries t
   where greatest(t.last_at, coalesce(t.ok_at, t.last_at)) < p_now - interval '30 days'
     and coalesce(t.locked_until, t.last_at) < p_now;
  get diagnostics v_lt = row_count;
  -- A caller's address against /verify/, once its hour began 30 days ago.
  delete from public.verify_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vt = row_count;
  -- And against /verify/'s details (VERIFY DETAILS, 2026-11-20).
  delete from public.verify_detail_tries v where v.since < p_now - interval '30 days';
  get diagnostics v_vd = row_count;
  -- And a check's address hash, 30 days after its day; the document's
  -- total stays (VERIFY CHECKS COUNTED, 2026-11-21).
  delete from public.verify_checks v where v.day < v_today - 30;
  get diagnostics v_vc = row_count;
  -- A caller's hourly count on /feedback/ and /quote/, a day after its
  -- hour (ADDRESSES LET GO, 2026-11-25): the count is read for the hour
  -- alone, so nothing older is needed.
  delete from public.feedback_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_fh = row_count;
  delete from public.quote_hits h where h.hour < (p_now at time zone public.agency_tz()) - interval '1 day';
  get diagnostics v_qh = row_count;
  -- And against /verify/'s name check, once its count began 30 days ago
  -- and it holds no lock.
  delete from public.verify_name_caller_tries v
   where v.since < p_now - interval '30 days'
     and coalesce(v.locked_until, v.since) < p_now;
  get diagnostics v_vn = row_count;
  -- And where a colleague copied a quotation's link, 30 days after the copy
  -- (QUOTATION COPIER'S OPENING, 2026-11-25).
  update public.quotation_link_copies c set ip = null where c.ip is not null and c.at < p_now - interval '30 days';
  get diagnostics v_qc = row_count;
  -- A voice screening's transcript, answers and health declaration after
  -- `voice_keep_months` (VOICE SCREENING, 2026-11-29); the summary and
  -- the scores stay.
  v_vs := public.voice_retention(p_now);
  -- Morning watch's rows, 30 days after their day (MORNING WATCH, 2026-12-01).
  delete from public.morning_watch w where w.day < v_today - 30;
  get diagnostics v_mw = row_count;
  return jsonb_build_object('whatsapp_cleared', v_wa, 'activity_removed', v_act, 'activity_routine_removed', v_act_r,
    'health_checkins_removed', v_hc + v_hl, 'health_leavers', coalesce(array_length(v_gone, 1), 0),
    'link_tries_removed', v_lt, 'verify_tries_removed', v_vt, 'verify_detail_tries_removed', v_vd,
    'verify_checks_removed', v_vc, 'quotation_copiers_cleared', v_qc, 'feedback_hits_removed', v_fh, 'quote_hits_removed', v_qh,
    'verify_name_tries_removed', v_vn, 'voice_transcripts_removed', v_vs, 'morning_watch_removed', v_mw);
end $$;
revoke all on function public.privacy_retention(timestamptz) from public, anon, authenticated;

-- END OF MORNING WATCH ----------------------------------------------------

select public.functions_tidy();
