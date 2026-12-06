-- ===========================================================================
-- PAYMENTS AT /POS (2026-12-04)
-- ===========================================================================
-- WHY: the user approved the mockup on 4 Dec ("go /pos"): a colleague with
-- Finance access (Clients: Billing at Work; an admin always) issues a HitPay
-- payment link and QR for an amount, from an open Bukku invoice or a custom
-- amount, shows it to the client, and sees it paid without a reload. The
-- money is marked paid only by HitPay's signed webhook, confirmed against
-- HitPay's own record of the request and the amount stored here; the
-- return page never marks anything.
-- LAYERS (DESIGN.md §7): `pos_payments` is the business chain's (layer 4),
-- linked by id to its client and by Bukku's id to its invoice; its
-- reference is the agency's numbering (layer 2, `id_formats` `payment`,
-- ADP/PAY{YYMM}-{nnnn}); the Bukku account payments go into is a Bukku
-- setting (`bukku_settings.pay_account`).
-- WHAT IT CHANGES
--   * `pos_payments` (RLS on, no policy, no grant): one row a payment link.
--     Amount and currency are fixed here at creation, never read from the
--     page afterwards. A waiting link past its expiry reads Expired on
--     every read (`pos_state`), never written.
--   * The colleague's functions (Clients: Billing at Work, `pos_may`):
--     `pos_open` (checks and files a new link before HitPay is asked),
--     `pos_list`, `pos_get`, `pos_invoices`, `pos_clients`, `pos_check`
--     (what an act needs, asked before pay-create acts), `pos_cancel`.
--   * The service role's (pay-create, pay-hook): `pos_attach` (HitPay's
--     id and link, the Activity record), `pos_unmade` (HitPay refused:
--     the row goes), `pos_paid` (idempotent; refuses a mismatched amount
--     or currency), `pos_bukku_take` / `pos_bukku_done`,
--     `pos_receipt_done`.
--   * `pos_account_set` / `pos_account`: the Bukku account a payment is
--     deposited to (Settings, Accounting, `team.settings` at Work).
--   * `id_formats` takes `payment` (PAY, 4 digits, counted a month);
--     `id_format_set` and `id_formats_list` take it (Payment numbers).
--   * `page_keys` and `page_name` take `pos` (Payments), so /pos/ joins
--     Page availability.
--   * `pos_email_templates`: the link's and the receipt's words, edited in
--     Settings (`pos_email_templates_get`, `pos_email_template_save`, the
--     fields `template_fields('pos')`), filled by `pos_mail` (the service
--     role's); `pos_payer_email` sets the address where none was typed.
--     Both emails are filed in Messages (`system_emails` kinds `pos_link`,
--     `pos_receipt`), read by `mail_log` at Clients: Billing View.
-- Every act is filed `client.billing` in the Activity record.
-- Safe to run twice.
-- ROLLBACK (nothing is taken from another table's rows):
--   drop function if exists public.pos_open(jsonb), public.pos_list(text, text),
--     public.pos_get(uuid), public.pos_invoices(text), public.pos_clients(),
--     public.pos_check(uuid, text), public.pos_cancel(uuid),
--     public.pos_attach(uuid, text, text, timestamptz, uuid), public.pos_unmade(uuid),
--     public.pos_paid(jsonb), public.pos_bukku_take(uuid), public.pos_bukku_done(uuid, boolean, bigint, text),
--     public.pos_receipt_done(uuid, text), public.pos_account_set(bigint, text), public.pos_account(),
--     public.pos_row(public.pos_payments), public.pos_state(public.pos_payments),
--     public.pos_may(text), public.pos_ref_next(), public.pos_ref_take(),
--     public.pos_email_templates_get(), public.pos_email_template_save(text, text, text, text),
--     public.pos_mail(uuid, text), public.pos_payer_email(uuid, text);
--   drop table if exists public.pos_payments, public.pos_email_templates;
--   restore `page_keys` and `page_name` (FEEDBACK PAGE AVAILABLE and
--   before), `template_fields`, `template_fields_all` (DOCUMENT TEMPLATES and
--   before), `mail_log` and `system_emails_kind_check` (XMAS2026).
--   alter table public.bukku_settings drop column if exists pay_account, drop column if exists pay_account_name;
--   delete from public.id_formats where kind = 'payment'; restore
--   `id_formats_kind_check`, `id_format_set` and `id_formats_list` from
--   DOCUMENT TEMPLATES.
-- ===========================================================================

-- PAYMENTS AT /POS -----------------------------------------------------------

/* Restated only while it lacks 'payment': a re-run never narrows a check a
   later band widened, and an earlier band adds it not valid. */
do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''payment''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment')) not valid;
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values ('payment', 'PAY', 4, 1)
on conflict (kind) do nothing;

alter table public.bukku_settings add column if not exists pay_account bigint;
alter table public.bukku_settings add column if not exists pay_account_name text;

create table if not exists public.pos_payments (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  amount          numeric(12,2) not null check (amount >= 1 and amount <= 999999.99),
  currency        text not null default 'MYR' check (currency = 'MYR'),
  methods         text[] not null check (cardinality(methods) between 1 and 3 and methods <@ array['fpx', 'duitnow', 'card']),
  client_id       uuid references public.clients(id) on delete set null,
  client_name     text,
  payer_name      text check (length(payer_name) <= 80),
  payer_email     text check (length(payer_email) <= 200),
  invoice_doc_id  bigint,
  invoice_no      text,
  bukku_contact   bigint,
  hours           int not null check (hours in (24, 168, 720)),
  status          text not null default 'creating' check (status in ('creating', 'waiting', 'paid', 'cancelled', 'mismatch')),
  hitpay_id       text unique,
  url             text check (url is null or url ~ '^https://'),
  expires_at      timestamptz,
  created_by      uuid references public.team_members(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default now(),
  cancelled_at    timestamptz,
  cancelled_by    uuid references public.team_members(id) on delete set null,
  paid_at         timestamptz,
  paid_method     text,
  paid_amount     numeric(12,2),
  fee             numeric(12,2),
  net             numeric(12,2),
  hitpay_payment  text,
  mismatch_note   text,
  bukku_state     text not null default 'none' check (bukku_state in ('none', 'pending', 'sending', 'done', 'failed')),
  bukku_payment   bigint,
  bukku_error     text,
  bukku_at        timestamptz,
  receipt_state   text not null default 'none' check (receipt_state in ('none', 'pending', 'sent', 'failed', 'unknown')),
  receipt_at      timestamptz
);
create index if not exists pos_payments_created_idx on public.pos_payments (created_at desc);
create index if not exists pos_payments_invoice_idx on public.pos_payments (invoice_doc_id) where invoice_doc_id is not null;
alter table public.pos_payments enable row level security;
revoke all on table public.pos_payments from public, anon, authenticated;

/* Finance access: Clients: Billing at the level asked (an admin always,
   through `allowed`). */
create or replace function public.pos_may(p_level text default 'work')
returns boolean language sql stable security definer set search_path = public as $$
  select public.allowed('clients.billing', coalesce(p_level, 'work'))
$$;
revoke all on function public.pos_may(text) from public, anon, authenticated;

/* A link's state as every read says it: a waiting link past its expiry is
   expired, derived on each read, never written. */
create or replace function public.pos_state(p public.pos_payments)
returns text language sql stable set search_path = public as $$
  select case when p.status = 'waiting' and p.expires_at is not null and p.expires_at <= now() then 'expired' else p.status end
$$;
revoke all on function public.pos_state(public.pos_payments) from public, anon, authenticated;

/* One payment as the page draws it. HitPay's own id never leaves. */
create or replace function public.pos_row(p public.pos_payments)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'ref', p.ref, 'amount', p.amount, 'currency', p.currency, 'methods', to_jsonb(p.methods),
    'client_id', p.client_id, 'client', coalesce(p.client_name, p.payer_name), 'walkin', p.client_id is null,
    'payer_name', p.payer_name, 'payer_email', p.payer_email,
    'invoice_no', p.invoice_no, 'invoice', p.invoice_doc_id is not null,
    'state', public.pos_state(p), 'url', case when public.pos_state(p) = 'waiting' then p.url end,
    'expires_at', p.expires_at, 'hours', p.hours,
    'by_id', p.created_by, 'by', p.created_by_name, 'created_at', p.created_at,
    'cancelled_at', p.cancelled_at, 'paid_at', p.paid_at, 'method', p.paid_method,
    'fee', p.fee, 'net', p.net, 'mismatch', p.mismatch_note,
    'bukku', p.bukku_state, 'bukku_error', p.bukku_error, 'receipt', p.receipt_state)
$$;
revoke all on function public.pos_row(public.pos_payments) from public, anon, authenticated;

/* The month's next reference: ADP/{prefix}{YYMM}-{n} at the setting's
   width, counted afresh each month. `pos_ref_take` holds the month under a
   lock, so two links never take one number. */
create or replace function public.pos_ref_next()
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(p.ref from length(h.head) + 1)::bigint), 0) + 1
    from (select 'ADP/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-' as head
            from public.id_formats f where f.kind = 'payment') h
    left join public.pos_payments p on upper(p.ref) like h.head || '%'
     and substring(p.ref from length(h.head) + 1) ~ '^[0-9]{1,9}$'
