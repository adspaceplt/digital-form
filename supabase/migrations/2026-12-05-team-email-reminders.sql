-- ===========================================================================
-- TEAM EMAIL REMINDERS (2026-12-05)
-- ===========================================================================
-- WHY: the user, 5 Dec 2026, approved the team email reminders mockup
-- (mockups/team-reminders.html, #1749): a colleague who does not open the
-- portal, or has no phone notifications on, is told by email what waits on
-- them.
--
-- WHAT IT CHANGES
--   * Four Business settings (`app_settings`, from a date): Team email
--     reminders on (`team_mail_on`, 1), the daily email's time in the
--     agency's zone (`team_mail_at`, HHMM on the half hour, 8:30am), the
--     urgent email after (`team_mail_urgent_hours`, 24) and each colleague's
--     default (`team_mail_default`: 2 only without phone notifications, 1
--     on, 0 off); `app_settings_set` takes and words them.
--   * `team_mail_prefs`: a colleague's own choice (on, nopush, off), RLS
--     on, no policy, no grant; `team_mail_pref()` reads it with the
--     default, `team_mail_pref_set(p_mode)` keeps it (null: the default).
--   * `team_email_templates`: the two emails' words (digest, urgent),
--     Settings, Templates, Emails, Team email templates
--     (`team_email_templates_get`, `team_email_template_save`, template kind
--     `team`); `template_fields` and `template_fields_all` take it.
--   * `team_mail_ack_kinds`: the bell's kinds that ask to be acknowledged
--     (`hr.letter`); a release adding one inserts its kind, no code.
--   * `team_mail_detect()`: as the colleague calling it, what waits on them,
--     plain data: to acknowledge (a required Handbook file, a performance
--     review released to them, an unread notification of a kind in
--     `team_mail_ack_kinds`), to approve (a due date change asked of
--     them), Morning watch's items (`morning_watch_detect`: tasks late or
--     due today, then the clients' items), and their unread notifications.
--     Each with its words, its day and its address in the console
--     (`ops_notification_url`, the push's own, one copy).
--   * `team_mails`: each email to send, once (a daily one a colleague a day,
--     an urgent one a colleague an item), RLS on, no policy, no grant. Kept
--     30 days.
--   * `team_mail_due()` (pg_cron `team-mail`, every ten minutes): on a
--     working day (`is_working_day`, public holidays skipped) from
--     `team_mail_at`, once a day (`job_beats`), and the urgent check on
--     working days within working hours, for every active colleague whose
--     choice holds (on; nopush where no device of theirs takes the bell's
--     notifications), while Automatic emails are on (`auto_send_on`); queues
--     what it found and wakes the edge function `team-mail`.
--   * `team_mail_claim()` / `team_mail_done(…)`: the edge function's (service
--     role) claim of the queue, the words filled, and its answer kept; the
--     email is filed in Messages (`system_emails` kinds `team_digest`,
--     `team_urgent`, read at Team View in `mail_log`).
--   * `ops_notifications_push` reads its address from `ops_notification_url`.
--
-- ORDER: the pages (Settings reads the new keys as unset and draws no row;
-- the account menu reads `missing-fn` and hides its row), then this file,
-- then the edge function `team-mail`. Before the function is deployed the
-- queue fills and the wake meets nothing; once it is, the next ten-minute
-- run wakes it again, so nothing waits past the day. Safe to run twice.
-- ROLLBACK: unschedule `team-mail`; drop the eleven new functions and the
-- four tables; delete the four settings' rows; run `app_settings_set`,
-- `template_fields`, `template_fields_all` and `mail_log` from
-- 2026-12-01-morning-watch.sql, 2026-12-04-pos-payments.sql (their last
-- bands) and `ops_notifications_push` from schema.sql before this band;
-- put `system_emails_kind_check` back as 2026-12-04-pos-payments.sql holds
-- it. The pages read `missing-fn` and draw nothing.
-- ===========================================================================

-- TEAM EMAIL REMINDERS -------------------------------------------------------

insert into public.app_settings (key, from_date, value)
select k.key, date '2023-08-14', k.value
  from (values ('team_mail_on', 1), ('team_mail_at', 830), ('team_mail_urgent_hours', 24), ('team_mail_default', 2)) k(key, value)
 where not exists (select 1 from public.app_settings s where s.key = k.key);

create table if not exists public.team_mail_prefs (
  member_id uuid primary key references public.team_members(id) on delete cascade,
  mode      text not null check (mode in ('on', 'nopush', 'off')),
  set_at    timestamptz not null default now()
);
alter table public.team_mail_prefs enable row level security;
revoke all on table public.team_mail_prefs from public, anon, authenticated;

/* The bell's kinds that ask the colleague to acknowledge something: an
   unread one of these is To acknowledge in the daily email, and an urgent
   email once it waits past the hours set. A release adding such a kind
   inserts it here; nothing else changes. RLS on, no policy, no grant. */
create table if not exists public.team_mail_ack_kinds (
  kind text primary key
);
alter table public.team_mail_ack_kinds enable row level security;
revoke all on table public.team_mail_ack_kinds from public, anon, authenticated;
insert into public.team_mail_ack_kinds (kind) values ('hr.letter') on conflict do nothing;

create table if not exists public.team_mails (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null references public.team_members(id) on delete cascade,
  kind       text not null check (kind in ('digest', 'urgent')),
  day        date not null,
  item_key   text,
  items      jsonb not null default '[]'::jsonb,
  state      text not null default 'queued' check (state in ('queued', 'sending', 'sent', 'failed', 'unknown', 'skipped')),
  claimed_at timestamptz,
  sent_at    timestamptz,
  error      text,
  created_at timestamptz not null default now()
);
create unique index if not exists team_mails_digest_once on public.team_mails (member_id, day) where kind = 'digest';
create unique index if not exists team_mails_urgent_once on public.team_mails (member_id, item_key) where kind = 'urgent';
create index if not exists team_mails_open_idx on public.team_mails (created_at) where state in ('queued', 'sending');
alter table public.team_mails enable row level security;
revoke all on table public.team_mails from public, anon, authenticated;

/* The two emails' words (Settings, Templates, Emails, Team email
   templates). English alone, as every email. {list} is where the daily
   email's items stand. */
create table if not exists public.team_email_templates (
  kind        text not null check (kind in ('digest', 'urgent')),
  lang        text not null check (lang in ('en')),
  subject     text not null,
  body        text not null,
  button      text not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.team_members(id) on delete set null,
  primary key (kind, lang)
);
alter table public.team_email_templates enable row level security;
revoke all on table public.team_email_templates from public, anon, authenticated;

insert into public.team_email_templates (kind, lang, subject, body, button)
select x.kind, x.lang, x.subject, x.body, x.button from (values
  ('digest', 'en', '{count} waiting for you', '{list}', 'Open Dashboard'),
  ('urgent', 'en', 'To acknowledge: {item}', E'Dear {first name},\n\n{item} has been waiting for your acknowledgement since {since}.', 'Open')
) as x (kind, lang, subject, body, button)
where not exists (select 1 from public.team_email_templates);

/* Where a notification opens in the console: the bell's push and the
   reminder emails read the one copy. */
create or replace function public.ops_notification_url(n public.ops_notifications)
returns text
language sql stable set search_path = public as $$
  select case when n.link is not null then n.link
         when n.task_id is not null then '/admin/?s=work&open=' || n.task_id::text
         when n.report_id is not null then '/admin/?s=reports&report=' || n.report_id::text
         when n.script_id is not null then '/admin/?s=scripts&script=' || n.script_id::text
         when n.client_id is not null then '/admin/?s=clients&client=' || n.client_id::text || '&tab=services'
         when n.kind in ('client_left', 'tasks.empty', 'tasks.nudge') then '/admin/?s=work'
         when n.kind = 'hr.letter' then '/admin/?s=mine&view=letters'
         when n.kind = 'perf.disputed' then '/admin/?s=team&tab=performance'
         when n.kind = 'perf.reflect' then '/admin/?s=mine&view=reflection'
         when n.kind = 'perf.initiative' then '/admin/?s=mine&view=initiatives'
         when n.kind like 'health.%' then '/admin/?s=mine&view=health'
         when n.kind like 'perf.%' then '/admin/?s=mine'
         else '/admin/' end
$$;
revoke all on function public.ops_notification_url(public.ops_notifications) from public, anon, authenticated;

/* A day as a reminder says it: 4 Dec 2026 (Friday). */
create or replace function public.team_mail_day(p_day date)
returns text
language sql immutable set search_path = public as $$
  select public.register_day(p_day) || ' (' || to_char(p_day, 'FMDay') || ')'
$$;
revoke all on function public.team_mail_day(date) from public, anon, authenticated;

/* The caller's choice as it stands: their own, else the default. */
create or replace function public.team_mail_mode(p_member uuid)
returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select p.mode from public.team_mail_prefs p where p.member_id = p_member),
    case coalesce(public.app_setting('team_mail_default', (now() at time zone public.agency_tz())::date), 2)
      when 1 then 'on' when 0 then 'off' else 'nopush' end)
