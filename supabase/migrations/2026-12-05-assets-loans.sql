-- ===========================================================================
-- COMPANY ASSETS, RELEASE 1B: SHARED EQUIPMENT LOANS BY QR SHEET (2026-12-05)
-- ===========================================================================
-- WHY: the user approved shared-equipment loans by QR sheet on 2026-12-05
-- (docs/ASSETS-PLAN.md, release 1b), replacing the loan sheet and its
-- one-press acknowledge: an A4 sheet a gear area, a colleague scanning a
-- code at /scan/ to take an item out or return it, anyone may return.
-- LAYERS (DESIGN.md §7): a loan links its asset and both colleagues by id,
-- the names snapshots beside them (layer 1); the overdue days are a
-- Business setting (`app_settings` `asset_loan_days`, layer 2); the loans
-- feed Team › Assets › Loans, the asset's record, My records and the bell
-- (layer 4, docs/MAP.md §B).
-- WHAT IT CHANGES
--   * `asset_loans`: one row an item taken out (out_at, out_to, back_at,
--     returned_by, by id with the names as snapshots); one open loan an
--     asset. Only an asset whose type is in the `gear` group (Shared
--     equipment) is lent, never one assigned to a colleague, and one on loan
--     is never assigned (`on-loan`).
--   * `/scan/` (behind the sign-in gate): `scan_read` reads one code
--     (`?a=`) or an area's items (`?l=`, the asset's location), at any
--     active colleague; neither link grants anything. `scan_take` and
--     `scan_return` act on one or several items, each loan stamped with the
--     caller and the time; `scan_undo` takes either back for the colleague
--     who did it, within 15 minutes, while nothing has happened since.
--   * Team › Assets: `asset_loans_list` (who holds each item and since
--     when), `asset_loan_return` (Mark returned, from the record);
--     `asset_get` answers the scan history; `asset_json` derives On loan and
--     Overdue; an asset with a loan is kept with its history (`in-use`).
--   * My records › Assets: `assets_mine` answers what the colleague holds on
--     loan; a colleague holding a loan holds an asset (`asset_held_by`, so
--     Exit waits for its return).
--   * Overdue after N days (`asset_loan_days`, 3, 0 for never; Settings ›
--     Assets through `app_settings_set`): the morning job (`asset_due_run`)
--     tells the colleague and whoever works Team › Assets once a loan
--     (`asset.loan_overdue`), read once the item is back; the team email
--     reminders list it while unread (`team_mail_ack_kinds`).
--   * `activity_section` files `asset.loaned`, `asset.loan_returned`,
--     `asset.loan_undone` under Team; Page availability takes `scan`.
-- ORDER: this file first (an open tab of the pages before it reads an asset
-- on loan as Available, and its Assign is refused `on-loan`, said as Not
-- saved), then the pages. No edge function changes. A failed run leaves the
-- database as it was (one transaction). Safe to run twice.
-- ROLLBACK (in order): drop the functions this file creates (scan_read,
-- scan_take, scan_return, scan_undo, scan_item, scan_me, asset_loan_late,
-- asset_loan_json, asset_loans_list, asset_loan_return); run
-- `asset_json`, `asset_get`, `asset_delete`, `asset_assign`, `assets_mine`,
-- `asset_held_by`, `asset_due_run`, `activity_section`, `page_keys`,
-- `page_name` and `app_settings_set` from 2026-12-05-assets-release-1.sql,
-- 2026-12-05-document-template-signing.sql and 2026-12-05-team-email-reminders.sql;
-- delete from team_mail_ack_kinds where kind in ('asset.loan_overdue', 'asset.loan', 'asset.check');
-- delete from app_settings where key = 'asset_loan_days'; drop table
-- asset_loans.
-- ===========================================================================

-- ASSET LOANS ----------------------------------------------------------------

