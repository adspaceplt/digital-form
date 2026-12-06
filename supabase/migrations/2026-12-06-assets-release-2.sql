-- ===========================================================================
-- COMPANY ASSETS, RELEASE 2 (2026-12-06)
-- ===========================================================================
-- WHY: the user approved release 2 of Company assets on 2026-12-05 from the
-- mockups (docs/ASSETS-PLAN.md, release 2): damage reports, the decision
-- (HR recommends, an admin confirms or changes it), the colleague's written
-- consent or dispute, the monthly deduction lines for payroll, repairs,
-- disposal, the yearly check and the rest of Settings › Assets.
-- LAYERS (DESIGN.md §7): a report, a repair, a disposal and a deduction
-- line link their asset, colleague, supplier and report by id, the names
-- snapshots beside them (layer 1); a report's reference is the agency's
-- numbering (`id_formats` `damage`, DMG) and every figure the team may
-- change is a Business setting (layer 2); the reports feed the deduction
-- lines payroll reads, My records and the bell (layer 4, docs/MAP.md §B).
-- WHAT IT CHANGES
--   * `asset_reports` (DMG-0001): an asset damaged, lost, stolen or stopped
--     working, by the colleague (behind My records' proof, an asset they
--     hold) or by Team › Assets at Edit for them; HR's recommendation
--     (Edit), the final decision (Full control; capped at the current
--     value, the % by cause a setting, the amount typed or worked out, one
--     payment or a salary deduction over N months), the colleague's
--     acceptance (a tick and their typed name, kept as the written consent)
--     or dispute inside the window (back to HR, the earlier round kept in
--     `rounds`). State is derived on every read, never stored.
--   * `asset_payments`: one line a month a salary deduction accepted, and
--     each one-off payment recorded; a line is ticked once deducted in
--     AutoCount; a report closes at nothing owed. A salary deduction is
--     refused where the month's asset deductions would pass half the
--     colleague's salary in force (`personnel_salaries`, the Employment Act
--     1955): never answered, never a setting.
--   * `asset_repairs`: why (Warranty, Wear and tear, a damage report), the
--     repairer (`suppliers.id`), sent on, back by, cost, done on; one open a
--     time; the record totals the spend.
--   * `asset_disposals`: Sold, Scrapped, Lost for good or Donated, its day,
--     what was received against the value then; Revert keeps the row.
--   * `asset_checks`, `asset_check_answers`: the yearly check, opened in
--     the setting's month by the morning job (or by HR), each colleague
--     ticking what they still hold and saying what differs; Close check.
--   * `asset_files` takes a report's, a repair's and a disposal's files
--     (`report_id`, `repair_id`, `disposal_id`; kinds damage, police, quote,
--     proof); a colleague may file a photo on an asset they hold.
--   * `asset_json` derives In repair, Lost and Disposed; an asset with any
--     of these is kept with its history (`in-use`); nothing in repair, lost
--     or disposed is assigned or taken out (`scan_item` `away`).
--   * Settings (Business settings): `asset_pay_wear`, `_accident`,
--     `_negligence`, `_loss` (100), `asset_decide_two` (1),
--     `asset_dispute_days` (7), `asset_deduct_months` (12),
--     `asset_deduct_max` (500), `asset_check_month` (12, 0 never),
--     `asset_check_days` (30). Settings › Numbering takes Damage report
--     numbers.
--   * Bell notices (no email): `asset.reported` and `asset.disputed` to
--     Team › Assets at Edit, `asset.recommended` to Full control,
--     `asset.decided` to the colleague (open until the window ends),
--     `asset.check` to each holder, `asset.check_difference` to Edit. The
--     team reminders list `asset.decided` while unread.
--   * `activity_section` files the new acts under Team; `delete_kinds`
--     takes `asset_report_delete`.
-- ORDER: this file first (an open tab of the pages before it reads an asset
-- in repair as Assigned and offers none of the new acts), then the pages.
-- No edge function changes (sign-upload and sign-download ask
-- `asset_file_may` and `asset_file_key`, which this file widens). A failed
-- run leaves the database as it was (one transaction). Safe to run twice.
-- ROLLBACK (in order): unschedule nothing (the `asset-due` job keeps its
-- name); drop the functions this file creates (asset_report_*,
-- asset_reports_*, asset_repair_*, asset_dispose*, asset_check*,
-- asset_deduction*, asset_payments_*, asset_wage, asset_wage_ok,
-- asset_staff_tell, asset_report_json, asset_report_mine_json,
-- asset_decision_check, asset_report_ref_take, asset_lines_make); run
-- `asset_json`, `asset_get`, `asset_delete`, `asset_assign`, `assets_mine`,
-- `asset_due_run`, `scan_item`, `activity_section` and `app_settings_set`
-- from 2026-12-05-assets-loans.sql, `assets_list`, `asset_file_may`,
-- `asset_file_add`, `asset_file_key`, `id_format_set` and `id_formats_list`
-- from 2026-12-05-assets-release-1.sql; delete from delete_kinds where kind
-- = 'rpc:asset_report_delete'; delete from team_mail_ack_kinds where kind =
-- 'asset.decided'; delete from app_settings where key like 'asset\_%' and
-- key <> 'asset_loan_days'; delete from id_formats where kind = 'damage' and
-- restore `id_formats_kind_check`; drop the three columns and restore
-- `asset_files_kind_check`; drop the tables asset_check_answers,
-- asset_checks, asset_payments, asset_repairs, asset_disposals,
-- asset_reports.
-- ===========================================================================

-- ASSET DAMAGE, REPAIRS, DISPOSAL AND CHECKS ----------------------------------

create table if not exists public.asset_reports (
  id             uuid primary key default gen_random_uuid(),
  ref            text not null unique,
  asset_id       uuid not null references public.assets(id) on delete restrict,
  member_id      uuid references public.team_members(id) on delete set null,
  member_name    text not null,
  assignment_id  uuid references public.asset_assignments(id) on delete set null,
  kind           text not null check (kind in ('damaged', 'lost', 'stolen', 'stopped')),
  happened_on    date not null,
  what           text not null check (char_length(what) between 1 and 2000),
  made_by        text,
  made_by_id     uuid references public.team_members(id) on delete set null,
  rec_outcome    text check (rec_outcome in ('pays', 'none', 'repair', 'insurance', 'writeoff')),
  rec_cause      text check (rec_cause in ('wear', 'accident', 'negligence', 'loss')),
  rec_cost       numeric(12, 2) check (rec_cost >= 0),
  rec_pct        numeric(5, 2) check (rec_pct between 0 and 100),
  rec_amount     numeric(12, 2) check (rec_amount >= 0),
  rec_how        text check (rec_how in ('once', 'salary')),
  rec_months     int check (rec_months between 1 and 60),
  rec_note       text check (char_length(rec_note) <= 1000),
  rec_by         text,
  rec_by_id      uuid references public.team_members(id) on delete set null,
  rec_at         timestamptz,
  outcome        text check (outcome in ('pays', 'none', 'repair', 'insurance', 'writeoff')),
  cause          text check (cause in ('wear', 'accident', 'negligence', 'loss')),
  cost           numeric(12, 2) check (cost >= 0),
  pct            numeric(5, 2) check (pct between 0 and 100),
  amount         numeric(12, 2) check (amount >= 0),
  how            text check (how in ('once', 'salary')),
  months         int check (months between 1 and 60),
  note           text check (char_length(note) <= 1000),
  decided_by     text,
  decided_by_id  uuid references public.team_members(id) on delete set null,
  decided_at     timestamptz,
  window_days    int,
  accepted_at    timestamptz,
  consent_name   text check (char_length(consent_name) <= 160),
  consent_words  text check (char_length(consent_words) <= 1000),
  rounds         jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists asset_reports_asset_idx on public.asset_reports (asset_id, created_at desc);
create index if not exists asset_reports_member_idx on public.asset_reports (member_id, created_at desc);
alter table public.asset_reports enable row level security;
revoke all on table public.asset_reports from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_reports;
create trigger whom_ids before insert or update on public.asset_reports
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'rec_by', 'rec_by_id', 'decided_by', 'decided_by_id');

