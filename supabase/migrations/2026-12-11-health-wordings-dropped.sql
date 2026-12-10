-- ===========================================================================
-- HEALTH WORDINGS DROPPED (audit 2, release 15.2; QR, 2026-12-09)
-- ===========================================================================
-- WHY: HEALTH AGREEMENT ON TEMPLATES (2026-12-11) copied every version of
-- the Health agreement into `templates` (kind `health`), and every reader
-- and the save read and write the store; nothing reads `health_wordings`.
--
-- WHAT: drop table public.health_wordings (its `agency_fields` trigger goes
-- with it).
--
-- ORDER: after 2026-12-11-health-agreement-on-templates.sql. No page reads
--   the table (it was never granted to one). Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the rows, e.g.
--   select coalesce(json_agg(w order by w.version), '[]') from public.health_wordings w;
--
-- ROLLBACK: recreate the table as HEALTH TERMS ARE VERSIONED made it
--   (version integer primary key check (version > 0), care jsonb not null
--   check array, terms jsonb not null check array, made_at timestamptz not
--   null default now(); RLS on; revoke all from public, anon,
--   authenticated), insert the rows kept above, and restate its trigger
--   (agency_wording_fields('care', 'terms')). The readers do not need it.
-- ===========================================================================

-- HEALTH WORDINGS DROPPED ----------------------------------------------------

drop table if exists public.health_wordings;

-- END OF HEALTH WORDINGS DROPPED ---------------------------------------------

select public.functions_tidy();
