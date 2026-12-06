-- ===========================================================================
-- HEALTH REMINDER BEFORE A PERIOD ENDS (2026-12-07)
-- ===========================================================================
-- WHY: QR's sweep, Saved settings = every display (6 Dec 2026), E2, QR's
-- choice (b): Performance settings' `remind_before_days` was saved and read
-- by nobody since the half-month health reminder left `my_hr_remind`
-- (HEALTH CHECK-INS BY WORKLOAD, 2026-11-22). It is read again: a colleague
-- whose check-in is still due is reminded that many days before the
-- check-in's period (the week or the month, `health_period`) ends, the days
-- held to the period's own length, as the half month's were.
-- LAYERS (DESIGN.md §7): business figures (`perf_settings`
-- `remind_before_days`), read by the morning job `my-hr-reminders`.
-- WHAT IT CHANGES
--   * `my_hr_remind`: the self-rating reminder as before; beside it the
--     health check-in's last reminder, on a working day's run only while the
--     colleague agreed and the period's check-in is still due, never on the
--     day `health_daily` reminds for the same period (its
--     `health_remind_days` after the period opens). One notice a
--     colleague a day, as before. System accounts are left out.
-- ORDER: this file alone; no page reads it.
-- SAFE TO RUN TWICE: create or replace.
-- ROLLBACK: run `my_hr_remind` as RECOGNITION (2026-11-22-recognition.sql)
--   states it.
-- ===========================================================================

create or replace function public.my_hr_remind(p_today date default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today    date := coalesce(p_today, public.health_today());
  v_before   integer := coalesce(public.perf_setting('remind_before_days', coalesce(p_today, public.health_today())), 3)::integer;
  v_again    integer := coalesce(public.perf_setting('remind_again_days', coalesce(p_today, public.health_today())), 3)::integer;
  v_month    date := date_trunc('month', coalesce(p_today, public.health_today()))::date;
  v_hol      boolean := public.public_holiday_on(coalesce(p_today, public.health_today())) is not null;
  v_hdays    integer := coalesce(public.app_setting('health_remind_days', coalesce(p_today, public.health_today())), 2)::integer;
  v_last     date;
  v_after    boolean;
  v_p        jsonb;
  v_start    date;
  v_end      date;
  v_self     boolean;
  v_health   boolean;
  v_title    text;
  m          record;
  n          integer := 0;
begin
  v_last := (v_month - interval '1 month')::date;
  v_after := extract(day from v_today) = 1 or (v_again > 0 and extract(day from v_today) = 1 + v_again);
  if not v_after and v_before <= 0 then return 0; end if;
  for m in select t.id from public.team_members t
            where t.active and not coalesce(t.system, false) order by t.id loop
    v_self := false; v_health := false;
    if v_after and public.perf_reviewed(m.id) then
      v_self := public.perf_self_open(m.id, v_last) is null
                and not exists (select 1 from public.perf_self_ratings s
                                 where s.team_member_id = m.id and s.period = v_last);
    end if;
    /* The check-in's last reminder: the days before its period ends, never
       more than the period has, so a short period is reminded on its first
       day at the latest. */
    if v_before > 0 and not v_hol and public.health_agreed(m.id) then
      v_p := public.health_period(m.id, v_today);
      v_start := (v_p ->> 'start')::date;
      v_end := (v_p ->> 'end')::date;
      v_health := coalesce((v_p ->> 'due')::boolean, false)
                  and v_today = v_end - least(v_before, v_end - v_start)
                  and v_today <> v_start + v_hdays;
    end if;
    if not (v_self or v_health) then continue; end if;
    if v_self and v_health then
      v_title := 'Rate yourself for ' || public.perf_month_word(v_last) || ' and check in on your health by '
                 || public.register_day(v_end) || ' (' || trim(to_char(v_end, 'FMDay')) || ').';
    elsif v_self then
      v_title := 'Rate yourself for ' || public.perf_month_word(v_last) || '.';
    else
      v_title := 'Check in on your health by ' || public.register_day(v_end) || ' (' || trim(to_char(v_end, 'FMDay')) || ').';
    end if;
    insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
    values (m.id, null, case when v_self then 'perf.remind' else 'health.remind' end,
            v_title, null, 'myhr.remind.' || m.id || '.' || v_today)
    on conflict (dedupe_key) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.my_hr_remind(date) from public, anon, authenticated;

select public.functions_tidy();
