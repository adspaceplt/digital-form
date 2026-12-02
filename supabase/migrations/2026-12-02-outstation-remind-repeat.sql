-- ===========================================================================
-- OPEN TRIP REMINDED UNTIL CHECK-OUT (2026-12-02)
-- ===========================================================================
-- WHY (the user, 2 Dec, "Go"): a trip left open was reminded once, three
-- hours after its last activity, and never again; a driver who missed that
-- one push carried an open trip to the midnight close.
--
-- WHAT IT CHANGES
--   * `outstation_remind()`: the push to the trip's driver (never a
--     companion) is sent again every `outstation_remind_hours` while the trip
--     stays open, counted from the later of its last activity (the last
--     stop's check-in or last photo) and its last reminder (`reminded_at`),
--     so new activity restarts the clock and one window never holds two. It
--     ends with the trip: a check-out or the midnight close.
--   * `outstation_remind_hours`: its default is 2 (the function's fallback);
--     the live figure moves from 3 to 2 from today, as Settings would file it
--     (`app_settings` from today, `team.changed` under Settings), only where
--     it still reads 3 and nothing was set since; an admin still changes it.
--
-- ORDER: this file alone; no page or function waits on it. Before it, one
-- reminder a trip; after it, one every two hours.
--
-- ROLLBACK: OUTSTATION CHECK-OUT AT THE OFFICE's `outstation_remind()` as
-- AGENCY VALUES ON THE SERVER left it (one reminder, `reminded_at is null`);
-- Settings › Outstation back to 3 hours from the day it is run.
-- ===========================================================================

-- OPEN TRIP REMINDED UNTIL CHECK-OUT ------------------------------------------

create or replace function public.outstation_remind()
returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
  v_hours numeric := coalesce(public.app_setting('outstation_remind_hours', (now() at time zone public.agency_tz())::date), 2);
begin
  for r in
    select t.id, t.ref, t.driver_id, t.reminded_at,
           (select public.outstation_last_activity(s.id) from public.outstation_stops s where s.trip_id = t.id order by s.seq desc limit 1) as last_at
      from public.outstation_trips t
     where t.state = 'open'
     for update of t skip locked
  loop
    continue when r.last_at is null
      or greatest(r.last_at, coalesce(r.reminded_at, r.last_at)) + make_interval(mins => round(v_hours * 60)::int) > now();
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.driver_id, 'outstation', 'Your trip is still open. Check out?', coalesce(r.ref, 'Outstation trip'),
            'https://' || public.agency('portal_domain') || '/admin/?s=work&view=outstation',
            'outstation.open.' || r.id::text || case when r.reminded_at is null then '' else '.' || floor(extract(epoch from now()) / 60)::bigint::text end)
    on conflict (dedupe_key) do nothing;
    update public.outstation_trips set reminded_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.outstation_remind() from public, anon, authenticated;

do $$
declare v_today date := (now() at time zone public.agency_tz())::date;
begin
  if public.app_setting('outstation_remind_hours', v_today) = 3
     and not exists (select 1 from public.app_settings s where s.key = 'outstation_remind_hours' and s.from_date >= date '2026-12-02') then
    insert into public.app_settings (key, from_date, value) values ('outstation_remind_hours', v_today, 2);
    insert into public.activity_log (actor, action, subject, detail)
    values ('admin', 'team.changed', 'Settings', 'Reminder for open trips: 3 hours → 2 hours · from ' || public.register_day(v_today));
  end if;
end $$;

-- END OF OPEN TRIP REMINDED UNTIL CHECK-OUT -----------------------------------

select public.functions_tidy();