create table if not exists public.asset_payments (
  id          uuid primary key default gen_random_uuid(),
  report_id   uuid not null references public.asset_reports(id) on delete cascade,
  member_id   uuid references public.team_members(id) on delete set null,
  kind        text not null check (kind in ('salary', 'payment')),
  month       date check (month = date_trunc('month', month)::date),
  n           int,
  of_n        int,
  amount      numeric(12, 2) not null check (amount > 0),
  paid_on     date,
  note        text check (char_length(note) <= 500),
  adjusted    jsonb,
  done_at     timestamptz,
  done_by     text,
  done_by_id  uuid references public.team_members(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint asset_payments_kind_month_check check ((kind = 'salary') = (month is not null))
);
create index if not exists asset_payments_report_idx on public.asset_payments (report_id, month);
create index if not exists asset_payments_month_idx on public.asset_payments (month, member_id) where kind = 'salary';
alter table public.asset_payments enable row level security;
revoke all on table public.asset_payments from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_payments;
create trigger whom_ids before insert or update on public.asset_payments
  for each row execute function public.whom_ids('done_by', 'done_by_id');

create table if not exists public.asset_repairs (
  id             uuid primary key default gen_random_uuid(),
  asset_id       uuid not null references public.assets(id) on delete restrict,
  why            text not null check (why in ('warranty', 'wear', 'damage')),
  report_id      uuid references public.asset_reports(id) on delete set null,
  supplier_id    uuid references public.suppliers(id) on delete set null,
  supplier_name  text,
  sent_on        date not null,
  back_by        date,
  cost           numeric(12, 2) check (cost >= 0 and cost < 10000000),
  done_on        date,
  note           text check (char_length(note) <= 1000),
  made_by        text,
  made_by_id     uuid references public.team_members(id) on delete set null,
  updated_by     text,
  updated_by_id  uuid references public.team_members(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint asset_repairs_back_check check (back_by is null or back_by >= sent_on),
  constraint asset_repairs_done_check check (done_on is null or done_on >= sent_on)
);
create unique index if not exists asset_repairs_open_idx on public.asset_repairs (asset_id) where done_on is null;
alter table public.asset_repairs enable row level security;
revoke all on table public.asset_repairs from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_repairs;
create trigger whom_ids before insert or update on public.asset_repairs
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'updated_by', 'updated_by_id');

create table if not exists public.asset_disposals (
  id             uuid primary key default gen_random_uuid(),
  asset_id       uuid not null references public.assets(id) on delete restrict,
  how            text not null check (how in ('sold', 'scrapped', 'lost', 'donated')),
  disposed_on    date not null,
  received       numeric(12, 2) check (received >= 0 and received < 10000000),
  value_then     numeric(12, 2),
  note           text check (char_length(note) <= 1000),
  made_by        text,
  made_by_id     uuid references public.team_members(id) on delete set null,
  reverted_at    timestamptz,
  reverted_by    text,
  reverted_by_id uuid references public.team_members(id) on delete set null,
  created_at     timestamptz not null default now()
);
create unique index if not exists asset_disposals_open_idx on public.asset_disposals (asset_id) where reverted_at is null;
alter table public.asset_disposals enable row level security;
revoke all on table public.asset_disposals from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_disposals;
create trigger whom_ids before insert or update on public.asset_disposals
  for each row execute function public.whom_ids('made_by', 'made_by_id', 'reverted_by', 'reverted_by_id');

create table if not exists public.asset_checks (
  id           uuid primary key default gen_random_uuid(),
  year         int not null unique check (year between 2023 and 2099),
  opened_on    date not null,
  due_on       date not null,
  opened_by    text,
  opened_by_id uuid references public.team_members(id) on delete set null,
  closed_at    timestamptz,
  closed_by    text,
  closed_by_id uuid references public.team_members(id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.asset_checks enable row level security;
revoke all on table public.asset_checks from public, anon, authenticated;
drop trigger if exists whom_ids on public.asset_checks;
create trigger whom_ids before insert or update on public.asset_checks
  for each row execute function public.whom_ids('opened_by', 'opened_by_id', 'closed_by', 'closed_by_id');

create table if not exists public.asset_check_answers (
  check_id    uuid not null references public.asset_checks(id) on delete cascade,
  member_id   uuid not null references public.team_members(id) on delete cascade,
  member_name text not null,
  held        jsonb not null default '[]'::jsonb,
  kept        jsonb,
  note        text check (char_length(note) <= 1000),
  answered_at timestamptz,
  primary key (check_id, member_id)
);
alter table public.asset_check_answers enable row level security;
revoke all on table public.asset_check_answers from public, anon, authenticated;

/* A report's, a repair's and a disposal's files beside the asset's own. */
alter table public.asset_files add column if not exists report_id uuid references public.asset_reports(id) on delete set null;
alter table public.asset_files add column if not exists repair_id uuid references public.asset_repairs(id) on delete set null;
alter table public.asset_files add column if not exists disposal_id uuid references public.asset_disposals(id) on delete set null;
alter table public.asset_files drop constraint if exists asset_files_kind_check;
alter table public.asset_files add constraint asset_files_kind_check
  check (kind in ('receipt', 'photo', 'handover', 'return', 'damage', 'police', 'quote', 'proof'));

/* The figures the user kept (2026-12-05), seeded once a key. */
insert into public.app_settings (key, from_date, value)
select x.k, date '2023-08-14', x.v
  from (values ('asset_pay_wear', 100), ('asset_pay_accident', 100), ('asset_pay_negligence', 100), ('asset_pay_loss', 100),
               ('asset_decide_two', 1), ('asset_dispute_days', 7), ('asset_deduct_months', 12), ('asset_deduct_max', 500),
               ('asset_check_month', 12), ('asset_check_days', 30)) x(k, v)
 where not exists (select 1 from public.app_settings s where s.key = x.k);

/* Damage report numbers beside the others (Settings › Numbering): DMG-0001. */
/* Restated only while it lacks 'damage': a re-run never narrows a check a
   later band widened, and an earlier band adds it not valid. */
do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''damage''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage'));
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values ('damage', 'DMG', 4, 1)
on conflict (kind) do nothing;

/* The next damage report reference, DMG-0001, taken under the row's lock. */
create or replace function public.asset_report_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v text;
begin
  select * into f from public.id_formats x where x.kind = 'damage' for update;
  if f.kind is null or f.prefix is null then return null; end if;
  loop
    v := f.prefix || '-' || lpad(f.next_no::text, greatest(f.width, length(f.next_no::text)), '0');
    f.next_no := f.next_no + 1;
    exit when not exists (select 1 from public.asset_reports r where upper(r.ref) = upper(v));
  end loop;
  update public.id_formats set next_no = f.next_no where kind = 'damage';
  return v;
end $$;
revoke all on function public.asset_report_ref_take() from public, anon, authenticated;

/* Tell whoever works Team › Assets at a level, once a key, the doer aside. */
create or replace function public.asset_staff_tell(p_level text, p_kind text, p_title text, p_body text, p_link text, p_key text, p_except uuid)
returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  select x.id, p_kind, p_title, p_body, p_link, p_key || ':' || x.id::text
    from public.team_members x
   where x.active and x.removed_at is null and not coalesce(x.system, false)
     and x.id is distinct from p_except and public.allowed_of(x.id, 'team.assets', p_level)
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.asset_staff_tell(text, text, text, text, text, text, uuid) from public, anon, authenticated;

/* The salary in force on a day (confirmed once the Confirm Date has passed),
   read for the legal limit alone: never answered to a page. */
create or replace function public.asset_wage(p_member uuid, p_on date)
returns numeric language sql stable security definer set search_path = public as $$
  select case when s.confirmed is not null and (public.personnel_confirm_date(r.join_date, r.probation_months) is null
                   or public.personnel_confirm_date(r.join_date, r.probation_months) <= p_on) then s.confirmed
              else coalesce(s.probation, s.confirmed) end
    from public.personnel_salaries s left join public.personnel_records r on r.team_member_id = s.team_member_id
   where s.team_member_id = p_member
$$;
revoke all on function public.asset_wage(uuid, date) from public, anon, authenticated;

/* Whether a salary deduction over months from a month keeps every asset
   deduction of each month at half the salary in force or under (the
   Employment Act 1955): null where it does, else why not. */
create or replace function public.asset_wage_ok(p_member uuid, p_report uuid, p_from date, p_months int, p_amount numeric)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_each numeric := round(p_amount / p_months, 2);
  v_m date;
  v_w numeric;
  v_other numeric;
begin
  for i in 0 .. p_months - 1 loop
    v_m := (p_from + make_interval(months => i))::date;
    v_w := public.asset_wage(p_member, v_m);
    if v_w is null or v_w <= 0 then return 'no-salary'; end if;
    select coalesce(sum(p.amount), 0) into v_other from public.asset_payments p
     where p.member_id = p_member and p.kind = 'salary' and p.month = v_m and p.report_id is distinct from p_report;
    if (v_other + (case when i = p_months - 1 then p_amount - v_each * (p_months - 1) else v_each end)) > v_w * 0.5 then
      return 'over-limit';
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.asset_wage_ok(uuid, uuid, date, int, numeric) from public, anon, authenticated;

/* One report as every list reads it: its asset, its derived state and what
   is owed. HR's recommendation and earlier rounds where `p_full`. */
create or replace function public.asset_report_json(r public.asset_reports, p_full boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.assets;
  v_paid numeric;
  v_owed numeric;
  v_state text;
  v_until date;
begin
  select * into a from public.assets x where x.id = r.asset_id;
  select coalesce(sum(p.amount), 0) into v_paid from public.asset_payments p where p.report_id = r.id and p.done_at is not null;
  v_owed := case when r.decided_at is not null then greatest(0, coalesce(r.amount, 0) - v_paid) else 0 end;
  v_state := case
    when r.decided_at is null then case when r.rec_at is not null then 'recommended'
                                        when jsonb_array_length(r.rounds) > 0 then 'disputed' else 'reported' end
    when v_owed = 0 then 'closed'
    when r.accepted_at is null and v_paid = 0 then 'decided'
    else 'settling' end;
  v_until := case when r.decided_at is not null then (r.decided_at at time zone public.agency_tz())::date + coalesce(r.window_days, 7) end;
  return jsonb_build_object('id', r.id, 'ref', r.ref, 'asset_id', r.asset_id, 'asset', a.name, 'asset_ref', a.ref,
    'member_id', r.member_id, 'name', r.member_name, 'kind', r.kind, 'happened_on', r.happened_on, 'what', r.what,
    'made_by', r.made_by, 'made_by_id', r.made_by_id, 'created_at', r.created_at, 'updated_at', r.updated_at, 'state', v_state,
    'paid', v_paid, 'owed', v_owed, 'until', v_until,
    'final', case when r.decided_at is not null then jsonb_build_object('outcome', r.outcome, 'cause', r.cause, 'cost', r.cost,
      'pct', r.pct, 'amount', r.amount, 'how', r.how, 'months', r.months, 'note', r.note, 'by', r.decided_by,
      'at', r.decided_at) end,
    'accepted_at', r.accepted_at, 'consent_name', r.consent_name, 'consent_words', r.consent_words,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'month', p.month, 'n', p.n, 'of_n', p.of_n,
        'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note, 'done_at', p.done_at, 'done_by', p.done_by)
        order by p.month nulls last, p.created_at) from public.asset_payments p where p.report_id = r.id), '[]'::jsonb))
    || case when p_full then jsonb_build_object(
      'rec', case when r.rec_at is not null then jsonb_build_object('outcome', r.rec_outcome, 'cause', r.rec_cause, 'cost', r.rec_cost,
        'pct', r.rec_pct, 'amount', r.rec_amount, 'how', r.rec_how, 'months', r.rec_months, 'note', r.rec_note, 'by', r.rec_by,
        'at', r.rec_at) end,
      'rounds', r.rounds,
      'as_rec', r.rec_at is not null and r.decided_at is not null
        and (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months)) else '{}'::jsonb end;
end $$;
revoke all on function public.asset_report_json(public.asset_reports, boolean) from public, anon, authenticated;

/* One asset as every list reads it: its type, value today, derived status
   (Available, Assigned, On loan, Overdue, In repair, Lost, Disposed) and who
   holds it. */
create or replace function public.asset_json(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  a public.assets;
  t public.asset_types;
  h public.asset_assignments;
  l public.asset_loans;
  rp public.asset_repairs;
  dp public.asset_disposals;
  v_lost boolean;
  v_state text;
begin
  select * into a from public.assets x where x.id = p_id;
  if a.id is null then return null; end if;
  select * into t from public.asset_types x where x.id = a.type_id;
  select * into h from public.asset_assignments x where x.asset_id = a.id and x.returned_on is null;
  select * into l from public.asset_loans x where x.asset_id = a.id and x.back_at is null;
  select * into rp from public.asset_repairs x where x.asset_id = a.id and x.done_on is null;
  select * into dp from public.asset_disposals x where x.asset_id = a.id and x.reverted_at is null;
  v_lost := exists (select 1 from public.asset_reports r where r.asset_id = a.id and r.kind in ('lost', 'stolen')
                       and public.asset_report_json(r, false) ->> 'state' <> 'closed');
  v_state := case when dp.id is not null then 'disposed'
                  when rp.id is not null then 'in_repair'
                  when v_lost then 'lost'
                  when h.id is not null then 'assigned'
                  when l.id is not null then case when public.asset_loan_late(l.out_at) then 'overdue' else 'on_loan' end
                  else 'available' end;
  return jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'serial', a.serial, 'location', a.location,
    'condition', a.condition, 'type_id', a.type_id, 'type', t.name, 'grp', t.grp, 'life', t.life_years,
    'supplier_id', a.supplier_id, 'supplier', (select s.name from public.suppliers s where s.id = a.supplier_id),
    'purchased_on', a.purchased_on, 'cost', a.cost, 'warranty_until', a.warranty_until, 'bukku_bill', a.bukku_bill,
    'note', a.note, 'value', case when dp.id is not null then 0 else public.asset_value(a.cost, a.purchased_on, t.life_years, v_today) end,
    'state', v_state,
    'made_by', a.made_by, 'made_by_id', a.made_by_id, 'created_at', a.created_at, 'updated_at', a.updated_at,
    'holder', case when h.id is not null then jsonb_build_object('id', h.id, 'member_id', h.member_id, 'name', h.member_name,
      'since', h.handed_on, 'due_back', h.due_back, 'acked_at', h.acked_at, 'terms_version', h.terms_version) end,
    'loan', case when l.id is not null then jsonb_build_object('id', l.id, 'member_id', l.out_to, 'name', l.out_to_name,
      'out_at', l.out_at) end,
    'repair', case when rp.id is not null then jsonb_build_object('id', rp.id, 'supplier', rp.supplier_name, 'sent_on', rp.sent_on,
      'back_by', rp.back_by) end,
    'disposal', case when dp.id is not null then jsonb_build_object('id', dp.id, 'how', dp.how, 'on', dp.disposed_on) end,
    'used', exists (select 1 from public.asset_assignments x where x.asset_id = a.id)
         or exists (select 1 from public.asset_loans x where x.asset_id = a.id)
         or exists (select 1 from public.asset_reports x where x.asset_id = a.id)
         or exists (select 1 from public.asset_repairs x where x.asset_id = a.id)
         or exists (select 1 from public.asset_disposals x where x.asset_id = a.id));
end $$;
revoke all on function public.asset_json(uuid) from public, anon, authenticated;

/* Team › Assets: the register, the open damage reports, what is owed and
   what the sheets choose from. */
create or replace function public.assets_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_reports jsonb;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select coalesce(jsonb_agg(x.j order by x.c desc), '[]'::jsonb) into v_reports
    from (select public.asset_report_json(r, false) as j, r.created_at as c from public.asset_reports r) x
   where x.j ->> 'state' <> 'closed';
  return jsonb_build_object('ok', true,
    'rows', coalesce((select jsonb_agg(public.asset_json(a.id) order by t.sort, lower(a.name), a.ref)
                        from public.assets a join public.asset_types t on t.id = a.type_id), '[]'::jsonb),
    'reports', v_reports,
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'grp', t.grp, 'life', t.life_years)
                                order by t.sort, lower(t.name)) from public.asset_types t), '[]'::jsonb),
    'people', public.asset_people(),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name))
                             from public.suppliers s where s.status <> 'inactive'), '[]'::jsonb),
    'terms', (select jsonb_build_object('version', (public.asset_terms_now() ->> 'version')::int)),
    'decide_two', coalesce(public.app_setting('asset_decide_two', null), 1) = 1,
    'next_ref', (select f.prefix || '-' || lpad(f.next_no::text, greatest(f.width, length(f.next_no::text)), '0')
                   from public.id_formats f where f.kind = 'asset'));