create table if not exists public.asset_loans (
  id               uuid primary key default gen_random_uuid(),
  asset_id         uuid not null references public.assets(id) on delete restrict,
  out_at           timestamptz not null default now(),
  out_to           uuid references public.team_members(id) on delete set null,
  out_to_name      text not null,
  back_at          timestamptz,
  returned_by      uuid references public.team_members(id) on delete set null,
  returned_by_name text,
  back_how         text check (back_how in ('scan', 'console')),
  created_at       timestamptz not null default now(),
  constraint asset_loans_back_check check (back_at is null or back_at >= out_at)
);
create unique index if not exists asset_loans_open_idx on public.asset_loans (asset_id) where back_at is null;
create index if not exists asset_loans_asset_idx on public.asset_loans (asset_id, out_at desc);
create index if not exists asset_loans_member_idx on public.asset_loans (out_to, out_at desc);
alter table public.asset_loans enable row level security;
revoke all on table public.asset_loans from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_loans;
create trigger whom_ids before insert or update on public.asset_loans
  for each row execute function public.whom_ids('out_to_name', 'out_to', 'returned_by_name', 'returned_by');

/* Overdue after N days (the user, 2026-12-05: optional, 3 unless set; 0
   for never), seeded once. */
insert into public.app_settings (key, from_date, value)
select 'asset_loan_days', date '2023-08-14', 3
 where not exists (select 1 from public.app_settings s where s.key = 'asset_loan_days');


/* Whether a loan taken out at `p_out` is overdue today: more than the
   setting's days since the day it went out; never while the setting is 0. */
create or replace function public.asset_loan_late(p_out timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_setting('asset_loan_days', null), 0) > 0
     and (p_out at time zone public.agency_tz())::date + coalesce(public.app_setting('asset_loan_days', null), 0)::int
         < (now() at time zone public.agency_tz())::date
$$;
revoke all on function public.asset_loan_late(timestamptz) from public, anon, authenticated;

create or replace function public.asset_loan_json(l public.asset_loans)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'asset_id', l.asset_id, 'ref', a.ref, 'asset', a.name, 'type', t.name, 'location', a.location,
    'member_id', l.out_to, 'name', l.out_to_name, 'out_at', l.out_at, 'back_at', l.back_at,
    'returned_by', l.returned_by_name, 'returned_by_id', l.returned_by, 'back_how', l.back_how,
    'late', l.back_at is null and public.asset_loan_late(l.out_at))
    from public.assets a join public.asset_types t on t.id = a.type_id where a.id = l.asset_id
$$;
revoke all on function public.asset_loan_json(public.asset_loans) from public, anon, authenticated;

/* One asset as every list reads it: its type, value today, derived status
   (Available, Assigned, On loan, Overdue) and who holds it. */
create or replace function public.asset_json(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  a public.assets;
  t public.asset_types;
  h public.asset_assignments;
  l public.asset_loans;
  v_state text;
begin
  select * into a from public.assets x where x.id = p_id;
  if a.id is null then return null; end if;
  select * into t from public.asset_types x where x.id = a.type_id;
  select * into h from public.asset_assignments x where x.asset_id = a.id and x.returned_on is null;
  select * into l from public.asset_loans x where x.asset_id = a.id and x.back_at is null;
  v_state := case when h.id is not null then 'assigned'
                  when l.id is not null then case when public.asset_loan_late(l.out_at) then 'overdue' else 'on_loan' end
                  else 'available' end;
  return jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'serial', a.serial, 'location', a.location,
    'condition', a.condition, 'type_id', a.type_id, 'type', t.name, 'grp', t.grp, 'life', t.life_years,
    'supplier_id', a.supplier_id, 'supplier', (select s.name from public.suppliers s where s.id = a.supplier_id),
    'purchased_on', a.purchased_on, 'cost', a.cost, 'warranty_until', a.warranty_until, 'bukku_bill', a.bukku_bill,
    'note', a.note, 'value', public.asset_value(a.cost, a.purchased_on, t.life_years, v_today), 'state', v_state,
    'made_by', a.made_by, 'made_by_id', a.made_by_id, 'created_at', a.created_at, 'updated_at', a.updated_at,
    'holder', case when h.id is not null then jsonb_build_object('id', h.id, 'member_id', h.member_id, 'name', h.member_name,
      'since', h.handed_on, 'due_back', h.due_back, 'acked_at', h.acked_at, 'terms_version', h.terms_version) end,
    'loan', case when l.id is not null then jsonb_build_object('id', l.id, 'member_id', l.out_to, 'name', l.out_to_name,
      'out_at', l.out_at) end,
    'used', exists (select 1 from public.asset_assignments x where x.asset_id = a.id)
         or exists (select 1 from public.asset_loans x where x.asset_id = a.id));
