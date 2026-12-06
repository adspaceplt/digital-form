-- ===========================================================================
-- TONE SWEEP 10 (2026-12-06)
-- ===========================================================================
-- WHY: four readers who built none of it read every word merged since
-- #1565 (27 Nov). The database's own words follow the pages'.
--
-- WHAT IT CHANGES (words only; no stored key, refusal code or rule moves)
--   * `clients_owner_guard`, `team_passkeys`: a refused permission reads
--     You do not have permission to … Please ask an admin.
--   * `rate_card_text_save`, `rate_card_publish`: the Activity subject reads
--     Rate Card (its official name).
--   * `ops_recurring_daily`, `agent_schedules_run`: a repeat that cannot be
--     created names the colleagues; a failed Assistant task reads Not
--     completed.
--   * `ops_engagement_sync_reports`: This report is no longer planned for
--     the month.
--   * `quote_proceed_remind`: · Unassigned · contact by.
--   * `quotation_withdraw`: reverted to To quote.
--   * `quote_proceed`, `quote_website_create`: on the Quotation portal.
--   * `ops_tasks_remind`: one wording, Add the tasks you are working on.
--   * `quotation_make`, `quotation_edit`, `quotation_offer`: services, never
--     lines; `quotation_paper`: entered by, never keyed in by.
--   * `mail_sweep`: Check the Google Sheet before adding the creator again.
--   * `voice_settings_set`: Agent ID removed.
--
-- ORDER: the pages first (none read these words), then this file. Lines
-- already filed keep their words.
-- Rollback: run again the bands each function was last restated in (the
-- schema at the commit before this file). Safe to run twice.
-- ===========================================================================

create or replace function public.clients_owner_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if (old.owner_id is not null or nullif(btrim(coalesce(old.owner, '')), '') is not null)
     and (new.owner_id is distinct from old.owner_id or coalesce(btrim(new.owner), '') is distinct from coalesce(btrim(old.owner), ''))
     and (select t.id from public.team_members t
           where t.auth_user_id = auth.uid() and t.active limit 1) is not null
     and not public.allowed('clients', 'manage') and not public.allowed('team', 'manage') then
    raise exception 'You do not have permission to change the Person in charge. Please ask an admin.' using errcode = '42501', hint = 'owner-change';
  end if;
  return new;
end $$;

