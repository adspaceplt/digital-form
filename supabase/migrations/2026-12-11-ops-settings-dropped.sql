-- ===========================================================================
-- OPS SETTINGS DROPPED (audit 2, release 16a, S5; QR, 2026-12-09; approved
-- by the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: `ops_settings` held one row, the 2026-09-24 clear's marker, read by
-- nothing but that file. APP FLAGS HOLD THE PAGES' STATE copied it to
-- `app_flags` (`test_tasks_cleared`), where the clear now also looks.
--
-- WHAT: drop table public.ops_settings.
--
-- ORDER: after 2026-12-11-app-flags-ops-and-deploy.sql, once
--   `select note from public.app_flags where key = 'test_tasks_cleared'`
--   answers the row. Safe to run twice. Refuses (and drops nothing) where
--   the marker has not been copied.
--
-- BEFORE APPLYING: the coordinator keeps the row, e.g.
--   select coalesce(json_agg(o), '[]') from public.ops_settings o;
--
-- ROLLBACK: create table public.ops_settings (key text primary key, value
--   jsonb not null default '{}'::jsonb, updated_at timestamptz not null
--   default now()); alter table public.ops_settings enable row level
--   security; insert the row kept above. Nothing reads it.
-- ===========================================================================

-- OPS SETTINGS DROPPED -------------------------------------------------------

do $$
declare
  n integer := 0;
begin
  if to_regclass('public.ops_settings') is not null
     and not exists (select 1 from public.app_flags f where f.key = 'test_tasks_cleared') then
    execute 'select count(*) from public.ops_settings' into n;
  end if;
  if n > 0 then
    raise exception 'ops_settings still holds a row app_flags does not: run 2026-12-11-app-flags-ops-and-deploy.sql first';
  end if;
end $$;
drop table if exists public.ops_settings;

-- END OF OPS SETTINGS DROPPED ------------------------------------------------

select public.functions_tidy();