end $$;
revoke all on function public.asset_json(uuid) from public, anon, authenticated;

/* One asset's record: the asset, its holders, its scan history and files. */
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
    'loans', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.out_at desc)
                         from (select * from public.asset_loans x where x.asset_id = p_id order by x.out_at desc limit 200) l), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'size', f.size,
                                'assignment_id', f.assignment_id, 'made_by', f.made_by,
                                'created_at', f.created_at, 'removed_at', f.removed_at) order by f.created_at)
                         from public.asset_files f where f.asset_id = p_id), '[]'::jsonb));
end $$;
revoke all on function public.asset_get(uuid) from public, anon;
grant execute on function public.asset_get(uuid) to authenticated;

/* Delete an asset nothing names: never one assigned or lent before. */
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
  if exists (select 1 from public.asset_assignments x where x.asset_id = a.id)
     or exists (select 1 from public.asset_loans x where x.asset_id = a.id) then
    return jsonb_build_object('error', 'in-use');
  end if;
  delete from public.assets where id = a.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.deleted', a.ref, a.name || ' deleted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_delete(uuid, text) from public, anon;
grant execute on function public.asset_delete(uuid, text) to authenticated;

/* Hand an asset to a colleague. They are told to read the asset terms and
   acknowledge it in My records. An item on loan is returned first. */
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
  if exists (select 1 from public.asset_loans x where x.asset_id = a.id and x.back_at is null) then
    return jsonb_build_object('error', 'on-loan', 'row', public.asset_json(a.id));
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

/* A colleague's own: what they hold, what they have on loan, what they
   returned and the asset terms, behind My records' proof. */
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
    'loans', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.out_at desc)
                         from public.asset_loans l where l.out_to = me.id and l.back_at is null), '[]'::jsonb),
    'terms', v_terms || jsonb_build_object('acked_at',
               (select k.acked_at from public.asset_terms_acks k where k.member_id = me.id and k.version = (v_terms ->> 'version')::int)));
end $$;
revoke all on function public.assets_mine() from public, anon;
grant execute on function public.assets_mine() to authenticated;

/* Whether a colleague still holds an asset, an item on loan included. */
create or replace function public.asset_held_by(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.asset_assignments h where h.member_id = p_member and h.returned_on is null)
      or exists (select 1 from public.asset_loans l where l.out_to = p_member and l.back_at is null)
$$;
revoke all on function public.asset_held_by(uuid) from public, anon, authenticated;

/* The colleague scanning: any active colleague, never a shared account. */
create or replace function public.scan_me()
returns public.team_members language sql stable security definer set search_path = public as $$
  select t.* from public.team_members t
   where t.id = (public.ops_me()).id and not coalesce(t.system, false) and t.removed_at is null
$$;
revoke all on function public.scan_me() from public, anon, authenticated;

/* An item as /scan/ reads it: whether it is shared equipment, in or out,
   who has it and since when. Never its cost, value or purchase. */
create or replace function public.scan_item(p_id uuid, p_me uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.assets;
  t public.asset_types;
  l public.asset_loans;
  v_assigned boolean;
begin
  select * into a from public.assets x where x.id = p_id;
  if a.id is null then return null; end if;
  select * into t from public.asset_types x where x.id = a.type_id;
  select * into l from public.asset_loans x where x.asset_id = a.id and x.back_at is null;
  v_assigned := exists (select 1 from public.asset_assignments h where h.asset_id = a.id and h.returned_on is null);
  return jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'type', t.name, 'location', a.location,
    'shared', t.grp = 'gear',
    'state', case when t.grp <> 'gear' then 'not-shared' when v_assigned then 'assigned' when l.id is not null then 'out' else 'in' end,
    'loan', case when l.id is not null then jsonb_build_object('id', l.id, 'name', l.out_to_name, 'mine', l.out_to = p_me,
      'out_at', l.out_at, 'late', public.asset_loan_late(l.out_at)) end);
