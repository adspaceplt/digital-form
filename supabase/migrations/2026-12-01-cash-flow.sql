-- ===========================================================================
-- CASH FLOW (2026-12-01)
-- ===========================================================================
-- WHY: the user, 1 Dec 2026: payment figures were scattered and inaccurate
-- (Clients' Payments, Suppliers' Payments, a cash in and out netting clients
-- against suppliers' bills alone, figures read from proposals). Approved:
-- one source (the copy of Bukku, `bukku_docs`), one overdue rule, a Cash
-- flow tab on Analytics, each section its own side, and the contracted
-- value said for what it is.
--
-- WHAT IT CHANGES
--   * `bukku_docs` keeps every purchase bill from every vendor (bukku-sync
--     reads them all; it read suppliers' alone) and Bukku's money out (kind
--     `expense`), each with the account Bukku names (`category`), never a
--     payroll line. `bukku_doc_marks` takes `expense`. The bills'
--     reach is set back (`back_to` null) so the next runs read 24 months of
--     every vendor's bills.
--   * `bukku_docs_take` keeps `expense`, `category` and `account_ids`, and
--     never keeps a document posted to an account left out of the portal.
--   * Payroll never enters the portal (the user, 2026-12-01): the Bukku
--     accounts left out are a setting (Settings, Accounting: Accounts left
--     out of the portal, Manage; `payments_left_out_read`,
--     `payments_left_out_set`, app_settings `bukku_left_out:{id}`);
--     bukku-sync drops their lines at the read; anything kept under a
--     payroll account is removed here once, and on each change.
--   * `payments_due(balance, terms, due, today)`: the one overdue rule, the
--     open instalments past their date, never more than the balance, from
--     the earliest. Every reader below asks it (`tests/cashflowsql.js`).
--   * `payments_book(today)`: every document, a row each, as client,
--     supplier, creator, other or expense, with its client and its overdue;
--     a creator's bill counted once by its Bukku id (`creator_bills` read
--     only for a bill the copy does not hold yet). Nobody's to call.
--   * `payments_cash_flow(currency)`: Analytics' Cash flow, at Clients:
--     Billing Full control (as Payments): 13 weeks from this Monday of money
--     in and out from open documents alone, each instalment on its date, an
--     overdue one in this week said as overdue; money out by type; 12 months
--     paid by type and invoiced; categories; the clients paying latest; the
--     totals the Dashboard's tiles read.
--   * `payments_owed(source, currency)`: Suppliers' and Creators' Payments
--     head (unpaid, overdue, due in 7 days), from the one book.
--   * `payment_docs`, `supplier_bills`, `creator_payments_queue` (each
--     bill's `overdue`) and `morning_watch_detect` read the
--     overdue from `payments_due`; Morning watch reads the one book, so an
--     invoice billed to a client's company (an entity link) is counted.
--   * `payment_analysis` answers no weeks: the 13 weeks moved to Cash flow,
--     and Payments keeps money owed to us alone. `payment_bills` is dropped.
--
-- ROLLBACK:
--   drop function public.payments_left_out_set(jsonb);
--   drop function public.payments_left_out_read();
--   drop function public.payments_left_out();
--   delete from public.app_settings where key ~ '^bukku_left_out';
--   drop function public.payments_owed(text, text);
--   drop function public.payments_cash_flow(text);
--   restate `bukku_docs_take`, `payment_docs`, `payment_analysis` and
--   `payment_bills` from PAYMENTS BY CLIENT (2026-12-01-payments-by-client.sql
--   and 2026-11-19-payment-patterns.sql), `morning_watch_detect` from
--   MORNING WATCH (2026-12-01-morning-watch.sql), `supplier_bills` and
--   `creator_payments_queue` from their last bands; then
--   drop function public.payments_book(date);
--   drop function public.payments_due(numeric, jsonb, date, date);
--   update public.bukku_docs set gone = true where kind = 'expense';
--   (the column `category` and the wider checks may stay; nothing reads them.)
-- Safe to run twice.
-- ===========================================================================

alter table public.bukku_docs add column if not exists category text;
alter table public.bukku_docs add column if not exists account_ids bigint[];
alter table public.bukku_docs drop constraint if exists bukku_docs_kind_check;
alter table public.bukku_docs add constraint bukku_docs_kind_check check (kind in ('invoice', 'bill', 'expense'));
alter table public.bukku_doc_marks drop constraint if exists bukku_doc_marks_kind_check;
alter table public.bukku_doc_marks add constraint bukku_doc_marks_kind_check check (kind in ('invoice', 'bill', 'expense'));

/* Every vendor's bills, and a field newly read: the bills' reach set back so
   every bill held is read again (bukku.md). */
update public.bukku_doc_marks set back_to = null where kind = 'bill';

/* Payroll never enters the portal: anything kept under an account named
   as payroll is removed once here (the read leaves those accounts out from
   now on, as Settings names them). */
delete from public.bukku_docs
 where kind in ('bill', 'expense')
   and category ~* '(salar|wage|bonus|allowance|epf|kwsp|socso|perkeso|\meis\M|pcb|\mmtd\M|hrdf|hrd corp|payroll)';

/* The one overdue rule (2026-12-01): a document's open instalments (its
   `open_terms` as bukku-sync read them by `openTerms`, else the whole
   balance on its due date), what of them is past its date on p_today
   (never more than the balance), the earliest such date, and the next
   date still to come. Every screen's overdue is this function's answer. */
create or replace function public.payments_due(p_balance numeric, p_terms jsonb, p_due date, p_today date)
returns table (terms jsonb, overdue numeric, overdue_from date, next_due date)
language sql immutable set search_path = public as $$
  with t as (
    select case when coalesce(p_balance, 0) <= 0 then '[]'::jsonb
                when jsonb_typeof(p_terms) = 'array' and jsonb_array_length(p_terms) > 0 then p_terms
                when p_due is null then '[]'::jsonb
                else jsonb_build_array(jsonb_build_object('due', p_due, 'open', p_balance)) end as j
  )
  select t.j,
         case when coalesce(p_balance, 0) <= 0 then 0::numeric
              else least(p_balance, coalesce((select sum((x ->> 'open')::numeric) from jsonb_array_elements(t.j) x
                                               where (x ->> 'due')::date < p_today and (x ->> 'open')::numeric > 0), 0)) end,
         (select min((x ->> 'due')::date) from jsonb_array_elements(t.j) x
           where coalesce(p_balance, 0) > 0 and (x ->> 'due')::date < p_today and (x ->> 'open')::numeric > 0),
         (select min((x ->> 'due')::date) from jsonb_array_elements(t.j) x
           where coalesce(p_balance, 0) > 0 and (x ->> 'due')::date >= p_today and (x ->> 'open')::numeric > 0)
    from t
$$;
revoke all on function public.payments_due(numeric, jsonb, date, date) from public, anon, authenticated;

/* The one book (2026-12-01): every document the copy of Bukku holds, a row
   each, with what it is and what of it is overdue (`payments_due`):
     client    a sales invoice, under its client: the contact linked to the
               client, else to a supplier of the client, else to one of the
               client's companies (its main first), else the client an
               invoice of its was filed for or whose ad budget it is;
     creator   a purchase bill a creator's (its Bukku id in `creator_bills`,
               or its contact linked to a creator), under its campaign's
               client; a creator's bill the copy does not hold yet is read
               from `creator_bills` by its Bukku id, so none counts twice;
     supplier  a purchase bill whose contact is linked to a supplier;
     other     every other purchase bill;
     expense   Bukku's money out, paid on its date.
   Nobody's to call: the readers below are. */
create or replace function public.payments_book(p_today date)
returns table (source text, kind text, doc_id bigint, contact_id bigint, contact_name text, number text, ref_no text,
               doc_date date, due date, amount numeric, balance numeric, currency text, paid_on date, category text,
               client_id uuid, supplier_id uuid, creator_id uuid, terms jsonb, overdue numeric, overdue_from date, next_due date)
language sql stable security definer set search_path = public as $$
  with d as (
    select x.*,
           coalesce(x.due_date, x.doc_date) as due,
           (select b.creator_id from public.creator_bills b where b.bill_id = x.doc_id and x.kind = 'bill' limit 1) as cb_creator,
           (select l.record_id from public.bukku_links l where l.kind = 'creator' and l.contact_id = x.contact_id and x.kind = 'bill'
             order by l.record_id limit 1) as ln_creator,
           (select l.record_id from public.bukku_links l where l.kind = 'supplier' and l.contact_id = x.contact_id
             order by l.record_id limit 1) as ln_supplier
      from public.bukku_docs x
     where not x.gone
  ), placed as (
    select d.*,
           case
             when d.kind = 'expense' then 'expense'
             when d.kind = 'invoice' then 'client'
             when d.cb_creator is not null or d.ln_creator is not null then 'creator'
             when d.ln_supplier is not null then 'supplier'
             else 'other' end as src
      from d
  )
  select p.src, p.kind, p.doc_id, p.contact_id, p.contact_name, p.number, p.ref_no, p.doc_date, p.due, p.amount,
         case when p.kind = 'expense' then 0 else p.balance end, p.currency,
         case when p.kind = 'expense' then coalesce(p.paid_on, p.doc_date) else p.paid_on end, p.category,
         case p.src
           when 'client' then coalesce(
             (select l.record_id from public.bukku_links l where l.kind = 'client' and l.contact_id = p.contact_id order by l.record_id limit 1),
             (select s.client_id from public.bukku_links l join public.suppliers s on s.id = l.record_id
               where l.kind = 'supplier' and l.contact_id = p.contact_id and s.client_id is not null order by s.client_id limit 1),
             (select ce.client_id from public.bukku_links l join public.client_entities ce on ce.entity_id = l.record_id
                join public.clients c on c.id = ce.client_id
               where l.kind = 'entity' and l.contact_id = p.contact_id order by ce.is_main desc, c.name limit 1),
             (select q.client_id from public.quotation_invoices qi join public.quotations q on q.id = qi.quotation_id
                join public.bukku_docs y on y.kind = 'invoice' and y.doc_id = qi.bukku_id
               where y.contact_id = p.contact_id order by y.doc_date desc limit 1),
             (select m.client_id from public.campaigns m join public.bukku_docs y on y.kind = 'invoice' and y.doc_id = m.bukku_invoice_id
               where y.contact_id = p.contact_id order by y.doc_date desc limit 1),
             (select a.client_id from public.client_ad_debtors a where a.contact_id = p.contact_id order by a.set_at desc limit 1))
           when 'creator' then (select m.client_id from public.creator_bills b
                                  join public.campaign_options o on o.id = coalesce(b.option_id, b.made_for)
                                  join public.campaigns m on m.id = o.campaign_id
                                 where b.bill_id = p.doc_id limit 1)
           when 'supplier' then (select s.client_id from public.suppliers s where s.id = p.ln_supplier)
         end,
         case when p.src = 'supplier' then p.ln_supplier end,
         case when p.src = 'creator' then coalesce(p.cb_creator, p.ln_creator) end,
         od.terms, od.overdue, od.overdue_from, od.next_due
    from placed p
    cross join lateral public.payments_due(case when p.kind = 'expense' then 0 else p.balance end, p.open_terms, p.due, p_today) od
  union all
  /* A creator's bill the copy does not hold yet (a draft, or one made since
     the last read): its booking's Pay by, else its date. */
  select 'creator', 'bill', b.bill_id, coalesce(b.contact_id, 0), null, b.number, b.ref_no, b.bill_date,
         coalesce(o.pay_by, b.bill_date), coalesce(b.amount, 0), case when b.status = 'paid' then 0 else coalesce(b.balance, b.amount, 0) end,
         coalesce(b.currency, 'MYR'), case when b.status = 'paid' then b.paid_on end, null,
         m.client_id, null, b.creator_id, od.terms, od.overdue, od.overdue_from, od.next_due
    from public.creator_bills b
    left join public.campaign_options o on o.id = coalesce(b.option_id, b.made_for)
    left join public.campaigns m on m.id = o.campaign_id
    cross join lateral public.payments_due(case when b.status = 'paid' then 0 else coalesce(b.balance, b.amount, 0) end, null,
                                           coalesce(o.pay_by, b.bill_date), p_today) od
   where not b.gone and b.bill_date is not null
     and not exists (select 1 from public.bukku_docs x where x.kind = 'bill' and x.doc_id = b.bill_id and not x.gone)
$$;
revoke all on function public.payments_book(date) from public, anon, authenticated;

/* Cash flow (2026-12-01; Analytics, `tab=cash`): money in, money out and
   net, week by week for 13 weeks from this Monday, from open documents
   alone, each open instalment on its own date; one past its date falls in
   this week, said as overdue. Money out by type (suppliers, creators,
   other bills; expenses are paid when Bukku records them, so they stand in
   the history alone). Then 12 months of what was paid, by type, and the
   invoiced total a month; the other bills' and expenses' categories over
   the 12 months (never payroll, left out at the read); and the clients paying
   latest. At Clients: Billing Full control, as Payments; money in held to
   the clients the colleague sees (`payment_docs`), money out too, and the
   other bills and expenses only for one who sees every client. One
   currency at a time, never added across. Nothing is projected. */
create or replace function public.payments_cash_flow(p_currency text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date;
  v_y1 date;
  v_m0 date;
  v_wk0 date;
  v_scope jsonb;
  v_all boolean;
  v_cur text;
  v_curs jsonb;
  v_weeks jsonb;
  v_later jsonb;
  v_months jsonb;
  v_cats jsonb;
  v_late jsonb;
  v_tot jsonb;
  v_read timestamptz;
  v_in jsonb;
  v_out jsonb;
begin
  if me.id is null or not public.allowed('clients.billing', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  v_scope := public.invoice_scope();
  if v_scope ? 'error' then return jsonb_build_object('error', v_scope ->> 'error'); end if;
  v_all := coalesce((v_scope ->> 'all')::boolean, false);
  v_from := (v_today - interval '24 months')::date;
  v_y1 := (v_today - interval '12 months')::date;
  v_m0 := (date_trunc('month', v_today) - interval '11 months')::date;
  v_wk0 := v_today - (extract(isodow from v_today)::integer - 1);

  /* Read once: every open instalment owed to us, and every document of
     ours (an open bill a row an instalment). */
  select coalesce(jsonb_agg(jsonb_build_object('due', (t ->> 'due')::date, 'amt', (t ->> 'open')::numeric,
           'late', (t ->> 'due')::date < v_today, 'currency', x.currency)), '[]'::jsonb)
    into v_in
    from public.payment_docs(v_scope, v_from) x
    cross join lateral jsonb_array_elements(x.terms) t
   where x.balance > 0;
  select coalesce(jsonb_agg(jsonb_build_object('src', b.source, 'due', coalesce((t ->> 'due')::date, b.due),
           'amt', coalesce((t ->> 'open')::numeric, 0), 'late', coalesce((t ->> 'due')::date < v_today, false),
           'currency', b.currency, 'paid_on', b.paid_on, 'amount', b.amount, 'category', b.category, 'balance', b.balance)), '[]'::jsonb)
    into v_out
    from public.payments_book(v_today) b
    left join lateral jsonb_array_elements(case when b.balance > 0 then b.terms else '[]'::jsonb end) t on true
   where b.source <> 'client' and (b.balance > 0 or coalesce(b.paid_on, b.doc_date) >= v_m0)
     and (v_all or (b.source in ('creator', 'supplier') and b.client_id is not null and public.client_seen(b.client_id, 'view')));

  select coalesce(jsonb_agg(c.currency order by c.currency <> 'MYR', c.currency), '[]'::jsonb) into v_curs
    from (select x.currency from public.payment_docs(v_scope, v_from) x union select co.currency from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric)) c;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? 'MYR' or jsonb_array_length(v_curs) = 0 then 'MYR'
                else v_curs ->> 0 end;

  with wk as (
    select g as n, v_wk0 + g * 7 as start from generate_series(0, 12) g
  ), i as (
    select case when late then v_wk0 else due end as at, amt, late from jsonb_to_recordset(v_in) as ci(due date, amt numeric, late boolean, currency text) where currency = v_cur
  ), o as (
    select case when late then v_wk0 else due end as at, amt, late, src from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and amt > 0
  )
  select jsonb_agg(jsonb_build_object('start', wk.start,
           'in', coalesce((select sum(i.amt) from i where i.at >= wk.start and i.at < wk.start + 7), 0),
           'in_overdue', coalesce((select sum(i.amt) from i where i.late and i.at >= wk.start and i.at < wk.start + 7), 0),
           'out', coalesce((select sum(o.amt) from o where o.at >= wk.start and o.at < wk.start + 7), 0),
           'out_overdue', coalesce((select sum(o.amt) from o where o.late and o.at >= wk.start and o.at < wk.start + 7), 0),
           'suppliers', coalesce((select sum(o.amt) from o where o.src = 'supplier' and o.at >= wk.start and o.at < wk.start + 7), 0),
           'creators', coalesce((select sum(o.amt) from o where o.src = 'creator' and o.at >= wk.start and o.at < wk.start + 7), 0),
           'other', coalesce((select sum(o.amt) from o where o.src = 'other' and o.at >= wk.start and o.at < wk.start + 7), 0))
           order by wk.n),
         jsonb_build_object(
           'in', coalesce((select sum(i.amt) from i where i.at >= v_wk0 + 91), 0),
           'out', coalesce((select sum(o.amt) from o where o.at >= v_wk0 + 91), 0))
    into v_weeks, v_later
    from wk;

  /* What stands open today, the Dashboard's tiles and the tab's head. */
  select jsonb_build_object(
      'receivable', coalesce((select sum(amt) from jsonb_to_recordset(v_in) as ci(due date, amt numeric, late boolean, currency text) where currency = v_cur), 0),
      'receivable_overdue', coalesce((select sum(amt) from jsonb_to_recordset(v_in) as ci(due date, amt numeric, late boolean, currency text) where currency = v_cur and late), 0),
      'payable', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur), 0),
      'payable_overdue', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and late), 0),
      'suppliers', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and src = 'supplier'), 0),
      'creators', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and src = 'creator'), 0),
      'other', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and src = 'other'), 0))
    into v_tot;

  /* Twelve months of what was paid: an invoice or a bill once paid in full,
     on the day it was; an expense on its date. Invoiced on each invoice's
     date. A document's row is counted once (the out rows repeat a bill's
     terms, so a paid one, which holds none, stands once). */
  with m as (
    select (v_m0 + make_interval(months => g))::date as m from generate_series(0, 11) g
  ), inv as (
    select x.amount, x.paid_on, x.doc_date, x.balance from public.payment_docs(v_scope, v_from) x where x.currency = v_cur
  ), paid as (
    select src, paid_on, amount from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric) where currency = v_cur and coalesce(balance, 0) <= 0 and paid_on is not null
  )
  select jsonb_agg(jsonb_build_object('month', m.m,
           'invoiced', coalesce((select sum(inv.amount) from inv where inv.doc_date >= m.m and inv.doc_date < (m.m + interval '1 month')::date), 0),
           'in', coalesce((select sum(inv.amount) from inv where inv.balance <= 0 and inv.paid_on >= m.m and inv.paid_on < (m.m + interval '1 month')::date), 0),
           'suppliers', coalesce((select sum(p.amount) from paid p where p.src = 'supplier' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'creators', coalesce((select sum(p.amount) from paid p where p.src = 'creator' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'other', coalesce((select sum(p.amount) from paid p where p.src = 'other' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'expenses', coalesce((select sum(p.amount) from paid p where p.src = 'expense' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0))
           order by m.m)
    into v_months from m;

  /* The other bills' and expenses' categories over the 12 months, as Bukku
     names the account (never payroll), the largest first. */
  select coalesce(jsonb_agg(jsonb_build_object('category', c.category, 'amount', c.amount, 'count', c.n) order by c.amount desc, c.category), '[]'::jsonb)
    into v_cats
    from (select coalesce(category, '') as category, sum(amount) as amount, count(*) as n
            from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric)
           where currency = v_cur and src in ('other', 'expense') and coalesce(balance, 0) <= 0 and paid_on >= v_m0
           group by coalesce(category, '')) c;

  /* The clients paying furthest past the due date over 12 months. */
  select coalesce(jsonb_agg(l.j order by l.late desc, l.name), '[]'::jsonb) into v_late from (
    select jsonb_build_object('client', x.client_id, 'name', min(x.client_name), 'slug', min(x.slug),
             'days_late', round(avg(greatest(0, x.paid_on - x.due)), 1), 'paid', count(*),
             'open', coalesce((select sum(y.balance) from public.payment_docs(v_scope, v_from) y
                                where y.client_id = x.client_id and y.currency = v_cur and y.balance > 0), 0)) as j,
           round(avg(greatest(0, x.paid_on - x.due)), 1) as late, min(x.client_name) as name
      from public.payment_docs(v_scope, v_from) x
     where x.client_id is not null and x.currency = v_cur and x.balance <= 0 and x.paid_on > v_y1
     group by x.client_id
    having avg(greatest(0, x.paid_on - x.due)) > 0
     order by 2 desc
     limit 10) l;

  select max(m.read_at) into v_read from public.bukku_doc_marks m;
  return jsonb_build_object('ok', true, 'today', v_today, 'currency', v_cur, 'currencies', v_curs, 'all', v_all,
    'totals', v_tot, 'weeks', v_weeks, 'later', v_later, 'months', v_months, 'categories', v_cats, 'late', v_late,
    'read_at', v_read);
end $$;
revoke all on function public.payments_cash_flow(text) from public, anon;
grant execute on function public.payments_cash_flow(text) to authenticated;

/* What we owe on one side (2026-12-01): Suppliers' or Creators' Payments
   head, from the one book: unpaid, overdue (since its earliest date), due in
   the next 7 days (as Suppliers' Due in 7 days), a currency at a time. Suppliers at Suppliers View;
   creators at Creators View with Creator payments View. */
create or replace function public.payments_owed(p_source text, p_currency text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_cur text;
  v_curs jsonb;
  v_out jsonb;
  v_rows jsonb;
begin
  if me.id is null or p_source is null or p_source not in ('supplier', 'creator') then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_source = 'supplier' and not public.allowed('suppliers', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if p_source = 'creator' and not (public.allowed('campaigns.creators', 'view') and public.ops_granted('campaigns.pay', 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'balance', b.balance, 'overdue', b.overdue,
           'overdue_from', b.overdue_from, 'terms', b.terms)), '[]'::jsonb)
    into v_rows
    from public.payments_book(v_today) b where b.source = p_source and b.balance > 0;
  select coalesce(jsonb_agg(distinct o.currency), '[]'::jsonb) into v_curs from jsonb_to_recordset(v_rows) as o(currency text, balance numeric, overdue numeric, overdue_from date, terms jsonb);
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? 'MYR' or jsonb_array_length(v_curs) = 0 then 'MYR'
                else v_curs ->> 0 end;
  select jsonb_build_object('ok', true, 'today', v_today, 'source', p_source, 'currency', v_cur, 'currencies', v_curs,
           'unpaid', coalesce(sum(o.balance), 0), 'count', count(*),
           'overdue', coalesce(sum(o.overdue), 0), 'overdue_count', count(*) filter (where o.overdue > 0),
           'oldest', min(o.overdue_from),
           'due_7', coalesce(sum((select sum((t ->> 'open')::numeric) from jsonb_array_elements(o.terms) t
                                    where (t ->> 'due')::date >= v_today and (t ->> 'due')::date <= v_today + 7)), 0))
    into v_out
    from jsonb_to_recordset(v_rows) as o(currency text, balance numeric, overdue numeric, overdue_from date, terms jsonb) where o.currency = v_cur;
  return v_out;
end $$;
revoke all on function public.payments_owed(text, text) from public, anon;
grant execute on function public.payments_owed(text, text) to authenticated;

/* Payroll never enters the portal (2026-12-01, the user: payroll stays in
   the HR payroll software). The Bukku accounts left out are a setting
   (Settings, Accounting: Accounts left out of the portal; manage alone),
   kept in app_settings a row an account (`bukku_left_out:{id}`, 1 ticked,
   0 unticked, from the day it was set) and `bukku_left_out_saved` once an
   admin saved them. bukku-sync reads them before it reads a document and
   never keeps a line posted to one; a document all of whose lines are
   left out is never kept. */
create or replace function public.payments_left_out()
returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id order by x.id), '{}'::bigint[]) from (
    select substring(s.key from '^bukku_left_out:([0-9]{1,15})$')::bigint as id,
           (array_agg(s.value order by s.from_date desc, s.set_at desc))[1] as v
      from public.app_settings s
     where s.key ~ '^bukku_left_out:[0-9]{1,15}$'
       and s.from_date <= (now() at time zone public.agency_tz())::date
     group by s.key) x
   where x.v = 1
$$;
revoke all on function public.payments_left_out() from public, anon, authenticated;
grant execute on function public.payments_left_out() to service_role;

/* What the Settings sheet and bukku-sync read: the accounts left out and
   whether an admin has saved them (until then bukku-sync leaves out the
   accounts Bukku's chart names as payroll). Settings at Manage; the
   service role reads `payments_left_out()` and the saved row itself. */
create or replace function public.payments_left_out_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.ops_granted('team.settings', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'accounts', to_jsonb(public.payments_left_out()),
    'saved', exists (select 1 from public.app_settings s where s.key = 'bukku_left_out_saved'));
end $$;
revoke all on function public.payments_left_out_read() from public, anon;
grant execute on function public.payments_left_out_read() to authenticated;

/* Saves the ticks (Settings at Manage): each account ticked kept as 1,
   each ticked before and not now as 0, from today; then every kept
   document posted to a left-out account is removed, and the bills' and
   expenses' reach set back so each is read again without it. Every id is
   checked before anything is written. */
create or replace function public.payments_left_out_set(p_accounts jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_ids bigint[] := '{}';
  v_was bigint[];
  x jsonb;
  v_id bigint;
  v_gone integer := 0;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(coalesce(p_accounts, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_accounts) > 500 then
    return jsonb_build_object('error', 'bad-accounts');
  end if;
  for x in select y from jsonb_array_elements(p_accounts) y loop
    if jsonb_typeof(x) not in ('number', 'string') or (x #>> '{}') !~ '^[0-9]{1,15}$' then return jsonb_build_object('error', 'bad-accounts'); end if;
    v_ids := v_ids || (x #>> '{}')::bigint;
  end loop;
  v_was := public.payments_left_out();
  foreach v_id in array v_ids loop
    insert into public.app_settings (key, from_date, value, set_by) values ('bukku_left_out:' || v_id, v_today, 1, me.id)
    on conflict (key, from_date) do update set value = 1, set_by = me.id, set_at = now();
  end loop;
  foreach v_id in array v_was loop
    if not (v_id = any (v_ids)) then
      insert into public.app_settings (key, from_date, value, set_by) values ('bukku_left_out:' || v_id, v_today, 0, me.id)
      on conflict (key, from_date) do update set value = 0, set_by = me.id, set_at = now();
    end if;
  end loop;
  insert into public.app_settings (key, from_date, value, set_by) values ('bukku_left_out_saved', v_today, 1, me.id)
  on conflict (key, from_date) do update set value = 1, set_by = me.id, set_at = now();
  delete from public.bukku_docs d where d.kind in ('bill', 'expense') and d.account_ids && v_ids;
  get diagnostics v_gone = row_count;
  update public.bukku_doc_marks set back_to = null where kind in ('bill', 'expense');
  return jsonb_build_object('ok', true, 'accounts', to_jsonb(public.payments_left_out()), 'removed', v_gone);
end $$;
revoke all on function public.payments_left_out_set(jsonb) from public, anon;
grant execute on function public.payments_left_out_set(jsonb) to authenticated;

create or replace function public.bukku_docs_take(p_kind text, p_rows jsonb, p_back_to date default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r jsonb;
  t jsonb;
  v_n integer := 0;
  v_id bigint;
  v_contact bigint;
  v_date date;
  v_due date;
  v_paid date;
  v_amt numeric;
  v_bal numeric;
  v_cur text;
  v_terms jsonb;
  v_cat text;
  v_acc bigint[];
  v_left bigint[] := public.payments_left_out();
begin
  if p_kind is null or p_kind not in ('invoice', 'bill', 'expense') then return jsonb_build_object('error', 'bad-kind'); end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then return jsonb_build_object('error', 'bad-rows'); end if;
  for r in select x from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x loop
    v_id := case when (r ->> 'id') ~ '^[0-9]{1,15}$' then (r ->> 'id')::bigint end;
    v_contact := case when (r ->> 'contact') ~ '^[0-9]{1,15}$' then (r ->> 'contact')::bigint end;
    v_date := case when (r ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'date')::date end;
    if v_id is null or v_contact is null or v_date is null then continue; end if;
    v_due := case when (r ->> 'due') ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'due')::date end;
    v_paid := case when (r ->> 'paid_on') ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'paid_on')::date end;
    v_amt := case when (r ->> 'amount') ~ '^-?[0-9]{1,12}(\.[0-9]+)?$' then round((r ->> 'amount')::numeric, 2) else 0 end;
    v_bal := case when (r ->> 'balance') ~ '^-?[0-9]{1,12}(\.[0-9]+)?$' then round((r ->> 'balance')::numeric, 2) end;
    v_cur := case when (r ->> 'currency') ~ '^[A-Z]{3}$' then r ->> 'currency' else 'MYR' end;
    v_cat := left(nullif(btrim(r ->> 'category'), ''), 120);
    /* The accounts its kept lines are posted to; one posted to an account
       left out of the portal (payroll) is never kept, and goes if held. */
    v_acc := case when jsonb_typeof(r -> 'accounts') = 'array'
                  then array(select (a #>> '{}')::bigint from jsonb_array_elements(r -> 'accounts') a where (a #>> '{}') ~ '^[0-9]{1,15}$') end;
    if v_acc is not null and v_acc && v_left then
      delete from public.bukku_docs y where y.kind = p_kind and y.doc_id = v_id;
      continue;
    end if;
    /* The open instalments, each a date and an amount; a list that is no
       list is none sent. */
    v_terms := null;
    if jsonb_typeof(r -> 'terms') = 'array' then
      v_terms := '[]'::jsonb;
      for t in select y from jsonb_array_elements(r -> 'terms') y loop
        if (t ->> 'due') ~ '^\d{4}-\d{2}-\d{2}$' and (t ->> 'open') ~ '^[0-9]{1,12}(\.[0-9]+)?$'
           and round((t ->> 'open')::numeric, 2) > 0 then
          v_terms := v_terms || jsonb_build_array(jsonb_build_object('due', t ->> 'due', 'open', round((t ->> 'open')::numeric, 2)));
        end if;
      end loop;
    end if;
    insert into public.bukku_docs as d (kind, doc_id, contact_id, contact_name, number, ref_no, doc_date, due_date, amount, balance,
                                        currency, paid_on, gone, read_at, open_terms, category, account_ids)
    values (p_kind, v_id, v_contact, left(nullif(btrim(r ->> 'name'), ''), 200), left(coalesce(r ->> 'number', ''), 60),
            left(nullif(btrim(r ->> 'ref_no'), ''), 60), v_date,
            v_due, v_amt, coalesce(v_bal, v_amt), v_cur, case when coalesce(v_bal, v_amt) <= 0 then v_paid end,
            coalesce((r ->> 'gone') = 'true', false), now(), v_terms, v_cat, v_acc)
    on conflict (kind, doc_id) do update set
      contact_id = excluded.contact_id,
      contact_name = coalesce(excluded.contact_name, d.contact_name),
      number = excluded.number,
      ref_no = excluded.ref_no,
      doc_date = excluded.doc_date,
      due_date = coalesce(excluded.due_date, d.due_date),
      amount = excluded.amount,
      balance = coalesce(v_bal, d.balance),
      currency = excluded.currency,
      paid_on = case when coalesce(v_bal, d.balance) > 0 then null else coalesce(v_paid, d.paid_on) end,
      gone = excluded.gone,
      read_at = now(),
      open_terms = case when v_terms is not null then v_terms
                        when coalesce(v_bal, d.balance) is distinct from d.balance then null
                        else d.open_terms end,
      category = coalesce(v_cat, d.category),
      account_ids = coalesce(v_acc, d.account_ids);
    v_n := v_n + 1;
  end loop;
  insert into public.bukku_doc_marks as m (kind, back_to, read_at) values (p_kind, p_back_to, now())
  on conflict (kind) do update set back_to = least(m.back_to, excluded.back_to), read_at = now();
  return jsonb_build_object('ok', true, 'kept', v_n);
end $$;
revoke all on function public.bukku_docs_take(text, jsonb, date) from public, anon, authenticated;
grant execute on function public.bukku_docs_take(text, jsonb, date) to service_role;

create or replace function public.payment_docs(p_scope jsonb, p_from date)
returns table (doc_id bigint, contact_id bigint, doc_date date, due date, amount numeric, balance numeric, currency text,
               paid_on date, client_id uuid, client_name text, slug text, code text, payer text,
               overdue numeric, overdue_from date, terms jsonb, on_issue boolean, entity_id uuid, linked text, placed boolean)
language sql stable security definer set search_path = public as $$
  with lk as (
    select distinct on ((l ->> 'contact')::bigint) (l ->> 'contact')::bigint as contact, (l ->> 'client')::uuid as client
      from jsonb_array_elements(coalesce(p_scope -> 'links', '[]'::jsonb)) l
     order by (l ->> 'contact')::bigint
  ), docs as (
    select d.doc_id, d.contact_id, d.doc_date, coalesce(d.due_date, d.doc_date) as due, d.amount, d.balance, d.currency, d.paid_on,
           d.contact_name, lk.client as linked_client, lk.contact is not null as in_scope, d.open_terms
      from public.bukku_docs d left join lk on lk.contact = d.contact_id
     where d.kind = 'invoice' and not d.gone and d.doc_date >= p_from
       and (lk.contact is not null or coalesce((p_scope ->> 'all')::boolean, false))
  ), who as (
    /* How each contact is linked, and the company an entity link names. */
    select c.contact_id,
           (select l.kind from public.bukku_links l where l.contact_id = c.contact_id
             order by l.kind <> 'entity', l.kind <> 'client', l.kind limit 1) as linked,
           (select l.record_id from public.bukku_links l where l.kind = 'entity' and l.contact_id = c.contact_id
             order by l.record_id limit 1) as entity_id,
           (select x.contact_name from public.bukku_docs x where x.kind = 'invoice' and x.contact_id = c.contact_id
               and nullif(btrim(x.contact_name), '') is not null order by x.doc_date desc, x.doc_id desc limit 1) as bukku_name,
           /* A contact linked to no client: the client an invoice of its was
              filed for, else the client whose ad budget it is chosen for. */
           case when not c.in_scope then coalesce(
             (select q.client_id from public.quotation_invoices qi
                join public.quotations q on q.id = qi.quotation_id
                join public.bukku_docs x on x.kind = 'invoice' and x.doc_id = qi.bukku_id
               where x.contact_id = c.contact_id order by x.doc_date desc limit 1),
             (select m.client_id from public.campaigns m
                join public.bukku_docs x on x.kind = 'invoice' and x.doc_id = m.bukku_invoice_id
               where x.contact_id = c.contact_id order by x.doc_date desc limit 1),
             (select a.client_id from public.client_ad_debtors a where a.contact_id = c.contact_id order by a.set_at desc limit 1)) end as placed_client
      from (select distinct docs.contact_id, docs.in_scope from docs) c
  ), today as (
    select (now() at time zone public.agency_tz())::date as d
  )
  select x.doc_id, x.contact_id, x.doc_date, x.due, x.amount, x.balance, x.currency, x.paid_on,
         cl.id, cl.name, cl.slug, cl.client_code,
         coalesce(nullif(btrim(e.legal_name), ''), w.bukku_name, cl.name, 'Bukku contact'),
         od.overdue, od.overdue_from, od.terms, x.due = x.doc_date, w.entity_id, w.linked, x.linked_client is null and w.placed_client is not null
    from docs x
    cross join today
    cross join lateral public.payments_due(x.balance, x.open_terms, x.due, today.d) od
    join who w on w.contact_id = x.contact_id
    left join public.clients cl on cl.id = coalesce(x.linked_client, w.placed_client)
    left join public.billing_entities e on e.id = w.entity_id
$$;
revoke all on function public.payment_docs(jsonb, date) from public, anon, authenticated;

create or replace function public.payment_analysis(p_currency text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date;
  v_y1 date;
  v_y2 date;
  v_m0 date;
  v_scope jsonb;
  v_cur text;
  v_curs jsonb;
  v_sum jsonb;
  v_clients jsonb;
  v_unplaced jsonb;
  v_picks jsonb;
  v_marks jsonb;
begin
  if me.id is null or not public.allowed('clients.billing', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  v_scope := public.invoice_scope();
  if v_scope ? 'error' then return jsonb_build_object('error', v_scope ->> 'error'); end if;
  v_from := (v_today - interval '24 months')::date;
  v_y1 := (v_today - interval '12 months')::date;
  v_y2 := v_from;
  v_m0 := (date_trunc('month', v_today) - interval '11 months')::date;

  select coalesce(jsonb_agg(c.currency order by c.currency <> 'MYR', c.n desc, c.currency), '[]'::jsonb) into v_curs
    from (select x.currency, count(*) as n from public.payment_docs(v_scope, v_from) x group by x.currency) c;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? 'MYR' or jsonb_array_length(v_curs) = 0 then 'MYR'
                else v_curs ->> 0 end;

  select jsonb_build_object(
      'open', coalesce(sum(x.balance) filter (where x.balance > 0), 0),
      'overdue', coalesce(sum(x.overdue), 0),
      'open_count', count(*) filter (where x.balance > 0),
      'aging', jsonb_build_object(
        'current', coalesce(sum(x.balance - x.overdue) filter (where x.balance > 0), 0),
        'd30', coalesce(sum(x.overdue) filter (where v_today - x.overdue_from between 1 and 30), 0),
        'd60', coalesce(sum(x.overdue) filter (where v_today - x.overdue_from between 31 and 60), 0),
        'd90', coalesce(sum(x.overdue) filter (where v_today - x.overdue_from between 61 and 90), 0),
        'over90', coalesce(sum(x.overdue) filter (where v_today - x.overdue_from > 90), 0)),
      'invoiced_90', coalesce(sum(x.amount) filter (where x.doc_date > v_today - 90), 0),
      'dso', case when coalesce(sum(x.amount) filter (where x.doc_date > v_today - 90), 0) > 0
                  then round(coalesce(sum(x.balance) filter (where x.balance > 0), 0)
                             / sum(x.amount) filter (where x.doc_date > v_today - 90) * 90) end,
      'paid', count(*) filter (where x.balance <= 0 and x.paid_on > v_y1),
      'days_to_pay', round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y1), 1),
      'days_late', round(avg(greatest(0, x.paid_on - x.due)) filter (where x.balance <= 0 and x.paid_on > v_y1), 1),
      'on_time', round(100.0 * count(*) filter (where x.balance <= 0 and x.paid_on > v_y1 and x.paid_on <= x.due)
                       / nullif(count(*) filter (where x.balance <= 0 and x.paid_on > v_y1), 0)),
      'paid_before', count(*) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1),
      'days_to_pay_before', round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1), 1),
      'days_late_before', round(avg(greatest(0, x.paid_on - x.due)) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1), 1),
      'on_time_before', round(100.0 * count(*) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1 and x.paid_on <= x.due)
                       / nullif(count(*) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1), 0)),
      'invoices', count(*))
    into v_sum
    from public.payment_docs(v_scope, v_from) x
   where x.currency = v_cur;

  /* A row a company billed, then a card a client over its rows. */
  with x as (
    select * from public.payment_docs(v_scope, v_from) d where d.currency = v_cur
  ), ent as (
    select x.client_id, x.contact_id as contact, (array_agg(x.payer order by x.doc_date desc, x.doc_id desc))[1] as name,
           min(x.linked) as linked, (array_agg(x.entity_id) filter (where x.entity_id is not null))[1] as entity,
           bool_or(x.placed) as placed,
           count(*) as invoices,
           count(*) filter (where x.balance <= 0 and x.paid_on > v_y1) as paid,
           count(*) filter (where x.on_issue) as on_issue,
           round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y1), 1) as days_to_pay,
           round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1), 1) as days_to_pay_before,
           round(avg(greatest(0, x.paid_on - x.due)) filter (where x.balance <= 0 and x.paid_on > v_y1), 1) as days_late,
           round(100.0 * count(*) filter (where x.balance <= 0 and x.paid_on > v_y1 and x.paid_on <= x.due)
                 / nullif(count(*) filter (where x.balance <= 0 and x.paid_on > v_y1), 0)) as on_time,
           coalesce(sum(x.balance) filter (where x.balance > 0), 0) as open,
           coalesce(sum(x.overdue), 0) as overdue,
           min(x.overdue_from) as oldest,
           coalesce(sum(x.balance - x.overdue) filter (where x.balance > 0), 0) as not_due,
           min(x.doc_date) as first
      from x
     group by x.client_id, x.contact_id
  ), cli as (
    select x.client_id, min(x.client_name) as name, min(x.slug) as slug, min(x.code) as code,
           count(*) as invoices,
           count(*) filter (where x.balance <= 0 and x.paid_on > v_y1) as paid,
           round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y1), 1) as days_to_pay,
           round(avg(x.paid_on - x.doc_date) filter (where x.balance <= 0 and x.paid_on > v_y2 and x.paid_on <= v_y1), 1) as days_to_pay_before,
           round(avg(greatest(0, x.paid_on - x.due)) filter (where x.balance <= 0 and x.paid_on > v_y1), 1) as days_late,
           round(100.0 * count(*) filter (where x.balance <= 0 and x.paid_on > v_y1 and x.paid_on <= x.due)
                 / nullif(count(*) filter (where x.balance <= 0 and x.paid_on > v_y1), 0)) as on_time,
           coalesce(sum(x.balance) filter (where x.balance > 0), 0) as open,
           coalesce(sum(x.overdue), 0) as overdue,
           min(x.overdue_from) as oldest,
           coalesce(sum(x.balance - x.overdue) filter (where x.balance > 0), 0) as not_due,
           min(x.doc_date) as first
      from x
     where x.client_id is not null
     group by x.client_id
  )
  select coalesce((select jsonb_agg(jsonb_build_object(
           'client', c.client_id, 'name', c.name, 'slug', c.slug, 'code', c.code, 'invoices', c.invoices, 'paid', c.paid,
           'days_to_pay', c.days_to_pay, 'days_to_pay_before', c.days_to_pay_before, 'days_late', c.days_late, 'on_time', c.on_time,
           'open', c.open, 'overdue', c.overdue, 'oldest', c.oldest, 'not_due', c.not_due, 'first', c.first,
           'months', (select jsonb_agg(jsonb_build_object('month', m.m,
                        'invoiced', coalesce((select sum(x.amount) from x where x.client_id = c.client_id
                                               and x.doc_date >= m.m and x.doc_date < (m.m + interval '1 month')::date), 0),
                        'paid', coalesce((select sum(x.amount) from x where x.client_id = c.client_id and x.balance <= 0
                                           and x.paid_on >= m.m and x.paid_on < (m.m + interval '1 month')::date), 0))
                        order by m.m)
                        from (select (v_m0 + make_interval(months => g))::date as m from generate_series(0, 11) g) m),
           'entities', (select jsonb_agg(to_jsonb(e) - 'client_id' order by e.overdue desc, e.open desc, e.name)
                          from ent e where e.client_id = c.client_id))
           order by c.overdue desc, c.open desc, c.name) from cli c), '[]'::jsonb),
         coalesce((select jsonb_agg(to_jsonb(e) - 'client_id' order by e.overdue desc, e.open desc, e.name)
                     from ent e where e.client_id is null), '[]'::jsonb)
    into v_clients, v_unplaced;

  /* Every client to place a company under, for whoever sees one unplaced. */
  if jsonb_array_length(v_unplaced) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object('slug', coalesce(c.slug, c.id::text), 'name', c.name) order by c.name), '[]'::jsonb)
      into v_picks from public.clients c;
  end if;

  select jsonb_build_object('back_to', min(m.back_to) filter (where m.kind = 'invoice'), 'read_at', max(m.read_at))
    into v_marks from public.bukku_doc_marks m;

  return jsonb_build_object('ok', true, 'today', v_today, 'from', v_from, 'currency', v_cur, 'currencies', v_curs,
    'all', coalesce((v_scope ->> 'all')::boolean, false),
    'summary', v_sum, 'clients', v_clients, 'unplaced', v_unplaced, 'picks', coalesce(v_picks, '[]'::jsonb),
    'back_to', v_marks ->> 'back_to', 'read_at', v_marks ->> 'read_at');
