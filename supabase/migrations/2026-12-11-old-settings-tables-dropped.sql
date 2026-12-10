-- ===========================================================================
-- OLD SETTINGS TABLES DROPPED (audit 2, release 16b, S2; QR, 2026-12-09;
-- approved by the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: ONE SETTINGS TABLE copied every row of `app_settings`,
-- `perf_settings` and `personnel_settings` into `settings` and restated
-- every reader and writer; `bukku-sync` reads `settings`. Nothing reads the
-- three tables.
--
-- WHAT: drop the three tables.
--
-- ORDER: after 2026-12-11-one-settings-table.sql and the `bukku-sync`
--   deploy that reads `settings`. Refuses (dropping nothing) while a section
--   holds fewer rows than its old table. Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the rows, e.g.
--   select json_build_object('app', (select json_agg(s) from public.app_settings s),
--     'perf', (select json_agg(s) from public.perf_settings s),
--     'personnel', (select json_agg(s) from public.personnel_settings s));
--
-- ROLLBACK: recreate each table as its band made it (`app_settings`: key,
--   from_date, value numeric, set_by uuid references team_members on delete
--   set null, set_at, primary key (key, from_date); `perf_settings`: key,
--   from_period with its quarter check, value numeric(14,2), set_by, set_at,
--   primary key (key, from_period); `personnel_settings`: key primary key,
--   value text, updated_at, updated_by references team_members on delete
--   set null; RLS on, revoked from public, anon, authenticated) and insert
--   the rows kept above. The functions do not need them.
-- ===========================================================================

-- OLD SETTINGS TABLES DROPPED ------------------------------------------------

do $$
declare
  n bigint;
  m bigint;
begin
  if to_regclass('public.app_settings') is not null then
    execute 'select count(*) from public.app_settings' into n;
    select count(*) into m from public.settings where section = 'app';
    if m < n then raise exception 'settings holds % app rows of %: run 2026-12-11-one-settings-table.sql first', m, n; end if;
  end if;
  if to_regclass('public.perf_settings') is not null then
    execute 'select count(*) from public.perf_settings' into n;
    select count(*) into m from public.settings where section = 'performance';
    if m < n then raise exception 'settings holds % performance rows of %: run 2026-12-11-one-settings-table.sql first', m, n; end if;
  end if;
  if to_regclass('public.personnel_settings') is not null then
    execute 'select count(*) from public.personnel_settings' into n;
    select count(distinct key) into m from public.settings where section = 'personnel';
    if m < n then raise exception 'settings holds % personnel keys of %: run 2026-12-11-one-settings-table.sql first', m, n; end if;
  end if;
end $$;
drop table if exists public.app_settings;
drop table if exists public.perf_settings;
drop table if exists public.personnel_settings;

-- END OF OLD SETTINGS TABLES DROPPED -----------------------------------------

select public.functions_tidy();
