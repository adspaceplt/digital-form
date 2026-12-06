-- ===========================================================================
-- COMPANY ASSETS, RELEASE 1 (2026-12-05)
-- ===========================================================================
-- WHY: the user approved Company assets from the mockups on 2026-12-05
-- (docs/ASSETS-PLAN.md, release 1): a register of what the company owns,
-- who holds it, and the colleague's own acknowledgement of the asset
-- terms. Shared-gear loans by QR sheet are the release straight after (the
-- user, 2026-12-05); damage, decisions, deductions, repairs, disposal and
-- the yearly check are release 2.
-- LAYERS (DESIGN.md §7): an asset links its type and supplier by id, an
-- assignment its asset and colleague by id, the colleague's name a
-- snapshot beside it (layer 1); the reference is the agency's numbering
-- (`id_formats` `asset`, layer 2); the asset terms are a template (kind
-- `asset-terms`, English and 中文, versioned, layer 3); the register feeds
-- a colleague's Onboarding and My records (layer 4, docs/MAP.md §B).
-- WHAT IT CHANGES
--   * `asset_types` (name, group, useful life in years or none), seeded
--     once into an empty table; edited in Settings › Assets at Business
--     settings (`asset_type_save`), deleted at Full control where no asset
--     names it (`asset_type_delete`, `in-use`). The `gear` group is shared
--     gear, what the loans release lends.
--   * `assets`: reference `AST-0001` (`id_formats` `asset`, AST, 4 digits,
--     a running count; `id_format_set` and `id_formats_list` take it as
--     Asset numbers), type, name, serial, location, condition, supplier,
--     purchase date, cost, warranty end, Bukku bill and a note. Status is
--     derived on every read, never stored: Available, Assigned. Current
--     value is straight line over the type's useful life from the cost, by
--     whole months (`asset_value`).
--   * `asset_assignments`: an asset handed to a colleague (on, by, condition,
--     optional due back), the terms version they acknowledged and when, and
--     its return (on, by, condition, what is wrong).
--   * `asset_files`: a receipt, photos, a handover or return photo, private
--     under `private/assets/{asset}/` (sign-upload `asset`, sign-download
--     `asset`); removed softly and brought back, never deleted from S3.
--   * `asset_terms_acks`: which version of the asset terms each colleague
--     acknowledged. The terms are `asset.terms` in the template store.
--   * Every read and write is a function (no table is readable): Team ›
--     Assets at `team.assets` (a tab part of Team: View reads, Edit adds,
--     assigns and receives, Full control deletes), a colleague's own behind
--     My records' proof (`mine_gate('assets')`).
--   * Bell notices (no email): `asset.issued` and `asset.terms` (each to
--     acknowledge), `asset.return_due` (the day before a due back day),
--     `asset.returned`. pg_cron `asset-due`, 09:07 MYT, sends the due ones
--     and the terms a colleague holding an asset has not acknowledged.
--   * Onboarding reads the register: `onboarding_get` answers the
--     colleague's assets from it; the rows of `team_onboarding.assets` are
--     moved into the register once (the column is kept, read by nothing);
--     `onboarding_assets_save` refuses `moved`; an Exit tick is refused
--     `assets-held` while the colleague holds an asset.
--   * The team reminders' acknowledge items take `asset.issued` and
--     `asset.terms` (`team_mail_ack_kinds`).
--   * `activity_section` files `asset.*` under Team; `delete_kinds` takes
--     `asset_delete` and `asset_type_delete`.
-- ORDER: this file first (an open tab of the pages before it meets the
-- Onboarding list read from the register in the old shape's keys, and an
-- old Save of that list is refused `moved`, said as Not saved), then the
-- two edge functions (sign-upload, sign-download: a new purpose each, the
-- old ones unchanged), then the pages. A failed run leaves the database as
-- it was (one transaction). Safe to run twice.
-- ROLLBACK (in order): unschedule `asset-due`; drop the functions this
-- file creates (asset_*, assets_*, onboarding_assets_of); run
-- `id_format_set`, `id_formats_list`, `onboarding_get`, `onboarding_tick`,
-- `onboarding_assets_save`, `activity_section`, `template_fields` and
-- `template_fields_all` from their definitions before this banner; delete
-- from delete_kinds where kind in ('rpc:asset_delete',
-- 'rpc:asset_type_delete'); delete from team_mail_ack_kinds where kind in
-- ('asset.issued', 'asset.terms'); delete from id_formats where kind = 'asset'
-- and restore `id_formats_kind_check`; drop the five tables (asset_files,
-- asset_terms_acks, asset_assignments, assets, asset_types). The moved
-- Onboarding rows are still in `team_onboarding.assets`. The terms' two
-- template rows are kept by templates_guard.
-- ===========================================================================

-- COMPANY ASSETS -------------------------------------------------------------

