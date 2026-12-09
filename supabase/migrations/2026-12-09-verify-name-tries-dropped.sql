-- VERIFY NAME TRIES DROPPED (2026-12-09): the old name count goes
--
-- WHY (cleanup sweep, QR's go 9 Dec): /verify/'s name check counted wrong
-- names a reference across every connection in `verify_name_tries`
-- (2026-11-24-verify-by-name.sql). MINOR ABUSE PATHS HELD (2026-11-25) moved
-- the count to `verify_name_caller_tries` (one connection's count), and
-- nothing reads or writes the old table since; `privacy_retention` sweeps the
-- new one alone.
--
-- WHAT: the table goes. No function, view, trigger or page names it.
--
-- ORDER: alone; no page change. An old open tab meets nothing (no page reads
-- it). Safe to run twice.
--
-- BEFORE APPLYING: its rows are kept with the release
--   select coalesce(json_agg(t), '[]') from public.verify_name_tries t;
--
-- ROLLBACK:
--   create table if not exists public.verify_name_tries (
--     serial text primary key, n integer not null default 0,
--     since timestamptz not null default now(), locked_until timestamptz);
--   alter table public.verify_name_tries enable row level security;
--   revoke all on public.verify_name_tries from public, anon, authenticated;
--   then insert the rows kept above.

drop table if exists public.verify_name_tries;

-- END OF VERIFY NAME TRIES DROPPED -------------------------------------------