end $$;
revoke all on function public.scan_item(uuid, uuid) from public, anon, authenticated;

/* /scan/: one code (`?a=`), an area's shared equipment (`?l=`, the
   location as the register holds it), or neither (Scan mode, the caller
   alone). The link grants nothing: the caller is a colleague, asked here. */
create or replace function public.scan_read(p_code text, p_area text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_area text := btrim(coalesce(p_area, ''));
  v_id uuid;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if char_length(v_code) > 40 or char_length(v_area) > 120 then return jsonb_build_object('error', 'not-found'); end if;
  if v_code <> '' then
    select a.id into v_id from public.assets a where upper(a.ref) = v_code;
    if v_id is null then return jsonb_build_object('error', 'not-found'); end if;
    return jsonb_build_object('ok', true, 'me', me.name, 'rows', jsonb_build_array(public.scan_item(v_id, me.id)));
  end if;
  if v_area <> '' then
    if not exists (select 1 from public.assets a join public.asset_types t on t.id = a.type_id
                    where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area)) then
      return jsonb_build_object('error', 'not-found');
    end if;
    return jsonb_build_object('ok', true, 'me', me.name,
      'area', (select a.location from public.assets a join public.asset_types t on t.id = a.type_id
                where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area) order by a.created_at limit 1),
      'rows', (select jsonb_agg(public.scan_item(a.id, me.id) order by lower(a.name), a.ref)
                 from public.assets a join public.asset_types t on t.id = a.type_id
                where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area)));
  end if;
  return jsonb_build_object('ok', true, 'me', me.name, 'rows', '[]'::jsonb);
end $$;
revoke all on function public.scan_read(text, text) from public, anon;
grant execute on function public.scan_read(text, text) to authenticated;

/* Take out one or several items, each loan stamped with the caller and
   the time. An item that cannot go (not shared equipment, assigned, out
   already) is named and passed over; the rest go. */
