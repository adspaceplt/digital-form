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

do $blk$
declare
  t text;
  k record;
  v_clean boolean;
begin
  foreach t in array array['bukku_links', 'bukku_links_gone', 'bukku_send_claims'] loop
    for k in select * from (values ('client', 'client_id', 'clients'), ('supplier', 'supplier_id', 'suppliers'),
                                   ('creator', 'creator_id', 'creators'), ('entity', 'entity_id', 'billing_entities'),
                                   ('member', 'member_id', 'team_members')) v (kind, col, target) loop
      execute format('alter table public.%I add column if not exists %I uuid generated always as '
                     || '(case when kind = %L then record_id end) stored', t, k.col, k.kind);
      execute format('comment on column public.%I.%I is %L', t, k.col,
                     'derived: the ' || k.kind || ' a ' || k.kind || ' link names, generated from kind and record_id');
      if not exists (select 1 from pg_constraint c where c.conname = t || '_' || k.col || '_fkey'
                      and c.conrelid = ('public.' || t)::regclass) then
        execute format('alter table public.%I add constraint %I foreign key (%I) references public.%I (id) '
                       || 'on delete cascade not valid', t, t || '_' || k.col || '_fkey', k.col, k.target);
      end if;
      execute format('select not exists (select 1 from public.%I x where x.%I is not null '
                     || 'and not exists (select 1 from public.%I y where y.id = x.%I))', t, k.col, k.target, k.col)
        into strict v_clean;
      if v_clean then
        execute format('alter table public.%I validate constraint %I', t, t || '_' || k.col || '_fkey');
      end if;
      execute format('create index if not exists %I on public.%I (%I) where %I is not null',
                     t || '_' || k.col || '_idx', t, k.col, k.col);
    end loop;
  end loop;
end $blk$;

-- END OF BUKKU LINK KEYS -----------------------------------------------------

select public.functions_tidy();
