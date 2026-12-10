-- ===========================================================================
-- ONE EMAIL LOG (audit 2, release 18, step 1 of 4; T11; approved for QR by
-- the coordinator, 2026-12-11)
-- ===========================================================================
-- WHY: six tables keep one email each, with the same delivery columns
-- (status, provider_id, error, sent, delivered, opened, bounced) and their
-- recipient named six ways: `system_emails`, `client_emails`,
-- `supplier_emails`, `creator_emails`, `team_emails`, `invoice_emails`
-- (audit 2, T11). `mail_queue.log_id` points into any of them by `source`,
-- with no key.
--
-- WHAT IT CHANGES
--   * `email_log`: one row an email, its id the old row's id. `section`
--     names the log it came from, `kind` its kind (the old `kind`,
--     `purpose` or `audience`). The recipient keeps its own column with its
--     key, on delete set null as before (`candidate_id`, `client_id`,
--     `supplier_id`, `creator_id`): a key generated from a kind and an id
--     cannot set itself null, and the history outlives the record. Every
--     other old column keeps its name, but `sent_by` (`sent_by_id`); an
--     invoice email's list, contact and client, and a team email's
--     attachment and finance mark, are `extra`.
--   * Backfilled whole; a re-run brings every row level with its source.
--   * Each old table copies every insert, update and delete into it
--     (`email_log_copy`), so nothing a send writes between this step and
--     step 2 is lost. The old tables stay what every function reads and
--     writes.
--   * Six views read `email_log` back in each old table's shape, column
--     for column (`email_log_system` … `email_log_invoice`); step 2 gives
--     them the old names.
--   * RLS on, no policy, no grant; the views run as their caller.
--   * No function a page or an edge function calls changes.
--
-- ORDER: this file alone; then step 2 (writes to `email_log`), step 3 (the
-- readers restated), step 4 (the old tables dropped after a snapshot).
-- Safe to run twice. An old tab meets nothing new.
-- ROLLBACK (nothing reads email_log yet):
--   drop trigger if exists system_emails_email_log on public.system_emails;
--   (and the same on client_, supplier_, creator_, team_, invoice_emails);
--   drop view if exists public.email_log_system, public.email_log_client,
--     public.email_log_supplier, public.email_log_creator,
--     public.email_log_team, public.email_log_invoice;
--   drop function if exists public.email_log_copy(), public.email_log_from(text, jsonb);
--   drop table if exists public.email_log;
-- ===========================================================================

-- ONE EMAIL LOG --------------------------------------------------------------

