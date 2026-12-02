-- ===========================================================================
-- ANALYTICS SWITCH (2026-12-02)
-- ===========================================================================
-- WHY: the user, 2 Dec 2026: an Analytics switch per group, beside
-- Dashboard Team tabs in the Team group sheet, copied from it: the group's
-- access map holds `analytics` as `none` when off and nothing when on, so
-- every group stands on and nothing changes until an admin switches one
-- off. An admin always holds Analytics. On, each chart still follows its
-- own section's access.
--
-- WHAT IT CHANGES
--   * `analytics_on()`: the caller's group has Analytics on (an admin
--     always; nobody signed in, never).
--   * `ops_granted('team.analytics', …)` answers false where it is off (the
--     same reading of the caller's own row), so the AI analysis's reads and
--     writes refuse `denied` (`ai_analytics_left`,
--     `ai_analytics_claim`, which the analytics-read function asks first,
--     `analytics_reads_list`, `analytics_read_save`, `analytics_read_delete`).
--   * `payments_cash_flow` refuses `denied` where it is off: it is Cash
--     flow's read, and the Dashboard's Receivable and Payable tiles are
--     Cash flow's totals, opening it.
--   No column, table or policy moves; the Sales, Clients and Operations
--   charts read under each table's own policies, as the Dashboard does.
--
-- ROLLBACK:
--   restate `ops_granted` from MODULES AND PLAN LIMITS
--   (2026-11-30-modules-and-plan-limits.sql) and `payments_cash_flow` from
--   CASH FLOW (2026-12-01-cash-flow.sql); then
--   drop function public.analytics_on();
--   and take the key off every group that holds it:
--   update public.team_roles set access = access - 'analytics' where access ? 'analytics';
--   update public.team_members set access = access - 'analytics' where access ? 'analytics';
-- ===========================================================================

create or replace function public.analytics_on()
returns boolean
language sql security definer stable set search_path = public as $$
  select coalesce((select t.is_admin or t.role = 'admin' or coalesce(t.access ->> 'analytics', '') <> 'none'
                     from public.ops_me() t where t.id is not null), false)
$$;
revoke all on function public.analytics_on() from public, anon, authenticated;
grant execute on function public.analytics_on() to authenticated;

create or replace function public.ops_granted(p_key text, p_level text)
returns boolean
language plpgsql security definer stable set search_path = public as $$
declare t public.team_members;
begin
  /* A module switched off (MODULES AND PLAN LIMITS) is refused to everyone. */
  if not public.module_on(public.module_of(p_key)) then return false; end if;
  select * into t from public.team_members
   where active and auth_user_id = auth.uid() limit 1;
  if t.id is null then return false; end if;
  if t.is_admin or t.role = 'admin' then return true; end if;
  if t.access_until is not null
     and public.team_access_ends(t.access_until, t.access_until_time) <= now() then return false; end if;
  if not public.team_place_ok(false, t.id) then return false; end if;
  /* The group's Analytics switch off takes its AI analysis with it
     (ANALYTICS SWITCH, 2026-12-02; `analytics_on()` for the caller, read
     off the row already held, so no fixture of this function needs it). */
  if p_key = 'team.analytics' and t.access ->> 'analytics' = 'none' then return false; end if;
  /* Creator payments and supplier bank details follow their section where
     Sensitive details is on (GROUP SWITCHES, 2026-11-17). */
  if p_key in ('campaigns.pay', 'suppliers.pay') then
    return t.sensitive_on and public.level_rank(t.access ->> split_part(p_key, '.', 1)) >= public.level_rank(p_level);
  end if;
  return public.level_rank(t.access ->> p_key) >= public.level_rank(p_level);
end $$;
grant execute on function public.ops_granted(text, text) to authenticated;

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
  if me.id is null or not public.allowed('clients.billing', 'manage') or not public.analytics_on() then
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

select public.functions_tidy();