end $$;
revoke all on function public.assets_list() from public, anon;
grant execute on function public.assets_list() to authenticated;

/* One asset's record: the asset, its holders, scans, damage reports,
   repairs, disposals and files. */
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
    'reports', coalesce((select jsonb_agg(public.asset_report_json(r, false) order by r.created_at desc)
                           from public.asset_reports r where r.asset_id = p_id), '[]'::jsonb),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'why', x.why, 'report_id', x.report_id,
                            'report_ref', (select r.ref from public.asset_reports r where r.id = x.report_id),
                            'supplier_id', x.supplier_id, 'supplier', x.supplier_name, 'sent_on', x.sent_on, 'back_by', x.back_by,
                            'cost', x.cost, 'done_on', x.done_on, 'note', x.note, 'made_by', x.made_by, 'created_at', x.created_at,
                            'updated_at', x.updated_at) order by x.sent_on desc, x.created_at desc)
                           from public.asset_repairs x where x.asset_id = p_id), '[]'::jsonb),
    'spent', (select coalesce(sum(x.cost), 0) from public.asset_repairs x where x.asset_id = p_id),
    'disposals', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'how', x.how, 'on', x.disposed_on, 'received', x.received,
                              'value_then', x.value_then, 'note', x.note, 'made_by', x.made_by, 'created_at', x.created_at,
                              'reverted_at', x.reverted_at, 'reverted_by', x.reverted_by) order by x.created_at desc)
                             from public.asset_disposals x where x.asset_id = p_id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'size', f.size,
                                'assignment_id', f.assignment_id, 'report_id', f.report_id, 'repair_id', f.repair_id,
                                'disposal_id', f.disposal_id, 'made_by', f.made_by,
                                'created_at', f.created_at, 'removed_at', f.removed_at) order by f.created_at)
                         from public.asset_files f where f.asset_id = p_id), '[]'::jsonb));
end $$;
revoke all on function public.asset_get(uuid) from public, anon;
grant execute on function public.asset_get(uuid) to authenticated;

/* Delete an asset nothing names: never one assigned, lent, reported,
   repaired or disposed before. */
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
  if (public.asset_json(a.id) ->> 'used')::boolean then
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
   acknowledge it in My records. An item on loan is returned first; one in
   repair, lost or disposed is not handed out. */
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
  if exists (select 1 from public.asset_assignments x where x.asset_id = a.id and x.returned_on is null)
     or public.asset_json(a.id) ->> 'state' in ('in_repair', 'lost', 'disposed') then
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

/* One item as /scan/ reads it: in, out (to whom), assigned, away (in
   repair, lost or disposed) or not shared equipment. */
create or replace function public.scan_item(p_id uuid, p_me uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.assets;
  t public.asset_types;
  l public.asset_loans;
  v_assigned boolean;
  v_away boolean;
begin
  select * into a from public.assets x where x.id = p_id;
  if a.id is null then return null; end if;
  select * into t from public.asset_types x where x.id = a.type_id;
  select * into l from public.asset_loans x where x.asset_id = a.id and x.back_at is null;
  v_assigned := exists (select 1 from public.asset_assignments h where h.asset_id = a.id and h.returned_on is null);
  v_away := l.id is null and public.asset_json(a.id) ->> 'state' in ('in_repair', 'lost', 'disposed');
  return jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name, 'type', t.name, 'location', a.location,
    'shared', t.grp = 'gear',
    'state', case when t.grp <> 'gear' then 'not-shared' when v_assigned then 'assigned' when l.id is not null then 'out'
                  when v_away then 'away' else 'in' end,
    'loan', case when l.id is not null then jsonb_build_object('id', l.id, 'name', l.out_to_name, 'mine', l.out_to = p_me,
      'out_at', l.out_at, 'late', public.asset_loan_late(l.out_at)) end);
end $$;
revoke all on function public.scan_item(uuid, uuid) from public, anon, authenticated;

/* Whether the caller may file a photo on an asset: Team › Assets at Edit,
   or the colleague holding it (to report it damaged or lost). */
