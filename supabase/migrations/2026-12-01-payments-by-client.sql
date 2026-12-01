-- ===========================================================================
-- PAYMENTS BY CLIENT (2026-12-01)
-- ===========================================================================
-- WHY: the user, 1 Dec 2026: "use the client when the client's section is
-- the main. Everything will be one client, big brand, and which entities
-- have overdue … and reads in total as average how much for this brand: the
-- numbers, the payable timeline, sort the analysis." Payments drew a row a
-- Bukku contact, a contact linked to the client named by the brand's
-- current main entity (its invoices were another company's), and counted
-- overdue from an instalment invoice's last date where Overdue invoices
-- counts it from the earliest unpaid one.
--
-- WHAT IT CHANGES
--   * `bukku_docs.open_terms`: an owing invoice's unpaid instalments, each
--     its date and what of it is open (`[{due, open}]`), as `bukku-sync`
--     reads them by Overdue invoices' own rule (`openTerms`); null where a
--     list row could not tell (the next run reads it whole).
--   * Bukku's own payment term (the user: "Bukku has a due date. Is it
--     possible through API?"): `bukku-sync` dates an invoice with no
--     instalments by Bukku's due date, else its payment term (the invoice's,
--     else its contact's) from its date, else its date (due on issue). The
--     history's reach is set back (`bukku_doc_marks.back_to` null for
--     invoices) so the next runs read the 24 months again and every invoice
--     held takes it.
--   * `bukku_docs_take` keeps `terms`: a list of instalments replaces the
--     one held; none sent keeps it while the balance stands, else clears it.
--   * `payment_docs` (the analysis's own read) answers, a document each:
--     what of it is overdue and since when (the unpaid instalments whose date
--     has passed, never more than its balance: Overdue invoices' sum), its
--     open instalments, whether it was due on its own date (no credit term),
--     the company billed (an entity linked to the contact, by its registered
--     name; any other contact as Bukku names it, never the brand's main
--     entity) and how the contact is linked (`entity`, `client`,
--     `supplier`, none). A contact linked to no client is placed under the
--     client an invoice of its was filed for (a quotation's or a campaign's
--     invoice), else the client whose ad budget it is chosen for, for a
--     colleague who sees every client alone (as before, nobody else reads it).
--   * `payment_analysis` answers a card a client in place of a row a payer:
--     its totals across its companies (unpaid, overdue, the oldest overdue
--     date, not yet due), invoices, days to pay and on time over 12 months,
--     days to pay the 12 before, its first invoice held, 12 months of
--     invoiced and paid, and a row a company billed with the same figures
--     and how many were due on issue; overdue first, then unpaid. A company
--     placed under no client is `unplaced` (with every client to choose
--     from, `picks`), for a colleague who sees every client alone. The
--     summary's overdue and ages count by the same rule; the 13 weeks place
--     each open instalment at its own date. Access is as it was: Clients:
--     Billing at Full control, held by `invoice_scope()`.
--
-- ROLLBACK: restate `bukku_docs_take` from SUPPLIER'S REFERENCE NO.
-- (2026-11-23-supplier-reference-no.sql), `payment_docs` (after
--   drop function public.payment_docs(jsonb, date);
-- ) from PAYMENT PATTERNS (2026-11-19-payment-patterns.sql) and
-- `payment_analysis` from COUNTRY ON THE PROFILE
-- (2026-11-28-country-profile.sql); then
--   alter table public.bukku_docs drop column if exists open_terms;
-- Safe to run twice.
-- ===========================================================================

alter table public.bukku_docs add column if not exists open_terms jsonb;

/* Bukku's own payment term (2026-12-01): an invoice with no instalment
   dates now takes its term's due date; the history is read again whole, one
   month further back each run, so every invoice held takes it. */
update public.bukku_doc_marks set back_to = null where kind = 'invoice';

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
begin
  if p_kind is null or p_kind not in ('invoice', 'bill') then return jsonb_build_object('error', 'bad-kind'); end if;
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
                                        currency, paid_on, gone, read_at, open_terms)
    values (p_kind, v_id, v_contact, left(nullif(btrim(r ->> 'name'), ''), 200), left(coalesce(r ->> 'number', ''), 60),
            left(nullif(btrim(r ->> 'ref_no'), ''), 60), v_date,
            v_due, v_amt, coalesce(v_bal, v_amt), v_cur, case when coalesce(v_bal, v_amt) <= 0 then v_paid end,
            coalesce((r ->> 'gone') = 'true', false), now(), v_terms)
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
                        else d.open_terms end;
    v_n := v_n + 1;
  end loop;
  insert into public.bukku_doc_marks as m (kind, back_to, read_at) values (p_kind, p_back_to, now())
  on conflict (kind) do update set back_to = least(m.back_to, excluded.back_to), read_at = now();
  return jsonb_build_object('ok', true, 'kept', v_n);
end $$;
revoke all on function public.bukku_docs_take(text, jsonb, date) from public, anon, authenticated;
grant execute on function public.bukku_docs_take(text, jsonb, date) to service_role;

/* The invoices a scope holds (`invoice_scope()`'s answer), dated from
   p_from, each with its client, the company billed and what of it is
   overdue by Overdue invoices' rule. */
drop function if exists public.payment_docs(jsonb, date);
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
           d.contact_name, lk.client as linked_client, lk.contact is not null as in_scope,
           case when d.balance <= 0 then '[]'::jsonb
                when jsonb_typeof(d.open_terms) = 'array' and jsonb_array_length(d.open_terms) > 0 then d.open_terms
                else jsonb_build_array(jsonb_build_object('due', coalesce(d.due_date, d.doc_date), 'open', d.balance)) end as terms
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
         case when x.balance <= 0 then 0::numeric
              else least(x.balance, coalesce((select sum((t ->> 'open')::numeric) from jsonb_array_elements(x.terms) t
                                               where (t ->> 'due')::date < today.d and (t ->> 'open')::numeric > 0), 0)) end,
         (select min((t ->> 'due')::date) from jsonb_array_elements(x.terms) t
           where x.balance > 0 and (t ->> 'due')::date < today.d and (t ->> 'open')::numeric > 0),
         x.terms, x.due = x.doc_date, w.entity_id, w.linked, x.linked_client is null and w.placed_client is not null
    from docs x
    cross join today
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
  v_wk0 date;
  v_scope jsonb;
  v_cur text;
  v_curs jsonb;
  v_lag numeric;
  v_sum jsonb;
  v_clients jsonb;
  v_unplaced jsonb;
  v_picks jsonb;
  v_weeks jsonb;
  v_later jsonb;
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
  v_wk0 := v_today - (extract(isodow from v_today)::integer - 1);

  select coalesce(jsonb_agg(c.currency order by c.currency <> 'MYR', c.n desc, c.currency), '[]'::jsonb) into v_curs
    from (select x.currency, count(*) as n from public.payment_docs(v_scope, v_from) x group by x.currency) c;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? 'MYR' or jsonb_array_length(v_curs) = 0 then 'MYR'
                else v_curs ->> 0 end;

  /* Everyone's average days from due to paid, for a payer with none. */
  select avg(x.paid_on - x.due) into v_lag
    from public.payment_docs(v_scope, v_from) x where x.currency = v_cur and x.balance <= 0 and x.paid_on is not null and x.paid_on > v_y1;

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

  /* Thirteen weeks from this Monday: in, each open instalment at its date
     moved by its payer's lag; out, the unpaid bills by their due date; never
     before today; what falls after the thirteenth week is `later`. */
  with x as (
    select * from public.payment_docs(v_scope, v_from) d where d.currency = v_cur
  ), lags as (
    select x.contact_id, avg(x.paid_on - x.due) as lag
      from x
     where x.balance <= 0 and x.paid_on is not null and x.paid_on > v_y1
     group by x.contact_id
  ), ins as (
    select greatest(v_today, (t ->> 'due')::date + round(coalesce(l.lag, v_lag, 0))::integer) as at, (t ->> 'open')::numeric as amt
      from x
      cross join lateral jsonb_array_elements(x.terms) t
      left join lags l on l.contact_id = x.contact_id
     where x.balance > 0
  ), outs as (
    select greatest(v_today, b.due) as at, b.amount as amt, b.source
      from public.payment_bills(v_scope) b where b.currency = v_cur
  ), wk as (
    select g as n, v_wk0 + g * 7 as start from generate_series(0, 12) g
  )
  select jsonb_agg(jsonb_build_object('start', wk.start,
           'in', coalesce((select sum(i.amt) from ins i where i.at >= wk.start and i.at < wk.start + 7), 0),
           'out', coalesce((select sum(o.amt) from outs o where o.at >= wk.start and o.at < wk.start + 7), 0),
           'creators', coalesce((select sum(o.amt) from outs o where o.source = 'creator' and o.at >= wk.start and o.at < wk.start + 7), 0),
           'suppliers', coalesce((select sum(o.amt) from outs o where o.source = 'supplier' and o.at >= wk.start and o.at < wk.start + 7), 0))
           order by wk.n),
         jsonb_build_object(
           'in', coalesce((select sum(i.amt) from ins i where i.at >= v_wk0 + 91), 0),
           'out', coalesce((select sum(o.amt) from outs o where o.at >= v_wk0 + 91), 0))
    into v_weeks, v_later
    from wk;

  select jsonb_build_object('back_to', min(m.back_to) filter (where m.kind = 'invoice'), 'read_at', max(m.read_at))
    into v_marks from public.bukku_doc_marks m;

  return jsonb_build_object('ok', true, 'today', v_today, 'from', v_from, 'currency', v_cur, 'currencies', v_curs,
    'all', coalesce((v_scope ->> 'all')::boolean, false), 'lag', round(v_lag, 1),
    'summary', v_sum, 'clients', v_clients, 'unplaced', v_unplaced, 'picks', coalesce(v_picks, '[]'::jsonb),
    'weeks', v_weeks, 'later', v_later,
    'back_to', v_marks ->> 'back_to', 'read_at', v_marks ->> 'read_at');
end $$;
revoke all on function public.payment_analysis(text) from public, anon;
grant execute on function public.payment_analysis(text) to authenticated;

select public.functions_tidy();