create or replace function public.scan_take(p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_id uuid;
  v jsonb;
  l public.asset_loans;
  a public.assets;
  v_taken jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return jsonb_build_object('error', 'nothing'); end if;
  if cardinality(p_ids) > 100 then return jsonb_build_object('error', 'too-many', 'max', 100); end if;
  for v_id in select distinct x from unnest(p_ids) x where x is not null loop
    select * into a from public.assets x where x.id = v_id for update;
    if a.id is null then continue; end if;
    v := public.scan_item(a.id, me.id);
    if v ->> 'state' <> 'in' then
      v_skipped := v_skipped || jsonb_build_array(v || jsonb_build_object('why', case when v ->> 'state' = 'out' and (v -> 'loan' ->> 'mine')::boolean then 'yours' else v ->> 'state' end));
      continue;
    end if;
    insert into public.asset_loans (asset_id, out_to, out_to_name) values (a.id, me.id, me.name) returning * into l;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.loaned', a.ref, a.name || ' taken out by ' || me.name);
    v_taken := v_taken || jsonb_build_array(public.scan_item(a.id, me.id));
  end loop;
  return jsonb_build_object('ok', true, 'taken', v_taken, 'skipped', v_skipped);
end $$;
revoke all on function public.scan_take(uuid[]) from public, anon;
grant execute on function public.scan_take(uuid[]) to authenticated;

/* A loan closed: the overdue notices on it read. */
create or replace function public.asset_loan_close(l public.asset_loans, p_me public.team_members, p_how text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  a public.assets;
  v_who text := p_me.name;
begin
  update public.asset_loans set back_at = greatest(now(), l.out_at), returned_by = p_me.id, returned_by_name = v_who, back_how = p_how
   where id = l.id;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.loan_overdue:' || l.id::text || ':%';
  select * into a from public.assets x where x.id = l.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (p_me.name, 'asset.loan_returned', a.ref, a.name || ' returned' ||
          case when l.out_to is distinct from p_me.id then ' for ' || l.out_to_name else '' end);
end $$;
revoke all on function public.asset_loan_close(public.asset_loans, public.team_members, text) from public, anon, authenticated;

/* Return one or several items: anyone may; the record names who did. An
   item that is not out is named and passed over. */
create or replace function public.scan_return(p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_id uuid;
  l public.asset_loans;
  v_back jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return jsonb_build_object('error', 'nothing'); end if;
  if cardinality(p_ids) > 100 then return jsonb_build_object('error', 'too-many', 'max', 100); end if;
  for v_id in select distinct x from unnest(p_ids) x where x is not null loop
    if not exists (select 1 from public.assets a where a.id = v_id) then continue; end if;
    select * into l from public.asset_loans x where x.asset_id = v_id and x.back_at is null for update;
    if l.id is null then
      v_skipped := v_skipped || jsonb_build_array(public.scan_item(v_id, me.id) || jsonb_build_object('why', 'in'));
      continue;
    end if;
    perform public.asset_loan_close(l, me, 'scan');
    v_back := v_back || jsonb_build_array(public.scan_item(v_id, me.id) || jsonb_build_object('loan_id', l.id));
  end loop;
  return jsonb_build_object('ok', true, 'returned', v_back, 'skipped', v_skipped);
end $$;
revoke all on function public.scan_return(uuid[]) from public, anon;
grant execute on function public.scan_return(uuid[]) to authenticated;

/* The way back, where it happened, for the colleague who did it, within
   15 minutes: a take out removed while the item is still out to them; a
   return reopened while the item has not gone out again since. */
create or replace function public.scan_undo(p_kind text, p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_id uuid;
  l public.asset_loans;
  a public.assets;
  v_loans uuid[] := '{}';
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_kind, '') not in ('take', 'return') then return jsonb_build_object('error', 'bad-request'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 100 then return jsonb_build_object('error', 'bad-request'); end if;
  /* Every item is checked before any is changed: all or none. */
  for v_id in select distinct x from unnest(p_ids) x where x is not null loop
    select * into a from public.assets x where x.id = v_id for update;
    if a.id is null then continue; end if;
    if p_kind = 'take' then
      select * into l from public.asset_loans x
       where x.asset_id = a.id and x.back_at is null and x.out_to = me.id and x.out_at > now() - interval '15 minutes';
      if l.id is null then return jsonb_build_object('error', 'moved-on', 'ref', a.ref); end if;
    else
      select * into l from public.asset_loans x
       where x.asset_id = a.id and x.back_at is not null and x.returned_by = me.id and x.back_at > now() - interval '15 minutes'
       order by x.back_at desc limit 1;
      if l.id is null or exists (select 1 from public.asset_loans x where x.asset_id = a.id and x.out_at > l.out_at) then
        return jsonb_build_object('error', 'moved-on', 'ref', a.ref);
      end if;
    end if;
    v_loans := v_loans || l.id;
  end loop;
  for l in select * from public.asset_loans x where x.id = any(v_loans) loop
    select * into a from public.assets x where x.id = l.asset_id;
    if p_kind = 'take' then
      delete from public.asset_loans where id = l.id;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'asset.loan_undone', a.ref, a.name || ': taken out by ' || me.name || ', undone');
    else
      update public.asset_loans set back_at = null, returned_by = null, returned_by_name = null, back_how = null where id = l.id;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'asset.loan_undone', a.ref, a.name || ': returned by ' || me.name || ', undone');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'undone', cardinality(v_loans));
end $$;
revoke all on function public.scan_undo(text, uuid[]) from public, anon;
grant execute on function public.scan_undo(text, uuid[]) to authenticated;

/* Team › Assets › Loans: who holds each item and since when, then what
   came back in the last 30 days. */
create or replace function public.asset_loans_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'days', coalesce(public.app_setting('asset_loan_days', null), 0),
    'out', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.out_at)
                       from public.asset_loans l where l.back_at is null), '[]'::jsonb),
    'back', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.back_at desc)
                        from (select * from public.asset_loans x where x.back_at > now() - interval '30 days'
                               order by x.back_at desc limit 200) l), '[]'::jsonb),
    'shared', (select count(*) from public.assets a join public.asset_types t on t.id = a.type_id where t.grp = 'gear'));
