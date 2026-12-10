-- ===========================================================================
-- BUKKU CONTACTS (audit 2, release 17c; QR, 2026-12-09)
-- ===========================================================================
-- WHY: one Bukku contact id sits in six tables (`bukku_docs`, `bukku_links`,
-- `bukku_links_gone`, `creator_bills`, `asset_bills`, `client_ad_debtors`)
-- with nothing holding it once, and Bukku's document ids stood with no word
-- saying what they are (audit 2, F3).
--
-- WHAT IT CHANGES
--   * `bukku_contacts` (id bigint, first_seen_at; RLS on, no policy, no
--     grant): each Bukku contact id once (`external:`), 0 standing for a
--     document with no contact (an expense). Backfilled from the ids the six
--     tables hold (live, 11 Dec: 339).
--   * Each of the six `contact_id` columns holds its foreign key to it (on
--     delete restrict: a contact is never deleted), added `not valid` and
--     validated once the backfill stands. `bukku_contact_seen`, a trigger
--     on each table, files a new contact id before the row is written, so
--     bukku-sync and every function keep writing as they do: no edge
--     function changes.
--   * Bukku's document ids say `external:` (`bukku_docs.doc_id`,
--     `creator_bills.bill_id`, `asset_bills.bill_id`,
--     `campaigns.bukku_invoice_id`, `pos_payments.invoice_doc_id`,
--     `quotation_invoices.bukku_id`, `tax_codes.bukku_id`), with no key to
--     `bukku_docs` (a sync's cache). One-to-one where it holds:
--     `campaigns.bukku_invoice_id` unique (one Bukku invoice is one
--     campaign's, as `bukku_take_invoice` already refuses; live, none set);
--     the quotation's and the tax code's already were; a payment may retry
--     the same invoice, so `pos_payments.invoice_doc_id` stays shared.
--
-- ORDER: this file alone. Safe to run twice.
-- ROLLBACK: for each of the six tables, drop trigger if exists
--   bukku_contact_seen on public.<table>; alter table public.<table> drop
--   constraint if exists <table>_contact_id_fkey; then drop index if exists
--   public.campaigns_bukku_invoice_uidx; drop function if exists
--   public.bukku_contact_seen(); drop table if exists public.bukku_contacts.
--   The comments may stay.
-- ===========================================================================

-- BUKKU CONTACTS -------------------------------------------------------------

create table if not exists public.bukku_contacts (
  id            bigint primary key check (id >= 0),
  first_seen_at timestamptz not null default now()
);
alter table public.bukku_contacts enable row level security;
revoke all on table public.bukku_contacts from public, anon, authenticated;
comment on column public.bukku_contacts.id is 'external: a Bukku contact id, held once; 0 is a document with no contact';

insert into public.bukku_contacts (id)
select distinct z.id from (
  select contact_id as id from public.bukku_docs
  union select contact_id from public.bukku_links
  union select contact_id from public.bukku_links_gone
  union select contact_id from public.creator_bills
  union select contact_id from public.asset_bills
  union select contact_id from public.client_ad_debtors) z
 where z.id is not null and z.id >= 0
on conflict (id) do nothing;

/* A contact id a row names is filed once before the row is written. */
create or replace function public.bukku_contact_seen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contact_id is not null and new.contact_id >= 0
     and (tg_op = 'INSERT' or new.contact_id is distinct from old.contact_id) then
    insert into public.bukku_contacts (id) values (new.contact_id) on conflict (id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.bukku_contact_seen() from public, anon, authenticated;

drop trigger if exists bukku_contact_seen on public.bukku_docs;
create trigger bukku_contact_seen before insert or update on public.bukku_docs
  for each row execute function public.bukku_contact_seen();
alter table public.bukku_docs drop constraint if exists bukku_docs_contact_id_fkey;
alter table public.bukku_docs add constraint bukku_docs_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.bukku_docs validate constraint bukku_docs_contact_id_fkey;
comment on column public.bukku_docs.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

drop trigger if exists bukku_contact_seen on public.bukku_links;
create trigger bukku_contact_seen before insert or update on public.bukku_links
  for each row execute function public.bukku_contact_seen();
alter table public.bukku_links drop constraint if exists bukku_links_contact_id_fkey;
alter table public.bukku_links add constraint bukku_links_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.bukku_links validate constraint bukku_links_contact_id_fkey;
comment on column public.bukku_links.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

drop trigger if exists bukku_contact_seen on public.bukku_links_gone;
create trigger bukku_contact_seen before insert or update on public.bukku_links_gone
  for each row execute function public.bukku_contact_seen();
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_contact_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.bukku_links_gone validate constraint bukku_links_gone_contact_id_fkey;
comment on column public.bukku_links_gone.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

drop trigger if exists bukku_contact_seen on public.creator_bills;
create trigger bukku_contact_seen before insert or update on public.creator_bills
  for each row execute function public.bukku_contact_seen();
alter table public.creator_bills drop constraint if exists creator_bills_contact_id_fkey;
alter table public.creator_bills add constraint creator_bills_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.creator_bills validate constraint creator_bills_contact_id_fkey;
comment on column public.creator_bills.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

drop trigger if exists bukku_contact_seen on public.asset_bills;
create trigger bukku_contact_seen before insert or update on public.asset_bills
  for each row execute function public.bukku_contact_seen();
alter table public.asset_bills drop constraint if exists asset_bills_contact_id_fkey;
alter table public.asset_bills add constraint asset_bills_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.asset_bills validate constraint asset_bills_contact_id_fkey;
comment on column public.asset_bills.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

drop trigger if exists bukku_contact_seen on public.client_ad_debtors;
create trigger bukku_contact_seen before insert or update on public.client_ad_debtors
  for each row execute function public.bukku_contact_seen();
alter table public.client_ad_debtors drop constraint if exists client_ad_debtors_contact_id_fkey;
alter table public.client_ad_debtors add constraint client_ad_debtors_contact_id_fkey
  foreign key (contact_id) references public.bukku_contacts (id) on delete restrict not valid;
alter table public.client_ad_debtors validate constraint client_ad_debtors_contact_id_fkey;
comment on column public.client_ad_debtors.contact_id is 'external: the Bukku contact, held once in bukku_contacts';

comment on column public.bukku_docs.doc_id is 'external: the Bukku document id (by kind)';
comment on column public.creator_bills.bill_id is 'external: the Bukku bill id';
comment on column public.asset_bills.bill_id is 'external: the Bukku bill id';
comment on column public.campaigns.bukku_invoice_id is 'external: the Bukku invoice id, one campaign''s';
comment on column public.pos_payments.invoice_doc_id is 'external: the Bukku invoice id a payment settles; a retry names it again';
comment on column public.quotation_invoices.bukku_id is 'external: the Bukku invoice id, one cycle''s';
comment on column public.tax_codes.bukku_id is 'external: the Bukku tax code id';
create unique index if not exists campaigns_bukku_invoice_uidx on public.campaigns (bukku_invoice_id) where bukku_invoice_id is not null;

-- END OF BUKKU CONTACTS ------------------------------------------------------

select public.functions_tidy();