create table if not exists public.asset_types (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  grp        text not null default 'other' check (grp in ('device', 'gear', 'access', 'other')),
  life_years int check (life_years between 1 and 30),
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists asset_types_name_idx on public.asset_types (lower(btrim(name)));
alter table public.asset_types enable row level security;
revoke all on table public.asset_types from public, anon, authenticated;

create table if not exists public.assets (
  id             uuid primary key default gen_random_uuid(),
  ref            text not null unique,
  type_id        uuid not null references public.asset_types(id) on delete restrict,
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  serial         text check (char_length(serial) <= 80),
  location       text check (char_length(location) <= 120),
  condition      text not null default 'good' check (condition in ('new', 'good', 'fair', 'damaged')),
  supplier_id    uuid references public.suppliers(id) on delete set null,
  purchased_on   date,
  cost           numeric(12, 2) check (cost >= 0 and cost < 10000000),
  warranty_until date,
  bukku_bill     text check (char_length(bukku_bill) <= 40),
  note           text check (char_length(note) <= 2000),
  made_by        text,
  made_by_id     uuid references public.team_members(id) on delete set null,
  updated_by     text,
  updated_by_id  uuid references public.team_members(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists assets_type_idx on public.assets (type_id);
alter table public.assets enable row level security;
revoke all on table public.assets from public, anon, authenticated;
drop trigger if exists whom_ids on public.assets;
create trigger whom_ids before insert or update on public.assets
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'updated_by', 'updated_by_id');

create table if not exists public.asset_assignments (
  id               uuid primary key default gen_random_uuid(),
  asset_id         uuid not null references public.assets(id) on delete restrict,
  member_id        uuid references public.team_members(id) on delete set null,
  member_name      text not null,
  handed_on        date not null,
  handed_by        text,
  handed_by_id     uuid references public.team_members(id) on delete set null,
  condition        text not null default 'good' check (condition in ('new', 'good', 'fair', 'damaged')),
  due_back         date,
  terms_version    int,
  acked_at         timestamptz,
  returned_on      date,
  received_by      text,
  received_by_id   uuid references public.team_members(id) on delete set null,
  return_condition text check (return_condition in ('good', 'fair', 'damaged', 'missing')),
  return_note      text check (char_length(return_note) <= 2000),
  returned_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint asset_assignments_back_check check (returned_on is null or returned_on >= handed_on),
  constraint asset_assignments_due_check check (due_back is null or due_back >= handed_on)
);
create unique index if not exists asset_assignments_open_idx on public.asset_assignments (asset_id) where returned_on is null;
create index if not exists asset_assignments_member_idx on public.asset_assignments (member_id, handed_on desc);
alter table public.asset_assignments enable row level security;
revoke all on table public.asset_assignments from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_assignments;
create trigger whom_ids before insert or update on public.asset_assignments
  for each row execute function public.whom_ids('handed_by', 'handed_by_id', 'received_by', 'received_by_id');

create table if not exists public.asset_files (
  id             uuid primary key default gen_random_uuid(),
  asset_id       uuid not null references public.assets(id) on delete cascade,
  assignment_id  uuid references public.asset_assignments(id) on delete set null,
  kind           text not null check (kind in ('receipt', 'photo', 'handover', 'return')),
  key            text not null unique check (key ~ '^private/assets/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|pdf)$'),
  name           text not null check (char_length(name) between 1 and 160),
  size           bigint check (size > 0),
  made_by        text,
  made_by_id     uuid references public.team_members(id) on delete set null,
  removed_at     timestamptz,
  removed_by     text,
  removed_by_id  uuid references public.team_members(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists asset_files_asset_idx on public.asset_files (asset_id, created_at);
alter table public.asset_files enable row level security;
revoke all on table public.asset_files from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_files;
create trigger whom_ids before insert or update on public.asset_files
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'removed_by', 'removed_by_id');

create table if not exists public.asset_terms_acks (
  member_id uuid not null references public.team_members(id) on delete cascade,
  version   int not null check (version > 0),
  acked_at  timestamptz not null default now(),
  primary key (member_id, version)
);
alter table public.asset_terms_acks enable row level security;
revoke all on table public.asset_terms_acks from public, anon, authenticated;

/* The types the user kept (2026-12-05), seeded once into an empty table. */
insert into public.asset_types (name, grp, life_years, sort)
select x.name, x.grp, x.life, x.sort
  from (values ('Laptop', 'device', 4, 1), ('Desktop', 'device', 4, 2), ('Monitor', 'device', 5, 3),
               ('Phone', 'device', 3, 4), ('Tablet', 'device', 3, 5), ('Other device', 'device', 3, 6),
               ('Camera and gear', 'gear', 5, 7), ('Microphone', 'gear', 5, 8), ('Lighting', 'gear', 5, 9),
               ('Access card', 'access', null, 10), ('Key', 'access', null, 11), ('Parking bay', 'access', null, 12),
               ('Namecard', 'other', null, 13), ('Folder', 'other', null, 14), ('Other', 'other', null, 15)) x(name, grp, life, sort)
 where not exists (select 1 from public.asset_types);

/* Asset numbers beside the others (Settings › Numbering): AST-0001. */
/* Restated only while it lacks 'asset': a re-run never narrows a check a
   later band widened, and an earlier band adds it not valid. */
do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''asset''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset')) not valid;
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values ('asset', 'AST', 4, 1)
on conflict (kind) do nothing;

/* The asset terms, version 1 (English and 中文), live from 5 Dec 2026. */
insert into public.templates (key, kind, language, version, subject, body, status, effective_from)
select x.key, 'asset-terms', x.lang, 1, x.subject, x.body, 'live', date '2026-12-05'
  from (values
    ('asset.terms', 'en', 'Asset terms', $t$Every asset handed to you remains the property of {agency}.

Use it for work, keep it secure and take reasonable care of it.

Tell HR as soon as an asset is damaged, lost or stolen.

Do not lend, sell or alter an asset, or install unlicensed software on it.

Return each asset when asked, and on your last working day, in the condition it was handed over, apart from fair wear.

Where an asset is damaged or lost through negligence, you may be asked to pay towards its repair or its current value, and only with your written consent.$t$),
    ('asset.terms', 'zh', '资产条款', $t$交予您的每一项资产，始终属于{agency}所有。

请将资产用于工作，妥善保管，并合理爱护。

资产如有损坏、遗失或被盗，请立即告知人事部。

请勿出借、出售或改装资产，亦不得在其中安装未经授权的软件。

在公司要求时及您最后一个工作日，请按交付时的状况归还每一项资产，正常损耗除外。

如资产因疏忽而损坏或遗失，公司可能要求您承担部分维修费用或其现值，惟须事先取得您的书面同意。$t$)) x(key, lang, subject, body)
 where not exists (select 1 from public.templates t where t.key = x.key and t.language = x.lang);

/* Who may work the register: Team › Assets at a level. */
create or replace function public.assets_may(p_level text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.allowed('team.assets', p_level)
$$;
revoke all on function public.assets_may(text) from public, anon, authenticated;

/* The next reference, AST-0001, taken under the row's lock; a reference
   already held is passed over. */
create or replace function public.asset_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v text;
begin
  select * into f from public.id_formats x where x.kind = 'asset' for update;
  if f.kind is null or f.prefix is null then return null; end if;
  loop
    v := f.prefix || '-' || lpad(f.next_no::text, greatest(f.width, length(f.next_no::text)), '0');
    f.next_no := f.next_no + 1;
    exit when not exists (select 1 from public.assets a where upper(a.ref) = upper(v));
  end loop;
  update public.id_formats set next_no = f.next_no where kind = 'asset';
  return v;
end $$;
revoke all on function public.asset_ref_take() from public, anon, authenticated;

/* Current value: straight line from the cost over the type's useful life,
   by whole months since the purchase; none where the type has no life. */
create or replace function public.asset_value(p_cost numeric, p_from date, p_life int, p_at date)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_cost is null or p_life is null then null
    when p_from is null or p_from >= p_at then p_cost
    else round(greatest(0, p_cost * (1 - ((extract(year from age(p_at, p_from)) * 12 + extract(month from age(p_at, p_from)))
                                           / (p_life * 12.0)))), 2)
  end
$$;
revoke all on function public.asset_value(numeric, date, int, date) from public, anon, authenticated;

/* The asset terms in force today: their version (English's) and words. */
create or replace function public.asset_terms_now()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  e public.templates;
  z public.templates;
begin
  e := public.template_in_force('asset.terms', 'en', v_today);
  z := public.template_in_force('asset.terms', 'zh', v_today);
  if e.id is null then return null; end if;
  return jsonb_build_object('version', e.version, 'from', e.effective_from,
    'en', public.agency_fill(e.body), 'zh', case when z.id is not null then public.agency_fill(z.body) end);
end $$;
revoke all on function public.asset_terms_now() from public, anon, authenticated;

/* One asset as every list reads it: its type, value today, derived status
   and who holds it. */
create or replace function public.asset_json(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  a public.assets;
  t public.asset_types;
  h public.asset_assignments;
  v_state text;
begin
  select * into a from public.assets x where x.id = p_id;
  if a.id is null then return null; end if;
  select * into t from public.asset_types x where x.id = a.type_id;
  select * into h from public.asset_assignments x where x.asset_id = a.id and x.returned_on is null;
  v_state := case when h.id is not null then 'assigned' else 'available' end;
  return jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'serial', a.serial, 'location', a.location,
    'condition', a.condition, 'type_id', a.type_id, 'type', t.name, 'grp', t.grp, 'life', t.life_years,
    'supplier_id', a.supplier_id, 'supplier', (select s.name from public.suppliers s where s.id = a.supplier_id),
    'purchased_on', a.purchased_on, 'cost', a.cost, 'warranty_until', a.warranty_until, 'bukku_bill', a.bukku_bill,
    'note', a.note, 'value', public.asset_value(a.cost, a.purchased_on, t.life_years, v_today), 'state', v_state,
    'made_by', a.made_by, 'made_by_id', a.made_by_id, 'created_at', a.created_at, 'updated_at', a.updated_at,
    'holder', case when h.id is not null then jsonb_build_object('id', h.id, 'member_id', h.member_id, 'name', h.member_name,
      'since', h.handed_on, 'due_back', h.due_back, 'acked_at', h.acked_at, 'terms_version', h.terms_version) end,
    'used', exists (select 1 from public.asset_assignments x where x.asset_id = a.id));
end $$;
revoke all on function public.asset_json(uuid) from public, anon, authenticated;

create or replace function public.asset_assignment_json(h public.asset_assignments)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', h.id, 'asset_id', h.asset_id, 'ref', a.ref, 'asset', a.name, 'type', t.name,
    'member_id', h.member_id, 'name', h.member_name, 'handed_on', h.handed_on, 'handed_by', h.handed_by,
    'condition', h.condition, 'due_back', h.due_back, 'terms_version', h.terms_version, 'acked_at', h.acked_at,
    'returned_on', h.returned_on, 'received_by', h.received_by, 'return_condition', h.return_condition,
    'return_note', h.return_note, 'created_at', h.created_at)
    from public.assets a join public.asset_types t on t.id = a.type_id where a.id = h.asset_id
$$;
revoke all on function public.asset_assignment_json(public.asset_assignments) from public, anon, authenticated;

/* The colleagues an asset may be handed to: active, not removed, not a
   shared account. */
create or replace function public.asset_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]'::jsonb)
    from public.team_members t where t.active and t.removed_at is null and not coalesce(t.system, false)
$$;
revoke all on function public.asset_people() from public, anon, authenticated;

/* Team › Assets: the register and what the sheets choose from. */
create or replace function public.assets_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true,
    'rows', coalesce((select jsonb_agg(public.asset_json(a.id) order by t.sort, lower(a.name), a.ref)
                        from public.assets a join public.asset_types t on t.id = a.type_id), '[]'::jsonb),
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'grp', t.grp, 'life', t.life_years)
                                order by t.sort, lower(t.name)) from public.asset_types t), '[]'::jsonb),
    'people', public.asset_people(),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name))
                             from public.suppliers s where s.status <> 'inactive'), '[]'::jsonb),
    'terms', (select jsonb_build_object('version', (public.asset_terms_now() ->> 'version')::int)),
    'next_ref', (select f.prefix || '-' || lpad(f.next_no::text, greatest(f.width, length(f.next_no::text)), '0')
                   from public.id_formats f where f.kind = 'asset'));