create or replace function public.rate_card_text_save(p_key text, p_value text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_row public.rate_card_text;
  v_val text := btrim(coalesce(p_value, ''));
begin
  if me.id is null or not public.allowed('services', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_row from public.rate_card_text t where t.key = p_key;
  if v_row.key is null then return jsonb_build_object('error', 'bad-key'); end if;
  if length(v_val) > 4000 then return jsonb_build_object('error', 'too-long'); end if;
  if v_val = v_row.value then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.rate_card_text t set value = v_val, updated_at = now(), updated_by = me.name where t.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'service.changed', 'Rate Card wording', v_row.label || ' changed');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ops_recurring_daily()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a   record;
  pp  text;
  out jsonb := '[]'::jsonb;
  was text := current_setting('request.jwt.claims', true);
begin
  update public.ops_recurring_rules r
     set last_error = 'No active colleague can create it: the colleague who scheduled it and the colleague assigned to its task have left.',
         last_error_at = now()
   where r.active
     and not exists (
       select 1 from public.team_members tm
        where tm.active and tm.email is not null
          and tm.id in (r.created_by,
                        (select x.team_member_id from public.ops_task_assignees x
                          where x.task_id = r.source_task_id and x.responsibility = 'owner' and x.ended_at is null
                          limit 1)));
  for a in
    select actor.email, actor.auth_user_id, array_agg(r.id order by r.id) as rules
      from public.ops_recurring_rules r
      left join public.ops_tasks s on s.id = r.source_task_id
      cross join lateral (
        select tm.email, tm.auth_user_id from public.team_members tm
         where tm.active and tm.email is not null
           and tm.id in (r.created_by,
                         (select x.team_member_id from public.ops_task_assignees x
                           where x.task_id = s.id and x.responsibility = 'owner' and x.ended_at is null
                           limit 1))
         order by (tm.id = r.created_by) desc nulls last
         limit 1) actor
     where r.active
     group by actor.email, actor.auth_user_id
  loop
    perform set_config('request.jwt.claims',
      jsonb_build_object('email', a.email, 'sub', a.auth_user_id, 'role', 'authenticated')::text, true);
    update public.ops_recurring_rules r
       set last_error = 'The colleague assigned to it no longer has access to the original task.', last_error_at = now()
     where r.id = any (a.rules) and r.source_task_id is not null
       and not public.ops_may_see_task(r.source_task_id);
    foreach pp in array public.ops_recurring_periods() loop
      out := out || jsonb_build_object('period', pp, 'rules', to_jsonb(a.rules),
                                       'result', public.ops_generate_recurring(pp, a.rules));
    end loop;
    update public.ops_recurring_rules r
       set last_error = null, last_error_at = null
     where r.id = any (a.rules) and r.last_error_at < now();
  end loop;
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return out;
end $$;

create or replace function public.agent_schedules_run()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.agent_schedules;
  m public.team_members;
  v jsonb;
  v_why text;
  v_done integer := 0;
  v_skip integer := 0;
  v_fail integer := 0;
  was text := current_setting('request.jwt.claims', true);
begin
  for s in
    select * from public.agent_schedules x
     where x.state = 'waiting' and x.run_at <= now()
     order by x.run_at
     limit 50
     for update skip locked
  loop
    v_why := null; v := null;
    select * into m from public.team_members t where t.id = s.team_member_id;
    if m.id is null or not m.active or m.removed_at is not null or m.email is null then
      v_why := 'The colleague who scheduled this is no longer active.';
    else
      perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
      if not public.is_team() then
        v_why := 'You no longer have access to the portal.';
      elsif s.condition is not null and not public.agent_schedule_holds(s.condition, s.condition_ref) then
        update public.agent_schedules x set state = 'skipped', ran_at = now(),
               result = case s.condition when 'set_undecided' then 'Skipped: the client has decided every post.'
                                         when 'report_not_sent' then 'Skipped: the report is already marked as sent.'
                                         else 'Skipped: the task is finished.' end
         where x.id = s.id;
        v_skip := v_skip + 1;
        continue;
      else
        begin
          v := public.agent_schedule_do(s, m);
        exception when others then
          v := jsonb_build_object('error', 'fault');
          raise warning 'agent_schedules_run %: %', s.id, sqlerrm;
        end;
        if v ? 'skip' then
          update public.agent_schedules x set state = 'skipped', ran_at = now(), result = v ->> 'said' where x.id = s.id;
          v_skip := v_skip + 1;
          continue;
        end if;
        if v ? 'error' then v_why := public.agent_schedule_said(v ->> 'error'); end if;
      end if;
    end if;
    if v_why is null then
      update public.agent_schedules x set state = 'done', ran_at = now(), result = coalesce(v ->> 'said', 'Done.') where x.id = s.id;
      v_done := v_done + 1;
    else
      update public.agent_schedules x set state = 'failed', ran_at = now(), result = v_why where x.id = s.id;
      v_fail := v_fail + 1;
      if m.id is not null and m.active then
        insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
        values (m.id, 'assistant.failed', left('Not completed: ' || s.title, 200), v_why, 'agent.failed.' || s.id)
        on conflict (dedupe_key) do nothing;
      end if;
    end if;
  end loop;
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return jsonb_build_object('done', v_done, 'skipped', v_skip, 'failed', v_fail);
end $$;

create or replace function public.ops_engagement_sync_reports(p_engagement uuid, p_moved boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e public.ops_engagements;
  k text;
  v_ends date;
  v_due timestamptz;
  v_draft timestamptz;
  t public.ops_tasks;
  v_first text;
  res jsonb;
  made integer := 0;
  gone integer := 0;
begin
  select * into e from public.ops_engagements where id = p_engagement;
  if e.id is null or e.status in ('completed', 'cancelled') then
    return jsonb_build_object('made', 0, 'cancelled', 0);
  end if;
  select s.ends into v_ends from public.ops_month_span(e.period, e.start_day) s;
  v_due := ((v_ends + public.app_setting('report_due_days', v_ends)::integer)::timestamp + time '23:59') at time zone public.agency_tz();
  v_draft := v_due - interval '1 day';
  foreach k in array array['social', 'ads'] loop
    /* A report task nobody has started follows the month's manager. */
    if k = any (e.reports) and e.manager_id is not null then
      for t in select * from public.ops_tasks x
                where x.engagement_id = e.id and x.source_type = 'report_' || k
                  and x.cancelled_at is null and x.archived_at is null and x.completed_at is null
                  and x.stage_key = (select s.key from public.ops_workflow_stages s
                                      where s.workflow_id = x.workflow_id order by s.position limit 1)
                  and exists (select 1 from public.ops_task_assignees a
                               where a.task_id = x.id and a.responsibility = 'owner' and a.ended_at is null
                                 and a.team_member_id <> e.manager_id) loop
        update public.ops_task_assignees set ended_at = now()
         where task_id = t.id and responsibility = 'owner' and ended_at is null;
        insert into public.ops_task_assignees (task_id, team_member_id, responsibility, assigned_by)
        values (t.id, e.manager_id, 'owner', e.manager_id);
        update public.ops_tasks set version = version + 1, updated_at = now() where id = t.id;
        perform public.ops_log(t.id, 'assignment_changed', null,
          jsonb_build_object('owner_id', e.manager_id),
          jsonb_build_object('note', 'The month''s manager changed.'));
      end loop;
    end if;
    if k = any (e.reports) then
      if not exists (select 1 from public.ops_tasks x
                      where x.engagement_id = e.id and x.source_type = 'report_' || k
                        and x.cancelled_at is null and x.archived_at is null) then
        res := public.ops_create_task(jsonb_build_object(
          'engagement_id', e.id, 'scope', 'client', 'client_id', e.client_id,
          'workflow_key', 'task', 'task_type', 'engagement', 'deliverable_type', 'report',
          'content_desc', case k when 'social' then 'Accounts report' else 'Advertising report' end,
          'code_period', e.period, 'first_draft_due_at', v_draft, 'final_due_at', v_due,
          'source_type', 'report_' || k,
          'owner_id', e.manager_id, 'manager_id', e.manager_id));
        if res ? 'error' then
          raise exception 'report-task: %', res ->> 'error' using errcode = 'P0001';
        end if;
        /* One date: the task is made with a draft date the day before (so
           neither the order check nor the Report template sets one), then
           it is taken off. */
        update public.ops_tasks set original_first_draft_due_at = null, current_first_draft_due_at = null
         where engagement_id = e.id and source_type = 'report_' || k
           and cancelled_at is null and archived_at is null and first_draft_submitted_at is null;
        made := made + 1;
      elsif p_moved then
        for t in select * from public.ops_tasks x
                  where x.engagement_id = e.id and x.source_type = 'report_' || k
                    and x.cancelled_at is null and x.archived_at is null and x.completed_at is null loop
          update public.ops_tasks set current_final_due_at = v_due,
                 updated_at = now(), version = version + 1
           where id = t.id;
          if t.current_final_due_at is distinct from v_due then
            perform public.ops_log(t.id, 'due_changed',
              jsonb_build_object('kind', 'final', 'value', t.current_final_due_at),
              jsonb_build_object('kind', 'final', 'value', v_due),
              jsonb_build_object('reason', 'scope_change', 'note', 'The month''s start day moved.'));
          end if;
        end loop;
      end if;
    else
      for t in select * from public.ops_tasks x
                where x.engagement_id = e.id and x.source_type = 'report_' || k
                  and x.cancelled_at is null and x.archived_at is null and x.completed_at is null loop
        select s.key into v_first from public.ops_workflow_stages s
         where s.workflow_id = t.workflow_id order by s.position limit 1;
        if t.stage_key = v_first then
          update public.ops_tasks set stage_key = 'cancelled', cancelled_at = now(), updated_at = now(),
                 version = version + 1
           where id = t.id;
          perform public.ops_log(t.id, 'stage_changed', jsonb_build_object('stage_key', t.stage_key),
            jsonb_build_object('stage_key', 'cancelled'),
            jsonb_build_object('note', 'This report is no longer planned for the month.'));
          gone := gone + 1;
        end if;
      end loop;
    end if;
  end loop;
  return jsonb_build_object('made', made, 'cancelled', gone);
end $$;

create or replace function public.rate_card_publish(p_version text, p_valid_until date, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_ver  text := btrim(coalesce(p_version, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_snap jsonb := public.rate_card_draft();
  v_last jsonb;
  v_id   uuid;
begin
  if me.id is null or not public.allowed('services', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if v_ver !~ '^[0-9]{1,3}(\.[0-9]{1,3}){1,3}$' then return jsonb_build_object('error', 'bad-version'); end if;
  if exists (select 1 from public.rate_card_versions v where v.version = v_ver) then
    return jsonb_build_object('error', 'version-taken');
  end if;
  if p_valid_until is not null and p_valid_until < (now() at time zone public.agency_tz())::date then
    return jsonb_build_object('error', 'bad-date');
  end if;
  if v_note is not null and length(v_note) > 500 then return jsonb_build_object('error', 'too-long'); end if;
  select v.snapshot into v_last from public.rate_card_versions v order by v.published_at desc limit 1;
  if v_last is not null and v_last->'services' = v_snap->'services' and v_last->'text' = v_snap->'text'
     and v_last->'settings' = v_snap->'settings' then
    return jsonb_build_object('error', 'no-change');
  end if;
  insert into public.rate_card_versions (version, valid_until, note, snapshot, published_by)
  values (v_ver, p_valid_until, v_note, v_snap, me.name)
  returning id into v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'service.published', 'Rate Card',
          'v.' || v_ver || case when p_valid_until is not null then ' · valid until ' || public.register_day(p_valid_until) else '' end ||
          coalesce(' · ' || v_note, ''));
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver);
end $$;

create or replace function public.quote_proceed_remind()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select q.id, q.ref, q.brand, q.client_id, q.proceed_due, q.proceed_start, q.proceed_decider
      from public.quotations q
      join public.clients c on c.id = q.client_id
     where q.source = 'website' and q.proceed_at is not null and q.proceed_reminded_at is null
       and q.removed_at is null and q.no_contact_at is null and q.status <> 'not_proceeding'
       and nullif(btrim(coalesce(c.owner, '')), '') is null and c.sales_by is null
       and now() >= q.proceed_due - interval '6 hours'
  loop
    update public.quotations set proceed_reminded_at = now() where id = r.id;
    insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
    select m.id, 'quote.proceed', 'Ready to proceed, waiting · ' || r.brand,
           r.ref || ' · ' || public.quote_proceed_words(r.proceed_start, r.proceed_decider) ||
             ' · Unassigned · contact by ' ||
             public.register_day((r.proceed_due at time zone public.agency_tz())::date) || ', ' ||
             lower(to_char(r.proceed_due at time zone public.agency_tz(), 'FMHH12:MIam')),
           r.client_id, 'quote.proceed:' || r.id || ':remind:' || m.id
      from public.team_members m
     where m.active
       and (m.is_admin or m.role = 'admin'
            or public.level_rank(coalesce(m.access ->> 'clients.leads', m.access ->> 'clients')) >= 3)
    on conflict (dedupe_key) do nothing;
    v_n := v_n + 1;
  end loop;
  -- A website quotation still waiting for the team six hours before its
  -- reply is owed (2026-10-29).
  for r in
    select q.id, q.ref, q.brand, q.client_id, q.reply_due
      from public.quotations q
     where q.source = 'website' and q.released_at is null and q.reply_due is not null
       and q.review_reminded_at is null and q.removed_at is null and q.status <> 'not_proceeding'
       and not exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null)
       and now() >= q.reply_due - interval '6 hours'
  loop
    update public.quotations set review_reminded_at = now() where id = r.id;
    insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
    select m.id, 'quote.website', 'Quotation to review, waiting · ' || r.brand,
           r.ref || ' · not sent to the prospect · send by ' ||
             public.register_day((r.reply_due at time zone public.agency_tz())::date) || ', ' ||
             lower(to_char(r.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
           r.client_id, 'quote.review:' || r.id || ':remind:' || m.id
      from public.team_members m
     where m.active
       and (m.is_admin or m.role = 'admin'
            or public.level_rank(coalesce(m.access ->> 'clients.leads', m.access ->> 'clients')) >= 3)
    on conflict (dedupe_key) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.quotation_withdraw(p_id uuid, p_on date, p_reason text, p_lines boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_today date := (now() at time zone public.agency_tz())::date;
  v_lines jsonb := '[]'::jsonb;
  v_n integer := 0;
begin
  if me.id is null or not public.allowed('clients.quotes', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'manage') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if q.signed_at is null then return jsonb_build_object('error', 'not-signed'); end if;
  if q.withdrawn_at is not null then return jsonb_build_object('error', 'withdrawn'); end if;
  if p_on is null or p_on < (q.signed_at at time zone public.agency_tz())::date or p_on > v_today then
    return jsonb_build_object('error', 'bad-date');
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then return jsonb_build_object('error', 'bad-reason'); end if;
  if coalesce(p_lines, false) then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'state', s.state)), '[]'::jsonb), count(*)
      into v_lines, v_n
      from public.client_services s
     where s.quotation_id = q.id and s.archived_at is null and s.state = 'confirmed';
    update public.client_services set state = 'to_quote'
     where quotation_id = q.id and archived_at is null and state = 'confirmed';
  end if;
  update public.quotations
     set withdrawn_at = now(), withdrawn_on = p_on, withdrawn_reason = v_reason, withdrawn_by = me.name, withdrawn_lines = v_lines
   where id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || ' withdrawn from ' || public.register_day(p_on) || ' · ' || v_reason ||
          case when v_n > 0 then ' · ' || v_n || case when v_n = 1 then ' service line' else ' service lines' end || ' reverted to To quote' else '' end);
  return jsonb_build_object('ok', true, 'lines', v_n);
end $$;

create or replace function public.quote_proceed(p_key text, p_start text, p_decider text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  w  public.quotations;
  q  public.quotations;
  v_due timestamptz;
  v_words text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into w from public.quotations x
   where x.access_key = p_key and x.source = 'website' and x.removed_at is null for update;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if w.proceed_at is not null then
    return jsonb_build_object('ok', true, 'again', true, 'at', w.proceed_at, 'due', w.proceed_due);
  end if;
  -- What the prospect sees is the latest revision: its validity and its
  -- state decide (2026-10-26, audit).
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if w.status = 'not_proceeding' or q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'not-sent'); end if;
  if coalesce(p_start, '') not in ('month', 'quarter') or coalesce(p_decider, '') not in ('yes', 'others') then
    return jsonb_build_object('error', 'bad-answer');
  end if;
  if q.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'expired'); end if;
  v_due := public.quote_reply_by(now());
  v_words := public.quote_proceed_words(p_start, p_decider);
  update public.quotations
     set proceed_at = now(), proceed_due = v_due, proceed_start = p_start, proceed_decider = p_decider
   where id = w.id;
  insert into public.activity_log (actor, action, subject, detail)
  values ('Quotation portal', 'client.quotation', w.brand,
          w.ref || ' · Ready to proceed on the Quotation portal' ||
          coalesce(' by ' || nullif(btrim(w.contact->>'name'), ''), '') || ' · ' || v_words);
  perform public.quote_tell(w.client_id, 'quote.proceed', 'Ready to proceed · ' || w.brand,
    w.ref || coalesce(' · ' || nullif(btrim(w.contact->>'name'), ''), '') || ' · ' || v_words || ' · contact by ' ||
      public.register_day((v_due at time zone public.agency_tz())::date) || ', ' ||
      lower(to_char(v_due at time zone public.agency_tz(), 'FMHH12:MIam')),
    w.id::text);
  return jsonb_build_object('ok', true, 'at', now(), 'due', v_due);
end $$;

create or replace function public.ops_tasks_remind(p_today date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, (now() at time zone public.agency_tz())::date);
  m record;
  v_open boolean;
  v_made boolean;
  n integer := 0;
begin
  if extract(isodow from v_today) > 5 or public.public_holiday_on(v_today) is not null then return 0; end if;
  for m in select t.id from public.team_members t
            where t.active and not coalesce(t.is_admin, false) and coalesce(t.role, '') <> 'admin'
              and public.ops_takes_tasks(t.id)
            order by t.id loop
    v_open := exists (select 1 from public.ops_task_assignees a
                        join public.ops_tasks k on k.id = a.task_id
                       where a.team_member_id = m.id and a.responsibility = 'owner' and a.ended_at is null
                         and k.completed_at is null and k.cancelled_at is null and k.archived_at is null);
    v_made := exists (select 1 from public.ops_tasks k where k.created_by = m.id);
    if v_open and v_made then continue; end if;
    insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
    values (m.id, null, 'tasks.empty',
            case when not v_open then 'No open tasks are assigned to you. Add the tasks you are working on in My Work.'
                 else 'Add the tasks you are working on in My Work.' end,
            null, 'tasks.remind.' || m.id || '.' || v_today)
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.quotation_make(p_client uuid, p_sel jsonb, p_idem text, p_source text,
                                                 p_by text, p_contact jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_c public.clients;
  v_on date := case when p_source = 'console' and jsonb_typeof(p_sel) = 'object' then public.doc_day_of(p_sel->>'date') end;
  v_card jsonb;
  v_p jsonb;
  v_q public.quotations;
  v_now timestamptz := now();
  v_days int;
  v_fx numeric;
  v_x jsonb;
  v_b jsonb;
  v_sel jsonb := case when jsonb_typeof(p_sel) is distinct from 'object' then p_sel
                      when p_source = 'console' then p_sel - 'client' - 'date'
                      else p_sel - 'edits' - 'client' - 'date' end;
begin
  if p_idem is not null then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if v_q.id is not null then return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true); end if;
  end if;
  /* The quotation's own date (2026-11-12, the user: a document may be
     backdated): its reference's month, its validity, and the SST and terms
     in force; a team's alone, today where none is chosen. */
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  -- the Rate Card chosen in Build quote, else the one live on the date (2026-11-15)
  v_card := public.quote_card(v_on, case when p_source = 'console' then nullif(btrim(coalesce(p_sel->>'card', '')), '') end);
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, p_source = 'console'), v_fx);
  if v_p ? 'error' then return v_p; end if;
  /* The advertising budget and the payment terms (2026-11-12): a team's
     own; a website quotation takes none and NET 7. */
  v_x := public.quote_extras(case when p_source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if p_source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  /* A quotation holds at least one priced line (2026-10-29): a selection of
     items quoted on request alone (a KOL campaign, a custom creator list)
     made a quotation with no line and no figure. */
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_days := coalesce((v_x->>'valid_days')::int, public.app_setting('quote_valid_days', (v_now at time zone public.agency_tz())::date), 30)::int;
  begin
  insert into public.quotations (ref, client_id, brand, version, version_id, selection, lines, totals, source,
                                 issued_at, valid_until, made_by, contact, idem, access_key, request_ref)
  values (case when p_source = 'website' then public.quote_request_ref(v_now) else public.quote_draft_ref(v_now) end, v_c.id, v_c.name, v_card->>'version', (v_card->>'id')::uuid, v_sel,
          v_p->'lines', v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x, p_source,
          v_now, (v_now at time zone public.agency_tz())::date + v_days, p_by, p_contact, p_idem,
          case when p_source = 'website' then public.new_link_key() end, null)
  returning * into v_q;
  -- A website request keeps the number its sender was given, after its
  -- reference is issued at Send quotation (QUOTATIONS CONFIRMED, 2026-11-26).
  if p_source = 'website' then update public.quotations set request_ref = ref where id = v_q.id returning * into v_q; end if;
  -- Two presses at once with one key: the second answers the first's.
  exception when unique_violation then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if p_idem is null or v_q.id is null then raise; end if;
    return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true);
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(p_by, 'Website'), 'client.quotation', v_c.name,
          v_q.ref || case when p_source = 'website' then ' requested · ' else ' drafted · ' end || coalesce('Monthly incl. SST ' || case when v_fx is null then 'RM ' else 'S$ ' end ||
            to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00'), 'one-time') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'key', v_q.access_key);
end $$;

create or replace function public.quotation_paper(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  pl jsonb := coalesce(p_payload, '{}'::jsonb);
  c1 jsonb; c2 jsonb;
  v_name text := btrim(regexp_replace(coalesce(pl->'signer'->>'name', ''), '\s+', ' ', 'g'));
  v_role text := btrim(regexp_replace(coalesce(pl->'signer'->>'designation', ''), '\s+', ' ', 'g'));
  v_day  text := btrim(coalesce(pl->>'day', ''));
  v_scan text := nullif(btrim(coalesce(pl->>'scan', '')), '');
  v_at timestamptz;
  v_d  date;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- A draft goes nowhere until it is confirmed (QUOTATIONS CONFIRMED, 2026-11-26).
  if q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if q.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  c1 := public.quote_sign_company(pl->'company'); if c1 ? 'error' then return c1; end if;
  c2 := public.quote_sign_contact(pl->'contact'); if c2 ? 'error' then return c2; end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-signer_name'); end if;
  if length(v_role) < 2 or length(v_role) > 80 then return jsonb_build_object('error', 'bad-signer_designation'); end if;
  -- A day that is no date (30 February) is bad-day, never the database's
  -- own refusal (audit 2026-11-04).
  if v_day !~ '^\d{4}-\d{2}-\d{2}$' then return jsonb_build_object('error', 'bad-day'); end if;
  begin
    v_d := v_day::date;
  exception when others then
    return jsonb_build_object('error', 'bad-day');
  end;
  if v_d > (now() at time zone public.agency_tz())::date or v_d < (q.issued_at at time zone public.agency_tz())::date then
    return jsonb_build_object('error', 'bad-day');
  end if;
  if v_scan is not null and v_scan !~ '^https://[^\s"''<>`\\]+$' then return jsonb_build_object('error', 'bad-scan'); end if;
  -- Noon in Malaysia on the day it was signed.
  v_at := (v_d + time '12:00') at time zone public.agency_tz();
  update public.quotations
     set signed_at = v_at,
         signed = jsonb_build_object('via', 'paper', 'company', c1->'company', 'contact', c2->'contact',
           'signer', jsonb_build_object('name', v_name, 'designation', v_role), 'signature', null, 'scan', v_scan,
           'record', jsonb_build_object('at', v_at, 'by', me.name, 'entered_at', now())),
         returned_at = null, return_note = null, returned_by = null
   where id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || ' signed on paper by ' || v_name || ' for ' || (c1->'company'->>'legal_name') || ' on ' ||
          public.register_day(v_d) || ' · entered by ' || me.name);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quotation_offer(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_q public.quotations;
  v_l jsonb;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  if me.id is null or not (public.allowed('clients.quotes', 'work') and public.allowed('clients.services', 'work')
                           and public.allowed('clients.documents', 'work')) then return jsonb_build_object('error', 'denied'); end if;
  select * into v_q from public.quotations where id = p_id for update;
  if v_q.id is null or v_q.removed_at is not null or not public.client_scope_ok('client', v_q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- A draft goes nowhere until it is confirmed (QUOTATIONS CONFIRMED, 2026-11-26).
  if v_q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
  if v_q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  select coalesce(array_agg(s.id order by s.created_at), '{}') into v_ids
    from public.client_services s where s.quotation_id = v_q.id and s.archived_at is null;
  if array_length(v_ids, 1) is not null then return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids), 'again', true); end if;
  if v_q.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'expired'); end if;
  for v_l in select * from jsonb_array_elements(v_q.lines) loop
    insert into public.client_services (client_id, service_slug, label, qty, rate, unit, state, note,
                                        tenure, term_adjust, term_pct, detail, quotation_id, tax_code)
    values (v_q.client_id,
            case when exists (select 1 from public.services s where s.slug = v_l->>'slug') then v_l->>'slug' end,
            public.quote_line_label(v_q.totals, v_l), (v_l->>'qty')::numeric, (v_l->>'rate')::numeric,
            case when v_l->>'basis' = 'month' then 'Per month' else 'One-time' end, 'quoted',
            'Quotation ' || v_q.ref,
            case when v_l->>'basis' = 'month' then coalesce((v_l->>'months')::int, (v_q.totals->>'term')::int) else 1 end,
            v_l->>'basis' = 'month', case when v_l->>'basis' = 'month' then (v_q.totals->>'term_pct')::numeric else 0 end,
            nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(v_l->'detail', '[]'::jsonb))), E'\n'), ''),
            v_q.id, nullif(v_l->>'tax_code', ''))
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_q.brand, v_q.ref || ' · ' || array_length(v_ids, 1) || ' services To quote for the Letter of Offer');
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids));
end $$;