create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  section text not null constraint email_log_section_check
    check (section in ('system', 'client', 'supplier', 'creator', 'team', 'invoice')),
  kind text not null,
  candidate_id uuid references public.hiring_candidates (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  supplier_id uuid references public.suppliers (id) on delete set null,
  creator_id uuid references public.creators (id) on delete set null,
  contact_id uuid references public.client_contacts (id) on delete set null,
  document_id uuid references public.documents (id) on delete set null,
  request_id uuid references public.creator_pay_requests (id) on delete set null,
  option_id uuid references public.campaign_options (id) on delete set null,
  template_id uuid references public.email_templates (id) on delete set null,
  ref_id uuid,
  reference text,
  to_email text not null default '',
  to_name text,
  cc_email text,
  reply_to text,
  subject text not null default '',
  body text,
  status text not null,
  provider_id text,
  error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  bounced_at timestamptz,
  idem text,
  again_of uuid references public.email_log (id) on delete set null,
  sent_by_id uuid references public.team_members (id) on delete set null,
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
comment on table public.email_log is 'Every email the portal sends, one row an email (ONE EMAIL LOG, 2026-12-11)';
comment on column public.email_log.ref_id is 'history: the record an email is about (by its kind); the email outlives it';
comment on column public.email_log.reference is 'snapshot: the record''s reference as the email went out';
comment on column public.email_log.to_name is 'snapshot: the recipient''s name as the email went out';
comment on column public.email_log.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.email_log.extra is 'snapshot: one section''s own fields as the email went out (an invoice email''s list, contact and client; a team email''s attachment and finance mark)';

create index if not exists email_log_section_idx on public.email_log (section, created_at desc);
create index if not exists email_log_created_idx on public.email_log (created_at desc);
create index if not exists email_log_client_idx on public.email_log (client_id, created_at desc) where client_id is not null;
create index if not exists email_log_supplier_idx on public.email_log (supplier_id, created_at desc) where supplier_id is not null;
create index if not exists email_log_creator_idx on public.email_log (creator_id, created_at desc) where creator_id is not null;
create index if not exists email_log_candidate_idx on public.email_log (candidate_id, created_at desc) where candidate_id is not null;
create index if not exists email_log_ref_idx on public.email_log (section, kind, ref_id, created_at desc) where ref_id is not null;
create index if not exists email_log_provider_idx on public.email_log (provider_id) where provider_id is not null;
create index if not exists email_log_queued_idx on public.email_log (created_at) where status = 'queued';
create unique index if not exists email_log_idem_idx on public.email_log (sent_by_id, idem) where idem is not null;

alter table public.email_log enable row level security;
revoke all on public.email_log from public, anon, authenticated;

/* One old row, read as an email_log row. */
create or replace function public.email_log_from(p_section text, r jsonb)
returns public.email_log
language sql
immutable
set search_path = public
as $$
  select jsonb_populate_record(null::public.email_log, r || jsonb_build_object(
    'section', p_section,
    'kind', case when p_section in ('supplier', 'creator', 'invoice') then r ->> 'purpose'
                 when p_section = 'team' then r ->> 'audience' else r ->> 'kind' end,
    'sent_by_id', r -> 'sent_by',
    'extra', case p_section
      when 'team' then (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(jsonb_build_object('attachment', r -> 'attachment', 'finance', r -> 'finance')) e where e.value <> 'null'::jsonb)
      when 'invoice' then (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(jsonb_build_object('bukku_contact', r -> 'bukku_contact', 'client_name', r -> 'client_name', 'invoices', r -> 'invoices')) e where e.value <> 'null'::jsonb)
      else '{}'::jsonb end));
$$;
revoke all on function public.email_log_from(text, jsonb) from public, anon, authenticated;

/* An old log's insert, update or delete, copied into email_log. */
create or replace function public.email_log_copy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.email_log;
begin
  if tg_op = 'DELETE' then
    delete from public.email_log l where l.id = old.id;
    return old;
  end if;
  e := public.email_log_from(tg_argv[0], to_jsonb(new));
  insert into public.email_log select e.*
  on conflict (id) do update set
    (section, kind, candidate_id, client_id, supplier_id, creator_id, contact_id, document_id, request_id,
     option_id, template_id, ref_id, reference, to_email, to_name, cc_email, reply_to, subject, body, status,
     provider_id, error, claimed_at, sent_at, delivered_at, opened_at, bounced_at, idem, again_of, sent_by_id,
     extra, created_at) =
    (excluded.section, excluded.kind, excluded.candidate_id, excluded.client_id, excluded.supplier_id,
     excluded.creator_id, excluded.contact_id, excluded.document_id, excluded.request_id, excluded.option_id,
     excluded.template_id, excluded.ref_id, excluded.reference, excluded.to_email, excluded.to_name,
     excluded.cc_email, excluded.reply_to, excluded.subject, excluded.body, excluded.status,
     excluded.provider_id, excluded.error, excluded.claimed_at, excluded.sent_at, excluded.delivered_at,
     excluded.opened_at, excluded.bounced_at, excluded.idem, excluded.again_of, excluded.sent_by_id,
     excluded.extra, excluded.created_at);
  return new;
end;
$$;
revoke all on function public.email_log_copy() from public, anon, authenticated;

/* The backfill: every row, level with its source on a re-run. */
do $el$
declare
  t text;
begin
  foreach t in array array['system', 'client', 'supplier', 'creator', 'team', 'invoice'] loop
    execute format($q$
      insert into public.email_log select (public.email_log_from(%L, to_jsonb(o))).* from public.%I o
      on conflict (id) do update set
        (section, kind, candidate_id, client_id, supplier_id, creator_id, contact_id, document_id, request_id,
         option_id, template_id, ref_id, reference, to_email, to_name, cc_email, reply_to, subject, body, status,
         provider_id, error, claimed_at, sent_at, delivered_at, opened_at, bounced_at, idem, again_of, sent_by_id,
         extra, created_at) =
        (excluded.section, excluded.kind, excluded.candidate_id, excluded.client_id, excluded.supplier_id,
         excluded.creator_id, excluded.contact_id, excluded.document_id, excluded.request_id, excluded.option_id,
         excluded.template_id, excluded.ref_id, excluded.reference, excluded.to_email, excluded.to_name,
         excluded.cc_email, excluded.reply_to, excluded.subject, excluded.body, excluded.status,
         excluded.provider_id, excluded.error, excluded.claimed_at, excluded.sent_at, excluded.delivered_at,
         excluded.opened_at, excluded.bounced_at, excluded.idem, excluded.again_of, excluded.sent_by_id,
         excluded.extra, excluded.created_at)$q$, t, t || '_emails');
  end loop;
  /* A row its source no longer holds goes (a re-run after a delete with no trigger). */
  delete from public.email_log l where not exists (
    select 1 from public.system_emails o where o.id = l.id and l.section = 'system' union all
    select 1 from public.client_emails o where o.id = l.id and l.section = 'client' union all
    select 1 from public.supplier_emails o where o.id = l.id and l.section = 'supplier' union all
    select 1 from public.creator_emails o where o.id = l.id and l.section = 'creator' union all
    select 1 from public.team_emails o where o.id = l.id and l.section = 'team' union all
    select 1 from public.invoice_emails o where o.id = l.id and l.section = 'invoice');
end $el$;

drop trigger if exists system_emails_email_log on public.system_emails;
create trigger system_emails_email_log after insert or update or delete on public.system_emails
  for each row execute function public.email_log_copy('system');
drop trigger if exists client_emails_email_log on public.client_emails;
create trigger client_emails_email_log after insert or update or delete on public.client_emails
  for each row execute function public.email_log_copy('client');
drop trigger if exists supplier_emails_email_log on public.supplier_emails;
create trigger supplier_emails_email_log after insert or update or delete on public.supplier_emails
  for each row execute function public.email_log_copy('supplier');
drop trigger if exists creator_emails_email_log on public.creator_emails;
create trigger creator_emails_email_log after insert or update or delete on public.creator_emails
  for each row execute function public.email_log_copy('creator');
drop trigger if exists team_emails_email_log on public.team_emails;
create trigger team_emails_email_log after insert or update or delete on public.team_emails
  for each row execute function public.email_log_copy('team');
drop trigger if exists invoice_emails_email_log on public.invoice_emails;
create trigger invoice_emails_email_log after insert or update or delete on public.invoice_emails
  for each row execute function public.email_log_copy('invoice');

/* Each old table's shape, read back from email_log, column for column. */
create or replace view public.email_log_system with (security_invoker = true) as
  select l.id, l.kind, l.candidate_id, l.client_id, l.to_email, l.to_name, l.subject, l.body, l.reference,
         l.sent_by_id as sent_by, l.status, l.provider_id, l.error, l.created_at, l.sent_at, l.delivered_at,
         l.opened_at, l.bounced_at, l.ref_id, l.again_of
    from public.email_log l where l.section = 'system';
create or replace view public.email_log_client with (security_invoker = true) as
  select l.id, l.client_id, l.kind, l.ref_id, l.reference, l.contact_id, l.to_email, l.cc_email, l.reply_to,
         l.subject, l.body, l.sent_by_id as sent_by, l.created_at, l.status, l.provider_id, l.error, l.sent_at,
         l.delivered_at, l.opened_at, l.bounced_at
    from public.email_log l where l.section = 'client';
create or replace view public.email_log_supplier with (security_invoker = true) as
  select l.id, l.supplier_id, l.document_id, l.kind as purpose, l.to_email, l.cc_email, l.subject, l.body,
         l.sent_by_id as sent_by, l.created_at, l.status, l.provider_id, l.error, l.sent_at, l.delivered_at,
         l.opened_at, l.bounced_at
    from public.email_log l where l.section = 'supplier';
create or replace view public.email_log_creator with (security_invoker = true) as
  select l.id, l.kind as purpose, l.creator_id, l.request_id, l.to_email, l.subject, l.body, l.created_at,
         l.status, l.claimed_at, l.provider_id, l.error, l.sent_at, l.delivered_at, l.opened_at, l.bounced_at,
         l.option_id, l.sent_by_id as sent_by, l.again_of
    from public.email_log l where l.section = 'creator';
create or replace view public.email_log_team with (security_invoker = true) as
  select l.id, l.kind as audience, l.client_id, l.supplier_id, l.template_id, l.to_email, l.to_name, l.cc_email,
         l.reply_to, l.subject, l.body, l.extra ->> 'attachment' as attachment, l.idem, l.sent_by_id as sent_by,
         l.created_at, l.status, l.provider_id, l.error, l.sent_at, l.delivered_at, l.opened_at, l.bounced_at,
         coalesce((l.extra ->> 'finance')::boolean, false) as finance
    from public.email_log l where l.section = 'team';
create or replace view public.email_log_invoice with (security_invoker = true) as
  select l.id, l.client_id, (l.extra ->> 'bukku_contact')::bigint as bukku_contact, l.extra ->> 'client_name' as client_name,
         l.extra -> 'invoices' as invoices, l.to_email, l.cc_email, l.subject, l.body, l.sent_by_id as sent_by,
         l.created_at, l.status, l.provider_id, l.error, l.sent_at, l.delivered_at, l.opened_at, l.bounced_at,
         l.kind as purpose
    from public.email_log l where l.section = 'invoice';
revoke all on public.email_log_system, public.email_log_client, public.email_log_supplier,
  public.email_log_creator, public.email_log_team, public.email_log_invoice from public, anon, authenticated;

select public.functions_tidy();