$$;
revoke all on function public.team_mail_mode(uuid) from public, anon, authenticated;

/* Whether a colleague is emailed now: reminders on, the portal's automatic
   emails on, their choice on, or nopush with no device of theirs taking
   the bell's notifications. */
create or replace function public.team_mail_wanted(p_member uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_setting('team_mail_on', (now() at time zone public.agency_tz())::date), 1) = 1
     and public.auto_send_on('email')
     and case public.team_mail_mode(p_member)
           when 'on' then true
           when 'nopush' then not exists (select 1 from public.push_subscriptions s
                                           where s.audience = 'team' and s.target = p_member)
           else false end
$$;
revoke all on function public.team_mail_wanted(uuid) from public, anon, authenticated;

/* The account menu's Email reminders: the caller's own choice. */
create or replace function public.team_mail_pref()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true,
    'mode', public.team_mail_mode(me.id),
    'own', exists (select 1 from public.team_mail_prefs p where p.member_id = me.id),
    'on', coalesce(public.app_setting('team_mail_on', (now() at time zone public.agency_tz())::date), 1) = 1);
end $$;
revoke all on function public.team_mail_pref() from public, anon;
grant execute on function public.team_mail_pref() to authenticated;

create or replace function public.team_mail_pref_set(p_mode text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_mode is null then
    delete from public.team_mail_prefs where member_id = me.id;
  elsif p_mode not in ('on', 'nopush', 'off') then
    return jsonb_build_object('error', 'bad-mode');
  else
    insert into public.team_mail_prefs (member_id, mode, set_at) values (me.id, p_mode, now())
    on conflict (member_id) do update set mode = excluded.mode, set_at = now();
  end if;
  return public.team_mail_pref();
end $$;
revoke all on function public.team_mail_pref_set(text) from public, anon;
grant execute on function public.team_mail_pref_set(text) to authenticated;

/* What waits on the caller, plain data: each item its group (ack,
   approve, task, client, notice), its words, its day in words, whether it
   is late, when it began and its address in the console. */
create or replace function public.team_mail_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_items jsonb := '[]'::jsonb;
  v_watch jsonb;
begin
  if me.id is null then return '[]'::jsonb; end if;
  /* To sign or acknowledge: a required Handbook file, as the gate reads it. */
  if public.module_on('handbook') and not (me.is_admin or me.role = 'admin' or coalesce(me.system, false)) then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'handbook:' || d.id || ':' || d.current_version,
        'group', 'ack', 'title', d.title, 'opened', r.opened_at is not null,
        'since', coalesce(v.created_at, d.updated_at),
        'note', 'Required reading since ' || public.team_mail_day((coalesce(v.created_at, d.updated_at) at time zone public.agency_tz())::date),
        'url', '/admin/?s=handbook') order by d.title)
      from public.handbook_docs d
      left join public.handbook_versions v on v.doc_id = d.id and v.version_no = d.current_version
      left join public.handbook_reads r on r.member_id = me.id and r.doc_id = d.id and r.version_no = d.current_version
     where d.required and d.archived_at is null and (d.current_version > 0 or d.link_url is not null)
       and r.acked_at is null), '[]'::jsonb);
  end if;
  /* A performance review released to the caller and not yet acknowledged. */
  if public.module_on('performance') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'perf:' || p.id,
        'group', 'ack', 'title', 'Performance review, ' || to_char(p.period, 'FMMonth YYYY'), 'opened', false,
        'since', p.released_at,
        'note', 'Released ' || public.team_mail_day((p.released_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=mine&view=reviews') order by p.period)
      from public.perf_reviews p
     where p.team_member_id = me.id and p.status = 'released' and p.released_at is not null), '[]'::jsonb);
  end if;
  /* An unread notification of a kind that asks to be acknowledged (an HR
     letter, and whatever kind a release adds to `team_mail_ack_kinds`). */
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'ack:' || n.id,
      'group', 'ack', 'title', left(n.title || coalesce(': ' || nullif(btrim(n.body), ''), ''), 200), 'opened', false,
      'since', n.created_at,
      'note', 'Sent ' || public.team_mail_day((n.created_at at time zone public.agency_tz())::date),
      'url', public.ops_notification_url(n)) order by n.created_at)
    from public.ops_notifications n
   where n.team_member_id = me.id and n.read_at is null and n.hidden_at is null
     and n.kind in (select k.kind from public.team_mail_ack_kinds k)), '[]'::jsonb);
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
  /* Morning watch's items: tasks late or due today, then the clients'. */
  v_watch := public.morning_watch_detect();
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', i ->> 'key',
      'group', case when i ->> 'kind' in ('task_late', 'task_today') then 'task' else 'client' end,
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
        when 'report_late' then case when d.n > 0 then 'Late ' || d.w else 'Late' end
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

