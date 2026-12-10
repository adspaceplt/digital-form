-- ===========================================================================
-- BUKKU LINK KEYS (audit 2, release 17a; QR, 2026-12-09)
-- ===========================================================================
-- WHY: a record's Bukku link names the record by a kind and a bare uuid
-- (`bukku_links`, `bukku_links_gone`, `bukku_send_claims`: kind, record_id),
-- so nothing held the record a link names, and a record deleted left its
-- link pointing at nothing (audit 2, F1: polymorphic ids, the Bukku family).
--
-- WHAT IT CHANGES
--   * Each of the three tables takes one column a kind, generated from
--     (kind, record_id) and stored: `client_id`, `supplier_id`,
--     `creator_id`, `entity_id` (billing_entities), `member_id`
--     (team_members), each null but for its own kind, commented `derived:`.
--   * Each holds its foreign key, on delete cascade (a link, a link undone
--     and a send claimed cannot stand without the record they name), added
--     `not valid` and validated where no row names a record gone (live, 11
--     Dec: 48 links, 1 claim, no link undone; none names a record gone).
--   * `kind` and `record_id` stay the key every function reads: no writer or
--     reader changes, and the columns are written by the database alone.
--
-- ORDER: this file alone; no page reads the columns. Safe to run twice.
-- ROLLBACK: for each of the three tables,
--   alter table public.<table> drop column if exists client_id,
--     drop column if exists supplier_id, drop column if exists creator_id,
--     drop column if exists entity_id, drop column if exists member_id;
--   (each key goes with its column). A link a delete cascaded away is not
--   brought back.
-- ===========================================================================

-- BUKKU LINK KEYS ------------------------------------------------------------

-- bukku_links
alter table public.bukku_links add column if not exists client_id uuid
  generated always as (case when kind = 'client' then record_id end) stored;
comment on column public.bukku_links.client_id is 'derived: the client a client link names, generated from kind and record_id';
alter table public.bukku_links drop constraint if exists bukku_links_client_id_fkey;
alter table public.bukku_links add constraint bukku_links_client_id_fkey
  foreign key (client_id) references public.clients (id) on delete cascade not valid;
create index if not exists bukku_links_client_id_idx on public.bukku_links (client_id) where client_id is not null;
alter table public.bukku_links add column if not exists supplier_id uuid
  generated always as (case when kind = 'supplier' then record_id end) stored;
comment on column public.bukku_links.supplier_id is 'derived: the supplier a supplier link names, generated from kind and record_id';
alter table public.bukku_links drop constraint if exists bukku_links_supplier_id_fkey;
alter table public.bukku_links add constraint bukku_links_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers (id) on delete cascade not valid;
create index if not exists bukku_links_supplier_id_idx on public.bukku_links (supplier_id) where supplier_id is not null;
alter table public.bukku_links add column if not exists creator_id uuid
  generated always as (case when kind = 'creator' then record_id end) stored;
comment on column public.bukku_links.creator_id is 'derived: the creator a creator link names, generated from kind and record_id';
alter table public.bukku_links drop constraint if exists bukku_links_creator_id_fkey;
alter table public.bukku_links add constraint bukku_links_creator_id_fkey
  foreign key (creator_id) references public.creators (id) on delete cascade not valid;
create index if not exists bukku_links_creator_id_idx on public.bukku_links (creator_id) where creator_id is not null;
alter table public.bukku_links add column if not exists entity_id uuid
  generated always as (case when kind = 'entity' then record_id end) stored;
comment on column public.bukku_links.entity_id is 'derived: the entity a entity link names, generated from kind and record_id';
alter table public.bukku_links drop constraint if exists bukku_links_entity_id_fkey;
alter table public.bukku_links add constraint bukku_links_entity_id_fkey
  foreign key (entity_id) references public.billing_entities (id) on delete cascade not valid;
create index if not exists bukku_links_entity_id_idx on public.bukku_links (entity_id) where entity_id is not null;
alter table public.bukku_links add column if not exists member_id uuid
  generated always as (case when kind = 'member' then record_id end) stored;
comment on column public.bukku_links.member_id is 'derived: the member a member link names, generated from kind and record_id';
alter table public.bukku_links drop constraint if exists bukku_links_member_id_fkey;
alter table public.bukku_links add constraint bukku_links_member_id_fkey
  foreign key (member_id) references public.team_members (id) on delete cascade not valid;
create index if not exists bukku_links_member_id_idx on public.bukku_links (member_id) where member_id is not null;

-- bukku_links_gone
alter table public.bukku_links_gone add column if not exists client_id uuid
  generated always as (case when kind = 'client' then record_id end) stored;
comment on column public.bukku_links_gone.client_id is 'derived: the client a client link names, generated from kind and record_id';
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_client_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_client_id_fkey
  foreign key (client_id) references public.clients (id) on delete cascade not valid;
create index if not exists bukku_links_gone_client_id_idx on public.bukku_links_gone (client_id) where client_id is not null;
alter table public.bukku_links_gone add column if not exists supplier_id uuid
  generated always as (case when kind = 'supplier' then record_id end) stored;
comment on column public.bukku_links_gone.supplier_id is 'derived: the supplier a supplier link names, generated from kind and record_id';
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_supplier_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers (id) on delete cascade not valid;
create index if not exists bukku_links_gone_supplier_id_idx on public.bukku_links_gone (supplier_id) where supplier_id is not null;
alter table public.bukku_links_gone add column if not exists creator_id uuid
  generated always as (case when kind = 'creator' then record_id end) stored;