$$;
revoke all on function public.pos_ref_next() from public, anon, authenticated;

create or replace function public.pos_ref_take()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v_head text;
  v_n bigint;
begin
  select * into f from public.id_formats x where x.kind = 'payment';
  if f.kind is null then return null; end if;
  v_head := 'ADP/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-';
  perform pg_advisory_xact_lock(hashtext('posref:' || v_head));
  v_n := public.pos_ref_next();
  return v_head || lpad(v_n::text, greatest(coalesce(f.width, 4), length(v_n::text)), '0');
end $$;
revoke all on function public.pos_ref_take() from public, anon, authenticated;

/* A new link, filed as `creating` before HitPay is asked (pay-create, as
   the colleague). The amount is the invoice's balance as Bukku's copy
   holds it, or the custom amount checked here; the page's figure for an
   invoice is never read. */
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

  if v_mode = 'invoice' then
    begin
      select * into v_doc from public.bukku_docs d
       where d.kind = 'invoice' and d.doc_id = (p ->> 'invoice')::bigint;
    exception when others then v_doc := null;
    end;
    if v_doc.doc_id is null or v_doc.gone or v_doc.balance <= 0 then return jsonb_build_object('error', 'not-open'); end if;
    if upper(v_doc.currency) <> 'MYR' then return jsonb_build_object('error', 'currency'); end if;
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
  values (v_ref, v_amt, 'MYR', v_meth, v_cli, v_cname, v_pname, v_mail,
          v_doc.doc_id, v_doc.number, v_doc.contact_id, v_hours, me.id, me.name)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'ref', v_ref, 'amount', v_amt, 'currency', 'MYR',
    'methods', to_jsonb(v_meth), 'hours', v_hours, 'name', coalesce(v_pname, v_cname), 'email', v_mail,
    'invoice_no', v_doc.number, 'by', me.id);