create or replace function public.team_mail_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 150000)'
    using public.project_url() || '/functions/v1/team-mail', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  return;
end $$;
revoke all on function public.team_mail_kick() from public, anon, authenticated;

/* Every ten minutes: the daily email once a working day from its time, the
   urgent one on working days within working hours, each as the colleague
   it is for. What is queued and unanswered wakes the function again. */
create or replace function public.team_mail_due()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_now numeric := to_char(now() at time zone public.agency_tz(), 'HH24MI')::numeric;
  v_at numeric := coalesce(public.app_setting('team_mail_at', v_today), 830);
  v_hours numeric := greatest(coalesce(public.app_setting('team_mail_urgent_hours', v_today), 24), 1);
  v_was text := current_setting('request.jwt.claims', true);
  v_daily boolean;
  v_urgent boolean;
  v_items jsonb;
  m record;
  u record;
  n integer := 0;
begin
  delete from public.team_mails where created_at < now() - interval '30 days';
  if coalesce(public.app_setting('team_mail_on', v_today), 1) <> 1 or not public.is_working_day(v_today)
     or not public.auto_send_on('email') then
    return 0;
  end if;
  v_daily := v_now >= v_at and not exists (select 1 from public.job_beats b where b.job = 'team-mail'
                                             and (b.ran_at at time zone public.agency_tz())::date = v_today);
  v_urgent := v_now >= coalesce(public.app_setting('work_start', v_today), 1000)
          and v_now < coalesce(public.app_setting('work_end', v_today), 1900);
  if v_daily then perform public.job_beat('team-mail', true, null); end if;
  if v_daily or v_urgent then
    for m in select t.id, t.email, t.auth_user_id from public.team_members t
              where t.active and not coalesce(t.system, false) and t.auth_user_id is not null
                and coalesce(btrim(t.email), '') <> ''
              order by t.id loop
      if not public.team_mail_wanted(m.id) then continue; end if;
      perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
      v_items := public.team_mail_detect();
      if v_daily and jsonb_array_length(v_items) > 0 then
        insert into public.team_mails (member_id, kind, day, items) values (m.id, 'digest', v_today, v_items)
        on conflict do nothing;
        if found then n := n + 1; end if;
      end if;
      if v_urgent then
        for u in select i from jsonb_array_elements(v_items) i
                  where i ->> 'group' = 'ack' and not coalesce((i ->> 'opened')::boolean, false)
                    and (i ->> 'since')::timestamptz <= now() - make_interval(hours => v_hours::integer) loop
          insert into public.team_mails (member_id, kind, day, item_key, items)
          values (m.id, 'urgent', v_today, u.i ->> 'key', jsonb_build_array(u.i))
          on conflict do nothing;
          if found then n := n + 1; end if;
        end loop;
      end if;
    end loop;
    perform set_config('request.jwt.claims', coalesce(v_was, ''), true);
  end if;
  if v_daily then perform public.job_beat('team-mail', true, n || ' emails'); end if;
  if n > 0 or exists (select 1 from public.team_mails x where x.state = 'queued'
                        or (x.state = 'sending' and x.claimed_at < now() - interval '10 minutes')) then
    perform public.team_mail_kick();
  end if;
  return n;
