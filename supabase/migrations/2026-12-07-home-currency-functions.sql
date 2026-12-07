-- ===========================================================================
-- HOME CURRENCY IN THE DATABASE (2026-12-07)
-- ===========================================================================
-- WHY: release 4, B2b (QR, 2026-12-07: "go settings"; Saved settings =
-- every display). 40 functions typed the home currency, RM or MYR (a
-- figure's words, a default code for Bukku's or a creator's figures, a
-- payment's currency), so a profile set to another currency still read RM.
-- WHAT IT CHANGES
--   * Each is stated again reading the profile: `agency('currency')` for
--     the code, `agency('currency_sign')` for the sign (Bukku's member
--     contact its `agency('country')` too); nothing else in them changes.
--     SGD stays SGD (a market, not the home).
--   * quote_rm, quote_fx_text, invoice_money, creator_fee_word and
--     asset_decision_word read the profile, so they are stable, no longer
--     immutable; quote_fx_text escapes the sign it matches.
--   * Left: creator_pay_check (a creator's MYR payment rails, bank, DuitNow
--     and Touch 'n Go, a market beside SGD's PayNow).
-- ORDER: this file alone; the pages already read the profile (B2a, #1799).
-- An open tab meets the same answers throughout: with the profile at MYR
-- and RM every function answers what it answered before.
-- ROLLBACK: run each function's earlier definition again (schema.sql at
-- c01d97eb). Safe to run twice.
-- ===========================================================================

-- HOME CURRENCY IN THE DATABASE -------------------------------------------

create or replace function public.quote_rm(p numeric)
returns text
language sql stable set search_path = public as $$
  select public.agency('currency_sign') || ' ' || to_char(p, 'FM999,999,990')
$$;

create or replace function public.quote_fx_text(p text, p_fx numeric)
returns text
language plpgsql stable set search_path = public as $$
declare
  v_out text := '';
  v_rest text := p;
  v_m text[];
begin
  if p is null or p_fx is null or p_fx <= 0 then return p; end if;
  loop
    v_m := regexp_match(v_rest, '^(.*?)' || regexp_replace(public.agency('currency_sign'), '([^[:alnum:] ])', '\\\1', 'g') || ' ?([0-9][0-9,]*(\.[0-9]+)?)(.*)$');
    exit when v_m is null;
    v_out := v_out || v_m[1] || 'S$ ' || to_char(round(replace(v_m[2], ',', '')::numeric / p_fx), 'FM999,999,990');
    v_rest := v_m[4];
  end loop;
  return v_out || v_rest;
end $$;

create or replace function public.invoice_money(p_amount numeric, p_currency text)
returns text
language sql stable set search_path = public as $$
  select case upper(coalesce(p_currency, public.agency('currency'))) when public.agency('currency') then public.agency('currency_sign') when 'SGD' then 'S$' else upper(p_currency) end
         || chr(160) || to_char(round(coalesce(p_amount, 0), 2), 'FM999,999,999,990.00')
$$;

create or replace function public.campaign_options_posted()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_day date; v_cur text; v_days int;
begin
  if new.state is distinct from 'posted' or old.state in ('posted', 'completed') then return new; end if;
  begin
    v_day := coalesce((select min(p.published_at) from public.option_posts p where p.option_id = new.id),
                      (now() at time zone public.agency_tz())::date);
    select r.currency into v_cur from public.creator_pay_requests r
     where r.creator_id = new.creator_id and r.status = 'approved' order by r.decided_at desc limit 1;
    v_days := coalesce(public.app_setting(case when coalesce(v_cur, public.agency('currency')) = public.agency('currency') then 'creator_pay_days_myr' else 'creator_pay_days_other' end, v_day),
                       case when coalesce(v_cur, public.agency('currency')) = public.agency('currency') then 10 else 21 end)::int;
    new.posted_on := coalesce(new.posted_on, v_day);
    new.pay_by := coalesce(new.pay_by,
      (public.ops_add_business_days((new.posted_on::timestamp at time zone public.agency_tz()), v_days) at time zone public.agency_tz())::date);
  exception when others then
    return new;
  end;
  return new;
end $$;

create or replace function public.creator_pay_currency(p_creator uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select r.currency from public.creator_pay_requests r
                    where r.creator_id = p_creator and r.status = 'approved'
                    order by r.decided_at desc nulls last limit 1), public.agency('currency'))
$$;

create or replace function public.creator_fee_word(p_amount numeric, p_currency text)
returns text language sql stable set search_path = public as $$
  select case when p_amount is null then 'not set'
              else case when p_currency = 'SGD' then 'S$ ' else public.agency('currency_sign') || ' ' end || to_char(p_amount, 'FM999,999,990.00') end
$$;

create or replace function public.creator_bills_fee()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.option_id is not null and not new.gone and new.amount is not null and coalesce(new.currency, public.agency('currency')) in (public.agency('currency'), 'SGD') then
    insert into public.creator_fees (option_id, amount, currency, source)
    values (new.option_id, new.amount, coalesce(new.currency, public.agency('currency')), 'bill')
    on conflict (option_id) do nothing;
  end if;
  return new;
exception when others then
  return new;
end $$;