create or replace function public.quotation_edit(p_id uuid, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_q public.quotations;
  v_c public.clients;
  v_on date := public.doc_day_of(p_sel->>'date');
  v_card jsonb;
  v_ref text;
  v_was_ref text;
  v_p jsonb;
  v_fx numeric;
  v_now timestamptz := now();
  v_days int;
  v_v jsonb;
  v_sel jsonb;
  v_was numeric;
  v_is numeric;
  v_cur text;
  v_n int;
  v_doc text;
  v_x jsonb;
  v_b jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-request'); end if;
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  v_card := public.quote_card(v_on, nullif(btrim(coalesce(p_sel->>'card', '')), ''));
  select * into v_q from public.quotations where id = p_id for update;
  if v_q.id is null or not public.client_scope_ok('client', v_q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if v_q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  if v_q.signed_at is not null or v_q.reviewed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if v_q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = v_q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if v_q.sent_out_at is not null or v_q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  -- A quotation a letter or service lines came from keeps its figures
  -- (2026-11-07), as its removal is refused then: Edit makes its revision.
  select count(*) into v_n from public.client_services s where s.quotation_id = v_q.id;
  if v_n > 0 then return jsonb_build_object('error', 'lines', 'count', v_n); end if;
  select d.number into v_doc from public.client_documents d
   where d.lines @> jsonb_build_array(jsonb_build_object('quotation_id', v_q.id::text))
   order by d.created_at limit 1;
  if v_doc is not null then return jsonb_build_object('error', 'letter', 'number', v_doc); end if;
  select * into v_c from public.clients where id = v_q.client_id;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  -- As the team builds it: a colleague is saving, so their edits, names,
  -- descriptions and its one brand are kept on a website request too
  -- (COLLEAGUE'S SAVE ON A WEBSITE REQUEST, 2026-11-27); the public page
  -- itself never adjusts nor sends brands (quotation_make).
  v_sel := p_sel - 'client' - 'date';
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, true), v_fx);
  if v_p ? 'error' then return v_p; end if;
  v_x := public.quote_extras(case when v_q.source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if v_q.source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_was := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  -- Valid for its own days (Build quote's Valid for), website requests
  -- too, else the Business setting (QUOTATION VALID FOR ITS OWN DAYS).
  v_v := public.quote_extras(jsonb_build_object('valid', v_sel->'valid'));
  if v_v ? 'error' then return v_v; end if;
  v_days := coalesce((v_v->>'valid_days')::int, public.app_setting('quote_valid_days', (v_now at time zone public.agency_tz())::date), 30)::int;
  /* A team's quotation dated into another month takes that month's
     reference (it has not been sent); the one it held is kept, never
     issued again. */
  v_ref := v_q.ref; v_was_ref := v_q.ref;
  if v_q.source = 'console' and v_q.ref !~ ('^ADP/QT' || to_char(v_on, 'YYMM') || '-') then
    -- A draft moved to another month takes that month's draft reference and
    -- spends no number (QUOTATIONS CONFIRMED, 2026-11-26).
    if v_q.confirmed_at is null then
      v_ref := public.quote_draft_ref(v_now);
    else
      v_ref := public.quote_ref(v_q.brand, v_now);
      insert into public.quotation_refs_kept (ref) values (v_q.ref) on conflict do nothing;
    end if;
  end if;
  update public.quotations
     set ref = v_ref, version = v_card->>'version', version_id = (v_card->>'id')::uuid, selection = v_sel,
         lines = v_p->'lines', totals = v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x,
         -- A team's quotation is dated when it is made ready; a website one
         -- keeps the day it was asked for (its validity runs from its send).
         issued_at = case when v_q.source = 'console' then v_now else issued_at end,
         -- A website quotation already sent runs from the day it was sent.
         valid_until = case when v_q.source <> 'console' and v_q.released_at is not null
                            then (v_q.released_at at time zone public.agency_tz())::date + v_days
                            else (v_now at time zone public.agency_tz())::date + v_days end
   where id = v_q.id
  returning * into v_q;
  v_is := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  v_cur := case when v_fx is null then 'RM ' else 'S$ ' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_c.name,
          case when v_ref <> v_was_ref then v_was_ref || ' → ' else '' end || v_q.ref || ' edited · ' ||
          coalesce(v_cur || to_char(v_was, 'FM999,999,990.00'), 'not set') || ' → ' ||
          coalesce(v_cur || to_char(v_is, 'FM999,999,990.00'), 'not set') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref);
end $$;

create or replace function public.mail_sweep()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  n integer := 0;
  k integer;
  v_q public.mail_queue;
begin
  update public.invoice_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.supplier_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.client_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.team_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.creator_emails x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- A row left at Sending may stand in the sheet: never tried again by itself
  -- (audit 2026-11-15), so the bank details are never added twice.
  update public.creator_sheet_rows x set status = 'failed', tries = 5,
         error = 'Not confirmed. Check the Google Sheet before adding the creator again.'
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- An email the shared queue claimed and never closed: not confirmed,
  -- never sent again by itself (UNDO SEND, 2026-11-28). Its own row reads
  -- so whatever its sender: a feedback request, a candidate's email and
  -- the step that sent it as much as the four logs above.
  for v_q in select * from public.mail_queue x where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes' loop
    perform public.mail_queue_settle(v_q, 'unknown', null, 'unknown: not closed');
  end loop;
  update public.mail_queue x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed'), msg = '{}'::jsonb, closed_at = now()
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

create or replace function public.voice_settings_set(p_values jsonb, p_agent text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_agent text := nullif(btrim(coalesce(p_agent, '')), '');
  v_k text; v_r jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(coalesce(p_values, '{}'::jsonb)) <> 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(coalesce(p_values, '{}'::jsonb)) loop
    if v_k not in ('voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes') then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  if p_agent is not null and v_agent is not null and v_agent !~ '^[A-Za-z0-9_-]{8,80}$' then
    return jsonb_build_object('error', 'bad-agent');
  end if;
  if coalesce(p_values, '{}'::jsonb) <> '{}'::jsonb then
    v_r := public.app_settings_set(v_today, p_values);
    if v_r ? 'error' then return v_r; end if;
  end if;
  if p_agent is not null and v_agent is distinct from (select a.agent_id from public.voice_agents a where a.active) then
    update public.voice_agents set active = false where active;
    if v_agent is not null then
      insert into public.voice_agents (agent_id, updated_by_id) values (v_agent, me.id);
    end if;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Settings', case when v_agent is null then 'Voice screening Agent ID removed' else 'Voice screening Agent ID changed' end
      || ' · from ' || public.register_day(v_today));
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.team_passkeys()
returns table (member_id uuid, passkeys integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.allowed('team', 'view') then
    raise exception 'denied' using hint = 'You do not have permission to view passkeys. Please ask an admin.';
  end if;
  if to_regclass('auth.webauthn_credentials') is null then
    return query select t.id, 0 from public.team_members t;
    return;
  end if;
  return query execute
    'select t.id, coalesce((select count(*)::integer from auth.webauthn_credentials w
                             where w.user_id = t.auth_user_id), 0)
       from public.team_members t';
end $$;

create or replace function public.quote_website_create(p_sel jsonb, p_contact jsonb, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_name  text := btrim(regexp_replace(coalesce(p_contact->>'name', ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_contact->>'email', '')));
  v_wa    text := public.quote_website_number(p_contact->>'whatsapp');
  v_brand text := btrim(regexp_replace(coalesce(p_contact->>'brand', ''), '\s+', ' ', 'g'));
  v_ind   text;
  v_lang  text := case when p_contact->>'lang' = 'zh' then 'zh' else 'en' end;
  v_sal   text := nullif(btrim(coalesce(p_contact->>'salutation', '')), '');
  v_start text;
  v_on    date;
  v_reg   jsonb;
  v_cm    text := nullif(btrim(replace(coalesce(p_contact->>'comments', ''), E'\r', '')), '');
  v_key   text;
  v_match jsonb;
  v_hold  boolean := false;
  v_col   text;
  v_lead  public.clients;
  v_idem  text := nullif(btrim(coalesce(p_idem, '')), '');
  v_sel   jsonb;
  v_q     public.quotations;
  v_c     public.clients;
  v_base  text;
  v_slug  text;
  v_n     int := 1;
  v_r     jsonb;
  v_new   boolean := false;
  v_known boolean := false;
  v_hits  int;
  v_pic   uuid;
  v_chk   jsonb;
begin
  if v_idem is null or length(v_idem) > 80 then return jsonb_build_object('error', 'bad-request'); end if;
  -- The quotation portal covered (Page availability) makes nothing.
  if public.page_covered('quote') then return jsonb_build_object('error', 'unavailable'); end if;
  select * into v_q from public.quotations q
   where q.idem = v_idem and q.source = 'website' and lower(q.contact->>'email') = v_email;
  if v_q.id is not null then
    return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key, 'again', true);
  end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 160 then return jsonb_build_object('error', 'bad-email'); end if;
  if v_wa !~ '^(60(1[0-9]{8,9}|7[0-9]{7,8})|65[0-9]{8})$' then return jsonb_build_object('error', 'bad-whatsapp'); end if;
  if length(v_brand) < 2 or length(v_brand) > 120 then return jsonb_build_object('error', 'bad-brand'); end if;
  -- A name or brand is never a web address: both go into the WhatsApp the
  -- prospect is sent from the agency's number (2026-10-26, audit).
  if v_name ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-name'); end if;
  if v_brand ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-brand'); end if;
  if v_sal is not null and v_sal not in ('Mr', 'Ms', 'Mrs', 'Mdm', 'Dr', 'Prof', 'Dato''', 'Datin', 'Datuk',
      'Dato'' Sri', 'Datin Sri', 'Tan Sri', 'Puan Sri', 'Tun', 'Tuan', 'Puan', 'Encik', 'Cik') then
    return jsonb_build_object('error', 'bad-salutation');
  end if;
  -- The intake (QUOTE INTAKE, 2026-11-27): Registering as, the Business
  -- Registration No. and registered name, the industry, a website or a
  -- social media account and Planned commencement, each required, checked
  -- as details sent later are (`quote_intake_check`).
  v_reg := public.quote_intake_check(p_contact, array['registration', 'industry', 'online', 'commence']);
  if v_reg ? 'error' then return v_reg; end if;
  v_ind := v_reg->>'industry';
  v_start := v_reg->>'commence';
  v_on := (v_reg->>'commence_on')::date;
  if v_cm is not null and length(v_cm) > 1000 then return jsonb_build_object('error', 'bad-comments'); end if;
  if coalesce((p_contact->>'consent')::boolean, false) is not true then return jsonb_build_object('error', 'consent'); end if;
  -- What changed since the page read the card, as the preflight asks it
  -- (QUOTATION PREFLIGHT, 2026-11-25): nothing is written while any stands.
  v_chk := public.quote_web_check(p_sel, case when jsonb_typeof(p_sel) = 'object' then p_sel->>'seen' end);
  if v_chk->'changes' @> '[{"kind": "off"}]'::jsonb then return jsonb_build_object('error', 'no-card'); end if;
  if jsonb_array_length(v_chk->'changes') > 0 then
    return jsonb_build_object('error', 'changed', 'changes', v_chk->'changes');
  end if;
  -- What the price reads, and nothing else (QUOTE WEBSITE CHOICES, 2026-11-24).
  v_sel := public.quote_website_sel(p_sel, coalesce(public.quote_card()->'snapshot', '{}'::jsonb));
  if v_sel ? 'error' then return v_sel; end if;

  -- Two posts at once are counted one after the other.
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || least(v_email, v_wa), 0));
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || greatest(v_email, v_wa), 0));
  if (select count(*) from public.quotations q
       where q.source = 'website' and q.issued_at > now() - interval '1 day'
         and (lower(q.contact->>'email') = v_email or q.contact->>'whatsapp' = '+' || v_wa)) >= 5 then
    return jsonb_build_object('error', 'limit');
  end if;

  -- Who this is (QUOTE INTAKE, 2026-11-27; never said on the page): the
  -- Business Registration No. first, then a contact holding both the email
  -- and the number. The same brand is that record (a lead while Lead,
  -- Contacted or Proposal sent, else the client served); another brand is
  -- a new lead the team sees as Matches existing client. The registration
  -- typed for a record kept is held for Use details, never written over
  -- Billing. Never the company or brand name alone, and never a guess.
  v_key := public.quote_brand_key(v_brand);
  select c.* into v_c from public.clients c
    join public.client_entities ce on ce.client_id = c.id
    join public.billing_entities e on e.id = ce.entity_id
   where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     and public.quote_brand_key(c.name) = v_key
   order by (c.stage in ('lead', 'contacted', 'proposal')) desc, c.created_at desc limit 1;
  if v_c.id is null then
    select jsonb_build_object('client', c.id, 'name', c.name, 'entity', e.id, 'by', 'brn') into v_match
      from public.clients c
      join public.client_entities ce on ce.client_id = c.id
      join public.billing_entities e on e.id = ce.entity_id
     where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     order by (c.stage = 'active') desc, ce.is_main desc, c.created_at desc limit 1;
  end if;
  -- A number some entity holds is never written to a new lead's Billing.
  v_hold := v_c.id is not null or v_match is not null
    or exists (select 1 from public.billing_entities e where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn');
  if v_c.id is null and v_match is null then
    -- A lead this person already is (the same contact holds both).
    select c.* into v_lead from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
     order by c.created_at desc limit 1;
    if v_lead.id is not null then
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  -- Else a client the team already serves, at any other stage (Active,
  -- Paused, Past; WEBSITE QUOTATION FINDS ITS CLIENT, 2026-11-25): one of
  -- its contacts holds both; two such clients pick neither.
  if v_c.id is null and v_match is null then
    select count(distinct c.id) into v_hits from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage not in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone));
    if v_hits = 1 then
      select c.* into v_lead from public.clients c
        join public.client_contacts k on k.client_id = c.id
       where c.stage not in ('lead', 'contacted', 'proposal')
         and k.archived_at is null
         and lower(k.email) = v_email
         and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
       limit 1;
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  v_known := v_c.id is not null and v_c.stage not in ('lead', 'contacted', 'proposal');
  if v_c.id is null then
    v_base := btrim(regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'), '-');
    if v_base = '' then v_base := 'client'; end if;
    v_slug := v_base;
    while exists (select 1 from public.clients c where lower(c.slug) = v_slug) loop
      v_n := v_n + 1; v_slug := v_base || '-' || v_n;
    end loop;
    v_col := case v_reg->>'platform' when 'instagram' then 'ig' when 'facebook' then 'fb'
               when 'tiktok' then 'tiktok' when 'xhs' then 'xhs' end;
    insert into public.clients (name, access_token, stage, industry, source, market, slug, deal_note, commence,
                                website, handle_ig, handle_fb, handle_tiktok, handle_xhs)
    values (v_brand, public.new_link_key(), 'lead', v_ind, 'website',
            case when v_wa like '65%' then 'SG' else 'MY' end, v_slug,
            coalesce(v_cm, 'Quotation requested on the Quotation portal.'), v_start, v_reg->>'website',
            case when v_col = 'ig' then v_reg->>'handle' end, case when v_col = 'fb' then v_reg->>'handle' end,
            case when v_col = 'tiktok' then v_reg->>'handle' end, case when v_col = 'xhs' then v_reg->>'handle' end)
    returning * into v_c;
    -- A new lead's Billing takes the registration typed, unless some
    -- entity already holds the number (then held for Use details below).
    if not v_hold then
      update public.clients x set legal_name = v_reg->>'legal', company_no = v_reg->>'brn' where x.id = v_c.id;
    end if;
    -- The number typed is the contact's phone, and its WhatsApp as the
    -- console stores one with no username (`waStore`): the number itself.
    insert into public.client_contacts (client_id, salutation, name, email, phone, whatsapp, lang, is_primary)
    values (v_c.id, v_sal, v_name, v_email, '+' || v_wa, '+' || v_wa, v_lang, true);
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.added', v_c.name, 'Website · ' || coalesce(v_sal || ' ', '') || v_name);
    v_new := true;
  end if;

  v_r := public.quotation_make(v_c.id, v_sel, v_idem, 'website', null,
    jsonb_strip_nulls(jsonb_build_object('salutation', v_sal, 'name', v_name, 'email', v_email,
      'whatsapp', '+' || v_wa, 'lang', v_lang, 'brand', v_brand) || v_reg ||
      jsonb_strip_nulls(jsonb_build_object('comments', v_cm))));
  if v_r ? 'error' then
    if v_new then raise exception using message = 'quote:' || (v_r->>'error'); end if;
    return v_r;
  end if;
  select * into v_q from public.quotations where id = (v_r->>'id')::uuid;
  -- The version checked is the version priced: a card published between
  -- the two undoes the whole request.
  if v_q.version is distinct from v_chk->>'version' then raise exception using message = 'quote:changed'; end if;
  -- A lead asking again says when it plans to start now, once its
  -- quotation is made (a refused one changes nothing). A client already
  -- served keeps its record as the team keeps it.
  if not v_new and not v_known and v_start is not null and v_c.commence is distinct from v_start then
    update public.clients set commence = v_start where id = v_c.id;
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.edited', v_c.name, 'Planned commencement: ' ||
      coalesce(public.quote_commence_word(v_c.commence), 'not set') || ' → ' || public.quote_commence_word(v_start));
  end if;
  -- The price waits for the team (the user, 2026-10-29: "the price
  -- shouldnt send out straight"): the quotation is owed a reply by working
  -- days, the team is told to review it, and the prospect is sent nothing
  -- until a colleague sends it (`quotation_send`).
  update public.quotations set reply_due = public.quote_reply_by(now()), commence_on = v_on, match = v_match where id = v_q.id
   returning * into v_q;
  if v_hold then perform public.quote_reg_hold(v_c.id, v_q.id, v_reg); end if;
  if v_known then
    -- A client already served: its person in charge is told, else the
    -- managers who hold leads at Full Access (as `quote_proceed_remind`).
    select m.id into v_pic from public.team_members m
     where m.id = v_c.owner_id and m.active and not coalesce(m.system, false) and m.removed_at is null;
    insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
    select m.id, 'quote.website', 'Quotation to review · ' || v_c.name,
    v_q.ref || ' · ' || coalesce('RM ' ||
      to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
      || coalesce(' · Preferred start date ' || public.register_day(v_on),
                  ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
      || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
      || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
      || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
      lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
           v_c.id, 'quote.website:' || v_q.id || ':' || m.id
      from public.team_members m
     where m.active and not coalesce(m.system, false)
       and (m.id = v_pic
            or (v_pic is null and (m.is_admin or m.role = 'admin'
                or public.level_rank(coalesce(m.access ->> 'clients.leads', m.access ->> 'clients')) >= 3)))
    on conflict (dedupe_key) do nothing;
  else
    perform public.quote_tell(v_c.id, 'quote.website', 'Quotation to review · ' || v_c.name,
      v_q.ref || ' · ' || coalesce('RM ' ||
        to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
        || coalesce(' · Preferred start date ' || public.register_day(v_on),
                    ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
        || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
        || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
        || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
        lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
      v_q.id::text);
  end if;
  return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key);
exception when raise_exception then
  if sqlerrm = 'quote:changed' then
    return jsonb_build_object('error', 'changed', 'changes', jsonb_build_array(jsonb_build_object('kind', 'version')));
  end if;
  if sqlerrm like 'quote:%' then return jsonb_build_object('error', substr(sqlerrm, 7)); end if;
  raise;
end $$;

-- END OF TONE SWEEP 10 -------------------------------------------------------

select public.functions_tidy();