end $$;
revoke all on function public.team_mail_due() from public, anon, authenticated;

/* The edge function's claim (service role): ten emails at a time, each
   with its words filled and where it goes. A colleague who left, or whose
   choice no longer holds, is skipped. */
create or replace function public.team_mail_claim()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  t public.team_email_templates;
  v jsonb;
  f text;
  o text;
  w text[];
  out jsonb := '[]'::jsonb;
  v_n integer;
begin
  for r in
    with c as (
      select x.id from public.team_mails x
       where x.state = 'queued' or (x.state = 'sending' and x.claimed_at < now() - interval '10 minutes')
       order by x.created_at limit 10 for update skip locked)
    update public.team_mails x set state = 'sending', claimed_at = now() from c where x.id = c.id
    returning x.*
  loop
    if not exists (select 1 from public.team_members m where m.id = r.member_id and m.active)
       or not public.team_mail_wanted(r.member_id) then
      update public.team_mails set state = 'skipped' where id = r.id;
      continue;
    end if;
    select * into t from public.team_email_templates where kind = r.kind and lang = 'en';
    v_n := jsonb_array_length(r.items);
    v := public.agency_fields() || (select jsonb_build_object(
        'name', m.name, 'first name', split_part(btrim(m.name), ' ', 1),
        'count', v_n || case when v_n = 1 then ' item' else ' items' end,
        'date', public.team_mail_day(r.day),
        'item', coalesce(r.items -> 0 ->> 'title', ''),
        'since', case when r.items -> 0 ->> 'since' is not null
                      then public.team_mail_day(((r.items -> 0 ->> 'since')::timestamptz at time zone public.agency_tz())::date) else '' end,
        'list', '{list}')
      from public.team_members m where m.id = r.member_id);
    w := '{}';
    foreach f in array array[t.subject, t.body, t.button] loop
      o := (public.template_fill(f, v)) ->> 'text';
      w := w || o;
    end loop;
    out := out || jsonb_build_object('id', r.id, 'kind', r.kind, 'items', r.items,
      'to', (select m.email from public.team_members m where m.id = r.member_id),
      'to_name', (select m.name from public.team_members m where m.id = r.member_id),
      'subject', w[1], 'body', w[2], 'button', w[3],
      'url', case when r.kind = 'urgent' then r.items -> 0 ->> 'url' else '/admin/?s=dashboard' end);
  end loop;
  return out;