end $$;
revoke all on function public.payment_analysis(text) from public, anon;
grant execute on function public.payment_analysis(text) to authenticated;

drop function if exists public.payment_bills(jsonb);

create or replace function public.supplier_bills(p_supplier uuid default null, p_paid_from date default null, p_doc bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_rows jsonb;
  v_read timestamptz;
begin
  if me.id is null or not public.allowed('suppliers', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_supplier is not null and not exists (select 1 from public.suppliers s where s.id = p_supplier) then
    return jsonb_build_object('error', 'not-found');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.doc_id, 'supplier', s.id, 'code', s.code, 'name', coalesce(s.name, s.code),
           'number', d.number, 'ref_no', d.ref_no, 'date', d.doc_date, 'due', coalesce(d.due_date, d.doc_date),
           'amount', d.amount, 'balance', d.balance, 'currency', d.currency, 'paid_on', d.paid_on,
           'overdue', od.overdue, 'overdue_from', od.overdue_from,
           'client', case when c.id is not null and public.client_seen(c.id, 'view') then c.name end,
           'client_code', case when c.id is not null and public.client_seen(c.id, 'view') then c.client_code end)
         order by coalesce(d.due_date, d.doc_date), d.doc_id), '[]'::jsonb)
    into v_rows
    from public.bukku_docs d
    join public.bukku_links bl on bl.kind = 'supplier' and bl.contact_id = d.contact_id
    join public.suppliers s on s.id = bl.record_id
    left join public.clients c on c.id = s.client_id
    cross join lateral public.payments_due(d.balance, d.open_terms, coalesce(d.due_date, d.doc_date), v_today) od
   where d.kind = 'bill' and not d.gone
     and (p_supplier is null or s.id = p_supplier)
     and (p_doc is null or d.doc_id = p_doc)
     and (p_paid_from is null or d.balance > 0 or coalesce(d.paid_on, d.doc_date) >= p_paid_from);
  select m.read_at into v_read from public.bukku_doc_marks m where m.kind = 'bill';
  return jsonb_build_object('ok', true, 'today', v_today, 'work', public.allowed('suppliers', 'work'),
    'read_at', v_read, 'bills', v_rows);
