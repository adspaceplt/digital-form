-- ===========================================================================
-- SCHEDULED JOBS AT THE AGENCY'S HOUR (2026-12-07)
-- ===========================================================================
-- WHY: QR's settings release 4, B3 (Saved settings = every display): the
-- daily and monthly jobs ran at fixed UTC hours chosen for Malaysia's clock
-- (16:30 UTC for 00:30), so an agency in another zone, or a zone changed
-- in Settings › Agency › Country, ran them at the wrong local hour.
-- LAYERS (DESIGN.md §7): agency (the profile's `time_zone`, read through
-- `agency_tz()`), read by the database's scheduled jobs.
-- WHAT IT CHANGES
--   * `agency_hour_is(p_hour, p_day)`: a new helper (no page calls it):
--     the agency's clock now reads that hour (and, given, that day of the
--     month).
--   * Seventeen jobs run every hour at their minute and act only at their
--     local hour, the same hour as before in Malaysia's clock:
--     bukku-read-nightly 00:30, clients-stage-ahead 00:01,
--     ops-repeats-daily 00:10, outstation-close 00:00, privacy-retention
--     02:45, s3-sweep-daily 03:17, jobs-prune 03:40, mail-retention 03:45
--     on the 2nd, outstation-prune 03:47, hiring-retention 03:50,
--     session-idle 03:52, jobs-watch 08:20, personnel-probation 08:25,
--     hiring-decide-remind 08:30, voice-remind 08:37, my-hr-reminders
--     09:05, usage-watch 09:13. The functions are unchanged.
-- ORDER: this file alone; no page reads it.
-- SAFE TO RUN TWICE: create or replace; each job unscheduled by name first.
-- ROLLBACK: reschedule each job as it stood, its plain command at its UTC
--   time (bukku-read-nightly '30 16 * * *', clients-stage-ahead
--   '1 16 * * *', ops-repeats-daily '10 16 * * *', outstation-close
--   '0 16 * * *', privacy-retention '45 18 * * *', s3-sweep-daily
--   '17 19 * * *', jobs-prune '40 19 * * *', mail-retention '45 19 1 * *',
--   outstation-prune '47 19 * * *', hiring-retention '50 19 * * *',
--   session-idle '52 19 * * *', jobs-watch '20 0 * * *',
--   personnel-probation '25 0 * * *', hiring-decide-remind '30 0 * * *',
--   voice-remind '37 0 * * *', my-hr-reminders '5 1 * * *', usage-watch
--   '13 1 * * *'), then drop function public.agency_hour_is(integer, integer).
-- ===========================================================================

create or replace function public.agency_hour_is(p_hour integer, p_day integer default null)
returns boolean
language sql stable security definer set search_path = public as $$
  select extract(hour from now() at time zone public.agency_tz()) = p_hour
     and (p_day is null or extract(day from now() at time zone public.agency_tz()) = p_day);
$$;
revoke all on function public.agency_hour_is(integer, integer) from public, anon, authenticated;

/* Each job hourly at its minute, acting at its local hour. */
do $$
declare
  r record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: the jobs keep their schedules until it is.';
    return;
  end if;
  for r in select * from (values
    ('bukku-read-nightly',   '30 * * * *', 'select public.bukku_nightly_kick() where public.agency_hour_is(0)'),
    ('clients-stage-ahead',  '1 * * * *',  'select public.clients_stage_due() where public.agency_hour_is(0)'),
    ('ops-repeats-daily',    '10 * * * *', 'select public.ops_recurring_daily() where public.agency_hour_is(0)'),
    ('outstation-close',     '0 * * * *',  'select public.outstation_close_open() where public.agency_hour_is(0)'),
    ('privacy-retention',    '45 * * * *', 'select public.privacy_retention() where public.agency_hour_is(2)'),
    ('jobs-prune',           '40 * * * *', 'select public.jobs_prune() where public.agency_hour_is(3)'),
    ('mail-retention',       '45 * * * *', 'select public.mail_retention() where public.agency_hour_is(3, 2)'),
    ('outstation-prune',     '47 * * * *', 'select public.outstation_prune() where public.agency_hour_is(3)'),
    ('hiring-retention',     '50 * * * *', 'select public.hiring_retention() where public.agency_hour_is(3)'),
    ('session-idle',         '52 * * * *', 'select public.team_sessions_idle_end() where public.agency_hour_is(3)'),
    ('jobs-watch',           '20 * * * *', 'select public.jobs_watch() where public.agency_hour_is(8)'),
    ('personnel-probation',  '25 * * * *', 'select public.personnel_probation_due() where public.agency_hour_is(8)'),
    ('hiring-decide-remind', '30 * * * *', 'select public.hiring_decide_remind() where public.agency_hour_is(8)'),
    ('voice-remind',         '37 * * * *', 'select public.voice_remind_due() where public.agency_hour_is(8)'),
    ('my-hr-reminders',      '5 * * * *',  'select public.my_hr_remind() where public.agency_hour_is(9)'),
    ('usage-watch',          '13 * * * *', 'select public.usage_watch() where public.agency_hour_is(9)')
  ) as t(name, sched, cmd) loop
    /* A job not scheduled on this install stays unscheduled. */
    if exists (select 1 from cron.job j where j.jobname = r.name) then
      perform cron.unschedule(j.jobid) from cron.job j where j.jobname = r.name;
      perform cron.schedule(r.name, r.sched, r.cmd);
    end if;
  end loop;
  if exists (select 1 from cron.job j where j.jobname = 's3-sweep-daily') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 's3-sweep-daily';
    perform cron.schedule('s3-sweep-daily', '17 * * * *', $cmd$
    select net.http_post(
      url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
                 || '/functions/v1/s3-sweep',
      headers := jsonb_build_object(
                   'Content-Type', 'application/json',
                   'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                                  where name = 's3_sweep_token')),
      body    := '{}'::jsonb,
      timeout_milliseconds := 60000)
    where public.agency_hour_is(3);
  $cmd$);
  end if;
end $$;

select public.functions_tidy();