comment on column public.bukku_links_gone.creator_id is 'derived: the creator a creator link names, generated from kind and record_id';
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_creator_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_creator_id_fkey
  foreign key (creator_id) references public.creators (id) on delete cascade not valid;
create index if not exists bukku_links_gone_creator_id_idx on public.bukku_links_gone (creator_id) where creator_id is not null;
alter table public.bukku_links_gone add column if not exists entity_id uuid
  generated always as (case when kind = 'entity' then record_id end) stored;
comment on column public.bukku_links_gone.entity_id is 'derived: the entity a entity link names, generated from kind and record_id';
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_entity_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_entity_id_fkey
  foreign key (entity_id) references public.billing_entities (id) on delete cascade not valid;
create index if not exists bukku_links_gone_entity_id_idx on public.bukku_links_gone (entity_id) where entity_id is not null;
alter table public.bukku_links_gone add column if not exists member_id uuid
  generated always as (case when kind = 'member' then record_id end) stored;
comment on column public.bukku_links_gone.member_id is 'derived: the member a member link names, generated from kind and record_id';
alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_member_id_fkey;
alter table public.bukku_links_gone add constraint bukku_links_gone_member_id_fkey
  foreign key (member_id) references public.team_members (id) on delete cascade not valid;
create index if not exists bukku_links_gone_member_id_idx on public.bukku_links_gone (member_id) where member_id is not null;

-- bukku_send_claims
alter table public.bukku_send_claims add column if not exists client_id uuid
  generated always as (case when kind = 'client' then record_id end) stored;
comment on column public.bukku_send_claims.client_id is 'derived: the client a client link names, generated from kind and record_id';
alter table public.bukku_send_claims drop constraint if exists bukku_send_claims_client_id_fkey;
alter table public.bukku_send_claims add constraint bukku_send_claims_client_id_fkey
  foreign key (client_id) references public.clients (id) on delete cascade not valid;
create index if not exists bukku_send_claims_client_id_idx on public.bukku_send_claims (client_id) where client_id is not null;
alter table public.bukku_send_claims add column if not exists supplier_id uuid
  generated always as (case when kind = 'supplier' then record_id end) stored;
comment on column public.bukku_send_claims.supplier_id is 'derived: the supplier a supplier link names, generated from kind and record_id';
alter table public.bukku_send_claims drop constraint if exists bukku_send_claims_supplier_id_fkey;
alter table public.bukku_send_claims add constraint bukku_send_claims_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers (id) on delete cascade not valid;
create index if not exists bukku_send_claims_supplier_id_idx on public.bukku_send_claims (supplier_id) where supplier_id is not null;
alter table public.bukku_send_claims add column if not exists creator_id uuid
  generated always as (case when kind = 'creator' then record_id end) stored;
comment on column public.bukku_send_claims.creator_id is 'derived: the creator a creator link names, generated from kind and record_id';
alter table public.bukku_send_claims drop constraint if exists bukku_send_claims_creator_id_fkey;
alter table public.bukku_send_claims add constraint bukku_send_claims_creator_id_fkey
  foreign key (creator_id) references public.creators (id) on delete cascade not valid;
create index if not exists bukku_send_claims_creator_id_idx on public.bukku_send_claims (creator_id) where creator_id is not null;
alter table public.bukku_send_claims add column if not exists entity_id uuid
  generated always as (case when kind = 'entity' then record_id end) stored;
comment on column public.bukku_send_claims.entity_id is 'derived: the entity a entity link names, generated from kind and record_id';
alter table public.bukku_send_claims drop constraint if exists bukku_send_claims_entity_id_fkey;
alter table public.bukku_send_claims add constraint bukku_send_claims_entity_id_fkey
  foreign key (entity_id) references public.billing_entities (id) on delete cascade not valid;
create index if not exists bukku_send_claims_entity_id_idx on public.bukku_send_claims (entity_id) where entity_id is not null;
alter table public.bukku_send_claims add column if not exists member_id uuid
  generated always as (case when kind = 'member' then record_id end) stored;
comment on column public.bukku_send_claims.member_id is 'derived: the member a member link names, generated from kind and record_id';
alter table public.bukku_send_claims drop constraint if exists bukku_send_claims_member_id_fkey;
alter table public.bukku_send_claims add constraint bukku_send_claims_member_id_fkey
  foreign key (member_id) references public.team_members (id) on delete cascade not valid;
create index if not exists bukku_send_claims_member_id_idx on public.bukku_send_claims (member_id) where member_id is not null;

/* Each key validated where no row names a record gone. */
do $blk$
declare k record; v_clean boolean;
begin
  for k in select c.conrelid::regclass::text as t, c.conname, a.attname as col, c.confrelid::regclass::text as target
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and not c.convalidated
              and c.conrelid in ('public.bukku_links'::regclass, 'public.bukku_links_gone'::regclass, 'public.bukku_send_claims'::regclass) loop
    execute format('select not exists (select 1 from %s x where x.%I is not null and not exists (select 1 from %s y where y.id = x.%I))',
                   k.t, k.col, k.target, k.col) into strict v_clean;
    if v_clean then execute format('alter table %s validate constraint %I', k.t, k.conname); end if;
  end loop;
end $blk$;

-- END OF BUKKU LINK KEYS -----------------------------------------------------

select public.functions_tidy();