end $$;
revoke all on function public.pos_open(jsonb) from public, anon;
grant execute on function public.pos_open(jsonb) to authenticated;

/* HitPay answered: its id, its link and when it ends (pay-create, the
   service role's). A new link, or a cancelled one opened again (Undo). */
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
          || ': RM ' || to_char(x.amount, 'FM999,999,990.00') || case when v_again then ', opened again' else ', issued' end,
          x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_attach(uuid, text, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.pos_attach(uuid, text, text, timestamptz, uuid) to service_role;

/* HitPay refused or never answered a new link: it was never handed out,
   so the row goes and the number with it. */
create or replace function public.pos_unmade(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  delete from public.pos_payments where id = p_id and status = 'creating';
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_unmade(uuid) from public, anon, authenticated;
grant execute on function public.pos_unmade(uuid) to service_role;

/* What an act needs, asked as the colleague before pay-create acts:
   cancel and email a waiting link, reopen a cancelled one, retry Bukku
   on a paid one whose record failed. HitPay's id goes only to the
   function, which asked as the caller and acts as the service role. */
create or replace function public.pos_check(p_id uuid, p_act text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
  st text;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  st := public.pos_state(x);
  if (p_act in ('cancel', 'email') and st <> 'waiting')
     or (p_act = 'reopen' and st <> 'cancelled')
     or (p_act = 'receipt' and st <> 'paid')
     or (p_act = 'retry' and not (st = 'paid' and x.bukku_state in ('failed', 'pending')))
     or p_act not in ('cancel', 'email', 'reopen', 'retry', 'receipt') then
    return jsonb_build_object('error', 'state', 'payment', public.pos_row(x));
  end if;
  return jsonb_build_object('ok', true, 'me', me.id, 'me_name', me.name, 'hitpay', x.hitpay_id,
    'payment', public.pos_row(x), 'methods', to_jsonb(x.methods), 'email', x.payer_email,
    'hand', public.send_ok('email'));
end $$;
revoke all on function public.pos_check(uuid, text) from public, anon;
grant execute on function public.pos_check(uuid, text) to authenticated;

/* Cancel a waiting link (pay-create, once HitPay has deleted it). Undo
   opens it again with a fresh HitPay link (`pos_attach`), before payment
   alone. */
create or replace function public.pos_cancel(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if public.pos_state(x) <> 'waiting' then return jsonb_build_object('error', 'state', 'payment', public.pos_row(x)); end if;
  update public.pos_payments set status = 'cancelled', cancelled_at = now(), cancelled_by = me.id, url = null
   where id = p_id returning * into x;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (me.name, me.id, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          'Payment link ' || x.ref || ' cancelled', x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_cancel(uuid) from public, anon;
grant execute on function public.pos_cancel(uuid) to authenticated;

/* Paid, from pay-hook alone, once HitPay's signature verified and its own
   record of the request, fetched back, reads completed. Marked once: a
   second webhook changes nothing. An amount or currency that is not the
   one stored is never paid: the row reads Check payment for Finance. */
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
              || ', expected RM ' || to_char(x.amount, 'FM999,999,990.00'), x.client_id);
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
          'Payment ' || x.ref || ' paid: RM ' || to_char(x.amount, 'FM999,999,990.00')
          || coalesce(' by ' || x.paid_method, '') || case when x.invoice_no is not null then ' for ' || x.invoice_no else '' end, x.client_id);
  return jsonb_build_object('ok', true, 'id', x.id, 'ref', x.ref, 'bukku', x.bukku_state = 'pending',
    'receipt', x.receipt_state = 'pending', 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_paid(jsonb) from public, anon, authenticated;
grant execute on function public.pos_paid(jsonb) to service_role;

/* The Bukku payment's makings, claimed for two minutes so one paid link
   is recorded once (pay-hook, or pay-create's Retry). */
create or replace function public.pos_bukku_take(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  x public.pos_payments;
  s public.bukku_settings;
begin
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null or x.status <> 'paid' or x.invoice_doc_id is null then return jsonb_build_object('error', 'state'); end if;
  if x.bukku_state = 'done' or (x.bukku_state = 'sending' and x.bukku_at > now() - interval '2 minutes') then
    return jsonb_build_object('error', 'busy');
  end if;
  select * into s from public.bukku_settings where id = 1;
  if s.pay_account is null then
    update public.pos_payments set bukku_state = 'failed', bukku_error = 'no-account', bukku_at = now() where id = x.id;
    return jsonb_build_object('error', 'no-account');
  end if;
  update public.pos_payments set bukku_state = 'sending', bukku_at = now() where id = x.id;
  return jsonb_build_object('ok', true, 'contact_id', x.bukku_contact, 'invoice', x.invoice_doc_id, 'amount', x.amount,
    'currency', x.currency, 'ref', x.ref, 'method', x.paid_method,
    'date', to_char(x.paid_at at time zone public.agency_tz(), 'YYYY-MM-DD'), 'account', s.pay_account);
end $$;
revoke all on function public.pos_bukku_take(uuid) from public, anon, authenticated;
grant execute on function public.pos_bukku_take(uuid) to service_role;

create or replace function public.pos_bukku_done(p_id uuid, p_ok boolean, p_bukku bigint, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare x public.pos_payments;
begin
  update public.pos_payments set bukku_state = case when p_ok then 'done' else 'failed' end,
         bukku_payment = case when p_ok then p_bukku else bukku_payment end,
         bukku_error = case when p_ok then null else left(coalesce(p_error, 'failed'), 300) end, bukku_at = now()
   where id = p_id and status = 'paid' returning * into x;
  if x.id is null then return jsonb_build_object('error', 'state'); end if;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (x.created_by_name, x.created_by, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          case when p_ok then 'Payment ' || x.ref || ' recorded in Bukku against ' || coalesce(x.invoice_no, 'the invoice')
               else 'Payment ' || x.ref || ' not recorded in Bukku' end, x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_bukku_done(uuid, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.pos_bukku_done(uuid, boolean, bigint, text) to service_role;

create or replace function public.pos_receipt_done(p_id uuid, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.pos_payments set receipt_state = case when p_status in ('sent', 'failed', 'unknown') then p_status else 'failed' end,
         receipt_at = now()
   where id = p_id and status = 'paid';
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_receipt_done(uuid, text) from public, anon, authenticated;
grant execute on function public.pos_receipt_done(uuid, text) to service_role;

/* The list: Today, This week (Monday on, Malaysia's) or All (the last
   500), searched by client, reference, invoice or colleague; and the
   day's figures. A client out of the colleague's scope is not listed. */
create or replace function public.pos_list(p_range text, p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_day  timestamptz := date_trunc('day', now() at time zone public.agency_tz()) at time zone public.agency_tz();
  v_from timestamptz;
  v_q    text := lower(btrim(coalesce(p_q, '')));
  v_all  boolean := public.client_scope_free('view');
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  v_from := case coalesce(p_range, 'today')
    when 'today' then v_day
    when 'week' then date_trunc('week', now() at time zone public.agency_tz()) at time zone public.agency_tz()
    else '-infinity'::timestamptz end;
  return jsonb_build_object('ok', true, 'me', me.id,
    'figures', (select jsonb_build_object(
        'collected', coalesce(sum(x.amount) filter (where x.status = 'paid' and x.paid_at >= v_day), 0),
        'waiting', coalesce(sum(x.amount) filter (where public.pos_state(x) = 'waiting'), 0),
        'waiting_n', count(*) filter (where public.pos_state(x) = 'waiting'),
        'paid_n', count(*) filter (where x.status = 'paid' and x.paid_at >= v_day))
      from public.pos_payments x
      where x.status <> 'creating' and (v_all or x.client_id is null or public.client_seen(x.client_id, 'view'))),
    'rows', coalesce((select jsonb_agg(public.pos_row(r) order by r.created_at desc) from (
      select x.* from public.pos_payments x
       where x.status <> 'creating' and x.created_at >= v_from
         and (v_all or x.client_id is null or public.client_seen(x.client_id, 'view'))
         and (v_q = '' or lower(concat_ws(' ', x.ref, x.client_name, x.payer_name, x.payer_email, x.invoice_no, x.created_by_name)) like '%' || v_q || '%')
       order by x.created_at desc limit 500) r), '[]'::jsonb));
end $$;
revoke all on function public.pos_list(text, text) from public, anon;
grant execute on function public.pos_list(text, text) to authenticated;

/* One payment, read again while it is shown to the client. */
create or replace function public.pos_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  x public.pos_payments;
begin
  if not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id and status <> 'creating';
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_get(uuid) from public, anon;
grant execute on function public.pos_get(uuid) to authenticated;

/* Bukku's open sales invoices in MYR, as its copy holds them, each under
   the client its contact is linked to; one with a waiting or paid link
   already is left out. A client out of scope is never listed. */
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
     where d.kind = 'invoice' and not d.gone and d.balance > 0 and upper(d.currency) = 'MYR'
       and (case when l.client_id is null then v_all else public.client_seen(l.client_id, 'view') end)
       and not exists (select 1 from public.pos_payments x where x.invoice_doc_id = d.doc_id
                         and public.pos_state(x) in ('waiting', 'paid'))
       and (v_q = '' or lower(concat_ws(' ', d.number, d.contact_name, c.name)) like '%' || v_q || '%')
     order by d.doc_date desc limit 200) s), '[]'::jsonb));
end $$;
revoke all on function public.pos_invoices(text) from public, anon;
grant execute on function public.pos_invoices(text) to authenticated;

/* The clients a custom amount may name: active ones in scope. */
create or replace function public.pos_clients()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name))
    from public.clients c where c.active and public.client_seen(c.id, 'view')), '[]'::jsonb));
end $$;
revoke all on function public.pos_clients() from public, anon;
grant execute on function public.pos_clients() to authenticated;

/* The Bukku account a payment is deposited to (Settings, Accounting). */
create or replace function public.pos_account()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object('id', s.pay_account, 'name', s.pay_account_name)
              else '{}'::jsonb end
    from (select 1) one left join public.bukku_settings s on s.id = 1
$$;
revoke all on function public.pos_account() from public, anon;
grant execute on function public.pos_account() to authenticated;

create or replace function public.pos_account_set(p_id bigint, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  s  public.bukku_settings;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_id is null or p_id < 1 or length(coalesce(p_name, '')) > 120 then return jsonb_build_object('error', 'bad-request'); end if;
  select * into s from public.bukku_settings where id = 1;
  if s.pay_account is not distinct from p_id then return jsonb_build_object('ok', true); end if;
  insert into public.bukku_settings (id, pay_account, pay_account_name, set_by, set_at)
  values (1, p_id, nullif(btrim(p_name), ''), me.id, now())
  on conflict (id) do update set pay_account = excluded.pay_account, pay_account_name = excluded.pay_account_name,
                                 set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Bukku', 'Payments deposited to: ' || coalesce(s.pay_account_name, 'not set') || ' → ' || coalesce(nullif(btrim(p_name), ''), p_id::text));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_account_set(bigint, text) from public, anon;
grant execute on function public.pos_account_set(bigint, text) to authenticated;

/* Payment numbers beside the others in Settings › Numbering: a payment's
   reference is counted afresh each month. */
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
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' else 'Job reference' end;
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
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' when p_kind = 'payment' then 'Payment numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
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
             'doc_letter', 'doc_internal', 'doc_standard', 'payment'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

/* The two emails a payment sends (Settings, Messages, Client email
   templates, Payments): its link, by hand, and its receipt, by itself once
   paid. Their words are the agency's, never typed in pay-create or
   pay-hook. English alone, as every email. */
create table if not exists public.pos_email_templates (
  kind        text not null check (kind in ('link', 'receipt')),
  lang        text not null check (lang in ('en')),
  subject     text not null,
  body        text not null,
  button      text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.team_members(id) on delete set null,
  primary key (kind, lang)
);
alter table public.pos_email_templates enable row level security;
revoke all on table public.pos_email_templates from public, anon, authenticated;

insert into public.pos_email_templates (kind, lang, subject, body, button)
select x.kind, x.lang, x.subject, x.body, x.button from (values
  ('link', 'en', 'Payment of {amount} to {agency}',
   E'Dear {name},\n\nPlease pay {amount} using the button below. Your reference is {reference}.\n\nThis link is valid until {expires}.',
   'Pay now'),
  ('receipt', 'en', 'Payment received: {reference}',
   E'Dear {name},\n\nThank you. We have received your payment of {amount} by {method} on {paid on}.\n\nYour reference is {reference}.',
   null)
) as x (kind, lang, subject, body, button)
where not exists (select 1 from public.pos_email_templates);

create or replace function public.pos_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', t.kind, 'lang', t.lang, 'subject', t.subject, 'body', t.body, 'button', t.button,
      'updated_at', t.updated_at, 'updated_by', m.name)
      order by array_position(array['link', 'receipt'], t.kind))
      from public.pos_email_templates t left join public.team_members m on m.id = t.updated_by), '[]'::jsonb)) end