end $$;
revoke all on function public.supplier_bills(uuid, date, bigint) from public, anon;
grant execute on function public.supplier_bills(uuid, date, bigint) to authenticated;

create or replace function public.morning_watch_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_quiet integer := greatest(coalesce(public.app_setting('watch_quiet_days', v_today), 14)::integer, 1);
  v_wait integer := greatest(coalesce(public.app_setting('watch_wait_days', v_today), 3)::integer, 1);
  v_items jsonb := '[]'::jsonb;
  v_owed jsonb;
  v_tasks uuid[] := '{}';
begin
  if v_me.id is null then return '[]'::jsonb; end if;
  if public.morning_watch_kind_ok('task_late') then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb), coalesce(array_agg(x.tid), '{}') into v_items, v_tasks from (
      select t.id as tid, jsonb_build_object('key', 'task:' || t.id, 'kind', case when public.ops_task_late(t.id) then 'task_late' else 'task_today' end,
        'id', t.id, 'title', left(coalesce(t.code || ' ', '') || t.title, 160), 'client', c.name, 'client_id', t.client_id,
        'days', case when public.ops_task_late(t.id) and t.current_final_due_at is not null
                     then greatest(v_today - (t.current_final_due_at at time zone public.agency_tz())::date, 0) else 0 end,
        'due', (t.current_final_due_at at time zone public.agency_tz())::date,
        'open', jsonb_build_object('kind', 'task', 'id', t.id)) as j
        from public.ops_tasks t
        join public.ops_task_assignees a on a.task_id = t.id and a.team_member_id = v_me.id
         and a.responsibility = 'owner' and a.ended_at is null
        left join public.clients c on c.id = t.client_id
       where t.completed_at is null and t.cancelled_at is null and t.archived_at is null
         and (public.ops_task_late(t.id)
              or (t.current_final_due_at at time zone public.agency_tz())::date = v_today)) x;
  end if;
  if public.morning_watch_kind_ok('lead_followup') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'lead:' || c.id, 'kind', 'lead_followup',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'stage', c.stage,
        'days', floor(extract(epoch from now() - c.stage_since - make_interval(hours => l.hrs)) / 86400)::integer,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select case
          when c.stage = 'lead' then coalesce(public.app_setting(case when c.vic_at is not null then 'vic_lead_followup_hours' else 'lead_followup_hours' end, v_today), 0)
          else coalesce(public.app_setting(case when c.vic_at is not null then 'vic_proposal_followup_days' else 'proposal_followup_days' end, v_today), 0) * 24
        end::integer as hrs) l
     where c.stage in ('lead', 'proposal') and (c.sales_by = v_me.id or c.owner_id = v_me.id)
       and c.stage_since is not null and l.hrs > 0 and c.stage_since + make_interval(hours => l.hrs) <= now()), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('next_action') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'touch:' || x.id, 'kind', 'next_action',
        'id', x.id, 'title', left(x.next_action, 160), 'client', c.name, 'client_id', c.id,
        'days', v_today - x.next_at, 'due', x.next_at,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.client_touches x join public.clients c on c.id = x.client_id
     where x.by_whom_id = v_me.id and x.archived_at is null and x.done_at is null
       and x.next_action is not null and x.next_at <= v_today), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('client_quiet') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'quiet:' || c.id, 'kind', 'client_quiet',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'days', v_today - q.last_day,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select greatest((select max(x.happened_at) from public.client_touches x
                                            where x.client_id = c.id and x.archived_at is null),
                                          (c.stage_since at time zone public.agency_tz())::date) as last_day) q
     where c.stage = 'active' and c.owner_id = v_me.id and q.last_day is not null
       and q.last_day <= v_today - v_quiet), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('set_waiting') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'set:' || b.id, 'kind', 'set_waiting',
        'id', b.id, 'title', b.title, 'client', c.name, 'client_id', c.id,
        'days', v_today - (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date,
        'posts', w.n_posts, 'decided', w.n_approved + w.n_changes,
        'open', jsonb_build_object('kind', 'set', 'id', b.id, 'client_id', c.id)))
      from public.review_sets_waiting() w
      join public.batches b on b.id = w.set_id
      join public.clients c on c.id = b.client_id
     where c.owner_id = v_me.id
       and (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date <= v_today - v_wait), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('invoice_overdue') then
    /* Read from the one book (2026-12-01, CASH FLOW): a client's invoice
       whether its contact is linked to the client or to one of its
       companies, overdue by the one rule (`payments_due`). */
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'invoice:' || d.doc_id, 'kind', 'invoice_overdue',
        'id', d.doc_id, 'title', coalesce(nullif(d.number, ''), 'Invoice'), 'client', c.name, 'client_id', c.id,
        'days', v_today - d.overdue_from, 'due', d.overdue_from, 'amount', d.overdue, 'currency', d.currency,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'billing')))
      from public.payments_book(v_today) d
      join public.clients c on c.id = d.client_id
     where d.source = 'client' and d.overdue > 0 and c.owner_id = v_me.id), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('report_late') then
    v_owed := public.sm_reports_owed(null);
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'report:' || coalesce(r ->> 'report_id', (r ->> 'client_id') || ':' || (r ->> 'kind')),
        'kind', 'report_late', 'id', r ->> 'report_id', 'title', case r ->> 'kind' when 'ads' then 'Advertising Report' else 'Accounts Report' end,
        'client', c.name, 'client_id', c.id,
        'days', greatest(v_today - ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date, 0),
        'open', case when r ->> 'report_id' is not null then jsonb_build_object('kind', 'report', 'id', r ->> 'report_id')
                     when r ->> 'task_id' is not null then jsonb_build_object('kind', 'task', 'id', r ->> 'task_id')
                     else jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug) end))
      from jsonb_array_elements(case when jsonb_typeof(v_owed -> 'items') = 'array' then v_owed -> 'items' else '[]'::jsonb end) r
      join public.clients c on c.id = (r ->> 'client_id')::uuid
     where (r ->> 'late')::boolean and c.owner_id = v_me.id
       and not (coalesce(r ->> 'task_id', '') <> '' and (r ->> 'task_id')::uuid = any (v_tasks))), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(i order by
      case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
      (i ->> 'days')::integer desc nulls last, i ->> 'key')
    from (select i from jsonb_array_elements(v_items) i
           order by case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                    (i ->> 'days')::integer desc nulls last, i ->> 'key'
           limit 7) s), '[]'::jsonb);