create or replace function public.bukku_prepare(p_kind text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.clients; s public.suppliers; ct public.client_contacts; e public.billing_entities;
  l public.bukku_links; b public.bukku_settings; cr public.creators; rq public.creator_pay_requests;
  tm public.team_members; v_pd jsonb; v_foreign boolean;
  v_missing text[] := '{}'; v_company boolean; v_id text; v_field bigint; v_pay boolean;
  v_person text; v_out jsonb;
begin
  if not public.bukku_may(p_kind, p_id, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into b from public.bukku_settings where id = 1;
  if p_kind = 'client' then
    select * into c from public.clients x where x.id = p_id;
    if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into ct from public.client_contacts x
     where x.id = c.bill_contact_id and x.archived_at is null;
    if ct.id is null then
      select * into ct from public.client_contacts x where x.client_id = c.id and x.is_primary and x.archived_at is null;
    end if;
    if coalesce(btrim(c.legal_name), '') = '' then v_missing := v_missing || 'Registered Company Name'::text; end if;
    if coalesce(btrim(c.client_code), '') = '' then v_missing := v_missing || 'Client ID'::text; end if;
    if array_length(v_missing, 1) > 0 then return jsonb_build_object('error', 'incomplete', 'missing', to_jsonb(v_missing)); end if;
    select * into l from public.bukku_links x where x.kind = 'client' and x.record_id = c.id;
    if l.contact_id is null then l.contact_id := (public.bukku_shared('client', c.id)->>'contact_id')::bigint; end if;
    v_person := btrim(coalesce(ct.name, ''));
    return jsonb_build_object('ok', true, 'kind', 'client', 'id', c.id,
      'legal_name', public.bukku_name_case(c.legal_name, true), 'other_name', c.name,
      'entity_type', case when c.market = 'SG' then 'FOREIGN_COMPANY' else 'MALAYSIAN_COMPANY' end,
      'reg_no_type', case when nullif(regexp_replace(coalesce(c.company_no, ''), '[^0-9A-Za-z]', '', 'g'), '') is null then null else 'BRN' end,
      'reg_no', nullif(regexp_replace(coalesce(c.company_no, ''), '[^0-9A-Za-z]', '', 'g'), ''),
      'old_reg_no', nullif(btrim(coalesce(c.company_no_old, '')), ''),
      'tax_id_no', nullif(btrim(coalesce(c.tin, '')), ''), 'sst_reg_no', nullif(btrim(coalesce(c.sst_no, '')), ''),
      'email', nullif(btrim(coalesce(c.finance_email, ct.email, '')), ''),
      'phone_no', public.wa_number(coalesce(ct.phone, ct.whatsapp), coalesce(c.market, 'MY')),
      'address', nullif(btrim(coalesce(c.billing_address, '')), ''),
      'country', case when c.market = 'SG' then 'SG' else 'MY' end,
      'currency', case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end,
      'person', nullif(public.bukku_name_case(v_person, false), ''),
      'salutation', nullif(btrim(coalesce(ct.salutation, '')), ''),
      'our_id', c.client_code, 'field_id', b.field_client, 'type', 'customer',
      'contact_id', l.contact_id);
  elsif p_kind = 'supplier' then
    select * into s from public.suppliers x where x.id = p_id;
    if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if s.status <> 'active' then return jsonb_build_object('error', 'not-active'); end if;
    v_company := coalesce(s.kind, 'company') = 'company';
    v_pay := public.ops_granted('suppliers.pay', 'view');
    select * into l from public.bukku_links x where x.kind = 'supplier' and x.record_id = s.id;
    if l.contact_id is null and s.client_id is not null then
      select * into l from public.bukku_links x where x.kind = 'client' and x.record_id = s.client_id;
    end if;
    return jsonb_build_object('ok', true, 'kind', 'supplier', 'id', s.id,
      'legal_name', public.bukku_name_case(s.name, v_company),
      'entity_type', case when s.currency = 'SGD' then (case when v_company then 'FOREIGN_COMPANY' else 'FOREIGN_INDIVIDUAL' end)
                          else (case when v_company then 'MALAYSIAN_COMPANY' else 'MALAYSIAN_INDIVIDUAL' end) end,
      'reg_no_type', case when v_company and s.brn is not null then 'BRN' when not v_company and v_pay and s.nric is not null then 'NRIC' end,
      'reg_no', case when v_company then s.brn when v_pay then regexp_replace(coalesce(s.nric, ''), '[^0-9]', '', 'g') end,
      'tax_id_no', s.tin, 'sst_reg_no', s.sst_no,
      'email', coalesce(s.finance_email, s.email),
      'phone_no', public.wa_number(coalesce(s.mobile, s.phone), case when s.currency = 'SGD' then 'SG' else 'MY' end),
      'address', s.address, 'country', case when s.currency = 'SGD' then 'SG' else 'MY' end,
      'currency', s.currency,
      'person', public.bukku_name_case(coalesce(s.contact_name, case when not v_company then s.name end), false),
      'payment_term', s.payment_term,
      'our_id', s.code, 'field_id', b.field_supplier, 'type', 'supplier',
      'client_id', s.client_id, 'contact_id', l.contact_id);
  elsif p_kind = 'creator' then
    /* A creator is a supplier in Bukku (2026-11-09, Creator R3): sent from
       the payment details approved last, the Creator ID in Bukku's Creator
       ID field, else the Supplier ID field while none is chosen
       (2026-11-10); the ID number goes only at Creator payment details View. */
    select * into cr from public.creators x where x.id = p_id;
    if cr.id is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into rq from public.creator_pay_requests x where x.creator_id = cr.id and x.status = 'approved'
     order by x.decided_at desc limit 1;
    if rq.id is null then return jsonb_build_object('error', 'no-details'); end if;
    if coalesce(btrim(cr.creator_code), '') = '' then return jsonb_build_object('error', 'incomplete', 'missing', to_jsonb(array['Creator ID'])); end if;
    v_company := rq.bill_kind = 'brn';
    v_pay := public.ops_granted('campaigns.pay', 'view');
    select * into l from public.bukku_links x where x.kind = 'creator' and x.record_id = cr.id;
    return jsonb_build_object('ok', true, 'kind', 'creator', 'id', cr.id,
      'legal_name', public.bukku_name_case(rq.legal_name, v_company), 'other_name', cr.name,
      'entity_type', case when rq.bill_kind = 'passport' or rq.currency = 'SGD'
                          then (case when v_company then 'FOREIGN_COMPANY' else 'FOREIGN_INDIVIDUAL' end)
                          else (case when v_company then 'MALAYSIAN_COMPANY' else 'MALAYSIAN_INDIVIDUAL' end) end,
      'reg_no_type', case when v_company then 'BRN' when v_pay and rq.bill_kind = 'nric' then 'NRIC'
                          when v_pay and rq.bill_kind = 'passport' then 'PASSPORT' end,
      'reg_no', case when v_company or v_pay then nullif(regexp_replace(rq.id_no, '[^0-9A-Za-z]', '', 'g'), '') end,
      'tax_id_no', nullif(btrim(coalesce(rq.tin, '')), ''), 'email', rq.email,
      'phone_no', public.wa_number(coalesce(rq.whatsapp, cr.whatsapp), case when rq.currency = 'SGD' then 'SG' else 'MY' end),
      'address', rq.address, 'country', case when rq.currency = 'SGD' then 'SG' else 'MY' end,
      'currency', rq.currency,
      'person', case when not v_company then public.bukku_name_case(rq.legal_name, false) end,
      'our_id', cr.creator_code, 'field_id', coalesce(b.field_creator, b.field_supplier), 'type', 'supplier',
      'contact_id', l.contact_id);
  elsif p_kind = 'member' then
    /* A colleague is an employee in Bukku (HR-SPEC decision 12): the name
       as per NRIC, the company email, the mobile and the home address from
       their record, never an NRIC, a bank account or a salary. No Bukku
       field holds an Employee ID. */
    select * into tm from public.team_members x where x.id = p_id;
    if tm.id is null then return jsonb_build_object('error', 'not-found'); end if;
    select x.data into v_pd from public.personnel_records x where x.team_member_id = tm.id;
    v_pd := coalesce(v_pd, '{}'::jsonb);
    v_foreign := coalesce(nullif(lower(btrim(v_pd->>'nationality')), ''), 'malaysian') not in ('malaysian', 'malaysia');
    select * into l from public.bukku_links x where x.kind = 'member' and x.record_id = tm.id;
    return jsonb_build_object('ok', true, 'kind', 'member', 'id', tm.id,
      'legal_name', public.bukku_name_case(coalesce(nullif(btrim(v_pd->>'full_name'), ''), tm.name), false), 'other_name', tm.name,
      'entity_type', case when v_foreign then 'FOREIGN_INDIVIDUAL' else 'MALAYSIAN_INDIVIDUAL' end,
      'email', nullif(btrim(coalesce(tm.email, '')), ''),
      'phone_no', public.wa_number(coalesce(nullif(btrim(v_pd->>'mobile'), ''), tm.mobile), 'MY'),
      'address', nullif(concat_ws(', ', nullif(btrim(v_pd->>'address1'), ''), nullif(btrim(v_pd->>'address2'), ''),
                   nullif(btrim(concat_ws(' ', nullif(btrim(v_pd->>'postcode'), ''), nullif(btrim(v_pd->>'city'), ''))), ''),
                   nullif(btrim(v_pd->>'state'), ''), nullif(btrim(v_pd->>'country'), '')), ''),
      'country', public.agency('country'), 'currency', public.agency('currency'),
      'person', public.bukku_name_case(coalesce(nullif(btrim(v_pd->>'full_name'), ''), tm.name), false),
      'our_id', tm.staff_code, 'field_id', null, 'type', 'employee',
      'contact_id', l.contact_id);
  elsif p_kind = 'entity' then
    select * into e from public.billing_entities x where x.id = p_id;
    if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into c from public.clients x where x.id = public.entity_home_client(e.id);
    ct := public.entity_contact(e.id);
    if coalesce(btrim(e.legal_name), '') = '' then v_missing := v_missing || 'Registered Company Name'::text; end if;
    if coalesce(btrim(c.client_code), '') = '' then v_missing := v_missing || 'Client ID'::text; end if;
    if array_length(v_missing, 1) > 0 then return jsonb_build_object('error', 'incomplete', 'missing', to_jsonb(v_missing)); end if;
    select * into l from public.bukku_links x where x.kind = 'entity' and x.record_id = e.id;
    if l.contact_id is null then l.contact_id := (public.bukku_shared('entity', e.id)->>'contact_id')::bigint; end if;
    v_person := btrim(coalesce(ct.name, ''));
    return jsonb_build_object('ok', true, 'kind', 'entity', 'id', e.id,
      'legal_name', public.bukku_name_case(e.legal_name, true), 'other_name', c.name,
      'entity_type', case when c.market = 'SG' then 'FOREIGN_COMPANY' else 'MALAYSIAN_COMPANY' end,
      'reg_no_type', case when nullif(regexp_replace(coalesce(e.company_no, ''), '[^0-9A-Za-z]', '', 'g'), '') is null then null else 'BRN' end,
      'reg_no', nullif(regexp_replace(coalesce(e.company_no, ''), '[^0-9A-Za-z]', '', 'g'), ''),
      'old_reg_no', nullif(btrim(coalesce(e.company_no_old, '')), ''),
      'tax_id_no', nullif(btrim(coalesce(e.tin, '')), ''), 'sst_reg_no', nullif(btrim(coalesce(e.sst_no, '')), ''),
      'email', nullif(btrim(coalesce(e.finance_email, ct.email, '')), ''),
      'phone_no', public.wa_number(coalesce(ct.phone, ct.whatsapp), coalesce(c.market, 'MY')),
      'address', nullif(btrim(coalesce(e.billing_address, '')), ''),
      'country', case when c.market = 'SG' then 'SG' else 'MY' end,
      'currency', case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end,
      'person', nullif(public.bukku_name_case(v_person, false), ''),
      'salutation', nullif(btrim(coalesce(ct.salutation, '')), ''),
      'our_id', c.client_code, 'field_id', b.field_client, 'type', 'customer',
      'contact_id', l.contact_id);
  end if;
  return jsonb_build_object('error', 'bad-kind');
end $$;

create or replace function public.quotation_invoice_prep(p_id uuid, p_cycle int, p_kind text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q public.quotations;
  r public.quotation_invoices;
  b public.bukku_settings;
  v_start date; v_day date; v_lines jsonb; v_contact bigint; v_ent uuid; v_cur text; v_fx numeric := 1;
  v_ref text;
begin
  if me.id is null or not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('service', 'budget') or p_cycle is null or p_cycle < 1 or p_cycle > 36 then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.reviewed_at is null then return jsonb_build_object('error', 'not-reviewed'); end if;
  if q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  -- A signed quotation withdrawn (QUOTATION WAYS OUT) makes no further invoice.
  if q.withdrawn_at is not null then return jsonb_build_object('error', 'withdrawn'); end if;
  v_start := public.quotation_start(q.id);
  if v_start is null then return jsonb_build_object('error', 'no-start'); end if;
  if p_cycle > public.quotation_cycles(q.id) then return jsonb_build_object('error', 'bad-request'); end if;
  v_lines := public.quotation_cycle_lines(q.id, p_cycle, p_kind);
  if jsonb_array_length(v_lines) = 0 then return jsonb_build_object('error', 'nothing'); end if;
  select * into b from public.bukku_settings where id = 1;
  if p_kind = 'budget' then
    if b.budget_account_code is null then return jsonb_build_object('error', 'no-budget-account'); end if;
    select d.contact_id into v_contact from public.client_ad_debtors d where d.client_id = q.client_id;
  end if;
  if v_contact is null then
    v_ent := nullif(q.totals->'bill_to'->>'entity_id', '')::uuid;
    if v_ent is not null then
      select l.contact_id into v_contact from public.bukku_links l where l.kind = 'entity' and l.record_id = v_ent;
    end if;
    if v_contact is null then
      select l.contact_id into v_contact from public.bukku_links l where l.kind = 'client' and l.record_id = q.client_id;
    end if;
    if v_contact is null then
      v_contact := (public.bukku_shared('client', q.client_id)->>'contact_id')::bigint;
    end if;
  end if;
  if v_contact is null then return jsonb_build_object('error', 'not-linked'); end if;
  if p_kind = 'service' and exists (select 1 from jsonb_array_elements(v_lines) x where (x->>'sst')::numeric > 0 and x->>'tax' is null) then
    return jsonb_build_object('error', 'no-tax-code');
  end if;
  v_cur := case when q.totals->>'currency' = 'SGD' then 'SGD' else public.agency('currency') end;
  if v_cur = 'SGD' then
    v_fx := nullif(coalesce((q.totals->>'fx')::numeric, 0), 0);
    if v_fx is null then return jsonb_build_object('error', 'no-fx'); end if;
  end if;
  select * into r from public.quotation_invoices x where x.quotation_id = q.id and x.cycle = p_cycle and x.kind = p_kind for update;
  if r.number is not null then return jsonb_build_object('error', 'invoiced', 'number', r.number); end if;
  if r.claimed_at is not null and r.claimed_at > now() - interval '10 minutes' then return jsonb_build_object('error', 'creating'); end if;
  insert into public.quotation_invoices (quotation_id, cycle, kind, claimed_at, claimed_by)
  values (q.id, p_cycle, p_kind, now(), me.id)
  on conflict (quotation_id, cycle, kind) do update set claimed_at = now(), claimed_by = me.id;
  v_day := (v_start + make_interval(months => p_cycle - 1))::date;
  -- Bukku's second number names the quotation and the cycle, so one is found again.
  v_ref := left(q.ref || ' · ' || to_char(v_day, 'YYYY-MM-DD') || case when p_kind = 'budget' then ' · Ads' else '' end, 50);
  return jsonb_build_object('ok', true, 'contact_id', v_contact, 'ref', v_ref, 'date', v_day,
    'until', ((v_start + make_interval(months => p_cycle))::date - 1), 'currency', v_cur, 'fx', v_fx,
    'kind', p_kind, 'lines', v_lines, 'account_code', case when p_kind = 'budget' then b.budget_account_code end,
    'description', left(q.brand || ' · ' || q.ref || ' · ' || public.register_day(v_day) ||
      case when p_kind = 'budget' then ' · Advertising budget' else '' end, 200));
end $$;

create or replace function public.creator_totals(p_creator uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pay boolean := public.ops_granted('campaigns.pay', 'view'); v_camp boolean := public.allowed('campaigns.campaigns', 'view');
        v_admin boolean := public.perf_is_admin();
begin
  if (public.ops_me()).id is null or not public.allowed('campaigns.creators', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.creators c where c.id = p_creator) then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'pay', v_pay,
    -- What clients were billed for this creator: each booking's client rate
    -- from Confirmed on, in the currency its client is billed in, only on
    -- campaigns the caller may read.
    'billed', case when not v_camp then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end as cur,
                     sum(o.rate) as amt, count(*) as n
                from public.campaign_options o
                join public.campaigns m on m.id = o.campaign_id
                join public.clients c on c.id = m.client_id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and public.client_seen(c.id, 'view')
               group by 1) x), '[]'::jsonb) end,
    -- The fees agreed with the creator, from Confirmed on, in the currency
    -- they are paid in (2026-11-13), at Creator payments View alone.
    'agreed', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(f.amount) as amt, count(*) as n
                from public.campaign_options o join public.creator_fees f on f.option_id = o.id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
               group by 1) x), '[]'::jsonb) end,
    -- Outstanding: the fees of those bookings no paid bill holds.
    'owed', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(f.amount) as amt, count(*) as n
                from public.campaign_options o join public.creator_fees f on f.option_id = o.id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and not exists (select 1 from public.creator_bills b where b.option_id = o.id and b.status = 'paid' and not b.gone)
               group by 1) x), '[]'::jsonb) end,
    -- Margin: the client rate less the fee, each booking whose client is
    -- billed in the fee's own currency, never across currencies; an admin's
    -- alone (team.perfadmin, revenue and profit; 2026-11-13).
    'margin', case when not (v_pay and v_camp and v_admin) then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(o.rate - f.amount) as amt, count(*) as n
                from public.campaign_options o
                join public.creator_fees f on f.option_id = o.id
                join public.campaigns m on m.id = o.campaign_id
                join public.clients c on c.id = m.client_id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and public.client_seen(c.id, 'view')
                 and f.currency = case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end
               group by 1) x), '[]'::jsonb) end,
    -- What was paid to the creator for those same bookings, so Agreed is
    -- Paid and Outstanding together (2026-11-19), at Creator payments View.
    'paid', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bills', x.n) order by x.cur)
        from (select coalesce(b.currency, public.agency('currency')) as cur, sum(b.amount) as amt, count(*) as n
                from public.creator_bills b
                join public.campaign_options o on o.id = b.option_id
               where b.creator_id = p_creator and b.status = 'paid' and not b.gone
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and exists (select 1 from public.creator_fees f where f.option_id = o.id)
               group by 1) x), '[]'::jsonb) end,
    -- Earlier payments: the paid bills no booking here holds (a job from
    -- before the portal), apart from Paid so neither is read against the
    -- other; an empty list where there are none.
    'earlier', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bills', x.n) order by x.cur)
        from (select coalesce(b.currency, public.agency('currency')) as cur, sum(b.amount) as amt, count(*) as n
                from public.creator_bills b
               where b.creator_id = p_creator and b.status = 'paid' and not b.gone
                 and not exists (select 1 from public.campaign_options o where o.id = b.option_id
                                   and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                                   and exists (select 1 from public.creator_fees f where f.option_id = o.id))
               group by 1) x), '[]'::jsonb) end);
