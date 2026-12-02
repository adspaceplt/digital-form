-- ===========================================================================
-- XMAS2026 TEARDOWN (held: not applied until the party's data is exported
-- and the thank-you notes are sent; xmas26/TEARDOWN.md, step 3)
-- ===========================================================================
-- WHY: the Christmas board is used for one evening and removed whole (the
-- user, 2026-12-01). This file takes away everything 2026-12-01-xmas2026.sql
-- made: the schema `xmas2026` (its tables, functions and the bucket's
-- policies through them), the buckets `xmas2026` and `xmas2026-music` and
-- the beat's pg_cron job
-- `xmas2026-beat` (round 3).
--
-- BEFORE IT: Remove event data on /xmas26/host/ (an admin), which
-- deletes every file through the Storage API; this file then removes any
-- file row left and the bucket itself.
-- KEPT: the Email log's rows of kind `xmas_thanks` (public.system_emails,
-- no address) and `mail_log`'s reading of them, as Messages' history.
-- AFTER IT: remove `xmas2026` from the API's exposed schemas (Settings,
-- API, or the Management API's postgrest config) and delete the edge
-- function `xmas2026`.
-- ROLLBACK: run 2026-12-01-xmas2026.sql again (an empty board).
-- Safe to run twice.
-- ===========================================================================

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists xmas2026_phone_add on storage.objects';
    execute 'drop policy if exists xmas2026_team_read on storage.objects';
    execute 'drop policy if exists xmas2026_team_remove on storage.objects';
    execute 'drop policy if exists xmas2026_music_add on storage.objects';
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects o where o.bucket_id in ('xmas2026', 'xmas2026-music');
    delete from storage.buckets b where b.id in ('xmas2026', 'xmas2026-music');
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'xmas2026-beat';
  end if;
end $$;

drop schema if exists xmas2026 cascade;
