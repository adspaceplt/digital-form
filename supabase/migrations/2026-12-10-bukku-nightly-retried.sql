-- BUKKU NIGHTLY RETRIED — a night not read whole is tried again each hour to 06:30 (2026-12-10)
--
-- WHY (QR, 10 Dec: "You should have a fallback."): `bukku-read-nightly`
-- runs every hour at :30 and acts only at the agency's hour 0, so a night
-- that failed, or that Bukku cut short with 429 (partly read, #1878), waited
-- a whole day for the next.
-- LAYERS (DESIGN.md §7): business chain (the Bukku read's schedule), read by
-- the admins' morning check; no page reads it.
-- WHAT IT CHANGES
--   * `job_beats.partly`: a run that ended before reading everything,
--     though nothing failed; written by `job_beat`'s new `p_partly`
--     (default false: every other caller, and `bukku-sync` before its
--     deploy, unchanged). `job_beat(text, boolean, text)` is dropped first:
--     PostgREST cannot choose between overloads.
--   * `bukku_nightly_due(p_last, p_now)`: the agency's clock reads an hour
--     from 0 to `p_last`, and no beat since its midnight is complete (ok and
--     not partly). The job's command passes 6: the read at 00:30, then at
--     01:30 to 06:30 only while tonight's beat is missing, failed or partly
--     read. Once a run completes, the next hour does nothing. One job, one
--     run an hour.
--   * `jobs_watch`: reads tonight's beat alone (since the agency's
--     midnight, never 26 hours, which reached yesterday's 06:30 try), and
--     names a night still partly read after its last try.
-- ORDER: this file, then `bukku-sync` (which sends `p_partly`). An old
--   `bukku-sync` meanwhile writes partly as false: a partly-read night is
--   not tried again until it deploys, as today. `bukku-sync` deployed
--   before this file would be refused its beat (no `p_partly`): the night
--   reads as not run and is tried again, and the morning check says so.
-- SAFE TO RUN TWICE: add column if not exists; drop if exists; create or
--   replace; the job unscheduled by name first.
-- ROLLBACK: deploy the earlier `bukku-sync` (b360aab); then
--   select cron.unschedule('bukku-read-nightly');
--   select cron.schedule('bukku-read-nightly', '30 * * * *',
--     'select public.bukku_nightly_kick() where public.agency_hour_is(0)');
--   restore jobs_watch from supabase/schema.sql at b360aab;
--   drop function if exists public.bukku_nightly_due(integer, timestamptz);
--   drop function if exists public.job_beat(text, boolean, text, boolean);
--   restore job_beat(text, boolean, text) from schema.sql at b360aab;
--   alter table public.job_beats drop column if exists partly;

alter table public.job_beats add column if not exists partly boolean not null default false;

drop function if exists public.job_beat(text, boolean, text);
create or replace function public.job_beat(p_job text, p_ok boolean, p_detail text, p_partly boolean default false)
returns void
language sql volatile security definer set search_path = public as $$
  insert into public.job_beats (job, ran_at, ok, detail, partly)
  values (left(p_job, 60), now(), coalesce(p_ok, false), left(nullif(p_detail, ''), 300), coalesce(p_partly, false))
  on conflict (job) do update set ran_at = excluded.ran_at, ok = excluded.ok, detail = excluded.detail, partly = excluded.partly;
$$;
revoke all on function public.job_beat(text, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.job_beat(text, boolean, text, boolean) to service_role;

/* The nightly Bukku read is due: at the agency's hour 0, and each hour after
   it to p_last while tonight's beat is not complete. */
create or replace function public.bukku_nightly_due(p_last integer, p_now timestamptz default now())
returns boolean
language sql stable security definer set search_path = public as $$
  select extract(hour from p_now at time zone public.agency_tz()) between 0 and p_last
     and not exists (select 1 from public.job_beats b
                      where b.job = 'bukku-nightly' and b.ok and not b.partly
                        and b.ran_at >= date_trunc('day', p_now at time zone public.agency_tz()) at time zone public.agency_tz());
$$;
revoke all on function public.bukku_nightly_due(integer, timestamptz) from public, anon, authenticated;

create or replace function public.jobs_watch(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_jobs jsonb := '[]'::jsonb;
  v_runs integer := 0;
  v_self integer := 0;
  v_sweeps integer := 0;
  v_quiet boolean := false;
  v_words text;
  v_day text := to_char(p_now at time zone public.agency_tz(), 'YYYY-MM-DD');
  v_told integer := 0;
  v_rules integer := 0;
  v_wa integer := 0;
  v_agent integer := 0;
  v_mail integer := 0;
  v_hire integer := 0;
  v_qlate integer := 0;
  v_qfail integer := 0;
  v_kick text;
  v_bukku text;
  v_names text;
  v_task uuid;
  v_since timestamptz := p_now - interval '24 hours';
  v_last timestamptz;
  v_night timestamptz := date_trunc('day', p_now at time zone public.agency_tz()) at time zone public.agency_tz();
begin
  if to_regclass('cron.job_run_details') is not null then
    /* Back to this check's own last successful run, so a morning whose
       check failed is reported by the next: at least 24 hours, at most
       seven days. */
    select max(d.start_time) into v_last
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
     where j.jobname = 'jobs-watch' and d.status = 'succeeded' and d.start_time < p_now - interval '1 minute';
    v_since := greatest(p_now - interval '7 days', least(p_now - interval '24 hours', coalesce(v_last, p_now - interval '24 hours')));
    select coalesce(jsonb_agg(jsonb_build_object('job', x.name, 'failed', x.n) order by x.n desc, x.name), '[]'::jsonb),
           coalesce(sum(x.n), 0)::int
      into v_jobs, v_runs
      from (select coalesce(j.jobname, 'job ' || d.jobid) as name, count(*)::int as n
              from cron.job_run_details d
              left join cron.job j on j.jobid = d.jobid
             where d.status = 'failed' and d.start_time >= v_since and d.start_time < p_now
             group by 1) x;
    select coalesce(sum((e ->> 'failed')::int), 0)::int into v_self
      from jsonb_array_elements(v_jobs) e where e ->> 'job' = 'jobs-watch';
    /* The S3 report's job posts to its edge function and succeeds either
       way: a report that never arrived is a failure too. */
    v_quiet := exists (select 1 from cron.job j where j.jobname = 's3-sweep-daily' and j.active)
           and not exists (select 1 from public.s3_sweeps s where s.ran_at >= p_now - interval '26 hours' and s.ran_at < p_now);
  end if;
  select count(*)::int into v_sweeps from public.s3_sweeps s
   where s.mode = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;
  /* The WhatsApp messages the portal sends by itself (a reminder, a
     booking): one Meta refused, or that could not be sent at all. An
     expired token fails every one, and nobody sees it otherwise. */
  select count(*)::int into v_wa
    from (select coalesce(o.failed_at, case when o.state = 'failed' then coalesce(o.sent_at, o.claimed_at, o.created_at) end) as at
            from public.wa_outbox o where o.created_by = 'system') w
   where w.at >= v_since and w.at < p_now;
  /* What colleagues scheduled through the Assistant that could not be done
     (each colleague is told of their own at the run). */
  select count(*)::int into v_agent from public.agent_schedules s
   where s.state = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;

  /* Each repeat rule that could not make its task, named: its client (else
     Internal), the rule or its task, and the task number. */
  select count(*)::int,
         string_agg(w.label, '; ' order by w.at) filter (where w.n <= 5),
         (array_agg(w.task order by w.at) filter (where w.task is not null))[1]
    into v_rules, v_names, v_task
    from (select coalesce(c.name, 'Internal') || ': ' || coalesce(nullif(btrim(x.name), ''), public.ops_title(t), 'Repeating task')
                 || coalesce(' (' || public.ops_serial(t.task_no) || ')', '') as label,
                 x.last_error_at as at, t.id as task,
                 row_number() over (order by x.last_error_at) as n
            from public.ops_recurring_rules x
            left join public.ops_tasks t on t.id = x.source_task_id
            left join public.clients c on c.id = coalesce(case when t.id is not null then case when t.scope = 'client' then t.client_id end
                                                              else x.client_id end, x.client_id)
           where x.active and x.last_error_at >= v_since and x.last_error_at < p_now) w;

  /* The creator emails the portal sends by itself that failed or were not
     confirmed, and the nightly Bukku read: its job only wakes an edge
     function and succeeds either way, so the run writes a beat when it ends
     (`job_beats`), and none in 26 hours, or one that failed, is told
     (audit 2026-11-15). */
  select count(*)::int into v_mail from public.creator_emails e
   where e.status in ('failed', 'unknown', 'bounced') and e.created_at >= v_since and e.created_at < p_now;
  -- And the candidate emails the portal sends by itself (RETENTION AND JOBS HELD).
  select (select count(*) from public.hiring_candidates c
           where c.outcome_mail in ('failed', 'unknown') and c.outcome_mail_at >= v_since and c.outcome_mail_at < p_now)
       + (select count(*) from public.hiring_docs d
           where d.expire_mail in ('failed', 'unknown') and d.expire_mail_at >= v_since and d.expire_mail_at < p_now)
    into v_hire;
  /* The emails colleagues sent through the queue (UNDO SEND): one still
     waiting a quarter of an hour past its time (the drain is not woken), one
     the drain closed Not sent or Not confirmed, and the wake itself refused. */
  select count(*)::int into v_qlate from public.mail_queue q
   where q.status = 'queued' and q.send_at < p_now - interval '15 minutes';
  select count(*)::int into v_qfail from public.mail_queue q
   where q.status in ('failed', 'unknown') and q.closed_at >= v_since and q.closed_at < p_now;
  select 'emails waiting to send could not be sent' into v_kick
    from public.job_beats b where b.job = 'mail-queue-kick' and not b.ok and b.ran_at >= v_since and b.ran_at < p_now;
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job j where j.jobname = 'bukku-read-nightly' and j.active) then
    /* Tonight's runs alone: the read is tried again each hour to the
       agency's 06:30 while it is not complete (BUKKU NIGHTLY RETRIED), so
       the beat this check reads at 08:20 is the night's last try. */
    select case when b.job is null or b.ran_at < v_night then 'the nightly read from Bukku did not run'
                when not b.ok then 'the nightly read from Bukku failed: ' || coalesce(b.detail, 'no reason given')
                when b.partly then 'the nightly read from Bukku did not finish, as Bukku limited the number of requests, and will continue tonight' end
      into v_bukku
      from (select 1) one left join public.job_beats b on b.job = 'bukku-nightly';
    end if;
  end if;
  if v_runs = 0 and v_sweeps = 0 and not v_quiet and v_rules = 0 and v_wa = 0 and v_agent = 0 and v_mail = 0 and v_hire = 0 and v_bukku is null
     and v_qlate = 0 and v_qfail = 0 and v_kick is null then
    return jsonb_build_object('failed', 0, 'told', 0);
  end if;
  v_words := concat_ws('; ',
    case when v_self > 0 then 'the morning check of scheduled jobs failed ' || v_self ||
                              case when v_self = 1 then ' time' else ' times' end end,
    nullif((select string_agg((e ->> 'job') || ' failed ' || (e ->> 'failed') ||
                              case when (e ->> 'failed')::int = 1 then ' time' else ' times' end, '; ')
              from jsonb_array_elements(v_jobs) e where e ->> 'job' <> 'jobs-watch'), ''),
    case when v_sweeps > 0 then 'the S3 report was filed as failed' end,
    case when v_quiet then 'the S3 report did not arrive' end,
    case when v_wa > 0 then v_wa || case when v_wa = 1 then ' automatic WhatsApp message' else ' automatic WhatsApp messages' end
                            || ' failed to send' end,
    v_bukku,
    v_kick,
    case when v_qlate > 0 then v_qlate || case when v_qlate = 1 then ' email is' else ' emails are' end
                               || ' more than 15 minutes late to send' end,
    case when v_qfail > 0 then v_qfail || case when v_qfail = 1 then ' email from a colleague was not sent or not confirmed'
                                              else ' emails from colleagues were not sent or not confirmed' end end,
    case when v_mail > 0 then v_mail || case when v_mail = 1 then ' creator email was not sent or not confirmed'
                                            else ' creator emails were not sent or not confirmed' end end,
    case when v_hire > 0 then v_hire || case when v_hire = 1 then ' candidate email was not sent or not confirmed'
                                            else ' candidate emails were not sent or not confirmed' end end,
    case when v_agent > 0 then v_agent || case when v_agent = 1 then ' scheduled Assistant action' else ' scheduled Assistant actions' end
                               || ' could not be done' end,
    case when v_rules > 0 then v_rules || case when v_rules = 1 then ' repeating task could' else ' repeating tasks could' end
                               || ' not be made: ' || v_names
                               || case when v_rules > 5 then ' and ' || (v_rules - 5) || ' more' else '' end end) || '.';
  insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
  select t.id, v_task, 'jobs.failed',
         case when v_since < p_now - interval '25 hours' then 'Scheduled jobs failed since the last check'
              else 'Scheduled jobs failed in the last 24 hours' end,
         v_words, 'jobs.failed.' || v_day || '.' || t.id
    from public.team_members t
   where t.active
     and (t.is_admin
          or (not exists (select 1 from public.team_members o where o.active and o.is_admin)
              and public.level_rank(t.access ->> 'team') >= 3))
  on conflict (dedupe_key) do nothing;
  get diagnostics v_told = row_count;
  return jsonb_build_object('failed', v_runs + v_sweeps + case when v_quiet then 1 else 0 end + v_rules + v_wa + v_agent + v_mail + v_hire
      + case when v_bukku is null then 0 else 1 end + v_qlate + v_qfail + case when v_kick is null then 0 else 1 end,
    'queued_late', v_qlate, 'queue_failed', v_qfail, 'queue_kick', v_kick, 'whatsapp', v_wa, 'creator_mail', v_mail, 'candidate_mail', v_hire, 'bukku', v_bukku,
    'assistant', v_agent, 'jobs', v_jobs, 'self', v_self, 'since', v_since, 'sweeps', v_sweeps, 'sweep_missing', v_quiet,
    'repeats', v_rules, 'told', v_told);
end $$;
revoke all on function public.jobs_watch(timestamptz) from public, anon, authenticated;

/* The same hourly job, due at 00:30 and again to 06:30 while not complete. */
do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not enabled: bukku-read-nightly keeps its schedule until it is.';
    return;
  end if;
  if exists (select 1 from cron.job j where j.jobname = 'bukku-read-nightly') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'bukku-read-nightly';
    perform cron.schedule('bukku-read-nightly', '30 * * * *',
      'select public.bukku_nightly_kick() where public.bukku_nightly_due(6)');
  end if;
end $$;

-- END OF BUKKU NIGHTLY RETRIED ------------------------------------------------
select public.functions_tidy();
