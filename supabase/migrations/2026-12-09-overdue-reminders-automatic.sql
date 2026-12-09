-- ===========================================================================
-- OVERDUE REMINDERS AUTOMATIC (2026-12-09): an overdue invoice is reminded
-- by itself, once, and a colleague can stop it
-- ===========================================================================
-- WHY (QR, 9 Dec, the simplicity audit's item 2, "2 ok"): chasing an
-- overdue invoice took five steps by hand. The reminder now goes by itself
-- on the first working morning an invoice is past its date, on WhatsApp
-- where the overdue template is on and the billing contact has a number,
-- else by email; a colleague stops it for one invoice from its ⋯ on the
-- client's Billing.
--
-- WHAT
--   * `invoice_auto_stops`: an invoice whose automatic reminder a colleague
--     stopped. `invoice_auto_sent`: each invoice (each instalment's date)
--     reminded by itself, so it goes once.
--   * `invoice_links(p_all)`: the Bukku contacts linked to clients, the
--     one reading `invoice_scope` (the caller's clients) and the automatic
--     run (every client) share.
--   * `invoice_recipient` and `invoice_entity_recipient` also answer the
--     billing contact's id (`contact_id`), the WhatsApp's recipient.
--   * `invoice_mail_begin` with no actor is the automatic reminder: a
--     reminder alone, to the billing contact with the finance email
--     copied, held by Automatic emails.
--   * `invoice_auto_scope`, `invoice_auto_take`, `invoice_auto_done`
--     (bukku-sync `auto-remind`, the service role's); `invoice_auto_state`
--     (the lists, Billing View) and `invoice_auto_stop` (bukku-sync
--     `stop`, Billing Work, filed `client.billing`).
--   * `invoice_auto_kick` and pg_cron `invoice-remind` (hourly at :41,
--     acting at 10:00 agency time on a working day).
--   No new setting: Automatic emails and Automatic WhatsApp are its
--   switches, the overdue template's own switch the WhatsApp's.
--
-- ORDER: this file, then bukku-sync (`auto-remind`, `stop`, the lists'
--   `auto` and `stopped`), then the pages. An old open tab meets nothing new
--   (it never reads `auto` or `stopped`). This file before bukku-sync: the
--   job wakes bukku-sync, which answers bad-request until deployed (nothing
--   sent). bukku-sync before this file: the lists read no state and answer
--   as today, `stop` and `auto-remind` answer needs-update.
-- SAFE TO RUN TWICE: create if not exists; create or replace; the job
--   unscheduled by name first.
-- ROLLBACK: select cron.unschedule('invoice-remind'); run each function's
--   form from 2026-12-08-overdue-on-whatsapp.sql and its earlier bands
--   (invoice_mail_begin, invoice_scope, invoice_recipient,
--   invoice_entity_recipient); drop functions invoice_auto_kick(),
--   invoice_auto_stop(bigint, text, uuid, uuid, boolean),
--   invoice_auto_state(bigint[]), invoice_auto_done(uuid, jsonb, text),
--   invoice_auto_take(uuid, bigint, jsonb, text), invoice_auto_scope(),
--   invoice_links(boolean); the two tables may stay (nothing reads them).
-- ===========================================================================

create table if not exists public.invoice_auto_stops (
  doc_id     bigint primary key,
  client_id  uuid not null references public.clients(id) on delete cascade,
  number     text not null,
  stopped_by uuid references public.team_members(id) on delete set null,
  stopped_at timestamptz not null default now()
);
alter table public.invoice_auto_stops enable row level security;
revoke all on table public.invoice_auto_stops from public, anon, authenticated;
comment on column public.invoice_auto_stops.doc_id is 'external: Bukku''s invoice id, stored once';
comment on column public.invoice_auto_stops.number is 'snapshot: the invoice number as it was when stopped, for the Activity record';

create table if not exists public.invoice_auto_sent (
  doc_id    bigint not null,
  due       date not null,
  client_id uuid not null references public.clients(id) on delete cascade,
  channel   text not null check (channel in ('whatsapp', 'email')),
  sent_at   timestamptz not null default now(),
  primary key (doc_id, due)
);
alter table public.invoice_auto_sent enable row level security;
revoke all on table public.invoice_auto_sent from public, anon, authenticated;
comment on column public.invoice_auto_sent.doc_id is 'external: Bukku''s invoice id, once an instalment date';

create or replace function public.invoice_recipient(p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c public.clients;
  k public.client_contacts;
begin
  select * into c from public.clients x where x.id = p_client;
  if c.id is null then return null; end if;
  -- Its billing contact for its primary entity: its own choice, else the
  -- entity's shared one, else its live main contact (2026-10-31).
  k := public.entity_contact(public.client_main_entity(c.id), c.id);
  if k.id is null then
    select * into k from public.client_contacts x
     where x.client_id = c.id and x.archived_at is null and (x.id = c.bill_contact_id or x.is_primary)
     order by (x.id = c.bill_contact_id) desc limit 1;
  end if;
  return jsonb_build_object(
    'contact_id', k.id,
    'name', nullif(public.contact_named(k.salutation, k.name), ''),
    'email', nullif(btrim(coalesce(k.email, '')), ''),
    'cc', case when nullif(btrim(coalesce(c.finance_email, '')), '') is not null
                and lower(btrim(c.finance_email)) is distinct from lower(btrim(coalesce(k.email, '')))
               then btrim(c.finance_email) end,
    'company', coalesce(nullif(btrim(coalesce(c.legal_name, '')), ''), c.name));
end $$;
revoke all on function public.invoice_recipient(uuid) from public, anon, authenticated;

create or replace function public.invoice_entity_recipient(p_entity uuid, p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  e public.billing_entities;
  k public.client_contacts;
begin
  select * into e from public.billing_entities x where x.id = p_entity;
  if e.id is null then return null; end if;
  k := public.entity_contact(e.id, coalesce(p_client, public.entity_home_client(e.id)));
  return jsonb_build_object(
    'contact_id', k.id,
    'name', nullif(public.contact_named(k.salutation, k.name), ''),
    'email', nullif(btrim(coalesce(k.email, '')), ''),
    'cc', case when nullif(btrim(coalesce(e.finance_email, '')), '') is not null
                and lower(btrim(e.finance_email)) is distinct from lower(btrim(coalesce(k.email, '')))
               then btrim(e.finance_email) end,
    'company', coalesce(nullif(btrim(coalesce(e.legal_name, '')), ''),
                        (select c.name from public.clients c where c.id = coalesce(p_client, public.entity_home_client(e.id)))));
end $$;
revoke all on function public.invoice_entity_recipient(uuid, uuid) from public, anon, authenticated;

create or replace function public.invoice_links(p_all boolean)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
  with lk as (
    select b.contact_id, b.record_id as own, 0 as pref, public.client_main_entity(b.record_id) as ent
      from public.bukku_links b where b.kind = 'client'
    union all
    select b.contact_id, s.client_id, 1, public.client_main_entity(s.client_id)
      from public.bukku_links b join public.suppliers s on s.id = b.record_id
     where b.kind = 'supplier' and s.client_id is not null
    union all
    select b.contact_id, null::uuid, 2, b.record_id
      from public.bukku_links b where b.kind = 'entity'
  ), cl as (
    select lk.contact_id, lk.own as client_id, lk.pref, 0 as rnk, lk.ent from lk where lk.own is not null
    union all
    select lk.contact_id, ce.client_id, lk.pref, case when ce.is_main then 1 else 2 end, lk.ent
      from lk join public.client_entities ce on ce.entity_id = lk.ent
  ), seen as (
    select cl.* from cl join public.clients c on c.id = cl.client_id where p_all or public.client_seen(c.id, 'view')
  ), one as (
    select distinct on (s.contact_id) s.contact_id, s.client_id, s.ent,
       (select jsonb_agg(distinct s2.client_id) from seen s2 where s2.contact_id = s.contact_id) as clients
      from seen s join public.clients c on c.id = s.client_id
     order by s.contact_id, s.pref, s.rnk, c.name
  )
  select jsonb_agg(jsonb_build_object('contact', o.contact_id, 'client', c.id, 'name', c.name, 'code', c.client_code,
       'slug', c.slug, 'stage', c.stage, 'clients', o.clients,
       'to', public.invoice_recipient_for(c.id, o.contact_id),
       'company', public.invoice_recipient_for(c.id, o.contact_id)->>'company') order by c.name)
    from one o join public.clients c on c.id = o.client_id), '[]'::jsonb)
$$;
revoke all on function public.invoice_links(boolean) from public, anon, authenticated;
grant execute on function public.invoice_links(boolean) to service_role;

create or replace function public.invoice_scope()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null or not public.allowed('clients.billing', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true,
    'me', jsonb_build_object('id', me.id, 'name', me.name),
    'all', public.client_scope_free('view'),
    'send', public.allowed('clients.billing', 'work'),
    'links', public.invoice_links(false));
end $$;
revoke all on function public.invoice_scope() from public, anon;
grant execute on function public.invoice_scope() to authenticated;

create or replace function public.invoice_mail_begin(p_purpose text, p_actor uuid, p_client uuid, p_contact bigint, p_name text,
  p_email text, p_invoices jsonb, p_cc boolean, p_subject text, p_body text, p_again boolean, p_to text, p_ccs text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members;
  t      public.invoice_email_template;
  v_tpl  public.invoice_send_template;
  rcp    jsonb;
  opts   jsonb;
  pick   jsonb;
  inv    jsonb;
  hours  numeric;
  r      public.invoice_emails;
  v_n    int;
  v_k    int;
  v_m    int;
  v_d    int;
  v_to   text;
  v_cc   text;
  v_who  text;
  v_nm   boolean;
  v_co   text;
  v_tot  text;
  v_nos  text;
  v_list text[];
  v_vals jsonb;
  v_s    text;
  v_b    text;
  v_id   uuid;
begin
  /* No actor is the portal's own automatic reminder (2026-12-09), the
     service role's alone, held by Automatic emails. */
  if p_actor is null then
    if p_purpose is distinct from 'reminder' or coalesce(p_again, false) or p_to is not null or p_ccs is not null then
      return jsonb_build_object('error', 'bad-request');
    end if;
    if not public.auto_send_on('email') then return jsonb_build_object('error', 'send-off'); end if;
  else
    select * into me from public.team_members x where x.id = p_actor and x.active;
    if me.id is null then return jsonb_build_object('error', 'denied'); end if;
    if not public.send_ok_of(me.id, 'email') then return jsonb_build_object('error', 'send-off'); end if;
  end if;
  if p_purpose is null or p_purpose not in ('reminder', 'invoice') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-request'); end if;
  if jsonb_typeof(p_invoices) <> 'array' or jsonb_array_length(p_invoices) < 1 or jsonb_array_length(p_invoices) > 50 then
    return jsonb_build_object('error', 'bad-invoices');
  end if;
  for inv in select value from jsonb_array_elements(p_invoices) loop
    if btrim(coalesce(inv->>'number', '')) = '' or coalesce(inv->>'number', '') !~ '^[^[:cntrl:]]{1,60}$' or coalesce(inv->>'currency', '') !~ '^[A-Z]{3}$'
       or (inv->>'amount') is null or (inv->>'amount')::numeric <= 0
       or (coalesce(inv->>'link', '') <> '' and inv->>'link' !~ '^https://[a-z0-9-]+\.bukku\.my/[A-Za-z0-9/_-]+$') then
      return jsonb_build_object('error', 'bad-invoices');
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('invoice-mail:' || p_contact::text, 0));
  select * into r from public.invoice_emails x
   where x.bukku_contact = p_contact and x.status = 'sending' and x.created_at > now() - interval '10 minutes'
   order by x.created_at desc limit 1;
  if r.id is not null then return jsonb_build_object('error', 'sending'); end if;
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 and not coalesce(p_again, false) then
    select * into r from public.invoice_emails x
     where x.bukku_contact = p_contact and x.purpose = p_purpose and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
    if r.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', r.created_at, 'to', r.to_email,
        'by', (select m.name from public.team_members m where m.id = r.sent_by)));
    end if;
  end if;
  rcp := case when p_client is null then null else public.invoice_recipient_for(p_client, p_contact) end;
  /* The addresses chosen on the sheet: the client's own, nothing typed. */
  if p_to is not null or p_ccs is not null then opts := public.invoice_recipient_options(p_client, p_contact); end if;
  if p_to is not null then
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(p_to)) limit 1;
    if pick is null then return jsonb_build_object('error', 'bad-recipient'); end if;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
    v_nm := pick->>'name' is not null;
  else
    v_to := coalesce(rcp->>'email', nullif(btrim(coalesce(p_email, '')), ''));
    v_who := coalesce(rcp->>'name', 'Sir or Madam');
    v_nm := rcp->>'name' is not null;
  end if;
  if v_to is null or v_to !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then return jsonb_build_object('error', 'no-email'); end if;
  if p_ccs is not null then
    select count(*), count(o.e), count(distinct lower(o.e)), count(*) filter (where lower(o.e) = lower(v_to)),
           string_agg(o.e, ', ' order by o.i)
      into v_k, v_m, v_d, v_n, v_cc
      from (select a.i, (select x->>'email' from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(a.v)) limit 1) as e
              from unnest(p_ccs) with ordinality as a (v, i)
             where nullif(btrim(coalesce(a.v, '')), '') is not null) o;
    if v_k > 5 or v_m <> v_k or v_d <> v_m or v_n > 0 then return jsonb_build_object('error', 'bad-copy'); end if;
  else
    v_cc := case when coalesce(p_cc, false) and lower(coalesce(rcp->>'cc', '')) <> lower(v_to) then rcp->>'cc' end;
  end if;
  v_co := coalesce(rcp->>'company', nullif(btrim(coalesce(p_name, '')), ''), 'Client');
  v_n := jsonb_array_length(p_invoices);
  select string_agg(public.invoice_money(s.amt, s.cur), ' and ' order by s.cur) into v_tot
    from (select x->>'currency' as cur, sum((x->>'amount')::numeric) as amt
            from jsonb_array_elements(p_invoices) x group by x->>'currency') s;
  select array_agg(x->>'number' order by o) into v_list from jsonb_array_elements(p_invoices) with ordinality as a (x, o);
  v_nos := case when v_n = 1 then v_list[1]
                else array_to_string(v_list[1:v_n - 1], ', ') || ' and ' || v_list[v_n] end;
  v_vals := jsonb_build_object('contact name', v_who, 'client', v_co, 'invoice no', v_nos, 'count', v_n::text,
    'total', v_tot, 'sign off', case when v_nm then 'Yours sincerely' else 'Yours faithfully' end);
  if p_purpose = 'invoice' then
    select * into v_tpl from public.invoice_send_template x where x.id = 1;
    t.subject_one := v_tpl.subject_one; t.subject_many := v_tpl.subject_many; t.body := v_tpl.body;
    t.legal := v_tpl.legal; t.disclaimer := v_tpl.disclaimer;
  else
    select * into t from public.invoice_email_template x where x.id = 1;
  end if;
  v_s := btrim(regexp_replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_subject, '')), ''),
           case when v_n = 1 then t.subject_one else t.subject_many end), v_vals), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_body, '')), ''), t.body), v_vals), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  insert into public.invoice_emails (client_id, bukku_contact, client_name, invoices, to_email, cc_email, subject, body, sent_by, purpose)
  values (p_client, p_contact, v_co, p_invoices, v_to, nullif(v_cc, ''), v_s, v_b, me.id, p_purpose)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'subject', v_s, 'body', v_b,
    'legal', public.agency_fill(t.legal), 'disclaimer', public.agency_fill(t.disclaimer));