end $$;
revoke all on function public.team_mail_claim() from public, anon, authenticated;
grant execute on function public.team_mail_claim() to service_role;

create or replace function public.team_mail_done(p_id uuid, p_status text, p_error text)
returns void
language sql volatile security definer set search_path = public as $$
  update public.team_mails set
    state = case when p_status in ('sent', 'failed', 'unknown') then p_status else 'failed' end,
    sent_at = case when p_status = 'sent' then now() end,
    error = left(nullif(p_error, ''), 480)
   where id = p_id and state = 'sending';
$$;
revoke all on function public.team_mail_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_mail_done(uuid, text, text) to service_role;

create or replace function public.team_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', t.kind, 'lang', t.lang, 'subject', t.subject, 'body', t.body, 'button', t.button,
      'updated_at', t.updated_at, 'updated_by', m.name)
      order by array_position(array['digest', 'urgent'], t.kind))
      from public.team_email_templates t left join public.team_members m on m.id = t.updated_by), '[]'::jsonb)) end
$$;
revoke all on function public.team_email_templates_get() from public, anon;
grant execute on function public.team_email_templates_get() to authenticated;

create or replace function public.team_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  t     public.team_email_templates;
  v_s   text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b   text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_btn text := btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g'));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.team_email_templates x where x.kind = p_kind and x.lang = 'en' for update;
  if t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  if t.kind = 'digest' and v_b !~* '\{\s*list\s*\}' then return jsonb_build_object('error', 'no-list'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'team');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.button is distinct from v_btn then moved := moved || ('Button: ' || t.button || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.team_email_templates x set subject = v_s, body = v_b, button = v_btn, updated_at = now(), updated_by = me.id
   where x.kind = t.kind and x.lang = t.lang;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case t.kind when 'digest' then 'Daily reminder' else 'Urgent reminder' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.team_email_template_save(text, text, text, text) to authenticated;

/* The reminders are filed in Messages' Email log (no ghost sends), read
   there at Team View. */
do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired', 'auth_code', 'xmas_thanks',
                      'pos_link', 'pos_receipt', 'team_digest', 'team_urgent'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: Team email reminders run when it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'team-mail';
  perform cron.schedule('team-mail', '2-59/10 * * * *', 'select public.team_mail_due()');
end $$;

/* Restated: the four settings, the template kind, the Email log's two kinds
   and the push's address from its one copy. */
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
    'voice_wrap_s', 'voice_close_s',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'leave_notice_days',
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default'];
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
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') and v_v not in (0, 1))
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
       or (v_k = 'voice_wrap_s' and (v_v < 15 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_close_s' and (v_v < 5 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_at' and (v_v < 600 or v_v > 1100 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 30)))
       or (v_k = 'team_mail_urgent_hours' and (v_v < 1 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_default' and v_v not in (0, 1, 2))
       or (v_k = 'leave_notice_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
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
  /* A voice call closes after it wraps up: Close at fewer seconds left than
     Wrap up at, as the two stand on the From day. */
  if (p_values ? 'voice_wrap_s' or p_values ? 'voice_close_s')
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting('voice_close_s', p_from), 10)
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting('voice_wrap_s', p_from), 30) then
    return jsonb_build_object('error', 'bad-value', 'key', case when p_values ? 'voice_close_s' then 'voice_close_s' else 'voice_wrap_s' end);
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
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Time to complete voice screening'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'voice_wrap_s' then 'Call wrap-up starts at' when 'voice_close_s' then 'Call ends at'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        when 'team_mail_on' then 'Team email reminders' when 'team_mail_at' then 'Team email reminders time'
        when 'team_mail_urgent_hours' then 'Urgent team email after' when 'team_mail_default' then 'Team email reminders default'
        when 'leave_notice_days' then 'Leave notice'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('voice_wrap_s', 'voice_close_s') then ' seconds left'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_default' then case when v_v = 1 then 'On' when v_v = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at', 'team_mail_at', 'team_mail_default') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then '' else coalesce(v_pre ||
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

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name'] || public.agency_field_names()
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name'] || public.agency_field_names()
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name'] || public.agency_field_names()
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices'] || public.agency_field_names()
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes'] || public.agency_field_names()
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link'] || public.agency_field_names()
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose'] || public.agency_field_names()
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'document reference', 'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button'] || public.agency_field_names()
    when 'feedback' then array['contact name', 'client name', 'link'] || public.agency_field_names()
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] || public.agency_field_names()
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days', 'leave notice days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid'] || public.agency_field_names()
    when 'document' then array['date', 'recipient name', 'attention', 'company', 'address', 'subject', 'reference',
      'signer name', 'signer title'] || public.agency_field_names()
    when 'pos' then array['name', 'client name', 'amount', 'reference', 'invoice no', 'expires', 'paid on', 'method', 'link']
      || public.agency_field_names()
    when 'team' then array['first name', 'name', 'count', 'date', 'list', 'item', 'since'] || public.agency_field_names()
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

