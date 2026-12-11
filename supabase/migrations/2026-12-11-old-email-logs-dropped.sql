-- ===========================================================================
-- OLD EMAIL LOGS DROPPED (audit 2, release 18, step 4 of 4; T11; approved
-- for QR by the coordinator, 2026-12-11)
-- ===========================================================================
-- WHY: steps 1 to 3 made `email_log` the one email log, written and read by
-- every function; the six old logs (`system_emails`, `client_emails`,
-- `supplier_emails`, `creator_emails`, `team_emails`, `invoice_emails`) are
-- read by nothing, kept level only by `email_log_back`.
--
-- WHAT IT CHANGES
--   * Each old log's checks stand on `email_log`, one a section: its kinds,
--     its statuses and the fields it held not null (an invoice email's
--     contact, client and list; a team email's finance mark), added
--     `not valid` and validated, so a kind or status the old log refused is
--     still refused.
--   * Dropped: `email_log_back` and its trigger, `email_log_copy` and the
--     old logs' copy triggers, the six `email_log_{section}` views,
--     `email_log_from`, and the six old logs.
--   * Refuses, dropping nothing, while a function other than the copies
--     names an old log or a view, a scheduled job names an old log, or an
--     old log holds a row `email_log` does not.
--
-- ORDER: after 2026-12-11-email-log-readers.sql. No page or edge function
-- reads an old log. An old tab meets nothing new. Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the rows, e.g.
--   select json_build_object('system', (select json_agg(t) from public.system_emails t),
--     'client', (select json_agg(t) from public.client_emails t),
--     'supplier', (select json_agg(t) from public.supplier_emails t),
--     'creator', (select json_agg(t) from public.creator_emails t),
--     'team', (select json_agg(t) from public.team_emails t),
--     'invoice', (select json_agg(t) from public.invoice_emails t));
--
-- ROLLBACK: drop the six `email_log_*_check` constraints; recreate the six
-- tables from their create blocks in schema.sql at the step 3 merge (with
-- their later alters), rerun 2026-12-11-one-email-log.sql (views, copies,
-- backfill from email_log is not needed: insert the rows kept above), then
-- the email_log_back half of 2026-12-11-email-log-writers.sql. Nothing reads
-- the old logs, so no function changes.
-- ===========================================================================

-- OLD EMAIL LOGS DROPPED -----------------------------------------------------

do $$
declare
  t text;
  n bigint;
  v text;
begin
  select string_agg(p.proname, ' ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname not in ('email_log_back', 'email_log_copy', 'email_log_from')
     and p.prosrc ~* '(public\.(system|client|supplier|creator|team|invoice)_emails|email_log_(system|client|supplier|creator|team|invoice))\M';
  if v is not null then raise exception 'still reading an old email log: % (run 2026-12-11-email-log-readers.sql first)', v; end if;
  if to_regclass('cron.job') is not null then
    execute $q$select string_agg(j.jobname, ' ') from cron.job j
      where j.command ~* 'public\.(system|client|supplier|creator|team|invoice)_emails\M'$q$ into v;
    if v is not null then raise exception 'a scheduled job still reads an old email log: % (run 2026-12-11-email-log-readers.sql first)', v; end if;
  end if;
  foreach t in array array['system', 'client', 'supplier', 'creator', 'team', 'invoice'] loop
    if to_regclass('public.' || t || '_emails') is not null then
      execute format('select count(*) from public.%I o where not exists (select 1 from public.email_log l where l.id = o.id and l.section = %L)',
                     t || '_emails', t) into n;
      if n > 0 then raise exception '% rows of %_emails are not in email_log', n, t; end if;
    end if;
  end loop;
end $$;

/* Each old log's checks, kept on email_log by section (one check a
   section: its kinds, its statuses, and the fields it held not null). */
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'email_log_system_check') then
    alter table public.email_log add constraint email_log_system_check check (section <> 'system' or (
      kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc', 'hiring_code', 'invite_team',
               'invite_client', 'hiring_held', 'hiring_moved', 'hiring_confirmed', 'hiring_cancelled', 'hiring_expired',
               'hiring_rescheduled', 'hiring_missed', 'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired',
               'auth_code', 'xmas_thanks', 'pos_link', 'pos_receipt', 'doc_sign_request', 'doc_sign_copy', 'team_digest',
               'team_urgent'))) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'email_log_client_check') then
    alter table public.email_log add constraint email_log_client_check check (section <> 'client' or (
      kind in ('quotation', 'offer', 'letter', 'details')
      and status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'delivered', 'opened', 'bounced', 'complained', 'cancelled')
      and ref_id is not null and reference is not null and body is not null)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'email_log_supplier_check') then
    alter table public.email_log add constraint email_log_supplier_check check (section <> 'supplier' or (
      kind in ('approved', 'document', 'request')
      and status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'delivered', 'opened', 'bounced', 'complained', 'cancelled')
      and body is not null)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'email_log_creator_check') then
    alter table public.email_log add constraint email_log_creator_check check (section <> 'creator' or (
      kind in ('received', 'review', 'approved', 'changed', 'request', 'posted', 'paid')
      and status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'delivered', 'opened', 'bounced', 'complained')
      and body is not null)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'email_log_team_check') then
    alter table public.email_log add constraint email_log_team_check check (section <> 'team' or (
      kind in ('client', 'supplier', 'other')
      and status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'delivered', 'opened', 'bounced', 'complained', 'cancelled')
      and body is not null and jsonb_typeof(extra -> 'finance') is not distinct from 'boolean')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'email_log_invoice_check') then
    alter table public.email_log add constraint email_log_invoice_check check (section <> 'invoice' or (
      kind in ('reminder', 'invoice')
      and status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'delivered', 'opened', 'bounced', 'complained', 'cancelled')
      and body is not null and jsonb_typeof(extra -> 'bukku_contact') is not distinct from 'number' and jsonb_typeof(extra -> 'client_name') is not distinct from 'string'
      and jsonb_typeof(extra -> 'invoices') is not distinct from 'array')) not valid;
  end if;
end $$;
alter table public.email_log validate constraint email_log_system_check;
alter table public.email_log validate constraint email_log_client_check;
alter table public.email_log validate constraint email_log_supplier_check;
alter table public.email_log validate constraint email_log_creator_check;
alter table public.email_log validate constraint email_log_team_check;
alter table public.email_log validate constraint email_log_invoice_check;

/* The copies, the views and the old logs. */
drop trigger if exists email_log_back on public.email_log;
drop function if exists public.email_log_back();
drop view if exists public.email_log_system;
drop view if exists public.email_log_client;
drop view if exists public.email_log_supplier;
drop view if exists public.email_log_creator;
drop view if exists public.email_log_team;
drop view if exists public.email_log_invoice;
drop table if exists public.system_emails;
drop table if exists public.client_emails;
drop table if exists public.supplier_emails;
drop table if exists public.creator_emails;
drop table if exists public.team_emails;
drop table if exists public.invoice_emails;
drop function if exists public.email_log_copy();
drop function if exists public.email_log_from(text, jsonb);

-- END OF OLD EMAIL LOGS DROPPED ----------------------------------------------

select public.functions_tidy();