end $$;

create or replace function public.quotation_invoice_done(p_id uuid, p_cycle int, p_kind text, p_bukku bigint, p_number text, p_amount numeric)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q public.quotations;
  v_num text := nullif(left(btrim(coalesce(p_number, '')), 60), '');
begin
  if me.id is null or not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if v_num is null then
    -- a cancel lets go of the caller's own claim alone, never another's
    -- still being made (2026-11-24)
    update public.quotation_invoices set claimed_at = null, claimed_by = null
     where quotation_id = q.id and cycle = p_cycle and kind = p_kind and number is null and claimed_by = me.id;
    return jsonb_build_object('ok', true);
  end if;
  update public.quotation_invoices set number = v_num, bukku_id = nullif(p_bukku, 0), amount = p_amount,
         currency = case when q.totals->>'currency' = 'SGD' then 'SGD' else public.agency('currency') end,
         made_at = now(), made_by = me.id, claimed_at = null, claimed_by = null
   where quotation_id = q.id and cycle = p_cycle and kind = p_kind and number is null;
  if found then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.billing', q.brand, q.ref || ' · ' ||
            case when p_kind = 'budget' then 'Advertising budget invoice ' else 'Invoice ' end ||
            v_num || ' created in Bukku as a draft · Month ' || p_cycle);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.creator_bills_take(p_creator uuid, p_contact bigint, p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  x jsonb; b public.creator_bills; v_id bigint; v_status text; v_opt uuid; v_n int := 0; v_paid int := 0;
  v_seen bigint[] := '{}'; v_post boolean;
begin
  if p_creator is null or jsonb_typeof(p_rows) is distinct from 'array' then return jsonb_build_object('error', 'bad-request'); end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    v_id := (x->>'id')::bigint;
    if v_id is null then continue; end if;
    v_seen := v_seen || v_id;
    select * into b from public.creator_bills y where y.bill_id = v_id for update;
    -- A bill the portal made keeps its booking, whatever its reference reads now.
    v_opt := coalesce(b.made_for,
      case when coalesce(x->>'made_for', '') ~ '^[0-9a-f-]{36}$' then (x->>'made_for')::uuid end,
      public.creator_bill_option(p_creator, x->>'ref', x->>'number'));
    -- A bill read with no balance keeps the state it had, never Paid by default.
    v_status := case when coalesce(x->>'draft', '') = 'true' then 'draft'
                     when nullif(x->>'balance', '') is null then coalesce(nullif(b.status, 'draft'), 'processing')
                     when (x->>'balance')::numeric <= 0 then 'paid' else 'processing' end;
    v_post := v_opt is not null and exists (select 1 from public.campaign_options o where o.id = v_opt and o.posted_on is not null);
    if b.bill_id is null then
      insert into public.creator_bills (bill_id, creator_id, contact_id, number, ref, ref_no, bill_date, amount, balance, currency, status,
                                        option_id, made_for, read_at, paid_seen_at, paid_told_at, paid_on)
      values (v_id, p_creator, p_contact, left(x->>'number', 60), left(x->>'ref', 200),
              left(nullif(btrim(x->>'ref_no'), ''), 60), nullif(x->>'date', '')::date,
              (x->>'amount')::numeric, nullif(x->>'balance', '')::numeric, left(coalesce(x->>'currency', public.agency('currency')), 3), v_status, v_opt,
              case when coalesce(x->>'made_for', '') ~ '^[0-9a-f-]{36}$' then (x->>'made_for')::uuid end, now(),
              case when v_status = 'paid' then now() end,
              case when v_status = 'paid' then now() end,
              case when v_status = 'paid' then nullif(x->>'paid_on', '')::date end);
      -- A bill first read already paid is told only for a booking posted in the
      -- portal; one from before the portal (no posted day) tells nobody.
      if v_status = 'paid' and v_post then
        perform public.creator_mail_job('paid', v_opt);
        v_paid := v_paid + 1;
      end if;
    else
      update public.creator_bills y set creator_id = p_creator, contact_id = p_contact, number = left(x->>'number', 60),
        ref = left(x->>'ref', 200), ref_no = left(nullif(btrim(x->>'ref_no'), ''), 60), bill_date = nullif(x->>'date', '')::date, amount = (x->>'amount')::numeric,
        balance = coalesce(nullif(x->>'balance', '')::numeric, y.balance), currency = left(coalesce(x->>'currency', public.agency('currency')), 3), status = v_status,
        option_id = v_opt, gone = false, read_at = now(),
        paid_seen_at = case when v_status = 'paid' then coalesce(y.paid_seen_at, now()) end,
        paid_on = case when v_status = 'paid' then coalesce(nullif(x->>'paid_on', '')::date, y.paid_on) end
       where y.bill_id = v_id;
      if v_status = 'paid' and b.status in ('processing', 'draft') and b.paid_told_at is null and v_opt is not null then
        update public.creator_bills y set paid_told_at = now() where y.bill_id = v_id;
        perform public.creator_mail_job('paid', v_opt);
        v_paid := v_paid + 1;
      end if;
    end if;
    v_n := v_n + 1;
  end loop;
  -- Gone only among this contact's bills: a creator paid through two sets of
  -- payment details keeps the other contact's bills (2026-11-25).
  update public.creator_bills y set gone = true
   where y.creator_id = p_creator and y.contact_id = p_contact and not (y.bill_id = any(v_seen)) and not y.gone;
  return jsonb_build_object('ok', true, 'bills', v_n, 'told', v_paid);
end $$;

create or replace function public.quotation_invoices_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q public.quotations;
  v_start date;
  v_n int;
  v_rows jsonb := '[]'::jsonb;
  i int; k text; v_lines jsonb; v_sum numeric; r public.quotation_invoices;
  v_day date;
  v_bill boolean;
  v_doc public.bukku_docs;
  v_once boolean;
begin
  if (public.ops_me()).id is null
     or not (public.allowed('clients.billing', 'view') or public.allowed('clients.quotes', 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  v_bill := public.allowed('clients.billing', 'view');
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if q.reviewed_at is null then return jsonb_build_object('error', 'not-reviewed'); end if;
  v_start := public.quotation_start(q.id);
  v_n := public.quotation_cycles(q.id);
  for i in 1 .. v_n loop
    v_day := case when v_start is not null then (v_start + make_interval(months => i - 1))::date end;
    foreach k in array array['service', 'budget'] loop
      v_lines := public.quotation_cycle_lines(q.id, i, k);
      if jsonb_array_length(v_lines) = 0 then continue; end if;
      select coalesce(sum(round((x->>'qty')::numeric * (x->>'unit')::numeric, 2)), 0) into v_sum from jsonb_array_elements(v_lines) x;
      select * into r from public.quotation_invoices x where x.quotation_id = q.id and x.cycle = i and x.kind = k;
      v_doc := null;
      if r.bukku_id is not null then
        select * into v_doc from public.bukku_docs d where d.kind = 'invoice' and d.doc_id = r.bukku_id and not d.gone;
      end if;
      v_rows := v_rows || jsonb_strip_nulls(jsonb_build_object('cycle', i, 'kind', k, 'date', v_day,
        'until', case when v_day is not null then ((v_start + make_interval(months => i))::date - 1) end,
        'amount', case when v_bill then v_sum end, 'number', r.number, 'bukku_id', r.bukku_id, 'made_at', r.made_at,
        'creating', r.claimed_at is not null and r.claimed_at > now() - interval '10 minutes' and r.number is null,
        'paid', case when v_doc.doc_id is not null then v_doc.balance <= 0 end,
        'paid_on', case when v_doc.doc_id is not null and v_doc.balance <= 0 then v_doc.paid_on end));
    end loop;
  end loop;
  -- One-time only: no monthly line and no monthly advertising budget.
  v_once := not exists (select 1 from jsonb_array_elements(coalesce(q.lines, '[]'::jsonb)) e where e->>'basis' = 'month')
        and not exists (select 1 from jsonb_array_elements(coalesce(q.totals->'ads', '[]'::jsonb)) e
                         where coalesce(e->>'freq', 'monthly') = 'monthly' and coalesce((e->>'budget')::numeric, (e->>'amount')::numeric, 0) > 0);
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'ref', q.ref, 'start', v_start, 'cycles', v_n, 'once', v_once,
    'currency', coalesce(q.totals->>'currency', public.agency('currency')), 'rows', v_rows, 'billing', v_bill,
    'debtor', case when v_bill then (select jsonb_build_object('contact_id', d.contact_id, 'code', d.code, 'name', d.name) from public.client_ad_debtors d where d.client_id = q.client_id) end,
    'budget_account', case when v_bill then (select b.budget_account_code from public.bukku_settings b where b.id = 1) end));
end $$;

create or replace function public.quotation_invoice_link(p_id uuid, p_cycle int, p_kind text, p_bukku bigint, p_number text, p_amount numeric)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q public.quotations;
  r public.quotation_invoices;
  v_num text := nullif(left(btrim(coalesce(p_number, '')), 60), '');
  v_on text;
begin
  if me.id is null or not public.allowed('clients.billing', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('service', 'budget') or p_cycle is null or p_cycle < 1 or p_cycle > 36
     or v_num is null or coalesce(p_bukku, 0) <= 0 then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.reviewed_at is null then return jsonb_build_object('error', 'not-reviewed'); end if;
  if q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  if p_cycle > public.quotation_cycles(q.id)
     or jsonb_array_length(public.quotation_cycle_lines(q.id, p_cycle, p_kind)) = 0 then
    return jsonb_build_object('error', 'nothing');
  end if;
  select * into r from public.quotation_invoices x where x.quotation_id = q.id and x.cycle = p_cycle and x.kind = p_kind for update;
  if r.number is not null then return jsonb_build_object('error', 'invoiced', 'number', r.number); end if;
  if r.claimed_at is not null and r.claimed_at > now() - interval '10 minutes' then return jsonb_build_object('error', 'creating'); end if;
  -- One Bukku invoice is one cycle's, or one campaign's.
  select x2.ref into v_on from public.quotation_invoices i join public.quotations x2 on x2.id = i.quotation_id
   where (i.bukku_id = p_bukku or upper(i.number) = upper(v_num)) limit 1;
  if v_on is null then
    select coalesce(nullif(c.campaign_code, ''), c.title) into v_on from public.campaigns c
     where c.bukku_invoice_id = p_bukku or upper(coalesce(c.invoice_no, '')) = upper(v_num) limit 1;
  end if;
  if v_on is not null then return jsonb_build_object('error', 'taken', 'number', v_num, 'on', v_on); end if;
  insert into public.quotation_invoices (quotation_id, cycle, kind, bukku_id, number, amount, currency, made_at, made_by)
  values (q.id, p_cycle, p_kind, p_bukku, v_num, p_amount, case when q.totals->>'currency' = 'SGD' then 'SGD' else public.agency('currency') end, now(), me.id)
  on conflict (quotation_id, cycle, kind) do update
     set bukku_id = excluded.bukku_id, number = excluded.number, amount = excluded.amount, currency = excluded.currency,
         made_at = now(), made_by = me.id, claimed_at = null, claimed_by = null;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.billing', q.brand, q.ref || ' · ' ||
          case when p_kind = 'budget' then 'Advertising budget invoice ' else 'Invoice ' end ||
          v_num || ' linked from Bukku' ||
          case when public.quotation_cycles(q.id) > 1 then ' · Month ' || p_cycle else '' end);
  return jsonb_build_object('ok', true, 'number', v_num);
end $$;

create or replace function public.supplier_values_check(p jsonb, p_pay boolean)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  o jsonb := '{}'::jsonb;
  v text;
  k text;
  kind text := nullif(btrim(coalesce(p->>'kind', '')), '');
  banks constant text[] := array['Maybank', 'CIMB', 'Hong Leong Bank', 'RHB', 'BSN', 'UOB', 'OCBC', 'AmBank',
    'Bank Islam', 'Public Bank', 'Alliance Bank', 'Standard Chartered Bank', 'Touch N Go Digital',
    '[SG] DBS/POSB', '[SG] OCBC', '[SG] UOB', '[SG] CIMB', '[SG] Maybank', '[SG] Bank of China'];
  mail constant text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
begin
  if kind is null or kind not in ('company', 'individual') then return jsonb_build_object('error', 'bad-kind'); end if;
  o := o || jsonb_build_object('kind', kind);
  v := btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g'));
  if length(v) < 2 or length(v) > 160 then return jsonb_build_object('error', 'bad-name'); end if;
  o := o || jsonb_build_object('name', v);
  v := regexp_replace(coalesce(p->>'brn', ''), '[^0-9]', '', 'g');
  if (kind = 'company' or v <> '') and public.brn_check(v, 'MY', null) is not null then return jsonb_build_object('error', 'bad-brn'); end if;
  o := o || jsonb_build_object('brn', nullif(v, ''));
  v := upper(regexp_replace(coalesce(p->>'tin', ''), '\s+', '', 'g'));
  if v !~ '^[A-Z0-9]{5,20}$' then return jsonb_build_object('error', 'bad-tin'); end if;
  o := o || jsonb_build_object('tin', v);
  v := upper(regexp_replace(coalesce(p->>'sst_no', ''), '\s+', '', 'g'));
  if v <> '' and v !~ '^[A-Z][0-9]{2}-[0-9]{4}-[0-9]{8}$' then return jsonb_build_object('error', 'bad-sst_no'); end if;
  o := o || jsonb_build_object('sst_no', nullif(v, ''));
  foreach k in array array['phone', 'mobile'] loop
    if not public.supplier_number_ok(p->>k, k = 'mobile') then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, btrim(p->>k));
  end loop;
  v := btrim(coalesce(p->>'address', ''));
  if length(v) < 10 or length(v) > 400 then return jsonb_build_object('error', 'bad-address'); end if;
  o := o || jsonb_build_object('address', v);
  foreach k in array array['contact_name', 'designation'] loop
    v := btrim(regexp_replace(coalesce(p->>k, ''), '\s+', ' ', 'g'));
    if length(v) < 2 or length(v) > 80 then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, v);
  end loop;
  foreach k in array array['email', 'finance_email'] loop
    v := lower(btrim(coalesce(p->>k, '')));
    if v !~ mail or length(v) > 160 then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, v);
  end loop;
  v := coalesce(p->>'payment_term', '');
  if v not in ('NET 7', 'NET 14', 'NET 30', 'NET 45', 'NET 60') then return jsonb_build_object('error', 'bad-payment_term'); end if;
  o := o || jsonb_build_object('payment_term', v);
  v := coalesce(nullif(p->>'currency', ''), public.agency('currency'));
  if v not in (public.agency('currency'), 'SGD') then return jsonb_build_object('error', 'bad-currency'); end if;
  o := o || jsonb_build_object('currency', v);
  if not p_pay then return o; end if;
  v := regexp_replace(coalesce(p->>'nric', ''), '[^0-9]', '', 'g');
  if kind = 'individual' then
    if v !~ '^[0-9]{12}$' then return jsonb_build_object('error', 'bad-nric'); end if;
    o := o || jsonb_build_object('nric', substr(v, 1, 6) || '-' || substr(v, 7, 2) || '-' || substr(v, 9, 4));
  else
    o := o || jsonb_build_object('nric', null);
  end if;
  v := btrim(regexp_replace(coalesce(p->>'payee_name', ''), '\s+', ' ', 'g'));
  if length(v) < 2 or length(v) > 120 then return jsonb_build_object('error', 'bad-payee_name'); end if;
  o := o || jsonb_build_object('payee_name', v);
  v := coalesce(p->>'bank_name', '');
  if not (v = any (banks)) then return jsonb_build_object('error', 'bad-bank_name'); end if;
  o := o || jsonb_build_object('bank_name', v);
  v := regexp_replace(coalesce(p->>'bank_account', ''), '[\s-]', '', 'g');
  if v !~ '^[0-9]{6,20}$' then return jsonb_build_object('error', 'bad-bank_account'); end if;
  o := o || jsonb_build_object('bank_account', v);
  v := upper(regexp_replace(coalesce(p->>'swift', ''), '\s+', '', 'g'));
  if v <> '' and v !~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$' then return jsonb_build_object('error', 'bad-swift'); end if;
  o := o || jsonb_build_object('swift', nullif(v, ''));
  v := btrim(coalesce(p->>'bank_address', ''));
  if length(v) > 300 then return jsonb_build_object('error', 'bad-bank_address'); end if;
  o := o || jsonb_build_object('bank_address', nullif(v, ''));
  return o;