$$;
revoke all on function public.pos_email_templates_get() from public, anon;
grant execute on function public.pos_email_templates_get() to authenticated;

create or replace function public.pos_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  t     public.pos_email_templates;
  v_s   text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b   text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_btn text := nullif(btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g')), '');
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.pos_email_templates x where x.kind = p_kind and x.lang = 'en' for update;
  if t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if t.kind = 'link' and (v_btn is null or length(v_btn) < 2 or length(v_btn) > 40) then return jsonb_build_object('error', 'bad-button'); end if;
  if t.kind = 'receipt' then v_btn := null; end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || coalesce(v_btn, ''), 'pos');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.button is distinct from v_btn then moved := moved || ('Button: ' || coalesce(t.button, '') || ' → ' || coalesce(v_btn, '')); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.pos_email_templates x set subject = v_s, body = v_b, button = v_btn, updated_at = now(), updated_by = me.id
   where x.kind = t.kind and x.lang = t.lang;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case t.kind when 'link' then 'Payment link' else 'Payment receipt' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.pos_email_template_save(text, text, text, text) to authenticated;

/* An email's words for one payment, filled (pay-create, pay-hook: the
   service role's): the template, the payment's values and the agency's. A
   field with no value (an invoice number on a custom amount) is left out. */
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
    'amount', 'RM ' || to_char(x.amount, 'FM999,999,990.00'),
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
revoke all on function public.pos_mail(uuid, text) from public, anon, authenticated;
grant execute on function public.pos_mail(uuid, text) to service_role;