create or replace function public.asset_file_may(p_asset uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select a.id from public.assets a
   where a.id = p_asset
     and (public.assets_may('work')
          or exists (select 1 from public.asset_assignments h where h.asset_id = a.id and h.returned_on is null and h.member_id = (public.ops_me()).id)
          or exists (select 1 from public.asset_loans l where l.asset_id = a.id and l.back_at is null and l.out_to = (public.ops_me()).id))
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
  v_work boolean := public.assets_may('work');
begin
  if me.id is null or public.asset_file_may(p_asset) is null then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets x where x.id = p_asset;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(p_kind, '') not in ('receipt', 'photo', 'handover', 'return', 'damage', 'police', 'quote', 'proof')
     or (not v_work and p_kind not in ('damage', 'police')) then return jsonb_build_object('error', 'bad-kind'); end if;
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

/* The key of a file the caller may open (sign-download): Team › Assets at
   View, or the colleague a report's file is about. */
create or replace function public.asset_file_key(p_file uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f public.asset_files;
begin
  select * into f from public.asset_files x where x.id = p_file;
  if not public.assets_may('view')
     and not (f.report_id is not null and exists (select 1 from public.asset_reports r where r.id = f.report_id and r.member_id = (public.ops_me()).id)) then
    return jsonb_build_object('error', 'denied');
  end if;
  if f.id is null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', f.key, 'asset', f.asset_id, 'name', f.name);
end $$;
revoke all on function public.asset_file_key(uuid) from public, anon;
grant execute on function public.asset_file_key(uuid) to authenticated;

/* Files added in the same act join it: a report's photos, a repair's quote,
   a disposal's proof. */
create or replace function public.asset_files_to(p_asset uuid, p_files uuid[], p_report uuid, p_repair uuid, p_disposal uuid)
returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  update public.asset_files f
     set report_id = coalesce(p_report, f.report_id), repair_id = coalesce(p_repair, f.repair_id),
         disposal_id = coalesce(p_disposal, f.disposal_id),
         kind = case when p_repair is not null and f.kind in ('photo', 'receipt') then 'quote'
                     when p_disposal is not null and f.kind in ('photo', 'receipt') then 'proof'
                     when p_report is not null and f.kind in ('photo', 'receipt') then 'damage' else f.kind end
   where f.asset_id = p_asset and f.id = any(coalesce(p_files, '{}'::uuid[])) and f.removed_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.asset_files_to(uuid, uuid[], uuid, uuid, uuid) from public, anon, authenticated;

/* A report filed: the asset, the colleague it is about, what happened. */
create or replace function public.asset_report_make(p_me public.team_members, p_asset uuid, p_member uuid, p_kind text,
                                                    p_on date, p_what text, p_files uuid[], p_assignment uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  a public.assets;
  t public.team_members;
  r public.asset_reports;
  v_what text := btrim(coalesce(p_what, ''));
  v_ref text;
  v_word text;
begin
  select * into a from public.assets x where x.id = p_asset for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.asset_json(a.id) ->> 'state' = 'disposed' then return jsonb_build_object('error', 'disposed'); end if;
  select * into t from public.team_members x where x.id = p_member and x.removed_at is null and not coalesce(x.system, false);
  if t.id is null then return jsonb_build_object('error', 'bad-colleague'); end if;
  if coalesce(p_kind, '') not in ('damaged', 'lost', 'stolen', 'stopped') then return jsonb_build_object('error', 'bad-kind'); end if;
  if p_on is null or p_on > v_today or p_on < v_today - 365 then return jsonb_build_object('error', 'bad-date'); end if;
  if char_length(v_what) = 0 then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(v_what) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'what', 'max', 2000); end if;
  if p_kind = 'stolen' and not exists (select 1 from public.asset_files f where f.asset_id = a.id and f.id = any(coalesce(p_files, '{}'::uuid[]))
                                                                       and f.removed_at is null) then
    return jsonb_build_object('error', 'police-needed');
  end if;
  v_ref := public.asset_report_ref_take();
  if v_ref is null then return jsonb_build_object('error', 'no-number'); end if;
  insert into public.asset_reports (ref, asset_id, member_id, member_name, assignment_id, kind, happened_on, what, made_by, made_by_id)
  values (v_ref, a.id, t.id, t.name, p_assignment, p_kind, p_on, v_what, p_me.name, p_me.id)
  returning * into r;
  perform public.asset_files_to(a.id, p_files, r.id, null, null);
  update public.asset_files set kind = 'police' where report_id = r.id and p_kind = 'stolen' and kind = 'damage' and name ~* '\.pdf$';
  v_word := case p_kind when 'damaged' then 'Damaged' when 'lost' then 'Lost' when 'stolen' then 'Stolen' else 'Stopped working' end;
  perform public.asset_staff_tell('work', 'asset.reported', v_word || ': ' || a.name,
    r.ref || ' · ' || t.name || ' · ' || public.register_day(p_on),
    'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=assets&report=' || r.id::text, 'asset.reported:' || r.id::text, p_me.id);
  if t.id is distinct from p_me.id then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (t.id, 'asset.reported', v_word || ': ' || a.name, r.ref || ' · reported by ' || p_me.name || '. HR will recommend what happens next.',
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.reported:' || r.id::text || ':' || t.id::text)
    on conflict (dedupe_key) do nothing;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (p_me.name, 'asset.reported', r.ref, a.name || ': ' || lower(v_word) || ', about ' || t.name);
  return jsonb_build_object('ok', true, 'id', r.id, 'ref', r.ref);
end $$;
revoke all on function public.asset_report_make(public.team_members, uuid, uuid, text, date, text, uuid[], uuid) from public, anon, authenticated;

/* Team › Assets at Edit: a report for a colleague (a return in poor
   condition starts one, naming the assignment). */
create or replace function public.asset_report_add(p_asset uuid, p_member uuid, p_kind text, p_on date, p_what text, p_files uuid[], p_assignment uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if p_assignment is not null and not exists (select 1 from public.asset_assignments h where h.id = p_assignment and h.asset_id = p_asset) then
    return jsonb_build_object('error', 'not-found');
  end if;
  return public.asset_report_make(me, p_asset, p_member, p_kind, p_on, p_what, p_files, p_assignment);
end $$;
revoke all on function public.asset_report_add(uuid, uuid, text, date, text, uuid[], uuid) from public, anon;
grant execute on function public.asset_report_add(uuid, uuid, text, date, text, uuid[], uuid) to authenticated;

/* My records: a colleague reports an asset they hold. */
create or replace function public.asset_report_mine(p_asset uuid, p_kind text, p_on date, p_what text, p_files uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  v_hold uuid;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select h.id into v_hold from public.asset_assignments h where h.asset_id = p_asset and h.member_id = me.id and h.returned_on is null;
  if v_hold is null and not exists (select 1 from public.asset_loans l where l.asset_id = p_asset and l.out_to = me.id and l.back_at is null) then
    return jsonb_build_object('error', 'not-held');
  end if;
  return public.asset_report_make(me, p_asset, me.id, p_kind, p_on, p_what, p_files, v_hold);
end $$;
revoke all on function public.asset_report_mine(uuid, text, date, text, uuid[]) from public, anon;
grant execute on function public.asset_report_mine(uuid, text, date, text, uuid[]) to authenticated;

/* One report's record: the report, its asset and files. */
create or replace function public.asset_report_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.asset_reports;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'row', public.asset_report_json(r, true), 'asset', public.asset_json(r.asset_id),
    'decide_two', coalesce(public.app_setting('asset_decide_two', null), 1) = 1,
    'pays', jsonb_build_object('wear', public.app_setting('asset_pay_wear', null), 'accident', public.app_setting('asset_pay_accident', null),
      'negligence', public.app_setting('asset_pay_negligence', null), 'loss', public.app_setting('asset_pay_loss', null)),
    'limits', jsonb_build_object('months', public.app_setting('asset_deduct_months', null), 'max', public.app_setting('asset_deduct_max', null)),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'supplier', x.supplier_name, 'cost', x.cost, 'sent_on', x.sent_on,
                            'done_on', x.done_on) order by x.sent_on desc) from public.asset_repairs x where x.report_id = r.id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'made_by', f.made_by,
                          'created_at', f.created_at, 'removed_at', f.removed_at) order by f.created_at)
                         from public.asset_files f where f.report_id = r.id), '[]'::jsonb));
end $$;
revoke all on function public.asset_report_get(uuid) from public, anon;
grant execute on function public.asset_report_get(uuid) to authenticated;

/* Edit what happened, while nothing is decided. */
create or replace function public.asset_report_edit(p_id uuid, p_kind text, p_on date, p_what text, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  v_what text := btrim(coalesce(p_what, ''));
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if coalesce(p_kind, '') not in ('damaged', 'lost', 'stolen', 'stopped') then return jsonb_build_object('error', 'bad-kind'); end if;
  if p_on is null or p_on > v_today or p_on < v_today - 365 then return jsonb_build_object('error', 'bad-date'); end if;
  if char_length(v_what) = 0 then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(v_what) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'what', 'max', 2000); end if;
  if (r.kind, r.happened_on, r.what) is not distinct from (p_kind, p_on, v_what) then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.asset_reports set kind = p_kind, happened_on = p_on, what = v_what, updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.report_edited', r.ref, 'Description edited');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_edit(uuid, text, date, text, timestamptz) from public, anon;
grant execute on function public.asset_report_edit(uuid, text, date, text, timestamptz) to authenticated;

/* Delete a report nothing names: no recommendation, no decision, no round
   and no repair; its files stay with the asset. */
