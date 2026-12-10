-- ===========================================================================
-- VIEW AS: A REQUEST MARKED READ ONLY WRITES NOTHING (2026-12-10)
-- ===========================================================================
-- WHY (QR, 10 Dec 2026; #1768): an admin views the console as a colleague
-- sees it, read only: nothing may be saved, sent or deleted while viewing.
-- A page cannot tell every function that writes from one that reads, so the
-- database holds it: a request carrying `x-adspace-read-only: 1` (sent by
-- `js/api.js` while viewing as a colleague) runs in a read-only transaction,
-- and every insert, update and delete in it, through a table or a function,
-- is refused by Postgres itself.
--
-- WHAT CHANGED
--   * `request_read_only()`: PostgREST's pre-request function
--     (`pgrst.db_pre_request` on the `authenticator` role). It reads the
--     request's headers and, where the mark is set, makes the transaction
--     read only; any other request is left as it was, and a header it cannot
--     read changes nothing. An invoker function: every role runs it, as
--     PostgREST calls it for every request.
--   * The setting on `authenticator` and PostgREST told to reload its
--     configuration. Skipped where the role does not exist (a test database).
--
-- ORDER: this file first, then the pages. An open tab of the pages before
-- it sends no mark and meets nothing new; the pages before this file is
-- applied would send the mark to a database that ignores it (their own
-- refusal of a table write and of a sending function still stands).
--
-- Safe to run twice. Rollback:
--   alter role authenticator reset pgrst.db_pre_request;
--   notify pgrst, 'reload config';
--   drop function if exists public.request_read_only();
-- ===========================================================================

create or replace function public.request_read_only()
returns void
language plpgsql set search_path = public as $$
declare
  v_on boolean := false;
begin
  begin
    v_on := (nullif(pg_catalog.current_setting('request.headers', true), '')::json ->> 'x-adspace-read-only') = '1';
  exception when others then
    v_on := false;
  end;
  if coalesce(v_on, false) then
    set transaction read only;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.request_read_only''';
    notify pgrst, 'reload config';
  end if;
end $$;

-- END OF VIEW AS: READ ONLY ---------------------------------------------------
select public.functions_tidy();
