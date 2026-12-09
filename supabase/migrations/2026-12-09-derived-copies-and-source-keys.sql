-- DERIVED COPIES AND SOURCE KEYS (2026-12-09): a client's industry name and a
-- service line's tax code are copies of their id alone; a client's and a
-- candidate's source are held to the list by a foreign key
--
-- WHY (audit 1, release 7, approved by QR 2026-12-08): `clients.industry`
-- stands beside `industry_id` and `client_services.tax_code` beside
-- `tax_code_id`. Each is stamped from its id, but a name or code written
-- alone that names no row was kept as typed with no id, a copy linked to
-- nothing. `clients.source` and `hiring_candidates.source` were held to
-- `sources` by triggers alone, not by the database's own key. Live on
-- 2026-12-09: no unlinked copy, no drift, no source outside the list.
--
-- WHAT:
--   * `client_industry_id_stamp`: a name naming no industry is refused,
--     `bad-industry` (the public quotation form already refuses it so).
--   * `client_services_tax_code_id_stamp`: a code naming no tax code is
--     stored as not set (it already priced as none: a line's rate is read by
--     its id), so a quotation carrying a code since deleted is still taken.
--     Every page writes the id.
--   * Both text columns carry the marker `derived:` in their comment: a
--     snapshot of the id written by the stamp alone, never typed.
--   * `clients.source_area` and `hiring_candidates.source_area`: a generated
--     column naming the record's area; `(source_area, source)` references
--     `sources (area, key)`, on update restrict, on delete restrict (a key
--     never changes; a source a record holds is never deleted). Added not
--     valid, then validated. `source_held` and `sources_guard` stay before
--     the key, so a page still meets `bad-source` and `in-use`.
--   * `source_held`: a client's blank source is stored as not set (null),
--     never as an empty word the key would refuse.
--
-- ORDER: this file alone; no page changes. An open tab meets nothing new.
--
-- ROLLBACK:
--   alter table public.clients drop constraint if exists clients_source_fkey;
--   alter table public.hiring_candidates drop constraint if exists hiring_candidates_source_fkey;
--   alter table public.clients drop column if exists source_area;
--   alter table public.hiring_candidates drop column if exists source_area;
--   comment on column public.clients.industry is null;
--   comment on column public.client_services.tax_code is null;
--   (restore the three functions from 2026-11-28-lookups-by-id.sql and
--    2026-12-07-sources.sql)
-- Safe to run twice.

/* A client's industry: the id leads, the name its snapshot; a name naming
   no industry is refused. */
create or replace function public.client_industry_id_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.industries;
  v_low text := lower(btrim(coalesce(new.industry, '')));
begin
  if tg_op = 'UPDATE' and new.industry is not distinct from old.industry
     and new.industry_id is not distinct from old.industry_id then
    return new;
  end if;
  if new.industry_id is not null then
    select * into v from public.industries i where i.id = new.industry_id;
    if tg_op = 'INSERT' or new.industry_id is distinct from old.industry_id
       or lower(btrim(coalesce(new.industry, ''))) is not distinct from lower(v.name) then
      new.industry := coalesce(v.name, new.industry);
      return new;
    end if;
  elsif tg_op = 'UPDATE' and old.industry_id is not null then
    new.industry := null;
    return new;
  end if;
  if nullif(btrim(coalesce(new.industry, '')), '') is null then
    new.industry := null;
    new.industry_id := null;
    return new;
  end if;
  /* The one place a name finds its industry: a name written alone. */
  select * into v from public.industries i where lower(i.name) = v_low;
  if v.id is null then
    raise exception 'bad-industry' using errcode = '23514';
  end if;
  new.industry_id := v.id;
  new.industry := v.name;
  return new;
end $$;
revoke all on function public.client_industry_id_stamp() from public, anon, authenticated;

/* A service line's tax code: the id leads, the code its snapshot; a code
   naming no tax code is not set. */
create or replace function public.client_services_tax_code_id_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v public.tax_codes;
begin
  if tg_op = 'UPDATE' and new.tax_code is not distinct from old.tax_code
     and new.tax_code_id is not distinct from old.tax_code_id then
    return new;
  end if;
  if new.tax_code_id is not null and (tg_op = 'INSERT' or new.tax_code_id is distinct from old.tax_code_id) then
    select * into v from public.tax_codes t where t.id = new.tax_code_id;
    new.tax_code := v.code;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.tax_code_id is null and old.tax_code_id is not null then
    new.tax_code := null;
    return new;
  end if;
  if nullif(btrim(coalesce(new.tax_code, '')), '') is null then
    new.tax_code := null;
    new.tax_code_id := null;
    return new;
  end if;
  /* A code naming no tax code prices as none (a line's rate is read by its
     id), so it is stored as not set, never as words linked to nothing. */
  select * into v from public.tax_codes t where t.code = nullif(btrim(coalesce(new.tax_code, '')), '');
  new.tax_code_id := v.id;
  new.tax_code := v.code;
  return new;
end $$;
revoke all on function public.client_services_tax_code_id_stamp() from public, anon, authenticated;

comment on column public.clients.industry is
  'derived: the name of industry_id, written by client_industry_id_stamp alone';
comment on column public.client_services.tax_code is
  'derived: the code of tax_code_id, written by client_services_tax_code_id_stamp alone';

/* A source written must be a key of its area's list; a client's blank
   source is not set. */
create or replace function public.source_held()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_argv[0] = 'clients' and btrim(coalesce(new.source, '')) = '' then
    new.source := null;
  end if;
  if coalesce(new.source, '') <> ''
     and (tg_op = 'INSERT' or new.source is distinct from old.source)
     and not exists (select 1 from public.sources s where s.area = tg_argv[0] and s.key = new.source) then
    raise exception 'bad-source' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.source_held() from public, anon, authenticated;

/* The database's own key from a record's source to its area's list. */
alter table public.clients add column if not exists source_area text
  generated always as ('clients'::text) stored;
alter table public.hiring_candidates add column if not exists source_area text
  generated always as ('hiring'::text) stored;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_source_fkey') then
    alter table public.clients add constraint clients_source_fkey
      foreign key (source_area, source) references public.sources (area, key)
      on update restrict on delete restrict not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hiring_candidates_source_fkey') then
    alter table public.hiring_candidates add constraint hiring_candidates_source_fkey
      foreign key (source_area, source) references public.sources (area, key)
      on update restrict on delete restrict not valid;
  end if;
end $$;
alter table public.clients validate constraint clients_source_fkey;
alter table public.hiring_candidates validate constraint hiring_candidates_source_fkey;

-- END OF DERIVED COPIES AND SOURCE KEYS

select public.functions_tidy();