end $$;
revoke all on function public.asset_loans_list() from public, anon;
grant execute on function public.asset_loans_list() to authenticated;

/* Mark returned, from the asset's record, for when the QR sheet is out of
   reach; undone by `scan_undo` as a scan's return is. */
create or replace function public.asset_loan_return(p_asset uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  l  public.asset_loans;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.assets a where a.id = p_asset) then return jsonb_build_object('error', 'not-found'); end if;
  perform 1 from public.assets a where a.id = p_asset for update;
  select * into l from public.asset_loans x where x.asset_id = p_asset and x.back_at is null for update;
  if l.id is null then return jsonb_build_object('error', 'not-out', 'row', public.asset_json(p_asset)); end if;
  perform public.asset_loan_close(l, me, 'console');
  return jsonb_build_object('ok', true, 'loan', l.id, 'row', public.asset_json(p_asset));
end $$;
revoke all on function public.asset_loan_return(uuid) from public, anon;
grant execute on function public.asset_loan_return(uuid) to authenticated;

/* Each morning (pg_cron `asset-due`): an assignment due back tomorrow
   tells its colleague; a colleague holding an asset who has not
   acknowledged the terms in force is told once a version; a loan overdue
   tells its colleague and whoever works Team › Assets. */
create or replace function public.asset_due_run()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_link text := 'https://' || public.agency('portal_domain') || '/admin/';
  v_ver int := (public.asset_terms_now() ->> 'version')::int;
  r record;
  n int := 0;
  v_late int := 0;
begin
  for r in select h.id, h.member_id, h.due_back, a.name as asset_name
             from public.asset_assignments h join public.assets a on a.id = h.asset_id
            where h.returned_on is null and h.due_back = v_today + 1 and h.member_id is not null loop
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.return_due', 'Due back tomorrow: ' || r.asset_name, 'Return it by ' || public.team_mail_day(r.due_back) || '.',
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
  /* A loan past the setting's days: the colleague holding it and whoever
     works Team › Assets are told once, read once the item is back. */
  for r in select l.id, l.out_to, l.out_to_name, l.out_at, a.name as asset_name, a.ref
             from public.asset_loans l join public.assets a on a.id = l.asset_id
            where l.back_at is null and public.asset_loan_late(l.out_at) loop
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select x.id, 'asset.loan_overdue', 'Overdue: ' || r.asset_name,
           case when x.id = r.out_to then 'Taken out on ' || public.team_mail_day((r.out_at at time zone public.agency_tz())::date) || '. Return it to its place.'
                else r.ref || ' · taken out by ' || r.out_to_name || ' on ' || public.team_mail_day((r.out_at at time zone public.agency_tz())::date) || '.' end,
           case when x.id = r.out_to then v_link || '?s=mine&view=assets' else v_link || '?s=team&tab=assets&aview=loans' end,
           'asset.loan_overdue:' || r.id::text || ':' || x.id::text
      from public.team_members x
     where x.active and x.removed_at is null and not coalesce(x.system, false)
       and (x.id = r.out_to or public.allowed_of(x.id, 'team.assets', 'work'))
    on conflict (dedupe_key) do nothing;
    v_late := v_late + 1;
  end loop;
  perform public.job_beat('asset-due', true, n || ' due tomorrow, ' || v_late || ' loans overdue');
  return jsonb_build_object('ok', true, 'due', n, 'late', v_late);
end $$;
revoke all on function public.asset_due_run() from public, anon, authenticated;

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
                    'asset.file', 'asset.returned', 'asset.type', 'asset.undone',
                    'asset.loaned', 'asset.loan_returned', 'asset.loan_undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