/* The payer's email, set where it was not typed at creation (Email on
   a link, as the colleague): the receipt goes to it too. */
create or replace function public.pos_payer_email(p_id uuid, p_email text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
  v  text := lower(btrim(coalesce(p_email, '')));
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v) > 200 or v !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$' then return jsonb_build_object('error', 'bad-email'); end if;
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if public.pos_state(x) not in ('waiting', 'paid') then return jsonb_build_object('error', 'state'); end if;
  update public.pos_payments set payer_email = v where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_payer_email(uuid, text) from public, anon;
grant execute on function public.pos_payer_email(uuid, text) to authenticated;

/* A payment's two emails are filed in Messages' Email log (no ghost
   sends), read there at Clients: Billing View on a client in scope. */
do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired', 'auth_code', 'xmas_thanks',
                      'pos_link', 'pos_receipt'));
  end if;
end $$;

/* The payment emails' fields, in Settings' editor and the save's check. */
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
    when 'pos' then array['name', 'client name', 'amount', 'reference', 'invoice no', 'expires', 'paid on', 'method', 'link']
      || public.agency_field_names()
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
    'pos', to_jsonb(public.template_fields('pos'))) end $$;
grant execute on function public.template_fields_all() to authenticated;

/* Messages' Email log reads a payment's emails at Clients: Billing View. */
create or replace function public.mail_log(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_sup  boolean;
  v_bill boolean;
  v_quo  boolean;
  v_all  boolean;
  v_cr   boolean;
  v_team boolean;
  v_con  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  v_sup := public.allowed('suppliers', 'view');
  v_bill := public.allowed('clients.billing', 'view');
  v_quo := public.allowed('clients.quotes', 'view');
  v_all := public.client_scope_free('view');
  v_cr := public.allowed('campaigns.creators', 'view');
  v_team := public.allowed('team', 'view');
  v_con := public.allowed('clients.contacts', 'view');
  return jsonb_build_object(
    'month', v_from,
    'senders', (select jsonb_object_agg(m.key, m.name || ' <' || m.address || '>') from public.mail_senders m),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select * from (
          select 'supplier'::text as source, e.id, e.purpose as kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by as sent_by_id
            from public.supplier_emails e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by
           where v_sup and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by
            from public.client_emails e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.purpose, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.client_name), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.invoices) with ordinality as a (i, o)),
                 null, null, null, e.sent_by
            from public.invoice_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where v_bill and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.attachment, e.to_name, null, null, e.sent_by
            from public.team_emails e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not e.finance or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.purpose, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by
            from public.creator_emails e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by
           where v_cr and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by
            from public.system_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.kind like 'hiring%' then public.hiring_role(e.candidate_id) is not null
                       when e.kind = 'invite_team' then v_team
                       when e.kind = 'invite_client' then v_con and e.client_id is not null and public.client_seen(e.client_id, 'view')
                       -- A code Supabase sent (EVERY SEND IN MESSAGES, 2026-12-01).
                       when e.kind = 'auth_code' then (case when e.client_id is null then v_team
                                                            else v_con and public.client_seen(e.client_id, 'view') end)
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       -- A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04).
                       when e.kind in ('pos_link', 'pos_receipt') then public.allowed('clients.billing', 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       else false end)
          union all
          -- A feedback request emailed (FEEDBACK IN THE EMAIL LOG, 2026-12-01):
          -- every email tried, `mail_status` set; a WhatsApp copy alone holds
          -- none. Its words carry the form's link, so they are not kept; an
          -- older request's subject is its template's, filled as it was.
          select 'feedback', q.id, 'feedback', q.sent_to_email, null,
                 coalesce(q.mail_subject, (select left(regexp_replace(regexp_replace(regexp_replace(public.agency_fill(ft.subject),
                   '\{\s*contact name\s*\}', replace(coalesce(public.contact_named(k.salutation, k.name), q.sent_to_name, ''), '\', '\\'), 'gi'),
                   '\{\s*client name\s*\}', replace(coalesce(c.name, ''), '\', '\\'), 'gi'), '\{\s*link\s*\}', '', 'gi'), 200)
                   from public.feedback_email_templates ft where ft.kind = q.kind and ft.lang = 'en')),
                 null,
                 t.name, coalesce(q.mailed_at, q.created_at), q.mail_status, q.mail_error, q.mailed_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 null, coalesce(q.sent_to_name, public.contact_named(k.salutation, k.name)), null, null, q.sent_by
            from public.feedback_requests q
            left join public.clients c on c.id = q.client_id
            left join public.client_contacts k on k.id = q.contact_id
            left join public.team_members t on t.id = q.sent_by
           where q.mail_status is not null
             and coalesce(q.mailed_at, q.created_at) >= v_a and coalesce(q.mailed_at, q.created_at) < v_b
             and public.allowed('clients', 'view') and public.client_seen(q.client_id, 'view')
          union all
          select 'signing', g.id, 'signing', g.email, null, 'Your ' || public.agency('trading_name') || ' signing code for quotation ' || q.ref, null,
                 null, g.created_at,
                 case when g.used_at is not null then 'used' when g.expires_at < now() then 'expired' else 'requested' end,
                 null, g.created_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 q.ref, nullif(btrim(coalesce(g.payload->'contact'->>'salutation', '') || ' ' || coalesce(g.payload->'contact'->>'name', '')), ''),
                 null, null, null::uuid
            from public.quote_sign_codes g
            join public.quotations q on q.id = g.quotation_id
            left join public.clients c on c.id = q.client_id
           where v_quo and g.created_at >= v_a and g.created_at < v_b
             and (case when q.client_id is null then v_all else public.client_seen(q.client_id, 'view') end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb));
end $$;

revoke all on function public.mail_log(date) from public, anon;
grant execute on function public.mail_log(date) to authenticated;

/* /pos/ joins Page availability (`page:pos`). */
create or replace function public.page_keys()
returns text[]
language sql immutable set search_path = public as $$
  select array['admin', 'client', 'review', 'script', 'details', 'creators', 'creator', 'quote', 'supplier', 'verify',
               'careers', 'feedback', 'home', 'notfound', 'card', 'pos']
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
    when 'pos' then 'Payments' end
$$;
revoke all on function public.page_name(text) from public, anon, authenticated;

-- END OF PAYMENTS AT /POS ----------------------------------------------------

select public.functions_tidy();
