-- ===========================================================================
-- VOICE SCREENING, ONE CARD (2026-12-06)
-- ===========================================================================
-- WHY: Settings' Settings train (QR, 2026-12-06, item 12) gathers voice
-- screening into one card, its minutes shown against the plan's limit.
-- WHAT IT CHANGES
--   * `voice_usage()` also answers `plan_min`, the plan's voice screening
--     minutes a month (`plan_limits`, null for no limit), so the card shows
--     it as the ceiling to whoever reads the minutes, not the System account
--     alone. Shown, never enforced (as every plan limit today).
-- ORDER: pages first or this file first: an old page ignores `plan_min`,
-- and the new page reads no ceiling while it is absent. Safe to run twice.
-- ROLLBACK: run `voice_usage` from 2026-11-29-voice-due-and-written-limit.sql.
-- ===========================================================================

create or replace function public.voice_usage()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_month date := date_trunc('month', now() at time zone public.agency_tz())::date;
begin
  if not (public.ops_granted('team.settings', 'work') or public.ops_granted('team.hiring', 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'month', v_month,
    'used_s', coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'reserved_s', public.voice_month_seconds() - coalesce((select sum(v.seconds) from public.voice_calls v where v.month = v_month), 0),
    'calls', (select count(*) from public.voice_calls v where v.month = v_month),
    'cap_min', public.voice_setting('voice_month_minutes', 70),
    'wait_min', public.voice_setting('voice_wait_minutes', 30),
    'keep_months', public.voice_setting('voice_keep_months', 6),
    'written_min', public.voice_setting('voice_written_minutes', 18),
    'on', public.voice_setting('voice_on', 1) = 1,
    'agent', (select a.agent_id from public.voice_agents a where a.active),
    'plan_min', (select l.value from public.plan_limits l where l.key = 'voice_minutes_month'));
end $$;
revoke all on function public.voice_usage() from public, anon;
grant execute on function public.voice_usage() to authenticated;
