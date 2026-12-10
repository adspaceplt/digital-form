-- ===========================================================================
-- OLD EMAIL TEMPLATE TABLES DROPPED (audit 2, release 13.11; QR, 2026-12-10)
-- ===========================================================================
-- WHY: release 13 moved every email's words into `templates` (13.1 to
-- 13.10); QR approved the old tables dropped last, once nothing reads them.
--
-- WHAT: ten tables go: supplier_email_templates, invoice_email_template,
-- invoice_send_template, client_email_templates, code_email_template,
-- feedback_email_templates, quote_email_templates, pos_email_templates,
-- docsign_email_templates, team_email_templates. No function, view or foreign
-- key names any of them (checked live after 13.10); their `agency_fields`
-- triggers go with them (`agency_wording_fields` stays, used by others).
-- Kept: creator_email_templates and hiring_email_templates (their switches,
-- r16) and email_templates (the free-form store).
--
-- ORDER: alone, after 13.10 is applied; no page change. An old open tab
-- meets nothing (no page reads them). Safe to run twice.
--
-- BEFORE APPLYING: each table's rows are kept by the coordinator, e.g.
--   select coalesce(json_agg(t), '[]') from public.pos_email_templates t;
--
-- SCHEMA: schema.sql no longer creates, seeds or updates the ten tables;
--   each copy into `templates` (13.1 to 13.10, and the client family's) is
--   now a seed of the same version 1 words, so a new company's database gets
--   every email's words without them.
--
-- ROLLBACK: recreate each table from its create block in schema.sql as it
--   stood at 5810a80 (git show 5810a80:supabase/schema.sql), then insert the
--   rows kept above; re-run that file's AGENCY WORDING loop (`do $aw$`) to
--   restore the triggers. Nothing reads the tables, so nothing else changes.
-- ===========================================================================

-- OLD EMAIL TEMPLATE TABLES DROPPED ------------------------------------------

drop table if exists public.supplier_email_templates;
drop table if exists public.invoice_email_template;
drop table if exists public.invoice_send_template;
drop table if exists public.client_email_templates;
drop table if exists public.code_email_template;
drop table if exists public.feedback_email_templates;
drop table if exists public.quote_email_templates;
drop table if exists public.pos_email_templates;
drop table if exists public.docsign_email_templates;
drop table if exists public.team_email_templates;

-- END OF OLD EMAIL TEMPLATE TABLES DROPPED -----------------------------------

select public.functions_tidy();
