-- ONE REPORT NAME (2026-12-09): an Accounts Report is stored under its one
-- name, Social Media Accounts Report
--
-- WHY (audit 1, release 8, approved by QR 2026-12-08): one report stood
-- under three names. `sm_reports.title` defaulted to `Social Media Report`,
-- the first kind's name before the builder took a second kind (2026-09-25),
-- and every page turned that stored default into Social Media Accounts
-- Report on its own (`ADspaceSmReport.titleOf`). Live on 2026-12-09: all 11
-- Accounts Reports held the old default; no title was typed by the team.
--
-- WHAT:
--   * `sm_reports.title` defaults to `Social Media Accounts Report`.
--   * A social report holding the old default takes the one name. The
--     report's guard is held off for this one statement, so a report's last
--     change (`updated_at`) and its status stay as they were; a published
--     version's PDF stays as it went out.
--
-- ORDER: the pages first (their name comes from `ADspaceWords.reportKind`
-- and they read any title as stored), then this file. An open tab served
-- before keeps turning the old default into the one name, so either order
-- reads the same.
--
-- ROLLBACK:
--   alter table public.sm_reports alter column title set default 'Social Media Report';
--   (the titles stay: they are the name every page already showed)
-- Safe to run twice.

alter table public.sm_reports alter column title set default 'Social Media Accounts Report';

alter table public.sm_reports disable trigger sm_reports_guard;
update public.sm_reports set title = 'Social Media Accounts Report'
 where kind = 'social' and title = 'Social Media Report';
alter table public.sm_reports enable trigger sm_reports_guard;

-- END OF ONE REPORT NAME

select public.functions_tidy();