end $$;

create or replace function public.creator_mail_job(p_purpose text, p_option uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
  fin public.creator_email_templates;
  o   public.campaign_options;
  c   public.creators;
  m   public.campaigns;
  r   public.creator_pay_requests;
  b   public.creator_bills;
  v_to text; v_sub text; v_body text; v_vals jsonb;
begin
  select * into t from public.creator_email_templates x where x.purpose = p_purpose;
  if t.purpose is null or not t.on_send then return; end if;
  select * into o from public.campaign_options x where x.id = p_option;
  select * into c from public.creators x where x.id = o.creator_id;
  select * into m from public.campaigns x where x.id = o.campaign_id;
  select * into r from public.creator_pay_requests x where x.creator_id = c.id and x.status = 'approved'
   order by x.decided_at desc limit 1;
  -- The bill this email is about: the one just told paid, else the newest.
  select * into b from public.creator_bills x where x.option_id = o.id and not x.gone
   order by x.paid_told_at desc nulls last, x.bill_date desc nulls last limit 1;
  select * into fin from public.creator_email_templates x where x.purpose = 'review';
  v_to := lower(btrim(coalesce(case when p_purpose = 'request' then fin.to_email else r.email end, '')));
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  v_sub := t.subject;
  v_body := t.body;
  v_vals := jsonb_build_object(
    'creator name', c.name, 'creator id', coalesce(c.creator_code, ''),
    'job reference', coalesce(public.creator_job_ref(o.id), '') || coalesce(' (' || o.earlier_job || ')', ''),
    'campaign', coalesce(m.title, ''),
    'posted date', coalesce(public.register_day(o.posted_on), ''),
    'pay by', coalesce(public.register_day(o.pay_by), ''),
    'payee', coalesce(r.payee, 'Payment details pending approval'),
    'method', coalesce(public.creator_pay_method(r.method, r.bank), ''),
    'account ending', coalesce(right(r.account, 4), ''),
    'amount', case when b.amount is null then '' else
      case coalesce(b.currency, public.agency('currency')) when public.agency('currency') then public.agency('currency_sign') || ' ' when 'SGD' then 'S$ ' else b.currency || ' ' end ||
      to_char(b.amount, 'FM999,999,990.00') end,
    'bill number', coalesce(b.number, ''),
    'review link', 'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=roster&pay=' || c.id);
  v_sub := public.creator_mail_fill(v_sub, v_vals);
  v_body := public.creator_mail_fill(v_body, v_vals);
  -- Off, the email is kept as Not sent and never sent later (2026-11-10).
  insert into public.creator_emails (purpose, creator_id, request_id, option_id, to_email, subject, body, status, error)
  values (p_purpose, c.id, r.id, o.id, v_to, left(v_sub, 200), v_body,
          case when public.auto_send_on('email') then 'queued' else 'failed' end,
          case when public.auto_send_on('email') then null else 'off: Automatic emails are off.' end);
  perform public.creator_mail_kick();
end $$;

create or replace function public.campaign_invoice_prep(p_campaign uuid, p_mode text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.campaigns;
  cl public.clients;
  b public.bukku_settings;
  v_contact bigint; v_cur text; v_fx numeric := 1; v_lines jsonb;
begin
  if me.id is null or not public.allowed('campaigns.finance', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_mode is null or p_mode not in ('create', 'link') then return jsonb_build_object('error', 'bad-request'); end if;
  select * into m from public.campaigns x where x.id = p_campaign for update;
  if m.id is null or not public.client_scope_ok('campaign', m.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  -- An invoice typed or uploaded before stays as it was (read only).
  if m.bukku_invoice_id is not null or m.invoice_no is not null or m.invoice_url is not null then
    return jsonb_build_object('error', 'invoiced', 'number', m.invoice_no);
  end if;
  select * into cl from public.clients x where x.id = m.client_id;
  select l.contact_id into v_contact from public.bukku_links l where l.kind = 'client' and l.record_id = m.client_id;
  if v_contact is null then v_contact := (public.bukku_shared('client', m.client_id)->>'contact_id')::bigint; end if;
  if v_contact is null then return jsonb_build_object('error', 'not-linked'); end if;
  v_cur := case when upper(coalesce(cl.market, '')) = 'SG' and cl.bill_sgd then 'SGD' else public.agency('currency') end;
  if p_mode = 'link' then
    return jsonb_build_object('ok', true, 'contact_id', v_contact, 'currency', v_cur);
  end if;
  select * into b from public.bukku_settings where id = 1;
  if nullif(btrim(coalesce(b.campaign_invoice_model, '')), '') is null then return jsonb_build_object('error', 'no-model'); end if;
  if v_cur = 'SGD' then
    v_fx := nullif(public.app_setting('fx_sgd', (now() at time zone public.agency_tz())::date), 0);
    if v_fx is null then return jsonb_build_object('error', 'no-fx'); end if;
  end if;
  -- One line a booked creator at the client rate, in the order they were booked.
  select coalesce(jsonb_agg(jsonb_build_object('label', left(coalesce(c.name, 'Creator') || ' · ' || m.title, 255),
           'amount', o.rate) order by o.position, o.added_at), '[]'::jsonb)
    into v_lines
    from public.campaign_options o left join public.creators c on c.id = o.creator_id
   where o.campaign_id = m.id and o.state in ('confirmed', 'pending_visit', 'pending_draft', 'submitted',
         'reviewing', 'changes', 'scheduled', 'posted', 'completed')
     and not coalesce(o.goodwill, false) and coalesce(o.rate, 0) > 0;
  if jsonb_array_length(v_lines) = 0 then return jsonb_build_object('error', 'nothing'); end if;
  if m.invoice_claimed_at is not null and m.invoice_claimed_at > now() - interval '10 minutes' then
    return jsonb_build_object('error', 'creating');
  end if;
  update public.campaigns x set invoice_claimed_at = now(), invoice_claimed_by = me.id where x.id = m.id;
  return jsonb_build_object('ok', true, 'contact_id', v_contact, 'currency', v_cur, 'fx', v_fx, 'sst', cl.sst_applies,
    'model', btrim(b.campaign_invoice_model), 'lines', v_lines,
    'ref', left(coalesce(nullif(m.campaign_code, '') || ' · ', '') || m.title, 50),
    'date', (now() at time zone public.agency_tz())::date, 'description', left(m.title, 200));
end $$;

create or replace function public.quotation_make(p_client uuid, p_sel jsonb, p_idem text, p_source text,
                                                 p_by text, p_contact jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_c public.clients;
  v_on date := case when p_source = 'console' and jsonb_typeof(p_sel) = 'object' then public.doc_day_of(p_sel->>'date') end;
  v_card jsonb;
  v_p jsonb;
  v_q public.quotations;
  v_now timestamptz := now();
  v_days int;
  v_fx numeric;
  v_x jsonb;
  v_b jsonb;
  v_sel jsonb := case when jsonb_typeof(p_sel) is distinct from 'object' then p_sel
                      when p_source = 'console' then p_sel - 'client' - 'date'
                      else p_sel - 'edits' - 'client' - 'date' end;
begin
  if p_idem is not null then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if v_q.id is not null then return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true); end if;
  end if;
  /* The quotation's own date (2026-11-12, the user: a document may be
     backdated): its reference's month, its validity, and the SST and terms
     in force; a team's alone, today where none is chosen. */
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  -- the Rate Card chosen in Build quote, else the one live on the date (2026-11-15)
  v_card := public.quote_card(v_on, case when p_source = 'console' then nullif(btrim(coalesce(p_sel->>'card', '')), '') end);
  select * into v_c from public.clients where id = p_client;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, p_source = 'console'), v_fx);
  if v_p ? 'error' then return v_p; end if;
  /* The advertising budget and the payment terms (2026-11-12): a team's
     own; a website quotation takes none and NET 7. */
  v_x := public.quote_extras(case when p_source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if p_source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  /* A quotation holds at least one priced line (2026-10-29): a selection of
     items quoted on request alone (a KOL campaign, a custom creator list)
     made a quotation with no line and no figure. */
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_days := coalesce((v_x->>'valid_days')::int, public.app_setting('quote_valid_days', (v_now at time zone public.agency_tz())::date), 30)::int;
  begin
  insert into public.quotations (ref, client_id, brand, version, version_id, selection, lines, totals, source,
                                 issued_at, valid_until, made_by, contact, idem, access_key, request_ref)
  values (case when p_source = 'website' then public.quote_request_ref(v_now) else public.quote_draft_ref(v_now) end, v_c.id, v_c.name, v_card->>'version', (v_card->>'id')::uuid, v_sel,
          v_p->'lines', v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x, p_source,
          v_now, (v_now at time zone public.agency_tz())::date + v_days, p_by, p_contact, p_idem,
          case when p_source = 'website' then public.new_link_key() end, null)
  returning * into v_q;
  -- A website request keeps the number its sender was given, after its
  -- reference is issued at Send quotation (QUOTATIONS CONFIRMED, 2026-11-26).
  if p_source = 'website' then update public.quotations set request_ref = ref where id = v_q.id returning * into v_q; end if;
  -- Two presses at once with one key: the second answers the first's.
  exception when unique_violation then
    select * into v_q from public.quotations q where q.idem = p_idem and q.client_id = p_client;
    if p_idem is null or v_q.id is null then raise; end if;
    return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'again', true);
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(p_by, 'Website'), 'client.quotation', v_c.name,
          v_q.ref || case when p_source = 'website' then ' requested · ' else ' drafted · ' end || coalesce('Monthly incl. SST ' || case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end ||
            to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00'), 'one-time') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref, 'key', v_q.access_key);
end $$;

create or replace function public.quotation_edit(p_id uuid, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_q public.quotations;
  v_c public.clients;
  v_on date := public.doc_day_of(p_sel->>'date');
  v_card jsonb;
  v_ref text;
  v_was_ref text;
  v_p jsonb;
  v_fx numeric;
  v_now timestamptz := now();
  v_days int;
  v_v jsonb;
  v_sel jsonb;
  v_was numeric;
  v_is numeric;
  v_cur text;
  v_n int;
  v_doc text;
  v_x jsonb;
  v_b jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-request'); end if;
  if v_on is not null and not public.doc_day_ok(v_on) then return jsonb_build_object('error', 'bad-date'); end if;
  if v_on is not null and v_on <> (v_now at time zone public.agency_tz())::date then
    v_now := (v_on::timestamp + (v_now at time zone public.agency_tz())::time) at time zone public.agency_tz();
  end if;
  v_on := (v_now at time zone public.agency_tz())::date;
  v_card := public.quote_card(v_on, nullif(btrim(coalesce(p_sel->>'card', '')), ''));
  select * into v_q from public.quotations where id = p_id for update;
  if v_q.id is null or not public.client_scope_ok('client', v_q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if v_q.removed_at is not null then return jsonb_build_object('error', 'removed'); end if;
  if v_q.signed_at is not null or v_q.reviewed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if v_q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = v_q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if v_q.sent_out_at is not null or v_q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  -- A quotation a letter or service lines came from keeps its figures
  -- (2026-11-07), as its removal is refused then: Edit makes its revision.
  select count(*) into v_n from public.client_services s where s.quotation_id = v_q.id;
  if v_n > 0 then return jsonb_build_object('error', 'lines', 'count', v_n); end if;
  select d.number into v_doc from public.client_documents d
   where d.lines @> jsonb_build_array(jsonb_build_object('quotation_id', v_q.id::text))
   order by d.created_at limit 1;
  if v_doc is not null then return jsonb_build_object('error', 'letter', 'number', v_doc); end if;
  select * into v_c from public.clients where id = v_q.client_id;
  if v_c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := public.quote_fx(v_c.id, v_on);
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  -- As the team builds it: a colleague is saving, so their edits, names,
  -- descriptions and its one brand are kept on a website request too
  -- (COLLEAGUE'S SAVE ON A WEBSITE REQUEST, 2026-11-27); the public page
  -- itself never adjusts nor sends brands (quotation_make).
  v_sel := p_sel - 'client' - 'date';
  v_p := public.quote_fx_out(public.quote_compose(public.quote_fx_snap(public.quote_tax_snap(v_card->'snapshot', v_c.id, v_on), v_fx),
           v_sel, true), v_fx);
  if v_p ? 'error' then return v_p; end if;
  v_x := public.quote_extras(case when v_q.source = 'console' then v_sel else '{}'::jsonb end);
  if v_x ? 'error' then return v_x; end if;
  if v_q.source = 'console' then
    v_b := public.quote_client_extras(v_c.id, v_p->'lines', v_sel);
    if v_b ? 'error' then return v_b; end if;
    v_x := v_x || v_b;
  end if;
  if jsonb_typeof(v_p->'lines') is distinct from 'array' or jsonb_array_length(v_p->'lines') = 0 then
    return jsonb_build_object('error', 'nothing-priced');
  end if;
  v_was := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  -- Valid for its own days (Build quote's Valid for), website requests
  -- too, else the Business setting (QUOTATION VALID FOR ITS OWN DAYS).
  v_v := public.quote_extras(jsonb_build_object('valid', v_sel->'valid'));
  if v_v ? 'error' then return v_v; end if;
  v_days := coalesce((v_v->>'valid_days')::int, public.app_setting('quote_valid_days', (v_now at time zone public.agency_tz())::date), 30)::int;
  /* A team's quotation dated into another month takes that month's
     reference (it has not been sent); the one it held is kept, never
     issued again. */
  v_ref := v_q.ref; v_was_ref := v_q.ref;
  if v_q.source = 'console' and v_q.ref !~ ('^ADP/QT' || to_char(v_on, 'YYMM') || '-') then
    -- A draft moved to another month takes that month's draft reference and
    -- spends no number (QUOTATIONS CONFIRMED, 2026-11-26).
    if v_q.confirmed_at is null then
      v_ref := public.quote_draft_ref(v_now);
    else
      v_ref := public.quote_ref(v_q.brand, v_now);
      insert into public.quotation_refs_kept (ref) values (v_q.ref) on conflict do nothing;
    end if;
  end if;
  update public.quotations
     set ref = v_ref, version = v_card->>'version', version_id = (v_card->>'id')::uuid, selection = v_sel,
         lines = v_p->'lines', totals = v_p->'totals' || jsonb_build_object('on_request', v_p->'on_request') || v_x,
         -- A team's quotation is dated when it is made ready; a website one
         -- keeps the day it was asked for (its validity runs from its send).
         issued_at = case when v_q.source = 'console' then v_now else issued_at end,
         -- A website quotation already sent runs from the day it was sent.
         valid_until = case when v_q.source <> 'console' and v_q.released_at is not null
                            then (v_q.released_at at time zone public.agency_tz())::date + v_days
                            else (v_now at time zone public.agency_tz())::date + v_days end
   where id = v_q.id
  returning * into v_q;
  v_is := coalesce((v_q.totals->'month'->>'incl')::numeric, (v_q.totals->'once'->>'incl')::numeric);
  v_cur := case when v_fx is null then public.agency('currency_sign') || ' ' else 'S$ ' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', v_c.name,
          case when v_ref <> v_was_ref then v_was_ref || ' → ' else '' end || v_q.ref || ' edited · ' ||
          coalesce(v_cur || to_char(v_was, 'FM999,999,990.00'), 'not set') || ' → ' ||
          coalesce(v_cur || to_char(v_is, 'FM999,999,990.00'), 'not set') ||
          ' · Rate Card v.' || v_q.version ||
          case coalesce((v_p->>'adjusted')::int, 0) when 0 then '' when 1 then ' · 1 service changed'
               else ' · ' || (v_p->>'adjusted') || ' services changed' end);
  return jsonb_build_object('ok', true, 'id', v_q.id, 'ref', v_q.ref);
end $$;

create or replace function public.quote_change_request(p_key text, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  o jsonb := public.quote_change_open(p_key);
  q public.quotations;
  cl public.clients;
  c jsonb;
  v_fx numeric;
  v_sel jsonb;
  v_p jsonb;
  v_now timestamptz := now();
  v_body text;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid for update;
  -- Asked again under the row's lock, as signing is: a quotation signed a
  -- moment before takes no change request (review J14).
  o := public.quote_change_open(p_key);
  if o ? 'error' then return o; end if;
  select * into cl from public.clients where id = q.client_id;
  -- Ten requests or withdrawals a link an hour (MINOR ABUSE PATHS HELD):
  -- each tells the team, and a withdrawal clears the minute's wait.
  if (select count(*) from public.activity_log a
       where a.action in ('quotation.changes', 'quotation.withdrawn') and a.meta->>'ref' = q.ref
         and a.created_at > v_now - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'busy');
  end if;
  if p_sel is null then
    if q.change_requested_at is null then return jsonb_build_object('ok', true, 'again', true); end if;
    update public.quotations set change_request = null, change_requested_at = null where id = q.id;
    perform public.quote_activity(q, 'quotation.withdrawn', q.ref, q.contact);
    return jsonb_build_object('ok', true);
  end if;
  if q.selection ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  if q.change_requested_at > v_now - interval '1 minute' then return jsonb_build_object('error', 'recent'); end if;
  c := public.quote_change_snap(q);
  if c is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := (c->>'fx')::numeric;
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_sel := public.quote_change_sel(q.selection, p_sel, c->'snap');
  if v_sel ? 'error' then return v_sel; end if;
  -- Unchanged whatever order the platforms were held in.
  if (v_sel - 'platforms') = (q.selection - 'platforms')
     and (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_array_elements_text(coalesce(v_sel->'platforms', '[]'::jsonb)) x)
       = (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_array_elements_text(coalesce(q.selection->'platforms', '[]'::jsonb)) x) then
    return jsonb_build_object('error', 'unchanged');
  end if;
  v_p := public.quote_fx_out(public.quote_compose(c->'snap', v_sel, q.source <> 'website'), v_fx);
  if v_p ? 'error' then return jsonb_build_object('error', v_p->>'error'); end if;
  update public.quotations
     set change_request = jsonb_build_object('selection', v_sel,
           'month', v_p->'totals'->'month'->'incl', 'once', v_p->'totals'->'once'->'incl', 'version', c->>'version'),
         change_requested_at = v_now, reply_due = public.quote_reply_by(v_now)
   where id = q.id
   returning * into q;
  perform public.quote_activity(q, 'quotation.changes', q.ref || coalesce(' · ' || coalesce(q.totals->>'currency', public.agency('currency_sign')) || ' ' ||
    to_char((v_p->'totals'->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', ''), q.contact);
  v_body := q.ref || coalesce(' · ' || coalesce(q.totals->>'currency', public.agency('currency_sign')) || ' ' ||
              to_char((v_p->'totals'->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', '')
            || ' · Send by ' || public.register_day((q.reply_due at time zone public.agency_tz())::date)
            || ' (' || trim(to_char(q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
            lower(to_char(q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam'));
  -- Who prepared it and the person in charge are told; where neither is
  -- here, the team who work leads.
  if public.quote_sign_member(q.made_by_id) is null and public.quote_sign_member(cl.owner_id) is null then
    perform public.quote_tell(q.client_id, 'quote.changes', 'Changes requested · ' || q.brand, v_body,
      q.id::text || ':' || v_now::text);
  else
    perform public.quote_sign_tell(array[public.quote_sign_member(q.made_by_id), public.quote_sign_member(cl.owner_id)],
      'quote.changes', 'Changes requested · ' || q.brand, v_body, q.client_id, q.id::text || ':' || v_now::text);
  end if;
  return jsonb_build_object('ok', true, 'reply_due', q.reply_due);
end $$;

create or replace function public.supplier_email_prepare(p_supplier uuid, p_purpose text, p_document uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  d     public.documents;
  f     public.supplier_forms;
  t     public.supplier_email_templates;
  v     jsonb;
  hours numeric;
  r     public.supplier_emails;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into s from public.suppliers x where x.id = p_supplier;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into t from public.supplier_email_templates x where x.purpose = p_purpose;
  if t.purpose is null then return jsonb_build_object('error', 'bad-purpose'); end if;
  if coalesce(s.email, '') = '' then return jsonb_build_object('error', 'no-email'); end if;
  if p_purpose = 'approved' and s.status <> 'active' then return jsonb_build_object('error', 'not-active'); end if;
  -- A details request goes with the supplier's open form alone, while the
  -- supplier waits to be approved (SUPPLIER DETAILS REQUEST, 2026-11-29).
  if p_purpose = 'request' then
    if s.status <> 'pending' then return jsonb_build_object('error', 'not-pending'); end if;
    select * into f from public.supplier_forms x
     where x.supplier_id = s.id and x.purpose = 'details' and x.voided_at is null and x.submitted_at is null
       and x.expires_at > now()
     order by x.created_at desc limit 1;
    if f.id is null then return jsonb_build_object('error', 'no-form'); end if;
  end if;
  if p_purpose = 'document' then
    select * into d from public.documents x where x.id = p_document and x.supplier_id = s.id;
    if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'bad-document'); end if;
  end if;
  v := jsonb_build_object(
    'supplier name', coalesce(s.name, s.code), 'supplier id', s.code,
    'contact name', coalesce(s.contact_name, ''), 'designation', coalesce(s.designation, ''),
    'payment term', coalesce(s.payment_term, ''),
    'currency', case s.currency when 'SGD' then 'SGD' else public.agency('currency') end,
    'document title', coalesce(d.kind, ''), 'document reference', coalesce(d.serial, ''),
    'document date', case when d.issued_at is null then ''
      else to_char(d.issued_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'reply by', case when f.id is null then ''
      else to_char(f.expires_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'sender name', coalesce(me.name, ''));
  hours := coalesce(public.app_setting('wa_repeat_hours', (now() at time zone public.agency_tz())::date), 24);
  if hours > 0 then
    select * into r from public.supplier_emails x
     where x.supplier_id = s.id and x.purpose = p_purpose and x.document_id is not distinct from d.id
       and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
  end if;
  return jsonb_build_object('ok', true,
    'to', jsonb_build_object('name', coalesce(s.contact_name, coalesce(s.name, s.code)), 'email', s.email),
    'cc', nullif(coalesce(s.finance_email, ''), s.email),
    'values', v,
    'subject', public.supplier_email_fill(t.subject, v),
    'body', public.supplier_email_fill(t.body, v),
    'key', f.access_key,
    'document', case when d.id is null then null else jsonb_build_object('id', d.id, 'serial', d.serial, 'kind', d.kind) end,
    'recent', case when r.id is null then null else jsonb_build_object('at', r.created_at, 'to', r.to_email,
      'by', (select m.name from public.team_members m where m.id = r.sent_by)) end);
end $$;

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
         coalesce(b.currency, public.agency('currency')), case when b.status = 'paid' then b.paid_on end, null,
         m.client_id, null, b.creator_id, od.terms, od.overdue, od.overdue_from, od.next_due
    from public.creator_bills b
    left join public.campaign_options o on o.id = coalesce(b.option_id, b.made_for)
    left join public.campaigns m on m.id = o.campaign_id
    cross join lateral public.payments_due(case when b.status = 'paid' then 0 else coalesce(b.balance, b.amount, 0) end, null,
                                           coalesce(o.pay_by, b.bill_date), p_today) od
   where not b.gone and b.bill_date is not null
     and not exists (select 1 from public.bukku_docs x where x.kind = 'bill' and x.doc_id = b.bill_id and not x.gone)
$$;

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
                when v_curs ? public.agency('currency') or jsonb_array_length(v_curs) = 0 then public.agency('currency')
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
    v_cur := case when (r ->> 'currency') ~ '^[A-Z]{3}$' then r ->> 'currency' else public.agency('currency') end;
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

  select coalesce(jsonb_agg(c.currency order by c.currency <> public.agency('currency'), c.n desc, c.currency), '[]'::jsonb) into v_curs
    from (select x.currency, count(*) as n from public.payment_docs(v_scope, v_from) x group by x.currency) c;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? public.agency('currency') or jsonb_array_length(v_curs) = 0 then public.agency('currency')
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
                                             where p.creator_id = cr.id and p.status = 'approved' order by p.seq desc limit 1), public.agency('currency')),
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

  select coalesce(jsonb_agg(c.currency order by c.currency <> public.agency('currency'), c.currency), '[]'::jsonb) into v_curs
    from (select x.currency from public.payment_docs(v_scope, v_from) x union select co.currency from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text, paid_on date, amount numeric, category text, balance numeric)) c;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? public.agency('currency') or jsonb_array_length(v_curs) = 0 then public.agency('currency')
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

create or replace function public.pos_attach(p_id uuid, p_hitpay text, p_url text, p_expires timestamptz, p_by uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  x public.pos_payments;
  v_by public.team_members;
  v_again boolean;
begin
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.status not in ('creating', 'cancelled') then return jsonb_build_object('error', 'state'); end if;
  if coalesce(p_hitpay, '') = '' or coalesce(p_url, '') !~ '^https://' then return jsonb_build_object('error', 'bad-request'); end if;
  v_again := x.status = 'cancelled';
  select * into v_by from public.team_members t where t.id = p_by;
  update public.pos_payments set status = 'waiting', hitpay_id = p_hitpay, url = p_url, expires_at = p_expires,
         cancelled_at = null, cancelled_by = null
   where id = p_id returning * into x;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (coalesce(v_by.name, x.created_by_name), coalesce(v_by.id, x.created_by), 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          'Payment link ' || x.ref || case when x.invoice_no is not null then ' for ' || x.invoice_no else '' end
          || ': ' || public.agency('currency_sign') || ' ' || to_char(x.amount, 'FM999,999,990.00') || case when v_again then ', opened again' else ', issued' end,
          x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;

create or replace function public.pos_paid(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  x     public.pos_payments;
  v_amt numeric;
  v_fee numeric;
begin
  select * into x from public.pos_payments where hitpay_id = nullif(p ->> 'hitpay_id', '') for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.status = 'paid' then return jsonb_build_object('ok', true, 'again', true); end if;
  begin v_amt := (p ->> 'amount')::numeric; exception when others then v_amt := null; end;
  begin v_fee := nullif(p ->> 'fee', '')::numeric; exception when others then v_fee := null; end;
  if v_amt is null or v_amt <> x.amount or upper(coalesce(p ->> 'currency', '')) <> x.currency then
    if x.status <> 'mismatch' then
      update public.pos_payments set status = 'mismatch', paid_amount = v_amt,
             mismatch_note = upper(coalesce(p ->> 'currency', '?')) || ' ' || coalesce(v_amt::text, '?'),
             hitpay_payment = nullif(p ->> 'payment_id', '')
       where id = x.id;
      insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
      values (x.created_by_name, x.created_by, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
              'Payment ' || x.ref || ' not matched: HitPay reported ' || upper(coalesce(p ->> 'currency', '?')) || ' ' || coalesce(v_amt::text, '?')
              || ', expected ' || public.agency('currency_sign') || ' ' || to_char(x.amount, 'FM999,999,990.00'), x.client_id);
    end if;
    return jsonb_build_object('error', 'mismatch');
  end if;
  update public.pos_payments set status = 'paid', paid_at = now(), paid_amount = v_amt,
         paid_method = nullif(left(p ->> 'method', 40), ''), fee = v_fee,
         net = case when v_fee is not null then v_amt - v_fee end,
         hitpay_payment = nullif(p ->> 'payment_id', ''),
         bukku_state = case when x.invoice_doc_id is not null then 'pending' else 'none' end,
         receipt_state = case when x.payer_email is not null then 'pending' else 'none' end
   where id = x.id returning * into x;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (x.created_by_name, x.created_by, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          'Payment ' || x.ref || ' paid: ' || public.agency('currency_sign') || ' ' || to_char(x.amount, 'FM999,999,990.00')
          || coalesce(' by ' || x.paid_method, '') || case when x.invoice_no is not null then ' for ' || x.invoice_no else '' end, x.client_id);
  return jsonb_build_object('ok', true, 'id', x.id, 'ref', x.ref, 'bukku', x.bukku_state = 'pending',
    'receipt', x.receipt_state = 'pending', 'payment', public.pos_row(x));
end $$;

create or replace function public.pos_invoices(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q   text := lower(btrim(coalesce(p_q, '')));
  v_all boolean := public.client_scope_free('view');
begin
  if not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(r order by r ->> 'date' desc, r ->> 'number') from (
    select jsonb_build_object('id', d.doc_id, 'number', d.number, 'date', d.doc_date, 'due', d.due_date,
             'balance', d.balance, 'client_id', l.client_id, 'client', coalesce(c.name, d.contact_name), 'company', d.contact_name) r
      from public.bukku_docs d
      left join lateral (select b.record_id as client_id from public.bukku_links b
                          where b.kind = 'client' and b.contact_id = d.contact_id limit 1) l on true
      left join public.clients c on c.id = l.client_id
     where d.kind = 'invoice' and not d.gone and d.balance > 0 and upper(d.currency) = public.agency('currency')
       and (case when l.client_id is null then v_all else public.client_seen(l.client_id, 'view') end)
       and not exists (select 1 from public.pos_payments x where x.invoice_doc_id = d.doc_id
                         and public.pos_state(x) in ('waiting', 'paid'))
       and (v_q = '' or lower(concat_ws(' ', d.number, d.contact_name, c.name)) like '%' || v_q || '%')
     order by d.doc_date desc limit 200) s), '[]'::jsonb));
end $$;

create or replace function public.pos_mail(p_id uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  x  public.pos_payments;
  t  public.pos_email_templates;
  v  jsonb;
  f  text;
  r  text[] := '{}';
  o  text;
begin
  select * into x from public.pos_payments where id = p_id;
  select * into t from public.pos_email_templates where kind = p_kind and lang = 'en';
  if x.id is null or t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v := public.agency_fields() || jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(x.payer_name, x.client_name, ''),
    'client name', coalesce(x.client_name, x.payer_name, ''),
    'amount', public.agency('currency_sign') || ' ' || to_char(x.amount, 'FM999,999,990.00'),
    'reference', x.ref,
    'invoice no', coalesce(x.invoice_no, ''),
    'expires', case when x.expires_at is not null then public.register_day((x.expires_at at time zone public.agency_tz())::date)
                    || ' (' || to_char(x.expires_at at time zone public.agency_tz(), 'FMDay') || '), '
                    || lower(to_char(x.expires_at at time zone public.agency_tz(), 'FMHH12:MIam')) end,
    'paid on', case when x.paid_at is not null then public.register_day((x.paid_at at time zone public.agency_tz())::date) end,
    'method', case x.paid_method when 'fpx' then 'FPX' when 'duitnow' then 'DuitNow QR' when 'card' then 'card'
                                 when 'apple_pay' then 'Apple Pay' else coalesce(x.paid_method, '') end,
    'link', coalesce(x.url, '')));
  foreach f in array array[t.subject, t.body, coalesce(t.button, '')] loop
    o := (public.template_fill(f, v)) ->> 'text';
    o := regexp_replace(o, '\{(name|client name|amount|reference|invoice no|expires|paid on|method|link)\}', '', 'g');
    r := r || o;
  end loop;
  return jsonb_build_object('ok', true, 'subject', r[1], 'body', r[2], 'button', nullif(r[3], ''),
    'to', x.payer_email, 'to_name', coalesce(x.payer_name, x.client_name), 'client', x.client_id, 'ref', x.ref,
    'url', case when public.pos_state(x) = 'waiting' then x.url end, 'by', x.created_by,
    'auto', public.auto_send_on('email'));
end $$;

create or replace function public.asset_decision_word(c jsonb)
returns text language sql stable set search_path = public as $$
  select case c->>'outcome' when 'pays' then 'Colleague pays ' || public.agency('currency_sign') || ' ' || to_char((c->>'amount')::numeric, 'FM999,999,990.00') ||
              case when c->>'how' = 'salary' then ' by salary deduction over ' || (c->>'months') || ' months' else ' in one payment' end
              when 'none' then 'No charge' when 'repair' then 'Company repairs' when 'insurance' then 'Insurance claim' else 'Write off' end
$$;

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
            case when r.amount > 0 then 'You pay ' || public.agency('currency_sign') || ' ' || to_char(r.amount, 'FM999,999,990.00') || '. Accept or dispute by ' ||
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
          coalesce(' for ' || public.agency('currency_sign') || ' ' || to_char(v_got, 'FM999,999,990.00'), ''));
  return jsonb_build_object('ok', true, 'id', d.id, 'row', public.asset_json(a.id));
end $$;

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
  v_owed numeric;
  v_n int;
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
  v_owed := r.amount - coalesce((select sum(p.amount) from public.asset_payments p
                                  where p.report_id = r.id and p.kind = 'payment' and p.done_at is not null), 0);
  v_n := greatest(1, least(r.months, (v_owed * 100)::int));
  if r.how = 'salary' and v_owed > 0 then
    perform 1 from public.team_members t where t.id = r.member_id for update;
    v_why := public.asset_wage_ok(r.member_id, r.id, (date_trunc('month', v_today) + interval '1 month')::date, v_n, v_owed);
    if v_why is not null then return jsonb_build_object('error', v_why); end if;
  end if;
  v_words := case when r.how = 'salary'
    then 'I agree to ' || public.agency('currency_sign') || ' ' || to_char(trunc(v_owed / v_n, 2), 'FM999,999,990.00') || ' being deducted from my salary each month until ' || public.agency('currency_sign') || ' ' ||
         to_char(v_owed, 'FM999,999,990.00') || ' is paid.'
    else 'I agree to pay ' || public.agency('currency_sign') || ' ' || to_char(v_owed, 'FM999,999,990.00') || ' in one payment.' end;
  update public.asset_reports set accepted_at = now(), consent_name = v_name, consent_words = v_words, updated_at = now()
   where id = r.id returning * into r;
  if r.how = 'salary' then perform public.asset_lines_make(r); end if;
  update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key like 'asset.decided:' || r.id::text || '%';
  select * into a from public.assets x where x.id = r.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.accepted', r.ref, 'Decision accepted: ' || v_words || ' Signed ' || v_name);
  return jsonb_build_object('ok', true);
end $$;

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
  if r.accepted_at is null then return jsonb_build_object('error', 'not-accepted'); end if;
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
  values (me.name, 'asset.paid', r.ref, 'Payment of ' || public.agency('currency_sign') || ' ' || to_char(p_amount, 'FM999,999,990.00') || ' recorded');
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;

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
  if exists (select 1 from public.asset_payments y where y.report_id = r.id and y.kind = 'payment' and y.id <> p.id
              and (y.created_at, y.id) > (p.created_at, p.id)) then
    return jsonb_build_object('error', 'not-latest');
  end if;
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
  values (me.name, 'asset.paid', r.ref, 'Payment of ' || public.agency('currency_sign') || ' ' || to_char(p.amount, 'FM999,999,990.00') || ' undone');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quote_website_create(p_sel jsonb, p_contact jsonb, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_name  text := btrim(regexp_replace(coalesce(p_contact->>'name', ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_contact->>'email', '')));
  v_wa    text := public.quote_website_number(p_contact->>'whatsapp');
  v_brand text := btrim(regexp_replace(coalesce(p_contact->>'brand', ''), '\s+', ' ', 'g'));
  v_ind   text;
  v_lang  text := case when p_contact->>'lang' = 'zh' then 'zh' else 'en' end;
  v_sal   text := nullif(btrim(coalesce(p_contact->>'salutation', '')), '');
  v_start text;
  v_on    date;
  v_reg   jsonb;
  v_cm    text := nullif(btrim(replace(coalesce(p_contact->>'comments', ''), E'\r', '')), '');
  v_key   text;
  v_match jsonb;
  v_hold  boolean := false;
  v_col   text;
  v_lead  public.clients;
  v_idem  text := nullif(btrim(coalesce(p_idem, '')), '');
  v_sel   jsonb;
  v_q     public.quotations;
  v_c     public.clients;
  v_base  text;
  v_slug  text;
  v_n     int := 1;
  v_r     jsonb;
  v_new   boolean := false;
  v_known boolean := false;
  v_hits  int;
  v_pic   uuid;
  v_chk   jsonb;
begin
  if v_idem is null or length(v_idem) > 80 then return jsonb_build_object('error', 'bad-request'); end if;
  -- The quotation portal covered (Page availability) makes nothing.
  if public.page_covered('quote') then return jsonb_build_object('error', 'unavailable'); end if;
  select * into v_q from public.quotations q
   where q.idem = v_idem and q.source = 'website' and lower(q.contact->>'email') = v_email;
  if v_q.id is not null then
    return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key, 'again', true);
  end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 160 then return jsonb_build_object('error', 'bad-email'); end if;
  if v_wa !~ '^(60(1[0-9]{8,9}|7[0-9]{7,8})|65[0-9]{8})$' then return jsonb_build_object('error', 'bad-whatsapp'); end if;
  if length(v_brand) < 2 or length(v_brand) > 120 then return jsonb_build_object('error', 'bad-brand'); end if;
  -- A name or brand is never a web address: both go into the WhatsApp the
  -- prospect is sent from the agency's number (2026-10-26, audit).
  if v_name ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-name'); end if;
  if v_brand ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-brand'); end if;
  if v_sal is not null and v_sal not in ('Mr', 'Ms', 'Mrs', 'Mdm', 'Dr', 'Prof', 'Dato''', 'Datin', 'Datuk',
      'Dato'' Sri', 'Datin Sri', 'Tan Sri', 'Puan Sri', 'Tun', 'Tuan', 'Puan', 'Encik', 'Cik') then
    return jsonb_build_object('error', 'bad-salutation');
  end if;
  -- The intake (QUOTE INTAKE, 2026-11-27): Registering as, the Business
  -- Registration No. and registered name, the industry, a website or a
  -- social media account and Planned commencement, each required, checked
  -- as details sent later are (`quote_intake_check`).
  v_reg := public.quote_intake_check(p_contact, array['registration', 'industry', 'online', 'commence']);
  if v_reg ? 'error' then return v_reg; end if;
  v_ind := v_reg->>'industry';
  v_start := v_reg->>'commence';
  v_on := (v_reg->>'commence_on')::date;
  if v_cm is not null and length(v_cm) > 1000 then return jsonb_build_object('error', 'bad-comments'); end if;
  if coalesce((p_contact->>'consent')::boolean, false) is not true then return jsonb_build_object('error', 'consent'); end if;
  -- What changed since the page read the card, as the preflight asks it
  -- (QUOTATION PREFLIGHT, 2026-11-25): nothing is written while any stands.
  v_chk := public.quote_web_check(p_sel, case when jsonb_typeof(p_sel) = 'object' then p_sel->>'seen' end);
  if v_chk->'changes' @> '[{"kind": "off"}]'::jsonb then return jsonb_build_object('error', 'no-card'); end if;
  if jsonb_array_length(v_chk->'changes') > 0 then
    return jsonb_build_object('error', 'changed', 'changes', v_chk->'changes');
  end if;
  -- What the price reads, and nothing else (QUOTE WEBSITE CHOICES, 2026-11-24).
  v_sel := public.quote_website_sel(p_sel, coalesce(public.quote_card()->'snapshot', '{}'::jsonb));
  if v_sel ? 'error' then return v_sel; end if;

  -- Two posts at once are counted one after the other.
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || least(v_email, v_wa), 0));
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || greatest(v_email, v_wa), 0));
  if (select count(*) from public.quotations q
       where q.source = 'website' and q.issued_at > now() - interval '1 day'
         and (lower(q.contact->>'email') = v_email or q.contact->>'whatsapp' = '+' || v_wa)) >= 5 then
    return jsonb_build_object('error', 'limit');
  end if;

  -- Who this is (QUOTE INTAKE, 2026-11-27; never said on the page): the
  -- Business Registration No. first, then a contact holding both the email
  -- and the number. The same brand is that record (a lead while Lead,
  -- Contacted or Proposal sent, else the client served); another brand is
  -- a new lead the team sees as Matches existing client. The registration
  -- typed for a record kept is held for Use details, never written over
  -- Billing. Never the company or brand name alone, and never a guess.
  v_key := public.quote_brand_key(v_brand);
  select c.* into v_c from public.clients c
    join public.client_entities ce on ce.client_id = c.id
    join public.billing_entities e on e.id = ce.entity_id
   where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     and public.quote_brand_key(c.name) = v_key
   order by (c.stage in ('lead', 'contacted', 'proposal')) desc, c.created_at desc limit 1;
  if v_c.id is null then
    select jsonb_build_object('client', c.id, 'name', c.name, 'entity', e.id, 'by', 'brn') into v_match
      from public.clients c
      join public.client_entities ce on ce.client_id = c.id
      join public.billing_entities e on e.id = ce.entity_id
     where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     order by (c.stage = 'active') desc, ce.is_main desc, c.created_at desc limit 1;
  end if;
  -- A number some entity holds is never written to a new lead's Billing.
  v_hold := v_c.id is not null or v_match is not null
    or exists (select 1 from public.billing_entities e where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn');
  if v_c.id is null and v_match is null then
    -- A lead this person already is (the same contact holds both).
    select c.* into v_lead from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
     order by c.created_at desc limit 1;
    if v_lead.id is not null then
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  -- Else a client the team already serves, at any other stage (Active,
  -- Paused, Past; WEBSITE QUOTATION FINDS ITS CLIENT, 2026-11-25): one of
  -- its contacts holds both; two such clients pick neither.
  if v_c.id is null and v_match is null then
    select count(distinct c.id) into v_hits from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage not in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone));
    if v_hits = 1 then
      select c.* into v_lead from public.clients c
        join public.client_contacts k on k.client_id = c.id
       where c.stage not in ('lead', 'contacted', 'proposal')
         and k.archived_at is null
         and lower(k.email) = v_email
         and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
       limit 1;
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  v_known := v_c.id is not null and v_c.stage not in ('lead', 'contacted', 'proposal');
  if v_c.id is null then
    v_base := btrim(regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'), '-');
    if v_base = '' then v_base := 'client'; end if;
    v_slug := v_base;
    while exists (select 1 from public.clients c where lower(c.slug) = v_slug) loop
      v_n := v_n + 1; v_slug := v_base || '-' || v_n;
    end loop;
    v_col := case v_reg->>'platform' when 'instagram' then 'ig' when 'facebook' then 'fb'
               when 'tiktok' then 'tiktok' when 'xhs' then 'xhs' end;
    insert into public.clients (name, access_token, stage, industry, source, market, slug, deal_note, commence,
                                website, handle_ig, handle_fb, handle_tiktok, handle_xhs)
    values (v_brand, public.new_link_key(), 'lead', v_ind, 'website',
            case when v_wa like '65%' then 'SG' else 'MY' end, v_slug,
            coalesce(v_cm, 'Quotation requested on the Quotation portal.'), v_start, v_reg->>'website',
            case when v_col = 'ig' then v_reg->>'handle' end, case when v_col = 'fb' then v_reg->>'handle' end,
            case when v_col = 'tiktok' then v_reg->>'handle' end, case when v_col = 'xhs' then v_reg->>'handle' end)
    returning * into v_c;
    -- A new lead's Billing takes the registration typed, unless some
    -- entity already holds the number (then held for Use details below).
    if not v_hold then
      update public.clients x set legal_name = v_reg->>'legal', company_no = v_reg->>'brn' where x.id = v_c.id;
    end if;
    -- The number typed is the contact's phone, and its WhatsApp as the
    -- console stores one with no username (`waStore`): the number itself.
    insert into public.client_contacts (client_id, salutation, name, email, phone, whatsapp, lang, is_primary)
    values (v_c.id, v_sal, v_name, v_email, '+' || v_wa, '+' || v_wa, v_lang, true);
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.added', v_c.name, 'Website · ' || coalesce(v_sal || ' ', '') || v_name);
    v_new := true;
  end if;

  v_r := public.quotation_make(v_c.id, v_sel, v_idem, 'website', null,
    jsonb_strip_nulls(jsonb_build_object('salutation', v_sal, 'name', v_name, 'email', v_email,
      'whatsapp', '+' || v_wa, 'lang', v_lang, 'brand', v_brand) || v_reg ||
      jsonb_strip_nulls(jsonb_build_object('comments', v_cm))));
  if v_r ? 'error' then
    if v_new then raise exception using message = 'quote:' || (v_r->>'error'); end if;
    return v_r;
  end if;
  select * into v_q from public.quotations where id = (v_r->>'id')::uuid;
  -- The version checked is the version priced: a card published between
  -- the two undoes the whole request.
  if v_q.version is distinct from v_chk->>'version' then raise exception using message = 'quote:changed'; end if;
  -- A lead asking again says when it plans to start now, once its
  -- quotation is made (a refused one changes nothing). A client already
  -- served keeps its record as the team keeps it.
  if not v_new and not v_known and v_start is not null and v_c.commence is distinct from v_start then
    update public.clients set commence = v_start where id = v_c.id;
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.edited', v_c.name, 'Planned commencement: ' ||
      coalesce(public.quote_commence_word(v_c.commence), 'not set') || ' → ' || public.quote_commence_word(v_start));
  end if;
  -- The price waits for the team (the user, 2026-10-29: "the price
  -- shouldnt send out straight"): the quotation is owed a reply by working
  -- days, the team is told to review it, and the prospect is sent nothing
  -- until a colleague sends it (`quotation_send`).
  update public.quotations set reply_due = public.quote_reply_by(now()), commence_on = v_on, match = v_match where id = v_q.id
   returning * into v_q;
  if v_hold then perform public.quote_reg_hold(v_c.id, v_q.id, v_reg); end if;
  if v_known then
    -- A client already served: its person in charge is told, else the
    -- managers who hold leads at Full Access (as `quote_proceed_remind`).
    select m.id into v_pic from public.team_members m
     where m.id = v_c.owner_id and m.active and not coalesce(m.system, false) and m.removed_at is null;
    insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
    select m.id, 'quote.website', 'Quotation to review · ' || v_c.name,
    v_q.ref || ' · ' || coalesce(public.agency('currency_sign') || ' ' ||
      to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
      || coalesce(' · Preferred start date ' || public.register_day(v_on),
                  ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
      || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
      || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
      || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
      lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
           v_c.id, 'quote.website:' || v_q.id || ':' || m.id
      from public.team_members m
     where m.active and not coalesce(m.system, false)
       and (m.id = v_pic
            or (v_pic is null and (m.is_admin or m.role = 'admin'
                or public.level_rank(coalesce(m.access ->> 'clients.leads', m.access ->> 'clients')) >= 3)))
    on conflict (dedupe_key) do nothing;
  else
    perform public.quote_tell(v_c.id, 'quote.website', 'Quotation to review · ' || v_c.name,
      v_q.ref || ' · ' || coalesce(public.agency('currency_sign') || ' ' ||
        to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
        || coalesce(' · Preferred start date ' || public.register_day(v_on),
                    ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
        || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
        || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
        || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
        lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
      v_q.id::text);
  end if;
  return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key);
exception when raise_exception then
  if sqlerrm = 'quote:changed' then
    return jsonb_build_object('error', 'changed', 'changes', jsonb_build_array(jsonb_build_object('kind', 'version')));
  end if;
  if sqlerrm like 'quote:%' then return jsonb_build_object('error', substr(sqlerrm, 7)); end if;
  raise;
end $$;

create or replace function public.pos_open(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_mode  text := coalesce(p ->> 'mode', '');
  v_amt   numeric;
  v_cli   uuid;
  v_cname text;
  v_pname text := nullif(btrim(coalesce(p ->> 'name', '')), '');
  v_mail  text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  v_hours int;
  v_meth  text[];
  v_off   text;
  v_doc   public.bukku_docs;
  v_ref   text;
  v_id    uuid;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if v_mode not in ('invoice', 'custom') then return jsonb_build_object('error', 'bad-request'); end if;
  if v_pname is not null and length(v_pname) > 80 then return jsonb_build_object('error', 'too-long'); end if;
  if v_mail is not null and (length(v_mail) > 200 or v_mail !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$') then
    return jsonb_build_object('error', 'bad-email');
  end if;
  begin v_hours := (p ->> 'hours')::int; exception when others then v_hours := null; end;
  if v_hours is null or v_hours not in (24, 168, 720) then return jsonb_build_object('error', 'bad-expiry'); end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_meth
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'methods') = 'array' then p -> 'methods' else '[]'::jsonb end) m;
  if cardinality(v_meth) = 0 or not (v_meth <@ array['fpx', 'duitnow', 'card']) then
    return jsonb_build_object('error', 'bad-methods');
  end if;
  /* Only a way to pay switched on in Settings (HitPay refused the rest). */
  select m into v_off from unnest(v_meth) m where not (m = any (public.pos_methods_on())) order by m limit 1;
  if v_off is not null then return jsonb_build_object('error', 'method-off', 'method', v_off); end if;

  if v_mode = 'invoice' then
    begin
      select * into v_doc from public.bukku_docs d
       where d.kind = 'invoice' and d.doc_id = (p ->> 'invoice')::bigint;
    exception when others then v_doc := null;
    end;
    if v_doc.doc_id is null or v_doc.gone or v_doc.balance <= 0 then return jsonb_build_object('error', 'not-open'); end if;
    if upper(v_doc.currency) <> public.agency('currency') then return jsonb_build_object('error', 'currency'); end if;
    select b.record_id into v_cli from public.bukku_links b where b.kind = 'client' and b.contact_id = v_doc.contact_id limit 1;
    if v_cli is not null and not public.client_seen(v_cli, 'view') then return jsonb_build_object('error', 'denied'); end if;
    if v_cli is null and not public.client_scope_free('view') then return jsonb_build_object('error', 'denied'); end if;
    if exists (select 1 from public.pos_payments x where x.invoice_doc_id = v_doc.doc_id
                 and public.pos_state(x) in ('creating', 'waiting', 'paid')
                 and not (x.status = 'creating' and x.created_at < now() - interval '10 minutes')) then
      return jsonb_build_object('error', 'busy');
    end if;
    v_amt := v_doc.balance;
    v_cname := coalesce((select c.name from public.clients c where c.id = v_cli), v_doc.contact_name);
  else
    begin v_amt := round((p ->> 'amount')::numeric, 2); exception when others then v_amt := null; end;
    if v_amt is null or v_amt <> (p ->> 'amount')::numeric or v_amt < 1 or v_amt > 999999.99 then
      return jsonb_build_object('error', 'bad-amount');
    end if;
    if nullif(p ->> 'client', '') is not null then
      begin v_cli := (p ->> 'client')::uuid; exception when others then return jsonb_build_object('error', 'bad-request'); end;
      select c.name into v_cname from public.clients c where c.id = v_cli;
      if v_cname is null then return jsonb_build_object('error', 'not-found'); end if;
      if not public.client_seen(v_cli, 'view') then return jsonb_build_object('error', 'denied'); end if;
    end if;
  end if;

  v_ref := public.pos_ref_take();
  if v_ref is null then return jsonb_build_object('error', 'not-set-up'); end if;
  insert into public.pos_payments (ref, amount, currency, methods, client_id, client_name, payer_name, payer_email,
                                   invoice_doc_id, invoice_no, bukku_contact, hours, created_by, created_by_name)
  values (v_ref, v_amt, public.agency('currency'), v_meth, v_cli, v_cname, v_pname, v_mail,
          v_doc.doc_id, v_doc.number, v_doc.contact_id, v_hours, me.id, me.name)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'ref', v_ref, 'amount', v_amt, 'currency', public.agency('currency'),
    'methods', to_jsonb(v_meth), 'hours', v_hours, 'name', coalesce(v_pname, v_cname), 'email', v_mail,
    'invoice_no', v_doc.number, 'by', me.id);
end $$;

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
        when 'creator_pay_days_myr' then 'Creator payment in ' || public.agency('currency') when 'creator_pay_days_other' then 'Creator payment in other currencies'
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
      v_pre := case when v_k in ('fx_sgd', 'asset_deduct_max') then public.agency('currency_sign') || ' ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then public.agency('currency_sign') || ' ' else '' end;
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

-- END OF HOME CURRENCY IN THE DATABASE ------------------------------------

select public.functions_tidy();