/* The scan page joins Page availability. */
create or replace function public.page_keys()
returns text[]
language sql immutable set search_path = public as $$
  select array['admin', 'client', 'review', 'script', 'details', 'creators', 'creator', 'quote', 'supplier', 'verify',
               'careers', 'feedback', 'home', 'notfound', 'card', 'pos', 'sign', 'scan']
$$;
revoke all on function public.page_keys() from public, anon, authenticated;

create or replace function public.page_name(p text)
returns text
language sql immutable set search_path = public as $$
  select case p when 'admin' then 'Console' when 'client' then 'Client portal' when 'review' then 'Content Review'
    when 'script' then 'Video Scripts' when 'details' then 'Details form' when 'creators' then 'Creator selection'
    when 'creator' then 'Creator page' when 'quote' then 'Quotation portal' when 'supplier' then 'Supplier form'
    when 'verify' then 'Verify a document' when 'careers' then 'Candidate page' when 'feedback' then 'Feedback form'
    when 'home' then 'Front page' when 'notfound' then 'Page not found' when 'card' then 'Namecards'
    when 'pos' then 'Payments' when 'sign' then 'Document signing'
    when 'scan' then 'Equipment scan' end
$$;
revoke all on function public.page_name(text) from public, anon, authenticated;

/* Settings › Assets › Loans: overdue after N days, a Business setting. */
create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'feedback_reuse_minutes', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days',
    'voice_wrap_s', 'voice_close_s',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'leave_notice_days',
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default', 'asset_loan_days'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'feedback_reuse_minutes' and (v_v < 0 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'voice_remind_days' and (v_v < 1 or v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wrap_s' and (v_v < 15 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_close_s' and (v_v < 5 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_at' and (v_v < 600 or v_v > 1100 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 30)))
       or (v_k = 'team_mail_urgent_hours' and (v_v < 1 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_default' and v_v not in (0, 1, 2))
       or (v_k = 'asset_loan_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'leave_notice_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  /* A voice call closes after it wraps up: Close at fewer seconds left than
     Wrap up at, as the two stand on the From day. */
  if (p_values ? 'voice_wrap_s' or p_values ? 'voice_close_s')
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting('voice_close_s', p_from), 10)
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting('voice_wrap_s', p_from), 30) then
    return jsonb_build_object('error', 'bad-value', 'key', case when p_values ? 'voice_close_s' then 'voice_close_s' else 'voice_wrap_s' end);
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then 'SST' when 'term_1_3' then 'Under 3 months' when 'term_4_5' then '3-month commitment'
        when 'term_6_11' then '6-month commitment' when 'term_12_23' then '12-month commitment' when 'term_18_23' then '18-month commitment' when 'term_24' then '24-month commitment'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'feedback_reuse_minutes' then 'Same feedback request by email within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in MYR' when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Time to complete voice screening'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'voice_wrap_s' then 'Call wrap-up starts at' when 'voice_close_s' then 'Call ends at'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        when 'team_mail_on' then 'Team email reminders' when 'team_mail_at' then 'Team email reminders time'
        when 'team_mail_urgent_hours' then 'Urgent team email after' when 'team_mail_default' then 'Team email reminders default'
        when 'asset_loan_days' then 'Loans overdue after'
        when 'leave_notice_days' then 'Leave notice'
        else 'Report due' end;
      v_pre := case when v_k = 'fx_sgd' then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days', 'asset_loan_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('voice_wrap_s', 'voice_close_s') then ' seconds left'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_default' then case when v_v = 1 then 'On' when v_v = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at', 'team_mail_at', 'team_mail_default') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;
revoke all on function public.app_settings_set(date, jsonb) from public, anon;
grant execute on function public.app_settings_set(date, jsonb) to authenticated;

/* The team email reminders list an overdue loan while unread, and the
   loan and yearly check kinds the plan names, beside asset.issued and
   asset.terms. */
insert into public.team_mail_ack_kinds (kind) values ('asset.loan_overdue'), ('asset.loan'), ('asset.check') on conflict do nothing;

-- END OF ASSET LOANS ---------------------------------------------------------
select public.functions_tidy();