/* A document type's who can use it: its own, else its family's. */
create or replace function public.doc_type_use(p_family text, p_use text) returns text
language sql immutable set search_path = public as $$
  select coalesce(p_use, case p_family when 'hr' then 'register.hr' when 'supplier' then 'suppliers'
    when 'client' then 'clients.documents' else 'register.documents' end) $$;
revoke all on function public.doc_type_use(text, text) from public, anon, authenticated;

/* Every standing template with its words in force today (the latest
   version where none is yet), for Settings and for Documents › New
   document. */
create or replace function public.doc_templates_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_admin boolean := public.ops_granted('team.settings', 'manage');
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'manage', v_admin,
    'fields', to_jsonb(public.template_fields('document')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'language', t.language, 'format', t.format, 'internal', t.internal,
      'signed', t.signed, 'series', t.series, 'to_line', t.to_line, 'attention_line', t.attention_line,
      'address_line', t.address_line, 'date_line', t.date_line, 'last_used_at', t.last_used_at,
      'use_section', t.use_section, 'use_level', t.use_level, 'may_use', public.allowed(t.use_section, t.use_level),
      'updated_at', t.updated_at, 'version', w.version, 'effective_from', w.effective_from,
      'subject', w.subject, 'body', w.body) order by lower(t.name))
      from public.doc_templates t
      cross join lateral (
        select x.version, x.effective_from, x.subject, x.body from public.templates x
         where x.key = t.tpl_key and x.language = t.language and x.status = 'live'
         order by (x.effective_from <= v_today) desc, case when x.effective_from <= v_today then x.effective_from end desc nulls last,
                  case when x.effective_from <= v_today then x.version end desc nulls last, x.effective_from, x.version
         limit 1) w
      where t.removed_at is null and (v_admin or public.allowed(t.use_section, t.use_level))), '[]'::jsonb),
    /* The built-in documents beside them: each document type offered (a
       Quotation Cover never: it opens every quotation), the Letter of
       Offer and the employment letters, each with who can use it. */
    'builtins', coalesce((select jsonb_agg(b order by b ->> 'order', b ->> 'name') from (
      select jsonb_build_object('kind', 'type', 'key', d.id, 'name', d.name, 'family', d.family, 'signed', d.signed,
               'use_section', public.doc_type_use(d.family, d.use_section), 'use_level', d.use_level,
               'may_use', public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work'),
               'last_used_at', (select max(x.created_at) from public.documents x where x.type_id = d.id),
               'order', '1-' || lpad(d.position::text, 4, '0')) as b
        from public.doc_types d
       where d.active and d.family <> 'quote_cover'
         and (v_admin or (public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work')))
      union all
      select jsonb_build_object('kind', 'builtin', 'key', k.key, 'use_section', k.use_section, 'use_level', k.use_level,
               'may_use', public.allowed(k.use_section, k.use_level),
               'last_used_at', case k.key when 'offer' then (select max(c.created_at) from public.client_documents c where c.kind = 'offer')
                 else (select max(h.made_at) from public.hiring_docs h where h.kind = substr(k.key, 4)) end,
               'order', '2-' || k.key) as b
        from public.doc_builtins k
       where v_admin) z), '[]'::jsonb));
end $$;
revoke all on function public.doc_templates_list() from public, anon;
grant execute on function public.doc_templates_list() to authenticated;

create or replace function public.template_fields_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object(
    'supplier', to_jsonb(public.template_fields('supplier')),
    'client', to_jsonb(public.template_fields('client')),
    'free', to_jsonb(public.template_fields('free')),
    'invoice', to_jsonb(public.template_fields('invoice')),
    'creator-details', to_jsonb(public.template_fields('creator-details')),
    'creator-booking', to_jsonb(public.template_fields('creator-booking')),
    'meeting', to_jsonb(public.template_fields('meeting')),
    'code', to_jsonb(public.template_fields('code')),
    'candidate', to_jsonb(public.template_fields('candidate')),
    'feedback', to_jsonb(public.template_fields('feedback')),
    'quote', to_jsonb(public.template_fields('quote')),
    'hr-document', to_jsonb(public.template_fields('hr-document')),
    'consent', to_jsonb(public.template_fields('consent')),
    'guide', to_jsonb(public.template_fields('guide')),
    'performance', to_jsonb(public.template_fields('performance')),
    'ad-report', to_jsonb(public.template_fields('ad-report')),
    'letter', to_jsonb(public.template_fields('letter')),
    'quotation-terms', to_jsonb(public.template_fields('quotation-terms')),
    'ai-prompt', to_jsonb(public.template_fields('ai-prompt')),
    'pos', to_jsonb(public.template_fields('pos')),
    'team', to_jsonb(public.template_fields('team'))) end $$;
grant execute on function public.template_fields_all() to authenticated;

/* The profile's public values (2026-11-29, the user's option A): what the
   Pages build reads before it stamps, so `js/config.js` is the build's
   output. A fixed list of keys, each public by nature (names, address,
   registration, domains, files, faces, tokens, country), and the General
   mailbox as `email`; anything added to the profile later is answered only
   once named here (`agencysql` fails on a key it does not list). */

/* Who may start the pages' rebuild after a save (`agency-deploy`): the
   profile's own editors, Business settings at Manage. */
create or replace function public.agency_deploy_ok()
returns boolean
language sql stable security definer set search_path = public as $$
  select (public.ops_me()).id is not null and public.ops_granted('team.settings', 'manage');
$$;
revoke all on function public.agency_deploy_ok() from public, anon;
grant execute on function public.agency_deploy_ok() to authenticated;

create or replace function public.mail_log(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_sup  boolean;
  v_bill boolean;
  v_quo  boolean;
  v_all  boolean;
  v_cr   boolean;
  v_team boolean;
  v_con  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  v_sup := public.allowed('suppliers', 'view');
  v_bill := public.allowed('clients.billing', 'view');
  v_quo := public.allowed('clients.quotes', 'view');
  v_all := public.client_scope_free('view');
  v_cr := public.allowed('campaigns.creators', 'view');
  v_team := public.allowed('team', 'view');
  v_con := public.allowed('clients.contacts', 'view');
  return jsonb_build_object(
    'month', v_from,
    'senders', (select jsonb_object_agg(m.key, m.name || ' <' || m.address || '>') from public.mail_senders m),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select * from (
          select 'supplier'::text as source, e.id, e.purpose as kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by as sent_by_id
            from public.supplier_emails e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by
           where v_sup and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by
            from public.client_emails e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.purpose, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.client_name), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.invoices) with ordinality as a (i, o)),
                 null, null, null, e.sent_by
            from public.invoice_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where v_bill and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.attachment, e.to_name, null, null, e.sent_by
            from public.team_emails e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not e.finance or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.purpose, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by
            from public.creator_emails e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by
           where v_cr and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by
            from public.system_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.kind like 'hiring%' then public.hiring_role(e.candidate_id) is not null
                       when e.kind = 'invite_team' then v_team
                       when e.kind = 'invite_client' then v_con and e.client_id is not null and public.client_seen(e.client_id, 'view')
                       -- A code Supabase sent (EVERY SEND IN MESSAGES, 2026-12-01).
                       when e.kind = 'auth_code' then (case when e.client_id is null then v_team
                                                            else v_con and public.client_seen(e.client_id, 'view') end)
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       -- A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04).
                       when e.kind in ('pos_link', 'pos_receipt') then public.allowed('clients.billing', 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       -- A colleague's reminder (TEAM EMAIL REMINDERS, 2026-12-05).
                       when e.kind in ('team_digest', 'team_urgent') then v_team
                       else false end)
          union all
          -- A feedback request emailed (FEEDBACK IN THE EMAIL LOG, 2026-12-01):
          -- every email tried, `mail_status` set; a WhatsApp copy alone holds
          -- none. Its words carry the form's link, so they are not kept; an
          -- older request's subject is its template's, filled as it was.
          select 'feedback', q.id, 'feedback', q.sent_to_email, null,
                 coalesce(q.mail_subject, (select left(regexp_replace(regexp_replace(regexp_replace(public.agency_fill(ft.subject),
                   '\{\s*contact name\s*\}', replace(coalesce(public.contact_named(k.salutation, k.name), q.sent_to_name, ''), '\', '\\'), 'gi'),
                   '\{\s*client name\s*\}', replace(coalesce(c.name, ''), '\', '\\'), 'gi'), '\{\s*link\s*\}', '', 'gi'), 200)
                   from public.feedback_email_templates ft where ft.kind = q.kind and ft.lang = 'en')),
                 null,
                 t.name, coalesce(q.mailed_at, q.created_at), q.mail_status, q.mail_error, q.mailed_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 null, coalesce(q.sent_to_name, public.contact_named(k.salutation, k.name)), null, null, q.sent_by
            from public.feedback_requests q
            left join public.clients c on c.id = q.client_id
            left join public.client_contacts k on k.id = q.contact_id
            left join public.team_members t on t.id = q.sent_by
           where q.mail_status is not null
             and coalesce(q.mailed_at, q.created_at) >= v_a and coalesce(q.mailed_at, q.created_at) < v_b
             and public.allowed('clients', 'view') and public.client_seen(q.client_id, 'view')
          union all
          select 'signing', g.id, 'signing', g.email, null, 'Your ' || public.agency('trading_name') || ' signing code for quotation ' || q.ref, null,
                 null, g.created_at,
                 case when g.used_at is not null then 'used' when g.expires_at < now() then 'expired' else 'requested' end,
                 null, g.created_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 q.ref, nullif(btrim(coalesce(g.payload->'contact'->>'salutation', '') || ' ' || coalesce(g.payload->'contact'->>'name', '')), ''),
                 null, null, null::uuid
            from public.quote_sign_codes g
            join public.quotations q on q.id = g.quotation_id
            left join public.clients c on c.id = q.client_id
           where v_quo and g.created_at >= v_a and g.created_at < v_b
             and (case when q.client_id is null then v_all else public.client_seen(q.client_id, 'view') end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb));
end $$;

create or replace function public.ops_notifications_push()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_title text := coalesce(nullif(btrim(new.title), ''), 'My Work');
  v_body  text := coalesce(new.body, '');
begin
  perform public.push_queue('team', new.team_member_id,
    jsonb_build_object('en', jsonb_build_object('title', v_title, 'body', v_body),
                       'zh', jsonb_build_object('title', v_title, 'body', v_body)),
    public.ops_notification_url(new),
    case when new.task_id is not null then 'task-' || new.task_id::text
         when new.report_id is not null then 'report-' || new.report_id::text
         when new.script_id is not null then 'script-' || new.script_id::text
         when new.client_id is not null then 'client-' || new.client_id::text
         when new.kind = 'hr.letter' then 'hr-letter'
         when new.kind in ('perf.remind', 'perf.reflect', 'health.remind') then 'my-hr'
         when new.kind = 'tasks.empty' then 'tasks-empty'
         when new.kind = 'tasks.nudge' then 'tasks-nudge'
         when new.kind = 'outstation' then 'outstation'
         else null end);
  return new;
exception when others then
  return new;
end $$;

-- END OF TEAM EMAIL REMINDERS -----------------------------------------------

select public.functions_tidy();