end $$;
revoke all on function public.morning_watch_detect() from public, anon, authenticated;

create or replace function public.creator_payments_queue(p_paid_from date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_pay  boolean := public.ops_granted('campaigns.pay', 'view');
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date := coalesce(p_paid_from,
    (date_trunc('month', now() at time zone public.agency_tz()) - interval '1 month')::date);
begin
  if (public.ops_me()).id is null or not public.allowed('campaigns.creators', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'pay', v_pay, 'work', public.ops_granted('campaigns.pay', 'work'),
    'paid_from', v_from,
    'bill_account', case when v_pay then exists (select 1 from public.bukku_settings s where s.id = 1 and s.bill_account is not null) end,
    'read_at', (select max(b.read_at) from public.creator_bills b),
    -- Payment details waiting for review, oldest first.
    'review', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'creator', cr.id, 'name', cr.name, 'code', cr.creator_code, 'ref', r.ref,
        'currency', r.currency, 'method_word', public.creator_pay_method(r.method, r.bank),
        'account_end', right(r.account, 4), 'created_at', r.created_at,
        'replaces', exists (select 1 from public.creator_pay_requests y where y.creator_id = r.creator_id and y.status = 'approved'))
        order by r.created_at)
        from public.creator_pay_requests r join public.creators cr on cr.id = r.creator_id
       where r.status = 'pending'), '[]'::jsonb),
    -- Every booking posted in the portal, or holding a live bill.
    'jobs', coalesce((select jsonb_agg(x.j order by x.k) from (
      select jsonb_build_object(
          'option', o.id, 'creator', cr.id, 'name', cr.name, 'code', cr.creator_code,
          'linked', exists (select 1 from public.bukku_links l where l.kind = 'creator' and l.record_id = cr.id and l.contact_id is not null),
          'job', public.creator_job_ref(o.id), 'state', o.state, 'campaign', case when public.client_seen(c.id, 'view') then m.title end, 'campaign_id', m.id,
          'client', case when public.client_seen(c.id, 'view') then c.name end,
          'client_code', case when public.client_seen(c.id, 'view') then c.client_code end,
          'posted_on', o.posted_on, 'pay_by', o.pay_by,
          'currency', coalesce(f.currency, (select p.currency from public.creator_pay_requests p
                                             where p.creator_id = cr.id and p.status = 'approved' order by p.seq desc limit 1), 'MYR'),
          'fee', case when v_pay and f.option_id is not null then jsonb_build_object('amount', f.amount, 'currency', f.currency) end,
          'bill', case when b.bill_id is not null then jsonb_build_object('number', b.number, 'ref_no', b.ref_no, 'status', b.status, 'date', b.bill_date,
                    'paid_on', coalesce(b.paid_on, (b.paid_seen_at at time zone public.agency_tz())::date),
                    'amount', case when v_pay then b.amount end, 'currency', b.currency,
                    /* Overdue by the one rule (CASH FLOW, 2026-12-01): the bill
                       as the copy of Bukku holds it, else its booking's Pay by,
                       as the one book reads it. */
                    'overdue', coalesce(bk.overdue, pb.overdue), 'overdue_from', case when bk.overdue is not null then bk.overdue_from else pb.overdue_from end) end) as j,
          coalesce(o.pay_by, o.posted_on) as k
        from public.campaign_options o
        join public.creators cr on cr.id = o.creator_id
        join public.campaigns m on m.id = o.campaign_id
        join public.clients c on c.id = m.client_id
        left join public.creator_fees f on f.option_id = o.id
        left join lateral (select y.* from public.creator_bills y where y.option_id = o.id and not y.gone
                            order by (y.status = 'processing') desc, (y.status = 'draft') desc, y.bill_date desc nulls last limit 1) b on true
        left join lateral (select q.overdue, q.overdue_from from public.bukku_docs x
                             cross join lateral public.payments_due(x.balance, x.open_terms, coalesce(x.due_date, x.doc_date), v_today) q
                            where b.bill_id is not null and x.kind = 'bill' and x.doc_id = b.bill_id and not x.gone limit 1) bk on true
        left join lateral (select q.overdue, q.overdue_from
                             from public.payments_due(case when b.status = 'paid' then 0 else coalesce(b.balance, b.amount, 0) end, null,
                                                      coalesce(o.pay_by, b.bill_date), v_today) q where b.bill_id is not null) pb on true
       where o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
         and ((b.bill_id is null and o.posted_on is not null and o.state in ('posted', 'completed'))
           or b.status in ('draft', 'processing')
           or (b.status = 'paid' and coalesce(b.paid_on, (b.paid_seen_at at time zone public.agency_tz())::date, b.bill_date) >= v_from))
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.creator_payments_queue(date) from public, anon;
grant execute on function public.creator_payments_queue(date) to authenticated;

select public.functions_tidy();