end $$;
revoke all on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) to service_role;

/* What the automatic run reads: whether either switch lets it send, the
   first due date it reminds (the last working day before today, so a
   Monday covers the weekend), and every linked contact. */
create or replace function public.invoice_auto_scope()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_since date;
begin
  select max(d::date) into v_since
    from generate_series(v_today - 14, v_today - 1, interval '1 day') d where public.is_working_day(d::date);
  return jsonb_build_object('on', public.auto_send_on('email') or public.auto_send_on('whatsapp'),
    'since', coalesce(v_since, v_today - 1), 'links', public.invoice_links(true));
end $$;
revoke all on function public.invoice_auto_scope() from public, anon, authenticated;
grant execute on function public.invoice_auto_scope() to service_role;

/* One company's invoices fallen overdue: those not stopped and not yet
   reminded by itself. On WhatsApp (queued in Messages, as the portal's
   own) where Automatic WhatsApp and the overdue template are on, the
   template takes the greeting, the client, the invoices and the amount,
   and the billing contact has a number; a WhatsApp overdue reminder to
   that contact within the repeat window counts as sent. Else `email`,
   naming the invoices for bukku-sync to email, where Automatic emails are
   on; else `none`. `p_ids`: [{ id, due, number }], read from Bukku now. */
create or replace function public.invoice_auto_take(p_client uuid, p_contact bigint, p_ids jsonb, p_amount text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  t      public.wa_templates;
  c      public.clients;
  k      public.client_contacts;
  rcp    jsonb;
  v_keep jsonb;
  v_num  text;
  v_nos  text;
  v_hrs  numeric := public.app_setting_must('wa_repeat_hours', v_today);
begin
  if jsonb_typeof(p_ids) <> 'array' or jsonb_array_length(p_ids) not between 1 and 50 or p_contact is null then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select * into c from public.clients x where x.id = p_client;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice-auto:' || p_contact::text, 0));
  select jsonb_agg(x order by x->>'due', x->>'number') into v_keep
    from jsonb_array_elements(p_ids) x
   where (x->>'id') ~ '^\d{1,18}$' and (x->>'due') ~ '^\d{4}-\d{2}-\d{2}$'
     and not exists (select 1 from public.invoice_auto_stops s where s.doc_id = (x->>'id')::bigint)
     and not exists (select 1 from public.invoice_auto_sent s where s.doc_id = (x->>'id')::bigint and s.due = (x->>'due')::date);
  if v_keep is null then return jsonb_build_object('ok', true, 'channel', 'none'); end if;
  select * into t from public.wa_templates x where x.purpose = 'overdue' and x.active and x.name <> '' and x.params = 4;
  if t.purpose is not null and public.auto_send_on('whatsapp') then
    rcp := public.invoice_recipient_for(p_client, p_contact);
    select * into k from public.client_contacts x where x.id = (rcp->>'contact_id')::uuid and x.archived_at is null;
    if k.id is not null then
      v_num := public.wa_number(coalesce(case when k.whatsapp !~ '^@' then k.whatsapp end, k.phone), c.market);
    end if;
    if v_num is not null then
      select string_agg(n, ', ' order by i) into v_nos
        from (select distinct on (x->>'number') x->>'number' as n, i from jsonb_array_elements(v_keep) with ordinality a (x, i)
               order by x->>'number', i) z;
      if not exists (select 1 from public.wa_outbox o
                      where o.purpose = 'overdue' and o.to_kind = 'contact' and o.to_id = k.id and o.state not in ('failed')
                        and v_hrs > 0 and o.created_at > now() - make_interval(secs => v_hrs * 3600)) then
        insert into public.wa_outbox (purpose, to_number, to_name, template, lang, params, ref_kind, ref_id, client_id, created_by,
                                      to_kind, to_id, category)
        values ('overdue', v_num, k.name, t.name, t.lang,
                jsonb_build_array(public.contact_greeting(k.salutation, k.name), coalesce(rcp->>'company', c.name), v_nos,
                                  left(btrim(coalesce(p_amount, '')), 200)),
                'client', c.id, c.id, 'system', 'contact', k.id, nullif(t.category, ''));
        perform public.wa_kick();
      end if;
      insert into public.invoice_auto_sent (doc_id, due, client_id, channel)
      select (x->>'id')::bigint, (x->>'due')::date, c.id, 'whatsapp' from jsonb_array_elements(v_keep) x
      on conflict do nothing;
      return jsonb_build_object('ok', true, 'channel', 'whatsapp');
    end if;
  end if;
  if public.auto_send_on('email') then
    return jsonb_build_object('ok', true, 'channel', 'email',
      'ids', (select jsonb_agg((x->>'id')::bigint) from jsonb_array_elements(v_keep) x));
  end if;
  return jsonb_build_object('ok', true, 'channel', 'none');
end $$;
revoke all on function public.invoice_auto_take(uuid, bigint, jsonb, text) from public, anon, authenticated;
grant execute on function public.invoice_auto_take(uuid, bigint, jsonb, text) to service_role;

/* The invoices an automatic email reminded (or a colleague's, within the
   repeat window): each goes once. */
create or replace function public.invoice_auto_done(p_client uuid, p_ids jsonb, p_channel text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_channel not in ('whatsapp', 'email') or jsonb_typeof(p_ids) <> 'array'
     or not exists (select 1 from public.clients c where c.id = p_client) then
    return jsonb_build_object('error', 'bad-request');
  end if;
  insert into public.invoice_auto_sent (doc_id, due, client_id, channel)
  select (x->>'id')::bigint, (x->>'due')::date, p_client, p_channel from jsonb_array_elements(p_ids) x
   where (x->>'id') ~ '^\d{1,18}$' and (x->>'due') ~ '^\d{4}-\d{2}-\d{2}$'
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.invoice_auto_done(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.invoice_auto_done(uuid, jsonb, text) to service_role;

/* The lists' reading (Billing View): whether the reminder goes by itself,
   and which of the invoices shown a colleague stopped. */
create or replace function public.invoice_auto_state(p_ids bigint[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.allowed('clients.billing', 'view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('auto', public.auto_send_on('email') or public.auto_send_on('whatsapp'),
    'stopped', coalesce((select jsonb_agg(s.doc_id) from public.invoice_auto_stops s where s.doc_id = any(coalesce(p_ids, '{}'))), '[]'::jsonb));
end $$;
revoke all on function public.invoice_auto_state(bigint[]) from public, anon;
grant execute on function public.invoice_auto_state(bigint[]) to authenticated;

/* An invoice's automatic reminder stopped or resumed (bukku-sync `stop`,
   which held the colleague to Billing Work and the invoice to the
   client). Filed on the client. */
create or replace function public.invoice_auto_stop(p_invoice bigint, p_number text, p_client uuid, p_actor uuid, p_stop boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members;
  c  public.clients;
  n  integer;
begin
  select * into me from public.team_members x where x.id = p_actor and x.active;
  select * into c from public.clients x where x.id = p_client;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if c.id is null or p_invoice is null or p_invoice <= 0 or coalesce(p_number, '') !~ '^[^[:cntrl:]]{1,60}$' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if coalesce(p_stop, true) then
    insert into public.invoice_auto_stops (doc_id, client_id, number, stopped_by)
    values (p_invoice, c.id, p_number, me.id) on conflict (doc_id) do nothing;
  else
    delete from public.invoice_auto_stops s where s.doc_id = p_invoice;
  end if;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.activity_log (actor, action, subject, detail, client_id, actor_id)
    values (me.name, 'client.billing', c.name,
            'Automatic reminder ' || case when coalesce(p_stop, true) then 'stopped' else 'resumed' end || ' · Invoice ' || p_number, c.id, me.id);
  end if;
  return jsonb_build_object('ok', true, 'stopped', coalesce(p_stop, true));
end $$;
revoke all on function public.invoice_auto_stop(bigint, text, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.invoice_auto_stop(bigint, text, uuid, uuid, boolean) to service_role;

/* The morning's wake of bukku-sync `auto-remind`, as the nightly's. */
create or replace function public.invoice_auto_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_working_day((now() at time zone public.agency_tz())::date) then return; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 150000)'
    using public.project_url() || '/functions/v1/bukku-sync', '{"action":"auto-remind"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  return;
end $$;
revoke all on function public.invoice_auto_kick() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: invoice-remind is not scheduled.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'invoice-remind';
  perform cron.schedule('invoice-remind', '41 * * * *', 'select public.invoice_auto_kick() where public.agency_hour_is(10)');
end $$;

-- END OF OVERDUE REMINDERS AUTOMATIC ----------------------------------------
select public.functions_tidy();
