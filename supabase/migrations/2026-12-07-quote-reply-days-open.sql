-- ===========================================================================
-- QUOTE REPLY DAYS OPEN (2026-12-07)
-- ===========================================================================
-- WHY: QR's sweep, Saved settings = every display (6 Dec 2026), A2: /quote/
-- told a prospect who had signed "within two working days" while Settings
-- held Contact within as 5. The page now fills the figure from the setting
-- on the day the quotation was signed, so a signed-out caller must read it.
-- LAYERS (DESIGN.md §7): a business figure (app_settings, layer 2's store),
-- read by a client page (layer 5).
-- WHAT IT CHANGES
--   * `app_settings_read`: a caller the team does not hold is also answered
--     `quote_reply_days` (a figure the page prints; nothing personal).
-- ORDER: this file before the pages deploy, or after: until it runs, /quote/
--   reads the default list's figure (2), as it printed before.
-- SAFE TO RUN TWICE: create or replace.
-- ROLLBACK: restate `app_settings_read` as it stood before this file,
--   without 'quote_reply_days'; /quote/ then prints the default (2) again.
-- ===========================================================================

create or replace function public.app_settings_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_team boolean := public.is_team();
begin
  return jsonb_build_object(
    'today', (now() at time zone public.agency_tz())::date,
    'admin', v_team and public.allowed('admin'),
    'settings', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'from', s.from_date, 'value', s.value,
                   'by', case when v_team then (select t.name from public.team_members t where t.id = s.set_by) end,
                   'at', case when v_team then s.set_at end)
                 order by s.key, s.from_date) from public.app_settings s
                where v_team or s.key in ('sst_pct', 'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'fx_sgd', 'ad_prepay_pct', 'ad_credit_fee_pct', 'quote_reply_days')),
                '[]'::jsonb));
end $$;
grant execute on function public.app_settings_read() to anon, authenticated;

select public.functions_tidy();
