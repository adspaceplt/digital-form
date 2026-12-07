-- ===========================================================================
-- REMINDERS IN WORKING HOURS (2026-12-07)
-- ===========================================================================
-- WHY: QR's sweep, Saved settings = every display (6 Dec 2026), A12, QR's
-- choice (a): the Health, Asset, Outstation and Overseas access reminders
-- keep to the team's working days and hours (Settings, Working hours), as
-- the task reminders do since release 2; they ran on weekends, at night or
-- at fixed UTC hours.
-- LAYERS (DESIGN.md §7): business figures (app_settings `work_start`,
-- `work_end`), read by the database's scheduled jobs.
-- WHAT IT CHANGES
--   * `in_work_hours(p_at)`: a new helper (no page calls it): the moment is
--     on a working day (`is_working_day`: weekdays, no public holiday) and
--     within `work_start` to `work_end` on that day, in the agency's zone.
--   * The jobs `health-daily`, `asset-due`, `outstation-reminder`,
--     `outstation-remind` and `abroad-remind` run their function only while
--     `in_work_hours()`; health-daily and asset-due run every hour (each
--     function's notices are deduped by key, so a day's notice is sent
--     once), the others every 15 minutes at every hour. The functions are
--     unchanged: what was due outside the hours is sent at the next
--     working hour.
-- ORDER: this file alone; no page reads it.
-- SAFE TO RUN TWICE: create or replace; each job unscheduled by name first.
-- ROLLBACK: drop function public.in_work_hours(timestamptz) after
--   rescheduling the jobs as they stood: health-daily '10 0 * * *',
--   asset-due '7 1 * * *', outstation-reminder and outstation-remind
--   '*/15 * * * *', abroad-remind '*/15 0-14 * * *', each its plain
--   `select public.<function>()`.
-- ===========================================================================

create or replace function public.in_work_hours(p_at timestamptz default null)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_working_day((coalesce(p_at, now()) at time zone public.agency_tz())::date)
     and (extract(hour from coalesce(p_at, now()) at time zone public.agency_tz()) * 60
          + extract(minute from coalesce(p_at, now()) at time zone public.agency_tz()))
         between (s.v_from / 100) * 60 + s.v_from % 100 and (s.v_to / 100) * 60 + s.v_to % 100 - 1
    from (select coalesce(public.app_setting('work_start', (coalesce(p_at, now()) at time zone public.agency_tz())::date), 1000)::integer as v_from,
                 coalesce(public.app_setting('work_end', (coalesce(p_at, now()) at time zone public.agency_tz())::date), 1900)::integer as v_to) s;
$$;
revoke all on function public.in_work_hours(timestamptz) from public, anon, authenticated;

/* The five reminders' jobs ask the hours; the functions are unchanged. */
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: the reminders keep their schedules until it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'health-daily';
  perform cron.schedule('health-daily', '10 * * * *', 'select public.health_daily() where public.in_work_hours()');
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'asset-due';
  perform cron.schedule('asset-due', '7 * * * *', 'select public.asset_due_run() where public.in_work_hours()');
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'outstation-reminder';
  perform cron.schedule('outstation-reminder', '*/15 * * * *', 'select public.ops_outstation_remind() where public.in_work_hours()');
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'outstation-remind';
  perform cron.schedule('outstation-remind', '*/15 * * * *', 'select public.outstation_remind() where public.in_work_hours()');
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'abroad-remind';
  perform cron.schedule('abroad-remind', '*/15 * * * *', 'select public.abroad_remind() where public.in_work_hours()');
end $$;

select public.functions_tidy();