end $$;
revoke all on function public.assets_list() from public, anon;
grant execute on function public.assets_list() to authenticated;

/* One asset's record: the asset, its holders and files. */
create or replace function public.asset_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  v := public.asset_json(p_id);
  if v is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'row', v,
    'assignments', coalesce((select jsonb_agg(public.asset_assignment_json(h) order by h.handed_on desc, h.created_at desc)
                               from public.asset_assignments h where h.asset_id = p_id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'size', f.size,
                                'assignment_id', f.assignment_id, 'made_by', f.made_by,
                                'created_at', f.created_at, 'removed_at', f.removed_at) order by f.created_at)
                         from public.asset_files f where f.asset_id = p_id), '[]'::jsonb));
end $$;
revoke all on function public.asset_get(uuid) from public, anon;
grant execute on function public.asset_get(uuid) to authenticated;

/* Add or edit an asset. Every value is checked before anything is written;
   an edit is made over the row as read. */
create or replace function public.asset_save(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  pl  jsonb := coalesce(p_values, '{}'::jsonb);
  a   public.assets;
  v_type uuid;
  v_name text := btrim(coalesce(pl->>'name', ''));
  v_serial text := nullif(btrim(coalesce(pl->>'serial', '')), '');
  v_loc text := nullif(btrim(coalesce(pl->>'location', '')), '');
  v_cond text := coalesce(nullif(pl->>'condition', ''), 'good');
  v_sup uuid;
  v_bought date;
  v_warranty date;
  v_cost numeric;
  v_bill text := nullif(btrim(coalesce(pl->>'bukku_bill', '')), '');
  v_note text := nullif(btrim(coalesce(pl->>'note', '')), '');
  v_ref text;
  v_moved text[] := '{}';
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if p_id is not null then
    select * into a from public.assets x where x.id = p_id for update;
    if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if p_expected is not null and a.updated_at is distinct from p_expected then
      return jsonb_build_object('error', 'stale', 'row', public.asset_json(a.id));
    end if;
  end if;
  if coalesce(pl->>'type_id', '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-type'); end if;
  select t.id into v_type from public.asset_types t where t.id = (pl->>'type_id')::uuid;
  if v_type is null then return jsonb_build_object('error', 'bad-type'); end if;
  if char_length(v_name) not between 1 and 120 then return jsonb_build_object('error', 'bad-name'); end if;
  if char_length(coalesce(v_serial, '')) > 80 then return jsonb_build_object('error', 'too-long', 'field', 'serial', 'max', 80); end if;
  if char_length(coalesce(v_loc, '')) > 120 then return jsonb_build_object('error', 'too-long', 'field', 'location', 'max', 120); end if;
  if char_length(coalesce(v_bill, '')) > 40 then return jsonb_build_object('error', 'too-long', 'field', 'bukku_bill', 'max', 40); end if;
  if char_length(coalesce(v_note, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 2000); end if;
  if v_cond not in ('new', 'good', 'fair', 'damaged') then return jsonb_build_object('error', 'bad-condition'); end if;
  if coalesce(pl->>'supplier_id', '') <> '' then
    if pl->>'supplier_id' !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-supplier'); end if;
    select s.id into v_sup from public.suppliers s where s.id = (pl->>'supplier_id')::uuid;
    if v_sup is null then return jsonb_build_object('error', 'bad-supplier'); end if;
  end if;
  begin
    v_bought := nullif(pl->>'purchased_on', '')::date;
    v_warranty := nullif(pl->>'warranty_until', '')::date;
  exception when others then return jsonb_build_object('error', 'bad-date');
  end;
  if v_bought is not null and (v_bought < date '1990-01-01' or v_bought > (now() at time zone public.agency_tz())::date) then
    return jsonb_build_object('error', 'bad-date', 'field', 'purchased_on');
  end if;
  if v_warranty is not null and (v_warranty > date '2099-12-31' or (v_bought is not null and v_warranty < v_bought)) then
    return jsonb_build_object('error', 'bad-date', 'field', 'warranty_until');
  end if;
  if coalesce(pl->>'cost', '') <> '' then
    if jsonb_typeof(pl->'cost') <> 'number' or (pl->>'cost')::numeric < 0 or (pl->>'cost')::numeric >= 10000000
       or round((pl->>'cost')::numeric, 2) <> (pl->>'cost')::numeric then
      return jsonb_build_object('error', 'bad-cost');
    end if;
    v_cost := (pl->>'cost')::numeric;
  end if;
  if p_id is null then
    v_ref := public.asset_ref_take();
    if v_ref is null then return jsonb_build_object('error', 'no-number'); end if;
    insert into public.assets (ref, type_id, name, serial, location, condition, supplier_id, purchased_on, cost, warranty_until,
                               bukku_bill, note, made_by, made_by_id, updated_by, updated_by_id)
    values (v_ref, v_type, v_name, v_serial, v_loc, v_cond, v_sup, v_bought, v_cost, v_warranty, v_bill, v_note,
            me.name, me.id, me.name, me.id)
    returning * into a;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.added', a.ref, a.name || ' added');
    return jsonb_build_object('ok', true, 'id', a.id, 'row', public.asset_json(a.id));
  end if;
  v_moved := array_remove(array[
    case when v_name is distinct from a.name then 'name' end,
    case when v_type is distinct from a.type_id then 'type' end,
    case when v_serial is distinct from a.serial then 'serial' end,
    case when v_loc is distinct from a.location then 'location' end,
    case when v_cond is distinct from a.condition then 'condition' end,
    case when v_sup is distinct from a.supplier_id then 'supplier' end,
    case when v_bought is distinct from a.purchased_on then 'purchased' end,
    case when v_cost is distinct from a.cost then 'cost' end,
    case when v_warranty is distinct from a.warranty_until then 'warranty' end,
    case when v_bill is distinct from a.bukku_bill then 'Bukku bill' end,
    case when v_note is distinct from a.note then 'note' end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true, 'same', true, 'id', a.id, 'row', public.asset_json(a.id)); end if;
  update public.assets
     set type_id = v_type, name = v_name, serial = v_serial, location = v_loc, condition = v_cond, supplier_id = v_sup,
         purchased_on = v_bought, cost = v_cost, warranty_until = v_warranty, bukku_bill = v_bill, note = v_note,
         updated_by = me.name, updated_by_id = me.id, updated_at = now()
   where id = a.id returning * into a;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.edited', a.ref, a.name || ': ' || array_to_string(v_moved, ', ') || ' changed');
  return jsonb_build_object('ok', true, 'id', a.id, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_save(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_save(uuid, jsonb, timestamptz) to authenticated;

/* Delete: an asset nothing names (never handed over), its
   reference typed back, at Team › Assets Full control. One with history is
   kept. Its files' rows go with it; the files stay in S3. */
create or replace function public.asset_delete(p_id uuid, p_ref text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  a  public.assets;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets x where x.id = p_id for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if upper(btrim(coalesce(p_ref, ''))) <> upper(a.ref) then return jsonb_build_object('error', 'mismatch'); end if;
  if exists (select 1 from public.asset_assignments x where x.asset_id = a.id) then
    return jsonb_build_object('error', 'in-use');
  end if;
  delete from public.assets where id = a.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.deleted', a.ref, a.name || ' deleted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_delete(uuid, text) from public, anon;
grant execute on function public.asset_delete(uuid, text) to authenticated;

/* A colleague who may hold an asset. */
create or replace function public.asset_member_ok(p_member uuid)
returns public.team_members language sql stable security definer set search_path = public as $$
  select * from public.team_members t
   where t.id = p_member and t.active and t.removed_at is null and not coalesce(t.system, false)
$$;
revoke all on function public.asset_member_ok(uuid) from public, anon, authenticated;

/* Files added in the same act (a handover or return photo) join it. */
create or replace function public.asset_files_join(p_asset uuid, p_files uuid[], p_kind text, p_assignment uuid)
returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  update public.asset_files f set kind = p_kind, assignment_id = coalesce(p_assignment, f.assignment_id)
   where f.asset_id = p_asset and f.id = any(coalesce(p_files, '{}'::uuid[])) and f.removed_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.asset_files_join(uuid, uuid[], text, uuid) from public, anon, authenticated;

/* Hand an asset to a colleague. They are told to read the asset terms and
   acknowledge it in My records. */
create or replace function public.asset_assign(p_asset uuid, p_member uuid, p_on date, p_condition text, p_due date, p_files uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  a  public.assets;
  t  public.team_members;
  h  public.asset_assignments;
  v_cond text := coalesce(nullif(p_condition, ''), 'good');
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets x where x.id = p_asset for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  t := public.asset_member_ok(p_member);
  if t.id is null then return jsonb_build_object('error', 'bad-colleague'); end if;
  if p_on is null or p_on > v_today or p_on < v_today - 3650 then return jsonb_build_object('error', 'bad-date'); end if;
  if p_due is not null and p_due < p_on then return jsonb_build_object('error', 'bad-due'); end if;
  if v_cond not in ('new', 'good', 'fair', 'damaged') then return jsonb_build_object('error', 'bad-condition'); end if;
  if exists (select 1 from public.asset_assignments x where x.asset_id = a.id and x.returned_on is null) then
    return jsonb_build_object('error', 'not-available', 'row', public.asset_json(a.id));
  end if;
  insert into public.asset_assignments (asset_id, member_id, member_name, handed_on, handed_by, handed_by_id, condition, due_back)
  values (a.id, t.id, t.name, p_on, me.name, me.id, v_cond, p_due)
  returning * into h;
  perform public.asset_files_join(a.id, p_files, 'handover', h.id);
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  values (t.id, 'asset.issued', 'Acknowledge ' || a.name,
          'Handed over by ' || me.name || ' on ' || public.register_day(p_on) || '. Read the asset terms and acknowledge.',
          'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.issued:' || h.id::text)
  on conflict (dedupe_key) do nothing;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.assigned', a.ref, a.name || ' assigned to ' || t.name);
  return jsonb_build_object('ok', true, 'id', h.id, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_assign(uuid, uuid, date, text, date, uuid[]) from public, anon;
grant execute on function public.asset_assign(uuid, uuid, date, text, date, uuid[]) to authenticated;

/* Receive an asset back. The colleague is told it was received. */
create or replace function public.asset_return(p_assignment uuid, p_on date, p_condition text, p_note text, p_files uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  h  public.asset_assignments;
  a  public.assets;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_word text;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into h from public.asset_assignments x where x.id = p_assignment for update;
  if h.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if h.returned_on is not null then return jsonb_build_object('error', 'returned'); end if;
  if p_on is null or p_on > v_today or p_on < h.handed_on then return jsonb_build_object('error', 'bad-date'); end if;
  if coalesce(p_condition, '') not in ('good', 'fair', 'damaged', 'missing') then return jsonb_build_object('error', 'bad-condition'); end if;
  if p_condition in ('damaged', 'missing') and v_note is null then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(coalesce(v_note, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 2000); end if;
  select * into a from public.assets x where x.id = h.asset_id;
  update public.asset_assignments
     set returned_on = p_on, received_by = me.name, received_by_id = me.id, return_condition = p_condition,
         return_note = v_note, returned_at = now(), updated_at = now()
   where id = h.id returning * into h;
  perform public.asset_files_join(a.id, p_files, 'return', h.id);
  v_word := case p_condition when 'good' then 'Good' when 'fair' then 'Fair' when 'damaged' then 'Damaged' else 'Missing parts' end;
  if h.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (h.member_id, 'asset.returned', 'Returned: ' || a.name,
            'Received by ' || me.name || ' on ' || public.register_day(p_on) || ' · ' || v_word,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.returned:' || h.id::text)
    on conflict (dedupe_key) do nothing;
    update public.ops_notifications set read_at = coalesce(read_at, now())
     where dedupe_key = 'asset.issued:' || h.id::text;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.returned', a.ref, a.name || ' returned by ' || h.member_name || ' · ' || v_word);
  return jsonb_build_object('ok', true, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_return(uuid, date, text, text, uuid[]) from public, anon;
grant execute on function public.asset_return(uuid, date, text, text, uuid[]) to authenticated;

/* The way back from each act, where it happened: an assignment taken back
   (never once acknowledged), a return reopened while nothing has
   happened to the asset since. */
create or replace function public.asset_undo(p_kind text, p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  h  public.asset_assignments;
  a  public.assets;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_kind, '') not in ('assign', 'return') then return jsonb_build_object('error', 'bad-request'); end if;
  select * into h from public.asset_assignments x where x.id = p_id for update;
  if h.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into a from public.assets x where x.id = h.asset_id for update;
  if p_kind = 'assign' then
    if h.returned_on is not null then return jsonb_build_object('error', 'returned'); end if;
    if h.acked_at is not null then return jsonb_build_object('error', 'acknowledged'); end if;
    update public.asset_files set assignment_id = null, kind = 'photo' where assignment_id = h.id;
    delete from public.ops_notifications where dedupe_key = 'asset.issued:' || h.id::text;
    delete from public.asset_assignments where id = h.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.undone', a.ref, a.name || ': assignment to ' || h.member_name || ' undone');
  else
    if h.returned_on is null then return jsonb_build_object('error', 'not-returned'); end if;
    if exists (select 1 from public.asset_assignments x where x.asset_id = a.id and x.id <> h.id and x.created_at > h.created_at) then
      return jsonb_build_object('error', 'moved-on');
    end if;
    update public.asset_assignments
       set returned_on = null, received_by = null, received_by_id = null, return_condition = null, return_note = null,
           returned_at = null, updated_at = now()
     where id = h.id;
    update public.asset_files set kind = 'photo', assignment_id = null where assignment_id = h.id and kind = 'return';
    delete from public.ops_notifications where dedupe_key = 'asset.returned:' || h.id::text;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.undone', a.ref, a.name || ': return by ' || h.member_name || ' undone');
  end if;
  return jsonb_build_object('ok', true, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_undo(text, uuid) from public, anon;
grant execute on function public.asset_undo(text, uuid) to authenticated;

/* A colleague's own: what they hold, what they returned and
   the asset terms, behind My records' proof. */
create or replace function public.assets_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  v_terms jsonb;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  v_terms := public.asset_terms_now();
  return jsonb_build_object('ok', true,
    'held', coalesce((select jsonb_agg(public.asset_assignment_json(h) || jsonb_build_object('state', public.asset_json(h.asset_id) ->> 'state')
                                order by h.handed_on desc)
                        from public.asset_assignments h where h.member_id = me.id and h.returned_on is null), '[]'::jsonb),
    'returned', coalesce((select jsonb_agg(public.asset_assignment_json(h) order by h.returned_on desc)
                            from public.asset_assignments h where h.member_id = me.id and h.returned_on is not null), '[]'::jsonb),
    'terms', v_terms || jsonb_build_object('acked_at',
               (select k.acked_at from public.asset_terms_acks k where k.member_id = me.id and k.version = (v_terms ->> 'version')::int)));
end $$;
revoke all on function public.assets_mine() from public, anon;
grant execute on function public.assets_mine() to authenticated;

/* Acknowledge an asset handed over: the terms in force are acknowledged
   with it. */
create or replace function public.asset_ack(p_assignment uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  h  public.asset_assignments;
  a  public.assets;
  v_ver int;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select * into h from public.asset_assignments x where x.id = p_assignment for update;
  if h.id is null or h.member_id is distinct from me.id then return jsonb_build_object('error', 'not-found'); end if;
  if h.returned_on is not null then return jsonb_build_object('error', 'returned'); end if;
  if h.acked_at is not null then return jsonb_build_object('ok', true, 'same', true); end if;
  v_ver := (public.asset_terms_now() ->> 'version')::int;
  if v_ver is null then return jsonb_build_object('error', 'no-terms'); end if;
  update public.asset_assignments set acked_at = now(), terms_version = v_ver, updated_at = now() where id = h.id;
  insert into public.asset_terms_acks (member_id, version) values (me.id, v_ver) on conflict do nothing;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where team_member_id = me.id and (dedupe_key = 'asset.issued:' || h.id::text or dedupe_key = 'asset.terms:' || me.id::text || ':' || v_ver);
  select * into a from public.assets x where x.id = h.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.acknowledged', a.ref, a.name || ' acknowledged under asset terms version ' || v_ver);
  return jsonb_build_object('ok', true, 'version', v_ver);
end $$;
revoke all on function public.asset_ack(uuid) from public, anon;
grant execute on function public.asset_ack(uuid) to authenticated;

/* Acknowledge a new version of the asset terms. */
create or replace function public.asset_terms_ack(p_version int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  v_ver int;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  v_ver := (public.asset_terms_now() ->> 'version')::int;
  if v_ver is null then return jsonb_build_object('error', 'no-terms'); end if;
  if p_version is distinct from v_ver then return jsonb_build_object('error', 'stale', 'version', v_ver); end if;
  insert into public.asset_terms_acks (member_id, version) values (me.id, v_ver) on conflict do nothing;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where team_member_id = me.id and dedupe_key = 'asset.terms:' || me.id::text || ':' || v_ver;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.acknowledged', 'Asset terms', 'Asset terms version ' || v_ver || ' acknowledged');
  return jsonb_build_object('ok', true, 'version', v_ver);
end $$;
revoke all on function public.asset_terms_ack(int) from public, anon;
grant execute on function public.asset_terms_ack(int) to authenticated;

/* Settings › Assets: the types, each with how many assets name it. */
create or replace function public.asset_types_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ops_granted('team.settings', 'work') or public.assets_may('view')) then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'grp', t.grp,
      'life', t.life_years, 'count', (select count(*) from public.assets a where a.type_id = t.id), 'updated_at', t.updated_at)
      order by t.sort, lower(t.name)) from public.asset_types t), '[]'::jsonb));
end $$;
revoke all on function public.asset_types_list() from public, anon;
grant execute on function public.asset_types_list() to authenticated;

create or replace function public.asset_type_save(p_id uuid, p_name text, p_grp text, p_life int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  t  public.asset_types;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if char_length(v_name) not between 1 and 60 then return jsonb_build_object('error', 'bad-name'); end if;
  if coalesce(p_grp, '') not in ('device', 'gear', 'access', 'other') then return jsonb_build_object('error', 'bad-group'); end if;
  if p_life is not null and (p_life < 1 or p_life > 30) then return jsonb_build_object('error', 'bad-life'); end if;
  if exists (select 1 from public.asset_types x where lower(btrim(x.name)) = lower(v_name) and x.id is distinct from p_id) then
    return jsonb_build_object('error', 'taken');
  end if;
  if p_id is null then
    insert into public.asset_types (name, grp, life_years, sort)
    values (v_name, p_grp, p_life, coalesce((select max(x.sort) from public.asset_types x), 0) + 1)
    returning * into t;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.type', 'Asset types', v_name || ' added' || coalesce(', ' || p_life || ' years', ', no value'));
  else
    select * into t from public.asset_types x where x.id = p_id for update;
    if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if (t.name, t.grp, t.life_years) is not distinct from (v_name, p_grp, p_life) then return jsonb_build_object('ok', true, 'same', true); end if;
    update public.asset_types set name = v_name, grp = p_grp, life_years = p_life, updated_at = now() where id = t.id returning * into t;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.type', 'Asset types', v_name || ' changed' || coalesce(', ' || p_life || ' years', ', no value'));
  end if;
  return jsonb_build_object('ok', true, 'id', t.id);
end $$;
revoke all on function public.asset_type_save(uuid, text, text, int) from public, anon;
grant execute on function public.asset_type_save(uuid, text, text, int) to authenticated;

create or replace function public.asset_type_delete(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  t  public.asset_types;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.asset_types x where x.id = p_id for update;
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if exists (select 1 from public.assets a where a.type_id = t.id) then return jsonb_build_object('error', 'in-use'); end if;
  delete from public.asset_types where id = t.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.type', 'Asset types', t.name || ' deleted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_type_delete(uuid) from public, anon;
grant execute on function public.asset_type_delete(uuid) to authenticated;

/* Settings › Assets: the terms in force and how many holders
   acknowledged them. */
create or replace function public.asset_terms_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := public.asset_terms_now();
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  if v is null then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'version', v -> 'version', 'from', v -> 'from', 'zh', (v ->> 'zh') is not null,
    'holders', (select count(distinct h.member_id) from public.asset_assignments h where h.returned_on is null and h.member_id is not null),
    'acked', (select count(distinct h.member_id) from public.asset_assignments h
               join public.asset_terms_acks k on k.member_id = h.member_id and k.version = (v ->> 'version')::int
              where h.returned_on is null));
end $$;
revoke all on function public.asset_terms_status() from public, anon;
grant execute on function public.asset_terms_status() to authenticated;

/* A file of an asset: sign-upload asks whether the caller may add one
   (the asset's id, else nothing); the page then files it. */
create or replace function public.asset_file_may(p_asset uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select a.id from public.assets a where a.id = p_asset and public.assets_may('work')
$$;
revoke all on function public.asset_file_may(uuid) from public, anon;
grant execute on function public.asset_file_may(uuid) to authenticated;

create or replace function public.asset_file_add(p_asset uuid, p_kind text, p_key text, p_name text, p_size bigint)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  a  public.assets;
  f  public.asset_files;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets x where x.id = p_asset;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(p_kind, '') not in ('receipt', 'photo', 'handover', 'return') then return jsonb_build_object('error', 'bad-kind'); end if;
  if coalesce(p_key, '') !~ ('^private/assets/' || a.id::text || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') then return jsonb_build_object('error', 'bad-key'); end if;
  if char_length(v_name) not between 1 and 160 then v_name := left(coalesce(nullif(v_name, ''), 'File'), 160); end if;
  insert into public.asset_files (asset_id, kind, key, name, size, made_by, made_by_id)
  values (a.id, p_kind, p_key, v_name, nullif(p_size, 0), me.name, me.id)
  on conflict (key) do nothing
  returning * into f;
  if f.id is null then return jsonb_build_object('error', 'bad-key'); end if;
  if p_kind in ('receipt', 'photo') then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.file', a.ref, a.name || ': ' || case p_kind when 'receipt' then 'receipt' else 'photo' end || ' added');
  end if;
  return jsonb_build_object('ok', true, 'id', f.id);
end $$;
revoke all on function public.asset_file_add(uuid, text, text, text, bigint) from public, anon;
grant execute on function public.asset_file_add(uuid, text, text, text, bigint) to authenticated;

/* The key of a file the caller may open (sign-download). */
create or replace function public.asset_file_key(p_file uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f public.asset_files;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.asset_files x where x.id = p_file;
  if f.id is null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', f.key, 'asset', f.asset_id, 'name', f.name);
end $$;
revoke all on function public.asset_file_key(uuid) from public, anon;
grant execute on function public.asset_file_key(uuid) to authenticated;

/* Remove a file (kept, brought back by Undo), or bring it back. */
create or replace function public.asset_file_remove(p_file uuid, p_remove boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  f  public.asset_files;
  a  public.assets;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.asset_files x where x.id = p_file for update;
  if f.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if (f.removed_at is not null) = coalesce(p_remove, true) then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.asset_files
     set removed_at = case when p_remove then now() end, removed_by = case when p_remove then me.name end,
         removed_by_id = case when p_remove then me.id end
   where id = f.id;
  select * into a from public.assets x where x.id = f.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.file', a.ref, a.name || ': ' || f.name || case when p_remove then ' removed' else ' restored' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_file_remove(uuid, boolean) from public, anon;
grant execute on function public.asset_file_remove(uuid, boolean) to authenticated;

/* Each morning (pg_cron `asset-due`): an assignment due back tomorrow
   tells its colleague; a colleague holding an asset who has not
   acknowledged the terms in force is told once a version. */
create or replace function public.asset_due_run()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_link text := 'https://' || public.agency('portal_domain') || '/admin/';
  v_ver int := (public.asset_terms_now() ->> 'version')::int;
  r record;
  n int := 0;
begin
  for r in select h.id, h.member_id, h.due_back, a.name as asset_name
             from public.asset_assignments h join public.assets a on a.id = h.asset_id
            where h.returned_on is null and h.due_back = v_today + 1 and h.member_id is not null loop
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.return_due', 'Due back tomorrow: ' || r.asset_name, 'Return it to HR by ' || public.team_mail_day(r.due_back) || '.',
            v_link || '?s=mine&view=assets', 'asset.return_due:' || r.id::text || ':' || r.due_back::text)
    on conflict (dedupe_key) do nothing;
    n := n + 1;
  end loop;
  if v_ver is not null then
    for r in select distinct h.member_id from public.asset_assignments h
              where h.returned_on is null and h.member_id is not null and h.acked_at is not null
                and not exists (select 1 from public.asset_terms_acks k where k.member_id = h.member_id and k.version = v_ver) loop
      insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
      values (r.member_id, 'asset.terms', 'Asset terms, version ' || v_ver, 'The asset terms have changed. Read them and acknowledge.',
              v_link || '?s=mine&view=assets', 'asset.terms:' || r.member_id::text || ':' || v_ver)
      on conflict (dedupe_key) do nothing;
    end loop;
  end if;
  perform public.job_beat('asset-due', true, n || ' due tomorrow');
  return jsonb_build_object('ok', true, 'due', n);
end $$;
revoke all on function public.asset_due_run() from public, anon, authenticated;

/* The Onboarding list's rows move into the register once: a type a kind,
   an asset and its assignment a row, the reference the next number. */
do $mv$
declare
  r record;
  v_type uuid;
  v_asset uuid;
begin
  for r in select o.member_id, t.name as member_name, x.a, x.n
             from public.team_onboarding o
             join public.team_members t on t.id = o.member_id
             cross join lateral jsonb_array_elements(case when jsonb_typeof(o.assets) = 'array' then o.assets else '[]'::jsonb end)
                        with ordinality x(a, n)
            where jsonb_array_length(case when jsonb_typeof(o.assets) = 'array' then o.assets else '[]'::jsonb end) > 0
              and not exists (select 1 from public.asset_assignments h where h.member_id = o.member_id)
            order by o.member_id, x.n loop
    select y.id into v_type from public.asset_types y
     where lower(y.name) = case r.a->>'kind' when 'access_card' then 'access card' when 'key' then 'key' when 'device' then 'other device'
                                             when 'namecard' then 'namecard' when 'folder' then 'folder' else 'other' end;
    if v_type is null then select y.id into v_type from public.asset_types y order by y.sort desc limit 1; end if;
    insert into public.assets (ref, type_id, name, made_by)
    values (public.asset_ref_take(), v_type, left(coalesce(nullif(btrim(r.a->>'detail'), ''), 'Asset'), 120), 'Onboarding Checklist')
    returning id into v_asset;
    insert into public.asset_assignments (asset_id, member_id, member_name, handed_on, handed_by, returned_on, received_by, return_condition, returned_at)
    values (v_asset, r.member_id, r.member_name, coalesce(nullif(r.a->>'issued', '')::date, (now() at time zone public.agency_tz())::date),
            'Onboarding Checklist', case when nullif(r.a->>'returned', '') is not null
                                    then greatest(nullif(r.a->>'returned', '')::date, nullif(r.a->>'issued', '')::date) end,
            case when nullif(r.a->>'returned', '') is not null then 'Onboarding Checklist' end,
            case when nullif(r.a->>'returned', '') is not null then 'good' end,
            case when nullif(r.a->>'returned', '') is not null then now() end);
  end loop;
end $mv$;

/* A colleague's assets for their Onboarding, in the old list's keys
   (kind, detail, issued, returned) beside the register's. */
create or replace function public.onboarding_assets_of(p_member uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.open desc, x.d desc), '[]'::jsonb) from (
    select public.asset_assignment_json(h) || jsonb_build_object('kind', 'asset', 'detail', a.name || ' · ' || a.ref,
             'issued', h.handed_on, 'returned', h.returned_on, 'state', public.asset_json(a.id) ->> 'state') as j,
           h.returned_on is null as open, h.handed_on as d
      from public.asset_assignments h join public.assets a on a.id = h.asset_id where h.member_id = p_member
  ) x
$$;
revoke all on function public.onboarding_assets_of(uuid) from public, anon, authenticated;

/* Whether a colleague still holds an asset. */
create or replace function public.asset_held_by(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.asset_assignments h where h.member_id = p_member and h.returned_on is null)
$$;
revoke all on function public.asset_held_by(uuid) from public, anon, authenticated;

create or replace function public.onboarding_get(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.team_members;
  o public.team_onboarding;
  r public.personnel_records;
  w public.team_welcome;
  c public.hiring_candidates;
begin
  if not public.onboarding_may() then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.team_members where id = p_member;
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into o from public.team_onboarding where member_id = p_member;
  select * into r from public.personnel_records where team_member_id = p_member;
  select * into w from public.team_welcome where member_id = p_member;
  select * into c from public.hiring_candidates where member_id = p_member order by hired_at desc limit 1;
  return jsonb_build_object('ok', true, 'updated_at', o.updated_at,
    /* The application they were hired from: the candidate's id, its
       reference for display (2026-11-29). */
    'hired_from', case when c.id is not null then jsonb_build_object('id', c.id, 'request_ref', c.request_ref) end,
    /* Their assets, read from the register (COMPANY ASSETS, 2026-12-05);
       `assets_held` keeps Exit unticked while any is held. */
    'ticks', coalesce(o.ticks, '{}'::jsonb), 'assets', public.onboarding_assets_of(p_member),
    'assets_held', public.asset_held_by(p_member), 'assets_may', public.assets_may('work'),
    'known', jsonb_strip_nulls(jsonb_build_object(
      'offer', (select min(d.confirmed_at) from public.hiring_docs d where c.id is not null and d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed'),
      'contract', (select min(d.confirmed_at) from public.hiring_docs d where c.id is not null and d.candidate_id = c.id and d.kind = 'contract' and d.state = 'confirmed'),
      'record', r.declared_at,
      'nric', case when r.files ? 'nric_front' and r.files ? 'nric_back'
                   then greatest((r.files->'nric_front'->>'at')::timestamptz, (r.files->'nric_back'->>'at')::timestamptz) end,
      'welcome', w.acked_at, 'welcome_due', w.member_id is not null and w.acked_at is null,
      'handbook_total', (select count(*) from public.handbook_docs d where d.required and d.archived_at is null
                          and (d.current_version > 0 or d.link_url is not null)),
      'handbook_done', (select count(*) from public.handbook_docs d join public.handbook_reads h
                          on h.doc_id = d.id and h.member_id = p_member and h.version_no = d.current_version and h.acked_at is not null
                         where d.required and d.archived_at is null and (d.current_version > 0 or d.link_url is not null)))));
end $$;
revoke all on function public.onboarding_get(uuid) from public, anon;
grant execute on function public.onboarding_get(uuid) to authenticated;

/* A tick on or off: the manual checklist items (`doc`) and the internal
   entry and exit steps; each keeps who and when. An Exit step is not
   ticked while the colleague still holds an asset. */
create or replace function public.onboarding_tick(p_member uuid, p_side text, p_key text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  t public.team_members;
  o public.team_onboarding;
  k text := coalesce(p_side, '') || ':' || coalesce(p_key, '');
  v_label text;
begin
  if me.id is null or not public.onboarding_may() then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.team_members where id = p_member;
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_label := case
    when p_side = 'doc' then case p_key when 'nda' then 'Non-Disclosure Agreement' when 'tp' then 'TP1 / TP2 / TP3'
      when 'entryexit' then 'Entry/Exit Form' end
    when p_side in ('entry', 'exit') then case p_key when 'email' then 'Company email' when 'systems' then 'AutoCount HRMS, Bukku and Digital Portal'
      when 'files' then 'Work files access' when 'cp22' then 'CP22 / CP22A' when 'tp3' then 'TP3 / PCB release'
      when 'device' then 'Device setup / cleanup' when 'desk' then 'Desk setup / cleanup' end end;
  if v_label is null then return jsonb_build_object('error', 'bad-request'); end if;
  if p_side = 'exit' and coalesce(p_on, false) and public.asset_held_by(p_member) then
    return jsonb_build_object('error', 'assets-held');
  end if;
  insert into public.team_onboarding (member_id) values (p_member) on conflict (member_id) do nothing;
  select * into o from public.team_onboarding where member_id = p_member for update;
  if coalesce(p_on, false) = (o.ticks ? k) then return jsonb_build_object('ok', true, 'same', true, 'ticks', o.ticks, 'updated_at', o.updated_at); end if;
  update public.team_onboarding
     set ticks = case when p_on then ticks || jsonb_build_object(k, jsonb_build_object('at', now(), 'by', me.name)) else ticks - k end,
         updated_at = now()
   where member_id = p_member returning * into o;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.edited', t.name, 'Onboarding: ' || v_label
    || case p_side when 'entry' then ' (entry)' when 'exit' then ' (exit)' else '' end || case when p_on then ' ticked' else ' unticked' end);
  return jsonb_build_object('ok', true, 'ticks', o.ticks, 'updated_at', o.updated_at);
end $$;
revoke all on function public.onboarding_tick(uuid, text, text, boolean) from public, anon;
grant execute on function public.onboarding_tick(uuid, text, text, boolean) to authenticated;

/* The Onboarding list is read from the register now: its old save is
   refused, so an open tab from before writes nothing nobody reads. */
create or replace function public.onboarding_assets_save(p_member uuid, p_assets jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.onboarding_may() then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('error', 'moved');
end $$;
revoke all on function public.onboarding_assets_save(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.onboarding_assets_save(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.id_format_set(p_kind text, p_prefix text, p_width int, p_next bigint, p_pattern text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  f   public.id_formats;
  v_p text := upper(btrim(coalesce(p_prefix, '')));
  v_t text := btrim(coalesce(p_pattern, ''));
  v_top bigint;
  v_moved text[] := '{}';
  v_word text;
  v_monthly boolean := p_kind in ('trip', 'request', 'revision', 'doc_letter', 'doc_internal', 'doc_standard', 'payment');
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.id_formats where kind = p_kind for update;
  if f.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_word := case p_kind when 'creator' then 'Creator ID' when 'campaign' then 'Campaign ID' when 'trip' then 'Outstation trip number'
    when 'request' then 'Request number' when 'revision' then 'Quotation revision' when 'doc_letter' then 'Letters'
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' when 'asset' then 'Asset reference' else 'Job reference' end;
  if p_kind = 'job' then
    if length(v_t) > 40 or position('{creator}' in v_t) = 0 or position('{campaign}' in v_t) = 0 then
      return jsonb_build_object('error', 'bad-pattern');
    end if;
    if v_t is distinct from f.pattern then
      update public.id_formats set pattern = v_t, updated_at = now(), updated_by = me.id where kind = p_kind;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'team.changed', 'Creator and campaign IDs', v_word || ': ' || f.pattern || ' → ' || v_t);
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if v_p !~ '^[A-Z]{1,6}$' then return jsonb_build_object('error', 'bad-prefix'); end if;
  if p_width is null or p_width < (case when p_kind = 'revision' then 1 when p_kind in ('request', 'doc_letter', 'doc_internal', 'doc_standard', 'payment') then 3 else 2 end)
     or p_width > (case p_kind when 'revision' then 3 else 6 end) then return jsonb_build_object('error', 'bad-width'); end if;
  if p_next is null or p_next < 1 then return jsonb_build_object('error', 'bad-next'); end if;
  -- A creator's payment details reference: its Creator ID and a run of n.
  if p_kind = 'creator' and v_t <> '' and (length(v_t) > 40 or position('{creator}' in v_t) = 0 or v_t !~ '\{n{1,6}\}') then
    return jsonb_build_object('error', 'bad-request-pattern');
  end if;
  -- The next number stays above every number in use under that prefix; a
  -- trip's and a document series' number counts afresh each month, and a
  -- request's letters are drawn at random, so none of them keeps a next
  -- number.
  if v_monthly then
    v_top := null;
  elsif p_kind = 'asset' then
    select max(substring(a.ref from length(v_p) + 2)::bigint) into v_top
      from public.assets a where a.ref ~ ('^' || v_p || '-[0-9]+$');
  elsif p_kind = 'creator' then
    select max(substring(c.creator_code from length(v_p) + 1)::bigint) into v_top
      from public.creators c where c.creator_code ~ ('^' || v_p || '[0-9]+$');
  else
    select max(substring(m.campaign_code from length(v_p) + 1)::bigint) into v_top
      from public.campaigns m where m.campaign_code ~ ('^' || v_p || '[0-9]+$');
  end if;
  if v_top is not null and p_next <= v_top then
    return jsonb_build_object('error', 'bad-next', 'top', v_top);
  end if;
  v_moved := array_remove(array[
    case when v_p <> f.prefix then 'prefix ' || f.prefix || ' → ' || v_p end,
    case when p_width <> f.width then 'digits ' || f.width || ' → ' || p_width end,
    case when not v_monthly and p_next <> f.next_no then 'next ' || f.next_no || ' → ' || p_next end,
    case when p_kind = 'creator' and v_t <> '' and v_t is distinct from f.pattern
         then 'payment details reference ' || coalesce(f.pattern, 'not set') || ' → ' || v_t end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.id_formats set prefix = v_p, width = p_width, next_no = case when v_monthly then f.next_no else p_next end,
    pattern = case when p_kind = 'creator' and v_t <> '' then v_t else pattern end,
    updated_at = now(), updated_by = me.id
   where kind = p_kind;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', case when p_kind = 'trip' then 'Outstation trip numbers' when p_kind in ('request', 'revision') then 'Request and quotation numbers'
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' when p_kind = 'payment' then 'Payment numbers' when p_kind = 'asset' then 'Asset numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.id_format_set(text, text, int, bigint, text) from public, anon;
grant execute on function public.id_format_set(text, text, int, bigint, text) to authenticated;

create or replace function public.id_formats_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then coalesce(jsonb_agg(jsonb_build_object(
           'kind', f.kind, 'prefix', f.prefix, 'width', f.width,
           'next', case when f.kind = 'trip'
                        then coalesce((select m.last from public.outstation_ref_months m
                                        where m.month = to_char(now() at time zone public.agency_tz(), 'YYYYMM')), 0) + 1
                        when f.kind in ('doc_letter', 'doc_internal', 'doc_standard') then public.doc_series_next(f.kind)
                        when f.kind = 'payment' then public.pos_ref_next()
                        else f.next_no end,
           'pattern', f.pattern)
           order by array_position(array['creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name'] || public.agency_field_names()
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name'] || public.agency_field_names()
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name'] || public.agency_field_names()
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices'] || public.agency_field_names()
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes'] || public.agency_field_names()
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link'] || public.agency_field_names()
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose'] || public.agency_field_names()
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'document reference', 'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button'] || public.agency_field_names()
    when 'feedback' then array['contact name', 'client name', 'link'] || public.agency_field_names()
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] || public.agency_field_names()
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days', 'leave notice days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid'] || public.agency_field_names()
    when 'document' then array['date', 'recipient name', 'attention', 'company', 'address', 'subject', 'reference',
      'signer name', 'signer title'] || public.agency_field_names()
    when 'docsign' then array['name', 'company', 'document', 'reference', 'issued by', 'signed by', 'signed on', 'document id', 'link']
      || public.agency_field_names()
    when 'asset-terms' then array['agency', 'agency legal name']
    when 'pos' then array['name', 'client name', 'amount', 'reference', 'invoice no', 'expires', 'paid on', 'method', 'link']
      || public.agency_field_names()
    when 'team' then array['first name', 'name', 'count', 'date', 'list', 'item', 'since'] || public.agency_field_names()
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

create or replace function public.template_fields_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object(
    'supplier', to_jsonb(public.template_fields('supplier')),
    'client', to_jsonb(public.template_fields('client')),
    'free', to_jsonb(public.template_fields('free')),
    'invoice', to_jsonb(public.template_fields('invoice')),
    'creator-details', to_jsonb(public.template_fields('creator-details')),
    'creator-booking', to_jsonb(public.template_fields('creator-booking')),
    'meeting', to_jsonb(public.template_fields('meeting')),
    'code', to_jsonb(public.template_fields('code')),
    'candidate', to_jsonb(public.template_fields('candidate')),
    'feedback', to_jsonb(public.template_fields('feedback')),
    'quote', to_jsonb(public.template_fields('quote')),
    'hr-document', to_jsonb(public.template_fields('hr-document')),
    'consent', to_jsonb(public.template_fields('consent')),
    'guide', to_jsonb(public.template_fields('guide')),
    'performance', to_jsonb(public.template_fields('performance')),
    'ad-report', to_jsonb(public.template_fields('ad-report')),
    'letter', to_jsonb(public.template_fields('letter')),
    'quotation-terms', to_jsonb(public.template_fields('quotation-terms')),
    'ai-prompt', to_jsonb(public.template_fields('ai-prompt')),
    'pos', to_jsonb(public.template_fields('pos')),
    'docsign', to_jsonb(public.template_fields('docsign')),
    'team', to_jsonb(public.template_fields('team')),
    'asset-terms', to_jsonb(public.template_fields('asset-terms'))) end $$;
grant execute on function public.template_fields_all() to authenticated;

create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'document.sealed', 'document.sent', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.deleted', 'post.edited', 'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed',
                    'asset.acknowledged', 'asset.added', 'asset.assigned', 'asset.deleted', 'asset.edited',
                    'asset.file', 'asset.returned', 'asset.type', 'asset.undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

/* The team reminders' acknowledge items (TEAM EMAIL REMINDERS): an asset
   handed over and a new version of the asset terms, while unread. */
insert into public.team_mail_ack_kinds (kind) values ('asset.issued'), ('asset.terms') on conflict do nothing;

insert into public.delete_kinds (kind, section, id_arg, word, label_table, label_key, label_col) values
  ('rpc:asset_delete',      'team.assets',   'p_id', 'Asset',      'assets',      'id', 'ref'),
  ('rpc:asset_type_delete', 'team.settings', 'p_id', 'Asset type', 'asset_types', 'id', 'name')
on conflict (kind) do nothing;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: due-back reminders are not sent until it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'asset-due';
  perform cron.schedule('asset-due', '7 1 * * *', 'select public.asset_due_run()');
end $$;

-- END OF COMPANY ASSETS ------------------------------------------------------
select public.functions_tidy();
