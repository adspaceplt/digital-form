-- SECURITY LOWS F, CLOSE (2026-12-10): the authenticated forms of the
-- service-role saves closed
--
-- WHY: once brand-analysis, analytics-read, bukku-sync and wa-send call
-- the service-role forms (2026-12-10-security-lows-f.sql), the AI saves, a
-- quotation's invoice and a WhatsApp send are filed by their edge function
-- alone.
--
-- ORDER: after 2026-12-10-security-lows-f.sql and the four edge functions'
-- deploys. An old function still calling a closed form is refused, so this
-- runs only once each function's live source is read back. Safe to run twice.
--
-- ROLLBACK:
--   grant execute on function public.brand_analysis_save(uuid, jsonb, jsonb, jsonb, boolean, text) to authenticated;
--   grant execute on function public.analytics_read_save(uuid, text, jsonb, jsonb, text) to authenticated;
--   then the four dropped forms from supabase/schema.sql as it stood before this release.

-- SECURITY LOWS F, CLOSE ----------------------------------------------------

revoke all on function public.brand_analysis_save(uuid, jsonb, jsonb, jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.analytics_read_save(uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
drop function if exists public.quotation_invoice_link(uuid, integer, text, bigint, text, numeric);
drop function if exists public.quotation_invoice_done(uuid, integer, text, bigint, text, numeric);
drop function if exists public.wa_send_begin(text, uuid, text, uuid, text, text, text, jsonb, boolean);
drop function if exists public.wa_send_done(uuid, boolean, text, text);

-- END OF SECURITY LOWS F, CLOSE ---------------------------------------------
select public.functions_tidy();
