-- ===========================================================================
-- TEAM EMAIL REMINDERS, FIXES (2026-12-06)
-- ===========================================================================
-- WHY: the audit of 2026-12-05-team-email-reminders.sql (approved by the
-- user, 2026-12-06) found five faults in the reminders' run.
-- WHAT IT CHANGES
--   * `team_mail_claim`: a daily email past its day (queued before an
--     outage) is skipped, never sent late.
--   * `team_mail_ack_detect()` (new, closed to every caller): what the
--     caller has to acknowledge, the one copy `team_mail_detect` reads
--     first; the ten-minute urgent check reads it alone, so the whole list
--     (Morning watch's items included) is worked out once a day.
--   * `team_mail_due`: one colleague's fault undoes their pass alone (a
--     warning in the log), never the run; a daily email is purged after 30
--     days, an urgent one only once its item no longer waits (or its
--     colleague has left), so an item left unacknowledged is never emailed
--     again a month later.
--   * `system_email_file`: an email Resend has answered with an id already
--     filed is filed once (a send stopped before its answer was kept, and
--     sent again under the same idempotency key, kept one row in Messages).
-- ORDER: this file alone; no page and no edge function changes. Safe to run
-- twice.
-- ROLLBACK: run `team_mail_detect`, `team_mail_due` and `team_mail_claim`
-- from 2026-12-05-team-email-reminders.sql and `system_email_file` from
-- 2026-11-18-send-again.sql, then
-- `drop function if exists public.team_mail_ack_detect();`.
-- ===========================================================================

-- TEAM EMAIL REMINDERS, FIXES -----------------------------------------------

/* What waits on the caller to acknowledge: a required Handbook file, a
   performance review released to them, an unread notification of a kind
   in `team_mail_ack_kinds`. Plain data, as `team_mail_detect`. */
create or replace function public.team_mail_ack_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_items jsonb := '[]'::jsonb;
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
  return v_items;
end $$;
revoke all on function public.team_mail_ack_detect() from public, anon, authenticated;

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
  v_m integer;
begin
  /* Kept 30 days: a daily email, and an urgent one once its colleague has
     left. An urgent row still standing is what keeps its item to one email:
     it goes only once the item has cleared (below, as the colleague). */
  delete from public.team_mails x where x.created_at < now() - interval '30 days'
     and x.state not in ('queued', 'sending')
     and (x.kind = 'digest' or not exists (select 1 from public.team_members t where t.id = x.member_id and t.active));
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
      /* One colleague's fault is theirs alone: their pass is undone and
         the run goes on to the next. */
      begin
        if not public.team_mail_wanted(m.id) then continue; end if;
        v_m := 0;
        perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
        /* The whole list once a day; the urgent check reads what is to
           acknowledge alone. */
        v_items := case when v_daily then public.team_mail_detect() else public.team_mail_ack_detect() end;
        if v_daily and jsonb_array_length(v_items) > 0 then
          insert into public.team_mails (member_id, kind, day, items) values (m.id, 'digest', v_today, v_items)
          on conflict do nothing;
          if found then v_m := v_m + 1; end if;
        end if;
        if v_urgent then
          for u in select i from jsonb_array_elements(v_items) i
                    where i ->> 'group' = 'ack' and not coalesce((i ->> 'opened')::boolean, false)
                      and (i ->> 'since')::timestamptz <= now() - make_interval(hours => v_hours::integer) loop
            insert into public.team_mails (member_id, kind, day, item_key, items)
            values (m.id, 'urgent', v_today, u.i ->> 'key', jsonb_build_array(u.i))
            on conflict do nothing;
            if found then v_m := v_m + 1; end if;
          end loop;
        end if;
        /* An urgent email past 30 days whose item no longer waits. */
        delete from public.team_mails x where x.member_id = m.id and x.kind = 'urgent'
           and x.created_at < now() - interval '30 days' and x.state not in ('queued', 'sending')
           and not exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'key' = x.item_key);
        n := n + v_m;
      exception when others then
        raise warning 'team-mail: % not checked: %', m.id, sqlerrm;
      end;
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
    /* A colleague who left, or whose choice no longer holds, and a daily
       email past its day (after an outage), are never sent. */
    if not exists (select 1 from public.team_members m where m.id = r.member_id and m.active)
       or not public.team_mail_wanted(r.member_id)
       or (r.kind = 'digest' and r.day < (now() at time zone public.agency_tz())::date) then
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

create or replace function public.system_email_file(p jsonb)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ref  uuid := nullif(p ->> 'ref', '')::uuid;
  v_cand uuid;
  v_id   uuid;
begin
  /* An email Resend has already answered with this id is filed once: a
     sender that stopped after the send and sent again under the same
     idempotency key meets the row it filed. */
  if nullif(p ->> 'provider', '') is not null then
    select x.id into v_id from public.system_emails x where x.provider_id = p ->> 'provider' order by x.created_at limit 1;
    if v_id is not null then return v_id; end if;
  end if;
  if v_ref is not null and (p ->> 'kind') like 'hiring%' then
    v_cand := coalesce((select i.candidate_id from public.hiring_interviews i where i.id = v_ref),
                       (select d.candidate_id from public.hiring_docs d where d.id = v_ref),
                       (select c.id from public.hiring_candidates c where c.id = v_ref));
  end if;
  insert into public.system_emails (kind, candidate_id, client_id, to_email, to_name, subject, body, reference, sent_by,
                                    status, provider_id, error, sent_at, ref_id, again_of)
  values (p ->> 'kind', v_cand, nullif(p ->> 'client', '')::uuid, coalesce(p ->> 'to', ''), nullif(p ->> 'to_name', ''),
          coalesce(p ->> 'subject', ''), nullif(p ->> 'body', ''), nullif(p ->> 'reference', ''),
          (select t.id from public.team_members t where nullif(p ->> 'by', '') is not null
              and lower(t.email) = lower(p ->> 'by') order by t.active desc limit 1),
          coalesce(nullif(p ->> 'status', ''), 'sent'), nullif(p ->> 'provider', ''), nullif(p ->> 'error', ''),
          case when coalesce(p ->> 'status', 'sent') = 'sent' then now() end,
          v_ref, nullif(p ->> 'again_of', '')::uuid)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.system_email_file(jsonb) from public, anon, authenticated;
grant execute on function public.system_email_file(jsonb) to service_role;

-- END OF TEAM EMAIL REMINDERS, FIXES -----------------------------------------

select public.functions_tidy();