create or replace function public.asset_report_delete(p_id uuid, p_ref text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.asset_reports;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if upper(btrim(coalesce(p_ref, ''))) <> upper(r.ref) then return jsonb_build_object('error', 'mismatch'); end if;
  if r.rec_at is not null or r.decided_at is not null or jsonb_array_length(r.rounds) > 0
     or exists (select 1 from public.asset_repairs x where x.report_id = r.id) then
    return jsonb_build_object('error', 'in-use');
  end if;
  delete from public.ops_notifications where dedupe_key like 'asset.reported:' || r.id::text || '%';
  delete from public.asset_reports where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.report_deleted', r.ref, 'Damage report deleted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_delete(uuid, text) from public, anon;
grant execute on function public.asset_report_delete(uuid, text) to authenticated;

/* A recommendation or a decision checked whole before anything is written:
   the outcome; for Colleague pays, the cause, the cost (capped at the
   current value), the % and the amount, one payment or a salary deduction
   over months inside the settings and the legal limit. */
create or replace function public.asset_decision_check(r public.asset_reports, p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  pl jsonb := coalesce(p, '{}'::jsonb);
  v_out text := coalesce(pl->>'outcome', '');
  v_cause text := nullif(pl->>'cause', '');
  v_cost numeric;
  v_pct numeric;
  v_amount numeric;
  v_how text := nullif(pl->>'how', '');
  v_months int;
  v_note text := nullif(btrim(coalesce(pl->>'note', '')), '');
  v_value numeric := (public.asset_json(r.asset_id) ->> 'value')::numeric;
  v_max numeric := public.app_setting('asset_deduct_max', null);
  v_mmax int := public.app_setting('asset_deduct_months', null)::int;
  v_why text;
begin
  if v_out not in ('pays', 'none', 'repair', 'insurance', 'writeoff') then return jsonb_build_object('error', 'bad-outcome'); end if;
  if v_cause is not null and v_cause not in ('wear', 'accident', 'negligence', 'loss') then return jsonb_build_object('error', 'bad-cause'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 1000); end if;
  if coalesce(pl->>'cost', '') <> '' then
    if jsonb_typeof(pl->'cost') <> 'number' or (pl->>'cost')::numeric < 0 or round((pl->>'cost')::numeric, 2) <> (pl->>'cost')::numeric then
      return jsonb_build_object('error', 'bad-cost');
    end if;
    v_cost := (pl->>'cost')::numeric;
  end if;
  if v_out <> 'pays' then
    return jsonb_build_object('ok', true, 'outcome', v_out, 'cause', v_cause, 'cost', v_cost, 'pct', null, 'amount', 0,
      'how', null, 'months', null, 'note', v_note);
  end if;
  if v_cause is null then return jsonb_build_object('error', 'bad-cause'); end if;
  if v_cost is null or v_cost <= 0 then return jsonb_build_object('error', 'bad-cost'); end if;
  if v_value is not null and v_cost > v_value then return jsonb_build_object('error', 'over-value', 'value', v_value); end if;
  if jsonb_typeof(pl->'pct') <> 'number' or (pl->>'pct')::numeric < 0 or (pl->>'pct')::numeric > 100
     or round((pl->>'pct')::numeric, 2) <> (pl->>'pct')::numeric then
    return jsonb_build_object('error', 'bad-pct');
  end if;
  v_pct := (pl->>'pct')::numeric;
  if coalesce(pl->>'amount', '') <> '' then
    if jsonb_typeof(pl->'amount') <> 'number' or round((pl->>'amount')::numeric, 2) <> (pl->>'amount')::numeric then
      return jsonb_build_object('error', 'bad-amount');
    end if;
    v_amount := (pl->>'amount')::numeric;
  else
    v_amount := round(v_cost * v_pct / 100, 2);
  end if;
  if v_amount <= 0 or v_amount > v_cost then return jsonb_build_object('error', 'bad-amount', 'cost', v_cost); end if;
  if coalesce(v_how, '') not in ('once', 'salary') then return jsonb_build_object('error', 'bad-how'); end if;
  if v_how = 'salary' then
    if jsonb_typeof(pl->'months') <> 'number' or (pl->>'months')::numeric <> trunc((pl->>'months')::numeric) or (pl->>'months')::int < 1 then
      return jsonb_build_object('error', 'bad-months', 'max', v_mmax);
    end if;
    v_months := (pl->>'months')::int;
    if v_mmax is not null and v_months > v_mmax then return jsonb_build_object('error', 'too-many-months', 'max', v_mmax); end if;
    if v_max is not null and v_max > 0 and round(v_amount / v_months, 2) > v_max then
      return jsonb_build_object('error', 'over-month-cap', 'max', v_max);
    end if;
    if r.member_id is null then return jsonb_build_object('error', 'bad-colleague'); end if;
    v_why := public.asset_wage_ok(r.member_id, r.id, (date_trunc('month', v_today) + interval '1 month')::date, v_months, v_amount);
    if v_why is not null then return jsonb_build_object('error', v_why); end if;
  end if;
  return jsonb_build_object('ok', true, 'outcome', v_out, 'cause', v_cause, 'cost', v_cost, 'pct', v_pct, 'amount', v_amount,
    'how', v_how, 'months', v_months, 'note', v_note);
end $$;
revoke all on function public.asset_decision_check(public.asset_reports, jsonb) from public, anon, authenticated;

/* HR recommends (Team › Assets at Edit), while nothing is decided; the
   admins are told. */
create or replace function public.asset_report_recommend(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.asset_reports;
  c jsonb;
  a public.assets;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set rec_outcome = c->>'outcome', rec_cause = c->>'cause', rec_cost = (c->>'cost')::numeric, rec_pct = (c->>'pct')::numeric,
         rec_amount = (c->>'amount')::numeric, rec_how = c->>'how', rec_months = (c->>'months')::int, rec_note = c->>'note',
         rec_by = me.name, rec_by_id = me.id, rec_at = now(), updated_at = now()
   where id = r.id;
  select * into a from public.assets x where x.id = r.asset_id;
  perform public.asset_staff_tell('manage', 'asset.recommended', 'Decide: ' || a.name, r.ref || ' · HR recommends · ' || r.member_name,
    'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=assets&report=' || r.id::text,
    'asset.recommended:' || r.id::text || ':' || extract(epoch from now())::bigint::text, me.id);
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.reported:' || r.id::text || '%' or dedupe_key like 'asset.disputed:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.recommended', r.ref, public.asset_decision_word(c));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_recommend(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_report_recommend(uuid, jsonb, timestamptz) to authenticated;

/* A decision in words, for the Activity record. */
create or replace function public.asset_decision_word(c jsonb)
returns text language sql immutable set search_path = public as $$
  select case c->>'outcome' when 'pays' then 'Colleague pays RM ' || to_char((c->>'amount')::numeric, 'FM999,999,990.00') ||
              case when c->>'how' = 'salary' then ' by salary deduction over ' || (c->>'months') || ' months' else ' in one payment' end
              when 'none' then 'No charge' when 'repair' then 'Company repairs' when 'insurance' then 'Insurance claim' else 'Write off' end
$$;
revoke all on function public.asset_decision_word(jsonb) from public, anon, authenticated;

/* The final decision (Team › Assets at Full control), HR's recommendation
   first where the setting asks for it; the colleague is told, and accepts
   or disputes where they pay. */
create or replace function public.asset_report_decide(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  c jsonb;
  a public.assets;
  v_days int := coalesce(public.app_setting('asset_dispute_days', null), 7)::int;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if coalesce(public.app_setting('asset_decide_two', null), 1) = 1 and r.rec_at is null then
    return jsonb_build_object('error', 'not-recommended');
  end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set outcome = c->>'outcome', cause = c->>'cause', cost = (c->>'cost')::numeric, pct = (c->>'pct')::numeric,
         amount = (c->>'amount')::numeric, how = c->>'how', months = (c->>'months')::int, note = c->>'note',
         decided_by = me.name, decided_by_id = me.id, decided_at = now(), window_days = v_days, updated_at = now()
   where id = r.id returning * into r;
  select * into a from public.assets x where x.id = r.asset_id;
  if r.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.decided', 'Decision: ' || a.name,
            case when r.amount > 0 then 'You pay RM ' || to_char(r.amount, 'FM999,999,990.00') || '. Accept or dispute by ' ||
                   public.register_day(v_today + v_days) || '.'
                 else public.asset_decision_word(c) || '.' end,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.decided:' || r.id::text || ':' || extract(epoch from r.decided_at)::bigint::text)
    on conflict (dedupe_key) do nothing;
  end if;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.recommended:' || r.id::text || '%' or dedupe_key like 'asset.reported:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.decided', r.ref, public.asset_decision_word(c) ||
          case when r.rec_at is null then '' when (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months) then ', as HR recommended' else ', changed from HR''s recommendation' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_decide(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_report_decide(uuid, jsonb, timestamptz) to authenticated;

/* Revert a final decision while nothing has been paid or deducted: the
   acceptance and the lines still to come go with it. */
create or replace function public.asset_report_revert(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.asset_reports;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if r.decided_at is null then return jsonb_build_object('error', 'not-decided'); end if;
  if exists (select 1 from public.asset_payments p where p.report_id = r.id and p.done_at is not null) then
    return jsonb_build_object('error', 'paid');
  end if;
  delete from public.asset_payments where report_id = r.id;
  delete from public.ops_notifications where dedupe_key like 'asset.decided:' || r.id::text || '%';
  update public.asset_reports
     set outcome = null, cause = null, cost = null, pct = null, amount = null, how = null, months = null, note = null,
         decided_by = null, decided_by_id = null, decided_at = null, window_days = null, accepted_at = null,
         consent_name = null, consent_words = null, updated_at = now()
   where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.reverted', r.ref, 'Decision reverted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_revert(uuid) from public, anon;
grant execute on function public.asset_report_revert(uuid) to authenticated;

/* A salary deduction's lines, one a month from the month after it was
   accepted, the last taking what rounding leaves. */
create or replace function public.asset_lines_make(r public.asset_reports)
returns int language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_each numeric := round(r.amount / r.months, 2);
begin
  for i in 0 .. r.months - 1 loop
    insert into public.asset_payments (report_id, member_id, kind, month, n, of_n, amount)
    values (r.id, r.member_id, 'salary', (v_from + make_interval(months => i))::date, i + 1, r.months,
            case when i = r.months - 1 then r.amount - v_each * (r.months - 1) else v_each end);
  end loop;
  return r.months;
end $$;
revoke all on function public.asset_lines_make(public.asset_reports) from public, anon, authenticated;

/* The colleague's own reports, as My records reads them. */
create or replace function public.asset_report_mine_json(r public.asset_reports)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.asset_report_json(r, false)
$$;
revoke all on function public.asset_report_mine_json(public.asset_reports) from public, anon, authenticated;

/* The colleague accepts the decision: a tick and their typed name, kept as
   the written consent; a salary deduction's lines are made. */
create or replace function public.asset_report_accept(p_id uuid, p_agree boolean, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  r public.asset_reports;
  a public.assets;
  v_name text := btrim(coalesce(p_name, ''));
  v_words text;
  v_why text;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null or r.member_id is distinct from me.id then return jsonb_build_object('error', 'not-found'); end if;
  if r.decided_at is null or coalesce(r.amount, 0) = 0 then return jsonb_build_object('error', 'not-decided'); end if;
  if r.accepted_at is not null then return jsonb_build_object('ok', true, 'same', true); end if;
  if not coalesce(p_agree, false) then return jsonb_build_object('error', 'agree-needed'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 160 then return jsonb_build_object('error', 'name-needed'); end if;
  if r.how = 'salary' then
    v_why := public.asset_wage_ok(r.member_id, r.id, (date_trunc('month', v_today) + interval '1 month')::date, r.months, r.amount);
    if v_why is not null then return jsonb_build_object('error', v_why); end if;
  end if;
  v_words := case when r.how = 'salary'
    then 'I agree to RM ' || to_char(round(r.amount / r.months, 2), 'FM999,999,990.00') || ' being deducted from my salary each month until RM ' ||
         to_char(r.amount, 'FM999,999,990.00') || ' is paid.'
    else 'I agree to pay RM ' || to_char(r.amount, 'FM999,999,990.00') || ' in one payment.' end;
  update public.asset_reports set accepted_at = now(), consent_name = v_name, consent_words = v_words, updated_at = now()
   where id = r.id returning * into r;
  if r.how = 'salary' then perform public.asset_lines_make(r); end if;
  update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key like 'asset.decided:' || r.id::text || '%';
  select * into a from public.assets x where x.id = r.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.accepted', r.ref, 'Decision accepted: ' || v_words || ' Signed ' || v_name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_accept(uuid, boolean, text) from public, anon;
grant execute on function public.asset_report_accept(uuid, boolean, text) to authenticated;

/* The colleague disputes inside the window, with a reason: the decision and
   HR's recommendation are kept in `rounds`, and the report goes back to HR. */
create or replace function public.asset_report_dispute(p_id uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  r public.asset_reports;
  a public.assets;
  v_why text := btrim(coalesce(p_reason, ''));
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null or r.member_id is distinct from me.id then return jsonb_build_object('error', 'not-found'); end if;
  if r.decided_at is null or coalesce(r.amount, 0) = 0 then return jsonb_build_object('error', 'not-decided'); end if;
  if r.accepted_at is not null then return jsonb_build_object('error', 'accepted'); end if;
  if v_today > (r.decided_at at time zone public.agency_tz())::date + coalesce(r.window_days, 7) then
    return jsonb_build_object('error', 'window-closed');
  end if;
  if char_length(v_why) = 0 then return jsonb_build_object('error', 'reason-needed'); end if;
  if char_length(v_why) > 1000 then return jsonb_build_object('error', 'too-long', 'field', 'reason', 'max', 1000); end if;
  update public.asset_reports
     set rounds = rounds || jsonb_build_array(jsonb_build_object(
           'rec', case when rec_at is not null then jsonb_build_object('outcome', rec_outcome, 'cause', rec_cause, 'cost', rec_cost, 'pct', rec_pct,
                    'amount', rec_amount, 'how', rec_how, 'months', rec_months, 'note', rec_note, 'by', rec_by, 'at', rec_at) end,
           'final', jsonb_build_object('outcome', outcome, 'cause', cause, 'cost', cost, 'pct', pct, 'amount', amount, 'how', how,
                    'months', months, 'note', note, 'by', decided_by, 'at', decided_at),
           'disputed_at', now(), 'reason', v_why)),
         rec_outcome = null, rec_cause = null, rec_cost = null, rec_pct = null, rec_amount = null, rec_how = null, rec_months = null,
         rec_note = null, rec_by = null, rec_by_id = null, rec_at = null,
         outcome = null, cause = null, cost = null, pct = null, amount = null, how = null, months = null, note = null,
         decided_by = null, decided_by_id = null, decided_at = null, window_days = null, updated_at = now()
   where id = r.id;
  update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key like 'asset.decided:' || r.id::text || '%';
  select * into a from public.assets x where x.id = r.asset_id;
  perform public.asset_staff_tell('work', 'asset.disputed', 'Disputed: ' || a.name, r.ref || ' · ' || r.member_name || ': ' || left(v_why, 140),
    'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=assets&report=' || r.id::text,
    'asset.disputed:' || r.id::text || ':' || extract(epoch from now())::bigint::text, me.id);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.disputed', r.ref, 'Decision disputed: ' || left(v_why, 300));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_dispute(uuid, text) from public, anon;
grant execute on function public.asset_report_dispute(uuid, text) to authenticated;

/* Record a payment the colleague made (Team › Assets at Edit): what is
   still to be deducted shrinks from the last month back; Undo puts it back. */
create or replace function public.asset_report_pay(p_id uuid, p_amount numeric, p_on date, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  v jsonb;
  p public.asset_payments;
  v_left numeric;
  v_adj jsonb := '[]'::jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  x record;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports y where y.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v := public.asset_report_json(r, false);
  if r.decided_at is null or coalesce(r.amount, 0) = 0 then return jsonb_build_object('error', 'not-decided'); end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount or p_amount > (v->>'owed')::numeric then
    return jsonb_build_object('error', 'bad-amount', 'owed', (v->>'owed')::numeric);
  end if;
  if p_on is null or p_on > v_today or p_on < (r.decided_at at time zone public.agency_tz())::date - 30 then return jsonb_build_object('error', 'bad-date'); end if;
  if char_length(coalesce(v_note, '')) > 500 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 500); end if;
  v_left := p_amount;
  for x in select * from public.asset_payments y where y.report_id = r.id and y.kind = 'salary' and y.done_at is null
            order by y.month desc for update loop
    exit when v_left <= 0;
    v_adj := v_adj || jsonb_build_array(jsonb_build_object('id', x.id, 'month', x.month, 'n', x.n, 'of_n', x.of_n, 'amount', x.amount));
    if x.amount <= v_left then
      delete from public.asset_payments where id = x.id;
      v_left := v_left - x.amount;
    else
      update public.asset_payments set amount = x.amount - v_left where id = x.id;
      v_left := 0;
    end if;
  end loop;
  insert into public.asset_payments (report_id, member_id, kind, amount, paid_on, note, adjusted, done_at, done_by, done_by_id)
  values (r.id, r.member_id, 'payment', p_amount, p_on, v_note, v_adj, now(), me.name, me.id)
  returning * into p;
  update public.asset_reports set updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.paid', r.ref, 'Payment of RM ' || to_char(p_amount, 'FM999,999,990.00') || ' recorded');
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;
revoke all on function public.asset_report_pay(uuid, numeric, date, text) from public, anon;
grant execute on function public.asset_report_pay(uuid, numeric, date, text) to authenticated;

create or replace function public.asset_report_pay_undo(p_line uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  p public.asset_payments;
  r public.asset_reports;
  x jsonb;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into p from public.asset_payments y where y.id = p_line and y.kind = 'payment' for update;
  if p.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into r from public.asset_reports y where y.id = p.report_id for update;
  for x in select * from jsonb_array_elements(coalesce(p.adjusted, '[]'::jsonb)) loop
    if exists (select 1 from public.asset_payments y where y.id = (x->>'id')::uuid and y.done_at is not null) then
      return jsonb_build_object('error', 'moved-on');
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p.adjusted, '[]'::jsonb)) loop
    insert into public.asset_payments (id, report_id, member_id, kind, month, n, of_n, amount)
    values ((x->>'id')::uuid, r.id, r.member_id, 'salary', (x->>'month')::date, (x->>'n')::int, (x->>'of_n')::int, (x->>'amount')::numeric)
    on conflict (id) do update set amount = excluded.amount;
  end loop;
  delete from public.asset_payments where id = p.id;
  update public.asset_reports set updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.paid', r.ref, 'Payment of RM ' || to_char(p.amount, 'FM999,999,990.00') || ' undone');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_pay_undo(uuid) from public, anon;
grant execute on function public.asset_report_pay_undo(uuid) to authenticated;

/* Team › Assets › Deductions: a month's salary deduction lines for payroll,
   the months that hold any, and this month. */
create or replace function public.asset_deductions_list(p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_m date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'month', v_m,
    'months', coalesce((select jsonb_agg(m order by m desc) from (
        select distinct p.month as m from public.asset_payments p where p.kind = 'salary'
        union select date_trunc('month', v_today)::date) y), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'member_id', p.member_id,
        'name', coalesce(t.name, r.member_name), 'code', t.staff_code, 'report_id', r.id, 'ref', r.ref, 'asset', a.name,
        'kind', r.kind, 'n', p.n, 'of_n', p.of_n, 'amount', p.amount, 'done_at', p.done_at, 'done_by', p.done_by)
        order by lower(coalesce(t.name, r.member_name)), r.ref)
      from public.asset_payments p join public.asset_reports r on r.id = p.report_id join public.assets a on a.id = r.asset_id
      left join public.team_members t on t.id = p.member_id
     where p.kind = 'salary' and p.month = v_m), '[]'::jsonb));
end $$;
revoke all on function public.asset_deductions_list(date) from public, anon;
grant execute on function public.asset_deductions_list(date) to authenticated;

/* Tick lines once deducted in AutoCount, or untick them. */
create or replace function public.asset_deduction_done(p_ids uuid[], p_done boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  n int;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then return jsonb_build_object('error', 'bad-request'); end if;
  update public.asset_payments
     set done_at = case when p_done then now() end, done_by = case when p_done then me.name end, done_by_id = case when p_done then me.id end
   where id = any(p_ids) and kind = 'salary' and (done_at is not null) is distinct from coalesce(p_done, false);
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.deducted', 'Deductions', n || case when n = 1 then ' line' else ' lines' end ||
            case when p_done then ' marked as deducted' else ' unmarked' end);
  end if;
  return jsonb_build_object('ok', true, 'changed', n);
end $$;
revoke all on function public.asset_deduction_done(uuid[], boolean) from public, anon;
grant execute on function public.asset_deduction_done(uuid[], boolean) to authenticated;

/* Send for repair, or edit a repair (Team › Assets at Edit): why, the
   report it follows, the repairer from Suppliers, sent on, back by, cost. */
create or replace function public.asset_repair_save(p_id uuid, p_asset uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  pl jsonb := coalesce(p_values, '{}'::jsonb);
  x public.asset_repairs;
  a public.assets;
  v_why text := coalesce(pl->>'why', '');
  v_rep uuid;
  v_sup uuid;
  v_supname text;
  v_sent date;
  v_back date;
  v_cost numeric;
  v_note text := nullif(btrim(coalesce(pl->>'note', '')), '');
  v_files uuid[];
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if p_id is not null then
    select * into x from public.asset_repairs y where y.id = p_id for update;
    if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if p_expected is not null and x.updated_at is distinct from p_expected then return jsonb_build_object('error', 'stale'); end if;
    p_asset := x.asset_id;
  end if;
  select * into a from public.assets y where y.id = p_asset for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_why not in ('warranty', 'wear', 'damage') then return jsonb_build_object('error', 'bad-why'); end if;
  if v_why = 'damage' then
    if coalesce(pl->>'report_id', '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-report'); end if;
    select r.id into v_rep from public.asset_reports r where r.id = (pl->>'report_id')::uuid and r.asset_id = a.id;
    if v_rep is null then return jsonb_build_object('error', 'bad-report'); end if;
  end if;
  if coalesce(pl->>'supplier_id', '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error', 'bad-supplier'); end if;
  select s.id, s.name into v_sup, v_supname from public.suppliers s where s.id = (pl->>'supplier_id')::uuid;
  if v_sup is null then return jsonb_build_object('error', 'bad-supplier'); end if;
  begin
    v_sent := nullif(pl->>'sent_on', '')::date;
    v_back := nullif(pl->>'back_by', '')::date;
  exception when others then return jsonb_build_object('error', 'bad-date');
  end;
  if v_sent is null or v_sent > v_today or v_sent < v_today - 3650 then return jsonb_build_object('error', 'bad-date', 'field', 'sent_on'); end if;
  if v_back is not null and v_back < v_sent then return jsonb_build_object('error', 'bad-back'); end if;
  if coalesce(pl->>'cost', '') <> '' then
    if jsonb_typeof(pl->'cost') <> 'number' or (pl->>'cost')::numeric < 0 or (pl->>'cost')::numeric >= 10000000
       or round((pl->>'cost')::numeric, 2) <> (pl->>'cost')::numeric then
      return jsonb_build_object('error', 'bad-cost');
    end if;
    v_cost := (pl->>'cost')::numeric;
  end if;
  if char_length(coalesce(v_note, '')) > 1000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 1000); end if;
  if jsonb_typeof(pl->'files') = 'array' then
    select coalesce(array_agg(e::uuid), '{}') into v_files from jsonb_array_elements_text(pl->'files') e where e ~ '^[0-9a-f-]{36}$';
  end if;
  if p_id is null then
    if public.asset_json(a.id) ->> 'state' = 'disposed' then return jsonb_build_object('error', 'disposed'); end if;
    if exists (select 1 from public.asset_repairs y where y.asset_id = a.id and y.done_on is null) then
      return jsonb_build_object('error', 'in-repair');
    end if;
    if exists (select 1 from public.asset_loans l where l.asset_id = a.id and l.back_at is null) then
      return jsonb_build_object('error', 'on-loan');
    end if;
    insert into public.asset_repairs (asset_id, why, report_id, supplier_id, supplier_name, sent_on, back_by, cost, note,
                                      made_by, made_by_id, updated_by, updated_by_id)
    values (a.id, v_why, v_rep, v_sup, v_supname, v_sent, v_back, v_cost, v_note, me.name, me.id, me.name, me.id)
    returning * into x;
    perform public.asset_files_to(a.id, v_files, null, x.id, null);
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.repair', a.ref, a.name || ' sent for repair to ' || v_supname);
    return jsonb_build_object('ok', true, 'id', x.id);
  end if;
  update public.asset_repairs
     set why = v_why, report_id = v_rep, supplier_id = v_sup, supplier_name = v_supname, sent_on = v_sent, back_by = v_back,
         cost = v_cost, note = v_note, updated_by = me.name, updated_by_id = me.id, updated_at = now()
   where id = x.id;
  perform public.asset_files_to(a.id, v_files, null, x.id, null);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.repair', a.ref, a.name || ': repair by ' || v_supname || ' changed');
  return jsonb_build_object('ok', true, 'id', x.id);
end $$;
revoke all on function public.asset_repair_save(uuid, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_repair_save(uuid, uuid, jsonb, timestamptz) to authenticated;

/* Mark repaired: the asset goes back to whoever holds it. A day of null
   takes it back while no other repair has started since. */
create or replace function public.asset_repair_done(p_id uuid, p_on date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  x public.asset_repairs;
  a public.assets;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.asset_repairs y where y.id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into a from public.assets y where y.id = x.asset_id for update;
  if p_on is null then
    if x.done_on is null then return jsonb_build_object('ok', true, 'same', true); end if;
    if exists (select 1 from public.asset_repairs y where y.asset_id = a.id and y.id <> x.id and y.done_on is null) then
      return jsonb_build_object('error', 'moved-on');
    end if;
    update public.asset_repairs set done_on = null, updated_by = me.name, updated_by_id = me.id, updated_at = now() where id = x.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.repaired', a.ref, a.name || ': repair reopened');
    return jsonb_build_object('ok', true);
  end if;
  if x.done_on is not null then return jsonb_build_object('error', 'done'); end if;
  if p_on > v_today or p_on < x.sent_on then return jsonb_build_object('error', 'bad-date'); end if;
  update public.asset_repairs set done_on = p_on, updated_by = me.name, updated_by_id = me.id, updated_at = now() where id = x.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.repaired', a.ref, a.name || ' repaired by ' || coalesce(x.supplier_name, 'the repairer'));
  return jsonb_build_object('ok', true, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_repair_done(uuid, date) from public, anon;
grant execute on function public.asset_repair_done(uuid, date) to authenticated;

/* Delete a repair (Full control); its files stay with the asset. */
create or replace function public.asset_repair_delete(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x public.asset_repairs;
  a public.assets;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.asset_repairs y where y.id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into a from public.assets y where y.id = x.asset_id;
  delete from public.asset_repairs where id = x.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.repair', a.ref, a.name || ': repair by ' || coalesce(x.supplier_name, 'a repairer') || ' deleted');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_repair_delete(uuid) from public, anon;
grant execute on function public.asset_repair_delete(uuid) to authenticated;

/* Dispose: Sold, Scrapped, Lost for good or Donated, against the value on
   the day; the asset leaves the register with its history; Revert brings
   it back. Never one held, on loan or in repair. */
create or replace function public.asset_dispose(p_asset uuid, p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  pl jsonb := coalesce(p_values, '{}'::jsonb);
  a public.assets;
  t public.asset_types;
  d public.asset_disposals;
  v_how text := coalesce(pl->>'how', '');
  v_on date;
  v_got numeric;
  v_note text := nullif(btrim(coalesce(pl->>'note', '')), '');
  v_state text;
  v_files uuid[];
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets y where y.id = p_asset for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into t from public.asset_types y where y.id = a.type_id;
  v_state := public.asset_json(a.id) ->> 'state';
  if v_state = 'disposed' then return jsonb_build_object('error', 'disposed'); end if;
  if v_state = 'in_repair' then return jsonb_build_object('error', 'in-repair'); end if;
  if exists (select 1 from public.asset_assignments h where h.asset_id = a.id and h.returned_on is null) then return jsonb_build_object('error', 'held'); end if;
  if exists (select 1 from public.asset_loans l where l.asset_id = a.id and l.back_at is null) then return jsonb_build_object('error', 'on-loan'); end if;
  if v_how not in ('sold', 'scrapped', 'lost', 'donated') then return jsonb_build_object('error', 'bad-how'); end if;
  begin
    v_on := nullif(pl->>'on', '')::date;
  exception when others then return jsonb_build_object('error', 'bad-date');
  end;
  if v_on is null or v_on > v_today or (a.purchased_on is not null and v_on < a.purchased_on) or v_on < v_today - 3650 then
    return jsonb_build_object('error', 'bad-date');
  end if;
  if coalesce(pl->>'received', '') <> '' then
    if jsonb_typeof(pl->'received') <> 'number' or (pl->>'received')::numeric < 0 or (pl->>'received')::numeric >= 10000000
       or round((pl->>'received')::numeric, 2) <> (pl->>'received')::numeric then
      return jsonb_build_object('error', 'bad-cost');
    end if;
    v_got := (pl->>'received')::numeric;
  end if;
  if char_length(coalesce(v_note, '')) > 1000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 1000); end if;
  if jsonb_typeof(pl->'files') = 'array' then
    select coalesce(array_agg(e::uuid), '{}') into v_files from jsonb_array_elements_text(pl->'files') e where e ~ '^[0-9a-f-]{36}$';
  end if;
  insert into public.asset_disposals (asset_id, how, disposed_on, received, value_then, note, made_by, made_by_id)
  values (a.id, v_how, v_on, v_got, public.asset_value(a.cost, a.purchased_on, t.life_years, v_on), v_note, me.name, me.id)
  returning * into d;
  perform public.asset_files_to(a.id, v_files, null, null, d.id);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.disposed', a.ref, a.name || ': ' || case v_how when 'sold' then 'sold' when 'scrapped' then 'scrapped'
          when 'lost' then 'lost for good' else 'donated' end || ' on ' || public.register_day(v_on) ||
          coalesce(' for RM ' || to_char(v_got, 'FM999,999,990.00'), ''));
  return jsonb_build_object('ok', true, 'id', d.id, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_dispose(uuid, jsonb) from public, anon;
grant execute on function public.asset_dispose(uuid, jsonb) to authenticated;

create or replace function public.asset_dispose_revert(p_asset uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  a public.assets;
  d public.asset_disposals;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into a from public.assets y where y.id = p_asset for update;
  if a.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into d from public.asset_disposals y where y.asset_id = a.id and y.reverted_at is null for update;
  if d.id is null then return jsonb_build_object('error', 'not-disposed'); end if;
  update public.asset_disposals set reverted_at = now(), reverted_by = me.name, reverted_by_id = me.id where id = d.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.disposed', a.ref, a.name || ': disposal reverted');
  return jsonb_build_object('ok', true, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_dispose_revert(uuid) from public, anon;
grant execute on function public.asset_dispose_revert(uuid) to authenticated;

/* Open a yearly check: every colleague holding an asset is asked to tick
   what they still hold, by the setting's days. */
create or replace function public.asset_check_make(p_year int, p_by text, p_by_id uuid)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  c public.asset_checks;
  r record;
begin
  insert into public.asset_checks (year, opened_on, due_on, opened_by, opened_by_id)
  values (p_year, v_today, v_today + coalesce(public.app_setting('asset_check_days', null), 30)::int, p_by, p_by_id)
  on conflict (year) do nothing
  returning * into c;
  if c.id is null then return null; end if;
  for r in select h.member_id, max(h.member_name) as member_name,
                  jsonb_agg(jsonb_build_object('id', a.id, 'ref', a.ref, 'name', a.name) order by lower(a.name)) as held
             from public.asset_assignments h join public.assets a on a.id = h.asset_id
             join public.team_members t on t.id = h.member_id
            where h.returned_on is null and t.active and t.removed_at is null and not coalesce(t.system, false)
            group by h.member_id loop
    insert into public.asset_check_answers (check_id, member_id, member_name, held) values (c.id, r.member_id, r.member_name, r.held);
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.check', 'Yearly check ' || p_year, 'Confirm the assets you hold by ' || public.register_day(c.due_on) || '.',
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.check:' || c.id::text || ':' || r.member_id::text)
    on conflict (dedupe_key) do nothing;
  end loop;
  return c.id;
end $$;
revoke all on function public.asset_check_make(int, text, uuid) from public, anon, authenticated;

create or replace function public.asset_check_open()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_year int := extract(year from (now() at time zone public.agency_tz()))::int;
  v uuid;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  v := public.asset_check_make(v_year, me.name, me.id);
  if v is null then return jsonb_build_object('error', 'exists'); end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.check', 'Yearly check ' || v_year, 'Yearly check opened');
  return jsonb_build_object('ok', true, 'id', v);
end $$;
revoke all on function public.asset_check_open() from public, anon;
grant execute on function public.asset_check_open() to authenticated;

/* Close a check (its notices read), or open it again. */
create or replace function public.asset_check_close(p_id uuid, p_close boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.asset_checks;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.asset_checks y where y.id = p_id for update;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if (c.closed_at is not null) = coalesce(p_close, true) then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.asset_checks set closed_at = case when p_close then now() end, closed_by = case when p_close then me.name end,
         closed_by_id = case when p_close then me.id end where id = c.id;
  if p_close then
    update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key like 'asset.check:' || c.id::text || ':%';
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.check', 'Yearly check ' || c.year, case when p_close then 'Yearly check closed' else 'Yearly check reopened' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_check_close(uuid, boolean) from public, anon;
grant execute on function public.asset_check_close(uuid, boolean) to authenticated;

/* An answer's state: Waiting, Confirmed or Difference. */
create or replace function public.asset_check_state(x public.asset_check_answers)
returns text language sql immutable set search_path = public as $$
  select case when x.answered_at is null then 'waiting'
              when x.note is null and not exists (select 1 from jsonb_array_elements(x.held) h
                                                   where not coalesce(x.kept, '[]'::jsonb) ? (h->>'id')) then 'confirmed'
              else 'difference' end
$$;
revoke all on function public.asset_check_state(public.asset_check_answers) from public, anon, authenticated;

/* Team › Assets › Yearly check: the latest check and each colleague's answer. */
create or replace function public.asset_checks_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.asset_checks;
begin
  if not public.assets_may('view') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.asset_checks y order by y.year desc limit 1;
  return jsonb_build_object('ok', true, 'year', extract(year from (now() at time zone public.agency_tz()))::int,
    'month', public.app_setting('asset_check_month', null), 'days', public.app_setting('asset_check_days', null),
    'check', case when c.id is not null then jsonb_build_object('id', c.id, 'year', c.year, 'opened_on', c.opened_on, 'due_on', c.due_on,
      'opened_by', c.opened_by, 'closed_at', c.closed_at, 'closed_by', c.closed_by) end,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('member_id', x.member_id, 'name', x.member_name, 'held', x.held, 'kept', x.kept,
        'note', x.note, 'answered_at', x.answered_at, 'state', public.asset_check_state(x))
        order by case public.asset_check_state(x) when 'difference' then 0 when 'waiting' then 1 else 2 end, lower(x.member_name))
        from public.asset_check_answers x where x.check_id = c.id), '[]'::jsonb));
end $$;
revoke all on function public.asset_checks_list() from public, anon;
grant execute on function public.asset_checks_list() to authenticated;

/* My records: the colleague ticks what they still hold and says what is
   different; a difference tells Team › Assets. */
create or replace function public.asset_check_answer(p_check uuid, p_kept uuid[], p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  c public.asset_checks;
  x public.asset_check_answers;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_kept jsonb;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select * into c from public.asset_checks y where y.id = p_check;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.closed_at is not null then return jsonb_build_object('error', 'closed'); end if;
  select * into x from public.asset_check_answers y where y.check_id = c.id and y.member_id = me.id for update;
  if x.check_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 1000); end if;
  select coalesce(jsonb_agg(h->>'id'), '[]'::jsonb) into v_kept from jsonb_array_elements(x.held) h
   where (h->>'id')::uuid = any(coalesce(p_kept, '{}'::uuid[]));
  if jsonb_array_length(v_kept) < jsonb_array_length(x.held) and v_note is null then return jsonb_build_object('error', 'note-needed'); end if;
  update public.asset_check_answers set kept = v_kept, note = v_note, answered_at = now()
   where check_id = c.id and member_id = me.id returning * into x;
  update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key = 'asset.check:' || c.id::text || ':' || me.id::text;
  if public.asset_check_state(x) = 'difference' then
    perform public.asset_staff_tell('work', 'asset.check_difference', 'Yearly check: ' || me.name, coalesce(left(v_note, 140), 'Not every asset ticked'),
      'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=assets&aview=check',
      'asset.check_difference:' || c.id::text || ':' || me.id::text || ':' || extract(epoch from now())::bigint::text, me.id);
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.check', 'Yearly check ' || c.year,
          case when public.asset_check_state(x) = 'difference' then 'Answered with a difference' else 'Confirmed every asset held' end);
  return jsonb_build_object('ok', true, 'state', public.asset_check_state(x));
end $$;
revoke all on function public.asset_check_answer(uuid, uuid[], text) from public, anon;
grant execute on function public.asset_check_answer(uuid, uuid[], text) to authenticated;

/* A colleague's own: what they hold, what they have on loan, what they
   returned, the asset terms, their damage reports and the yearly check,
   behind My records' proof. */
create or replace function public.assets_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  v_terms jsonb;
  c public.asset_checks;
  x public.asset_check_answers;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  v_terms := public.asset_terms_now();
  select * into c from public.asset_checks y where y.closed_at is null order by y.year desc limit 1;
  if c.id is not null then
    select * into x from public.asset_check_answers y where y.check_id = c.id and y.member_id = me.id;
  end if;
  return jsonb_build_object('ok', true,
    'held', coalesce((select jsonb_agg(public.asset_assignment_json(h) || jsonb_build_object('state', public.asset_json(h.asset_id) ->> 'state')
                                order by h.handed_on desc)
                        from public.asset_assignments h where h.member_id = me.id and h.returned_on is null), '[]'::jsonb),
    'returned', coalesce((select jsonb_agg(public.asset_assignment_json(h) order by h.returned_on desc)
                            from public.asset_assignments h where h.member_id = me.id and h.returned_on is not null), '[]'::jsonb),
    'loans', coalesce((select jsonb_agg(public.asset_loan_json(l) order by l.out_at desc)
                         from public.asset_loans l where l.out_to = me.id and l.back_at is null), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(public.asset_report_mine_json(r) order by r.created_at desc)
                           from public.asset_reports r where r.member_id = me.id), '[]'::jsonb),
    'check', case when x.check_id is not null then jsonb_build_object('id', c.id, 'year', c.year, 'due_on', c.due_on, 'held', x.held,
      'kept', x.kept, 'note', x.note, 'answered_at', x.answered_at, 'state', public.asset_check_state(x)) end,
    'terms', v_terms || jsonb_build_object('acked_at',
               (select k.acked_at from public.asset_terms_acks k where k.member_id = me.id and k.version = (v_terms ->> 'version')::int)));
end $$;
revoke all on function public.assets_mine() from public, anon;
grant execute on function public.assets_mine() to authenticated;

/* Each morning (pg_cron `asset-due`): an assignment due back tomorrow
   tells its colleague; a colleague holding an asset who has not
   acknowledged the terms in force is told once a version; a loan overdue
   tells its colleague and whoever works Team › Assets; a decision past its
   window leaves the bell; the yearly check opens in its month. */
create or replace function public.asset_due_run()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_link text := 'https://' || public.agency('portal_domain') || '/admin/';
  v_ver int := (public.asset_terms_now() ->> 'version')::int;
  v_month int := coalesce(public.app_setting('asset_check_month', null), 0)::int;
  r record;
  n int := 0;
  v_late int := 0;
  v_check uuid;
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
  /* A decision's notice stays until its dispute window ends. */
  update public.ops_notifications o set read_at = now()
    from public.asset_reports ar
   where o.read_at is null and o.dedupe_key like 'asset.decided:' || ar.id::text || '%'
     and ar.decided_at is not null and (ar.decided_at at time zone public.agency_tz())::date + coalesce(ar.window_days, 7) < v_today;
  /* The yearly check opens in its month, once a year. */
  if v_month between 1 and 12 and extract(month from v_today)::int = v_month then
    v_check := public.asset_check_make(extract(year from v_today)::int, 'Portal', null);
    if v_check is not null then
      insert into public.activity_log (actor, action, subject, detail)
      values ('Portal', 'asset.check', 'Yearly check ' || extract(year from v_today)::int, 'Yearly check opened');
    end if;
  end if;
  perform public.job_beat('asset-due', true, n || ' due tomorrow, ' || v_late || ' loans overdue');
  return jsonb_build_object('ok', true, 'due', n, 'late', v_late, 'check', v_check);
end $$;
revoke all on function public.asset_due_run() from public, anon, authenticated;

/* The team reminders' acknowledge items: a decision to accept or dispute. */
insert into public.team_mail_ack_kinds (kind) values ('asset.decided') on conflict do nothing;

insert into public.delete_kinds (kind, section, id_arg, word, label_table, label_key, label_col) values
  ('rpc:asset_report_delete', 'team.assets', 'p_id', 'Damage report', 'asset_reports', 'id', 'ref')
on conflict (kind) do nothing;


/* Damage report numbers in Settings › Numbering. */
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
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' when 'asset' then 'Asset reference' when 'damage' then 'Damage report reference' else 'Job reference' end;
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
  elsif p_kind = 'damage' then
    select max(substring(r.ref from length(v_p) + 2)::bigint) into v_top
      from public.asset_reports r where r.ref ~ ('^' || v_p || '-[0-9]+$');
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
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' when p_kind = 'payment' then 'Payment numbers' when p_kind = 'asset' then 'Asset numbers' when p_kind = 'damage' then 'Damage report numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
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
             'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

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
                    'asset.reported', 'asset.report_edited', 'asset.report_deleted', 'asset.recommended', 'asset.decided',
                    'asset.reverted', 'asset.accepted', 'asset.disputed', 'asset.paid', 'asset.deducted', 'asset.repair',
                    'asset.repaired', 'asset.disposed', 'asset.check',
                    'asset.loaned', 'asset.loan_returned', 'asset.loan_undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

/* Settings › Assets: the rest of its figures, Business settings. */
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
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default', 'asset_loan_days',
    'asset_pay_wear', 'asset_pay_accident', 'asset_pay_negligence', 'asset_pay_loss', 'asset_decide_two', 'asset_dispute_days',
    'asset_deduct_months', 'asset_deduct_max', 'asset_check_month', 'asset_check_days'];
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
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') and v_v not in (0, 1))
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
       or (v_k like 'asset\_pay\_%' and (v_v < 0 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'asset_dispute_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_max' and (v_v < 0 or v_v > 10000))
       or (v_k = 'asset_check_month' and (v_v < 0 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'asset_check_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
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
        when 'asset_pay_wear' then 'Colleague pays for fair wear' when 'asset_pay_accident' then 'Colleague pays for an accident'
        when 'asset_pay_negligence' then 'Colleague pays for negligence' when 'asset_pay_loss' then 'Colleague pays for a loss'
        when 'asset_decide_two' then 'HR recommends before an admin decides' when 'asset_dispute_days' then 'Dispute window'
        when 'asset_deduct_months' then 'Salary deduction, maximum months' when 'asset_deduct_max' then 'Salary deduction, maximum per month'
        when 'asset_check_month' then 'Yearly check month' when 'asset_check_days' then 'Yearly check, days to answer'
        when 'leave_notice_days' then 'Leave notice'
        else 'Report due' end;
      v_pre := case when v_k in ('fx_sgd', 'asset_deduct_max') then 'RM ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then 'RM ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days', 'asset_loan_days', 'asset_dispute_days', 'asset_check_days') then ' days'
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
        when v_k = 'asset_deduct_months' then ' months'
        when v_k = 'asset_check_month' then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_v = 1 then 'On' else 'Off' end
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
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then '' else coalesce(v_pre ||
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

-- END OF ASSET DAMAGE, REPAIRS, DISPOSAL AND CHECKS ---------------------------
select public.functions_tidy();
