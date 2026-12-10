-- ===========================================================================
-- ONE EMAIL LOG: THE WRITERS (audit 2, release 18, step 2 of 4; T11;
-- approved for QR by the coordinator, 2026-12-11)
-- ===========================================================================
-- WHY: step 1 made `email_log` and filled it from the six old logs. Every
-- send still wrote the old logs; this step makes `email_log` the one written.
--
-- WHAT IT CHANGES
--   * Every function that inserts or updates an email's row writes
--     `email_log`, its rows the section's (`section = '…'` in each where):
--     client_email_begin, client_email_done, email_new_begin, email_new_done,
--     invoice_mail_begin, invoice_email_done, creator_mail_queue,
--     creator_mail_job, creator_mail_claim, creator_mail_done,
--     creator_email_again, supplier_email_begin, supplier_email_done,
--     supplier_email_status, quote_details_mail_begin, system_email_file,
--     auth_users_mail_note, mail_queue_claim, mail_queue_close,
--     mail_queue_mark, mail_queue_settle, mail_sweep, mail_retention.
--     `purpose` and `audience` are `kind`, `sent_by` is `sent_by_id`; an
--     invoice email's contact, client and list and a team email's attachment
--     and finance mark are `extra`, as step 1 filed them. A status the old
--     log defaulted is written (Sending; a candidate's Sent; a creator's
--     Queued was always written).
--   * The six old logs stay real tables, kept level by `email_log_back`
--     (after insert, update or delete on `email_log`): the row read back
--     through its section's view, only the columns that changed updated,
--     so their own triggers (the Activity record's client and creator, a
--     quotation's sent stamp) and every reader see what they saw. Their
--     checks still refuse a kind or status they never held, rolling the
--     `email_log` write back with it.
--   * `email_log_copy` (old log to `email_log`) stays until step 4, for a
--     write that still names an old log (hiring-mail until it is deployed,
--     a first run's one-off fixes); one transaction-local mark keeps the two
--     copies from answering each other.
--   * `hiring-mail` files a send's outcome on `email_log` (deployed after
--     this file; either order holds while both copies stand).
--   * No reader changes; no page changes.
--
-- ORDER: this file, then hiring-mail deployed whole and read back. An old
-- tab meets nothing new.
-- ROLLBACK: restate the 23 writers from their previous definitions
-- (`origin/main` schema.sql before this band), then
--   drop trigger if exists email_log_back on public.email_log;
--   drop function if exists public.email_log_back();
-- and restate email_log_copy from 2026-12-11-one-email-log.sql. Rows written
-- meanwhile stand in both logs (the old logs were kept level throughout).
-- ===========================================================================

-- ONE EMAIL LOG: THE WRITERS -------------------------------------------------

/* An old log's insert, update or delete, copied into email_log; not while
   email_log_back is writing that log. */
create or replace function public.email_log_copy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.email_log;
begin
  if coalesce(current_setting('adspace.email_log_sync', true), '') = 'on' then return null; end if;
  perform set_config('adspace.email_log_sync', 'on', true);
  if tg_op = 'DELETE' then
    delete from public.email_log l where l.id = old.id;
  else
    e := public.email_log_from(tg_argv[0], to_jsonb(new));
    insert into public.email_log select e.*
    on conflict (id) do update set
      (section, kind, candidate_id, client_id, supplier_id, creator_id, contact_id, document_id, request_id,
       option_id, template_id, ref_id, reference, to_email, to_name, cc_email, reply_to, subject, body, status,
       provider_id, error, claimed_at, sent_at, delivered_at, opened_at, bounced_at, idem, again_of, sent_by_id,
       extra, created_at) =
      (excluded.section, excluded.kind, excluded.candidate_id, excluded.client_id, excluded.supplier_id,
       excluded.creator_id, excluded.contact_id, excluded.document_id, excluded.request_id, excluded.option_id,
       excluded.template_id, excluded.ref_id, excluded.reference, excluded.to_email, excluded.to_name,
       excluded.cc_email, excluded.reply_to, excluded.subject, excluded.body, excluded.status,
       excluded.provider_id, excluded.error, excluded.claimed_at, excluded.sent_at, excluded.delivered_at,
       excluded.opened_at, excluded.bounced_at, excluded.idem, excluded.again_of, excluded.sent_by_id,
       excluded.extra, excluded.created_at);
  end if;
  perform set_config('adspace.email_log_sync', '', true);
  return null;
end;
$$;
revoke all on function public.email_log_copy() from public, anon, authenticated;

/* An email_log row, written back into its old log in that log's shape (its
   section's view), only the columns that changed set. */
create or replace function public.email_log_back()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t   text;
  v_old jsonb;
  v_new jsonb;
  v_set text;
  v_col text;
begin
  if coalesce(current_setting('adspace.email_log_sync', true), '') = 'on' then return null; end if;
  perform set_config('adspace.email_log_sync', 'on', true);
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.section <> new.section) then
    execute format('delete from public.%I o where o.id = $1', old.section || '_emails') using old.id;
  end if;
  if tg_op <> 'DELETE' then
    v_t := new.section || '_emails';
    execute format('select to_jsonb(v) from public.%I v where v.id = $1', 'email_log_' || new.section) into v_new using new.id;
    execute format('select to_jsonb(o) from public.%I o where o.id = $1', v_t) into v_old using new.id;
    if v_old is null then
      select string_agg(quote_ident(k), ', ') into v_col from jsonb_object_keys(v_new) k;
      execute format('insert into public.%I (%s) select %s from public.%I v where v.id = $1', v_t, v_col, v_col, 'email_log_' || new.section) using new.id;
    else
      select string_agg(format('%I = v.%I', k, k), ', ') into v_set from jsonb_object_keys(v_new) k where v_new -> k is distinct from v_old -> k;
      execute format('update public.%I o set %s from public.%I v where v.id = $1 and o.id = $1', v_t, coalesce(v_set, 'id = o.id'), 'email_log_' || new.section) using new.id;
    end if;
  end if;
  perform set_config('adspace.email_log_sync', '', true);
  return null;
end;
$$;
revoke all on function public.email_log_back() from public, anon, authenticated;

drop trigger if exists email_log_back on public.email_log;
create trigger email_log_back after insert or update or delete on public.email_log
  for each row execute function public.email_log_back();

/* hiring-mail files a send's outcome on email_log as the service role. */
grant select, insert, update on public.email_log to service_role;

/* The writers: every insert and update on an old log made on email_log, its
   section named (the old log kept level by email_log_back). */

create or replace function public.client_email_begin(p_kind text, p_ref uuid, p_contact uuid,
  p_cc boolean, p_subject text, p_body text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  p   jsonb;
  v_s text;
  v_b text;
  w   jsonb;
  v_id uuid;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('client-email:' || coalesce(p_kind, '') || ':' || coalesce(p_ref::text, '')));
  p := public.client_email_prepare(p_kind, p_ref, p_contact);
  if p ? 'error' then return p; end if;
  if exists (select 1 from public.client_emails x where x.kind = p_kind and x.ref_id = p_ref
              and x.status = 'sending' and x.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  if jsonb_typeof(p->'recent') = 'object' and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent', p->'recent');
  end if;
  w := public.email_words(p_subject, p_body, p->'values');
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  insert into public.email_log (section, status, client_id, kind, ref_id, reference, contact_id, to_email, cc_email, reply_to, subject, body, sent_by_id)
  values ('client', 'sending', (p->>'client_id')::uuid, p_kind, p_ref, p->'document'->>'serial', (p->'to'->>'id')::uuid, p->'to'->>'email',
          case when coalesce(p_cc, false) then p->>'cc' end, p->>'reply_to', v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', p->'to', 'cc', case when coalesce(p_cc, false) then p->'cc' end,
    'reply_to', p->'reply_to', 'subject', v_s, 'body', v_b, 'document', p->'document');
end $$;

create or replace function public.client_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.client_emails;
  c  public.clients;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.client_emails x where x.id = p_id and x.sent_by = me.id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'client' and x.id = p_id;
  select * into c from public.clients x where x.id = e.client_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.edited', coalesce(c.name, 'Client'),
          case e.kind when 'quotation' then 'Quotation ' when 'offer' then 'Letter of Offer ' when 'details' then 'Details request for ' else '' end || e.reference ||
          case p_status when 'sent' then ' emailed to ' when 'unknown' then ' emailed (not confirmed) to ' else ' not emailed to ' end ||
          coalesce((select nullif(public.contact_named(k.salutation, k.name), '') from public.client_contacts k
                     where k.client_id = e.client_id and lower(btrim(coalesce(k.email, ''))) = lower(btrim(e.to_email))
                     order by k.archived_at nulls first limit 1), 'the client') ||
          case when nullif(e.cc_email, '') is not null then ' with a copy to the finance email' else '' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.email_new_begin(p_audience text, p_client uuid, p_supplier uuid, p_template uuid,
  p_to text, p_ccs text[], p_subject text, p_body text, p_attachment text, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  opts  jsonb := '[]'::jsonb;
  pick  jsonb;
  c     public.clients;
  su    public.suppliers;
  v_to  text;
  v_who text;
  v_cc  text;
  v_k   int;
  v_m   int;
  v_d   int;
  v_x   int;
  v_bad int;
  v_s   text;
  v_b   text;
  w     jsonb;
  v_att text := nullif(btrim(regexp_replace(coalesce(p_attachment, ''), '[\\/:*?"<>|[:cntrl:]]+', ' ', 'g')), '');
  v_rep text;
  v_id  uuid;
  v_fin boolean := false;
begin
  if me.id is null or not public.allowed('whatsapp', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_audience is null or p_audience not in ('client', 'supplier', 'other') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_idem is null or p_idem !~ '^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtextextended('team-email:' || me.id::text, 0));
  -- The same key again is the same email: its status goes back, so one
  -- never confirmed is not said to have gone (audit 2026-11-04).
  if exists (select 1 from public.team_emails x where x.sent_by = me.id and x.idem = p_idem) then
    return jsonb_build_object('error', 'again',
      'status', (select x.status from public.team_emails x where x.sent_by = me.id and x.idem = p_idem limit 1));
  end if;
  if (select count(*) from public.team_emails x where x.sent_by = me.id and x.created_at > now() - interval '24 hours') >= 100 then
    return jsonb_build_object('error', 'too-many');
  end if;
  if p_audience = 'client' then
    if not public.allowed('clients.contacts', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into c from public.clients x where x.id = p_client;
    if c.id is null or not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_client_options(c.id);
  elsif p_audience = 'supplier' then
    if not public.allowed('suppliers', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into su from public.suppliers x where x.id = p_supplier;
    if su.id is null then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_supplier_options(su.id);
  end if;
  if p_audience = 'other' then
    v_to := lower(btrim(coalesce(p_to, '')));
    if v_to !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or length(v_to) > 254 then return jsonb_build_object('error', 'bad-email'); end if;
    v_who := 'Sir or Madam';
  else
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(coalesce(p_to, ''))) limit 1;
    if pick is null then return jsonb_build_object('error', 'bad-recipient'); end if;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
    v_fin := coalesce((pick->>'finance')::boolean, false);
  end if;
  if p_ccs is not null then
    select count(*), count(o.e), count(distinct lower(o.e)), count(*) filter (where lower(o.e) = lower(v_to)),
           count(*) filter (where o.e is not null and (o.e !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or length(o.e) > 254)), string_agg(o.e, ', ' order by o.i)
      into v_k, v_m, v_d, v_x, v_bad, v_cc
      from (select a.i, case when p_audience = 'other' then lower(btrim(a.v))
                        else (select x->>'email' from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(a.v)) limit 1) end as e
              from unnest(p_ccs) with ordinality as a (v, i)
             where nullif(btrim(coalesce(a.v, '')), '') is not null) o;
    if v_k > 5 or v_m <> v_k or v_d <> v_m or v_x > 0 or v_bad > 0 then return jsonb_build_object('error', 'bad-copy'); end if;
    -- A copy to the finance email is Billing's to read too (audit 2026-11-04, 1).
    v_fin := v_fin or exists (select 1 from unnest(p_ccs) a (v) join jsonb_array_elements(opts) x on lower(x->>'email') = lower(btrim(a.v))
                               where coalesce((x->>'finance')::boolean, false));
  end if;
  if p_template is not null and not exists (select 1 from public.email_templates x where x.id = p_template) then
    return jsonb_build_object('error', 'bad-template');
  end if;
  w := public.email_words(p_subject, p_body, public.email_new_fields(c.id, su.id, v_who));
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_att is not null and (length(v_att) > 200 or v_att !~* '\.(pdf|png|jpe?g|webp|docx?|xlsx?|pptx?|csv)$') then
    return jsonb_build_object('error', 'bad-file');
  end if;
  v_rep := case when coalesce(btrim(me.email), '') ~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then btrim(me.email) end;
  insert into public.email_log (section, status, kind, client_id, supplier_id, template_id, to_email, to_name, cc_email, reply_to, subject, body,
                                extra, idem, sent_by_id)
  values ('team', 'sending', p_audience, c.id, su.id, p_template, v_to, case when v_who <> 'Sir or Madam' then v_who end, nullif(v_cc, ''), v_rep,
          v_s, v_b, jsonb_build_object('finance', v_fin) || case when v_att is not null then jsonb_build_object('attachment', v_att) else '{}'::jsonb end,
          p_idem, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'reply_to', v_rep,
    'subject', v_s, 'body', v_b, 'audience', p_audience);
end $$;

create or replace function public.email_new_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.team_emails;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.team_emails x where x.id = p_id and x.sent_by = me.id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'team' and x.id = p_id;
  -- Filed by whom it went to, never an address: the record keeps three
  -- years, an email's addresses one (audit 2026-11-04).
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'email.sent',
          coalesce((select c.name from public.clients c where c.id = e.client_id), (select s.name from public.suppliers s where s.id = e.supplier_id),
                   'Other recipient'),
          e.subject || case p_status when 'sent' then ' · emailed to ' when 'unknown' then ' · emailed (not confirmed) to ' else ' · not emailed to ' end ||
          coalesce(e.to_name, case e.audience when 'client' then 'the client' when 'supplier' then 'the supplier' else 'another address' end) ||
          case when nullif(e.cc_email, '') is null then ''
               when array_length(string_to_array(e.cc_email, ', '), 1) = 1 then ', with a copy to 1 other address'
               else ', with a copy to ' || array_length(string_to_array(e.cc_email, ', '), 1) || ' other addresses' end ||
          coalesce(' · ' || e.attachment, ''));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.invoice_mail_begin(p_purpose text, p_actor uuid, p_client uuid, p_contact bigint, p_name text,
  p_email text, p_invoices jsonb, p_cc boolean, p_subject text, p_body text, p_again boolean, p_to text, p_ccs text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members;
  t      jsonb;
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
  select * into me from public.team_members x where x.id = p_actor and x.active;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok_of(me.id, 'email') then return jsonb_build_object('error', 'send-off'); end if;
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
  -- The wording in force today (INVOICE EMAILS ON TEMPLATES, 2026-12-10).
  t := public.invoice_tpl(case p_purpose when 'invoice' then 'send' else 'reminder' end, (now() at time zone public.agency_tz())::date);
  if t->>'body' is null then return jsonb_build_object('error', 'bad-request'); end if;
  v_s := btrim(regexp_replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_subject, '')), ''),
           case when v_n = 1 then (t->>'subject_one') else (t->>'subject_many') end), v_vals), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_body, '')), ''), (t->>'body')), v_vals), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  insert into public.email_log (section, status, client_id, extra, to_email, cc_email, subject, body, sent_by_id, kind)
  values ('invoice', 'sending', p_client, jsonb_build_object('bukku_contact', p_contact, 'client_name', v_co, 'invoices', p_invoices),
          v_to, nullif(v_cc, ''), v_s, v_b, me.id, p_purpose)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'subject', v_s, 'body', v_b,
    'legal', public.agency_fill((t->>'legal')), 'disclaimer', public.agency_fill((t->>'disclaimer')));
end $$;

create or replace function public.invoice_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.invoice_emails;
  m public.team_members;
begin
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.invoice_emails x where x.id = p_id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'invoice' and x.id = p_id;
  select * into m from public.team_members x where x.id = e.sent_by;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(m.name, 'system'), 'client.edited',
          coalesce((select c.name from public.clients c where c.id = e.client_id), e.client_name),
          case e.purpose when 'invoice' then 'Invoice ' else 'Overdue reminder ' end ||
          case p_status when 'sent' then 'emailed to ' when 'unknown' then 'emailed (not confirmed) to ' else 'not emailed to ' end ||
          coalesce((select nullif(public.contact_named(k.salutation, k.name), '') from public.client_contacts k
                     where k.client_id = e.client_id and lower(btrim(coalesce(k.email, ''))) = lower(btrim(e.to_email))
                     order by k.archived_at nulls first limit 1),
                   case when exists (select 1 from public.clients c where c.id = e.client_id and lower(btrim(coalesce(c.finance_email, ''))) = lower(btrim(e.to_email)))
                        then 'the finance email' else 'the client' end) ||
          case when nullif(e.cc_email, '') is null then ''
               when array_length(string_to_array(e.cc_email, ','), 1) = 1 then ', with a copy to 1 other address'
               else ', with a copy to ' || array_length(string_to_array(e.cc_email, ','), 1) || ' other addresses' end || ' · ' ||
          (select string_agg(x->>'number', ', ') from jsonb_array_elements(e.invoices) x));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.creator_mail_queue(p_purpose text, p_req uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
  tw  public.templates;
  r   public.creator_pay_requests;
  c   public.creators;
  v_to text;
  v_sub text;
  v_body text;
  v_vals jsonb;
  w   public.creator_pay_requests;
  v_day date;
begin
  select * into t from public.creator_email_templates x where x.purpose = p_purpose;
  if t.purpose is null or not public.send_on('email.creator.' || t.purpose, true) then return; end if;
  -- The wording in force today (CREATOR EMAILS ON TEMPLATES, 2026-12-10).
  tw := public.template_in_force('creator.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if tw.id is null then return; end if;
  select * into r from public.creator_pay_requests x where x.id = p_req;
  select * into c from public.creators x where x.id = r.creator_id;
  -- Details changed goes to the email on file, the set it replaced.
  select * into w from public.creator_pay_requests x where x.id = r.prior_id;
  v_to := lower(btrim(coalesce(case when p_purpose = 'review' then public.agency_fill(t.to_email)
                                    when p_purpose = 'changed' then w.email else r.email end, '')));
  v_day := (r.created_at at time zone public.agency_tz())::date;
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  v_sub := tw.subject;
  v_body := tw.body;
  v_vals := jsonb_build_object(
    'creator name', c.name, 'creator id', coalesce(c.creator_code, ''), 'reference', r.ref, 'payee', r.payee,
    'method', public.creator_pay_method(r.method, r.bank), 'account ending', right(r.account, 4),
    'review link', 'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=roster&pay=' || c.id,
    'date', public.register_day(v_day),
    'chinese date', to_char(v_day, 'YYYY') || '年' || to_char(v_day, 'FMMM') || '月' || to_char(v_day, 'FMDD') || '日',
    'changes', array_to_string(coalesce(r.changes, '{}'), E'\n'));
  v_sub := public.creator_mail_fill(v_sub, v_vals);
  -- A field filled empty (no changes) leaves no blank lines behind it.
  v_body := regexp_replace(public.creator_mail_fill(v_body, v_vals), E'\n{3,}', E'\n\n', 'g');
  -- Off, the email is kept as Not sent and never sent later (2026-11-10).
  insert into public.email_log (section, kind, creator_id, request_id, to_email, subject, body, status, error)
  values ('creator', p_purpose, c.id, r.id, v_to, left(v_sub, 200), v_body,
          case when public.auto_send_on('email') then 'queued' else 'failed' end,
          case when public.auto_send_on('email') then null else 'off: Automatic emails are off.' end);
  perform public.creator_mail_kick();
end $$;

create or replace function public.creator_mail_job(p_purpose text, p_option uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
  fin public.creator_email_templates;
  w   public.templates;
  o   public.campaign_options;
  c   public.creators;
  m   public.campaigns;
  r   public.creator_pay_requests;
  b   public.creator_bills;
  v_to text; v_sub text; v_body text; v_vals jsonb;
begin
  select * into t from public.creator_email_templates x where x.purpose = p_purpose;
  if t.purpose is null or not public.send_on('email.creator.' || t.purpose, true) then return; end if;
  -- The wording in force today (CREATOR EMAILS ON TEMPLATES, 2026-12-10).
  w := public.template_in_force('creator.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if w.id is null then return; end if;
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
  v_sub := w.subject;
  v_body := w.body;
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
  insert into public.email_log (section, kind, creator_id, request_id, option_id, to_email, subject, body, status, error)
  values ('creator', p_purpose, c.id, r.id, o.id, v_to, left(v_sub, 200), v_body,
          case when public.auto_send_on('email') then 'queued' else 'failed' end,
          case when public.auto_send_on('email') then null else 'off: Automatic emails are off.' end);
  perform public.creator_mail_kick();
end $$;

create or replace function public.creator_mail_claim(p_n int default 5)
returns setof public.creator_emails
language plpgsql volatile security definer set search_path = public as $$
begin
  /* Automatic emails off: an email queued before the switch moved is kept
     as Not sent, never sent later; one a colleague sent again by hand goes
     (SEND AGAIN, 2026-11-18). */
  if not public.auto_send_on('email') then
    update public.email_log x set status = 'failed', error = 'off: Automatic emails are off.'
     where x.section = 'creator' and x.status = 'queued' and x.sent_by_id is null;
  end if;
  return query
  update public.email_log x set status = 'sending', claimed_at = now()
   where x.section = 'creator' and x.id in (select y.id from public.email_log y where y.section = 'creator' and y.status = 'queued'
                   order by y.created_at limit least(greatest(coalesce(p_n, 5), 1), 10) for update skip locked)
  returning x.id, x.kind, x.creator_id, x.request_id, x.to_email, x.subject, x.body, x.created_at, x.status, x.claimed_at,
    x.provider_id, x.error, x.sent_at, x.delivered_at, x.opened_at, x.bounced_at, x.option_id, x.sent_by_id, x.again_of;
end $$;

create or replace function public.creator_mail_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.creator_emails;
begin
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.creator_emails x where x.id = p_id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'creator' and x.id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.creator_email_again(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.creator_emails;
  v_id uuid;
begin
  if me.id is null or not public.allowed('whatsapp', 'work') or not public.allowed('campaigns.creators', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into e from public.creator_emails x where x.id = p_id for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if e.status not in ('failed', 'bounced', 'unknown') then return jsonb_build_object('error', 'not-failed'); end if;
  if coalesce(btrim(e.to_email), '') = '' or e.body is null then return jsonb_build_object('error', 'gone'); end if;
  if exists (select 1 from public.creator_emails x where x.again_of = e.id and x.status not in ('failed', 'bounced')) then
    return jsonb_build_object('error', 'already');
  end if;
  insert into public.email_log (section, kind, creator_id, request_id, option_id, to_email, subject, body, status, sent_by_id, again_of)
  values ('creator', e.purpose, e.creator_id, e.request_id, e.option_id, e.to_email, e.subject, e.body, 'queued', me.id, e.id)
  returning id into v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'email.sent', coalesce((select c.name from public.creators c where c.id = e.creator_id), 'Creator'),
          e.subject || ' · sent again');
  perform public.creator_mail_kick();
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.supplier_email_begin(p_supplier uuid, p_purpose text, p_document uuid,
  p_cc boolean, p_subject text, p_body text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  p   jsonb;
  v_s text;
  v_b text;
  w   jsonb;
  v_id uuid;
begin
  -- One send at a time for a supplier, a purpose and a document, and none
  -- while one is still going out (RETENTION AND JOBS HELD), as
  -- client_email_begin does.
  perform pg_advisory_xact_lock(hashtext('supplier-email:' || coalesce(p_supplier::text, '') || ':' ||
    coalesce(p_purpose, '') || ':' || coalesce(p_document::text, '')));
  p := public.supplier_email_prepare(p_supplier, p_purpose, p_document);
  if p ? 'error' then return p; end if;
  if exists (select 1 from public.supplier_emails x where x.supplier_id = p_supplier and x.purpose = p_purpose
              and x.document_id is not distinct from case when p_purpose = 'document' then p_document end
              and x.status = 'sending' and x.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  if (p->'recent') is not null and jsonb_typeof(p->'recent') = 'object' and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent', p->'recent');
  end if;
  w := public.email_words(p_subject, p_body, p->'values');
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  insert into public.email_log (section, status, supplier_id, document_id, kind, to_email, cc_email, subject, body, sent_by_id)
  values ('supplier', 'sending', p_supplier, case when p_purpose = 'document' then p_document end, p_purpose, p->'to'->>'email',
          case when coalesce(p_cc, false) then p->>'cc' end, v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', p->'to', 'cc', case when coalesce(p_cc, false) then p->'cc' end,
    'subject', v_s, 'body', v_b, 'values', p->'values', 'document', p->'document', 'key', p->'key');
end $$;

create or replace function public.supplier_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.supplier_emails;
  s  public.suppliers;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.supplier_emails x where x.id = p_id and x.sent_by = me.id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'supplier' and x.id = p_id;
  select * into s from public.suppliers x where x.id = e.supplier_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', coalesce(s.name, s.code, 'Supplier'),
          coalesce(s.code, '') || ' · ' ||
          case e.purpose when 'approved' then 'Supplier approved' when 'request' then 'Supplier details request'
            else coalesce((select d.kind || ' ' || d.serial from public.documents d where d.id = e.document_id), 'Document') end ||
          case p_status when 'sent' then ' emailed to ' when 'unknown' then ' emailed (not confirmed) to ' else ' not emailed to ' end ||
          case when lower(btrim(coalesce(s.email, ''))) = lower(btrim(e.to_email)) then coalesce(nullif(btrim(s.contact_name), ''), 'the supplier')
               when lower(btrim(coalesce(s.finance_email, ''))) = lower(btrim(e.to_email)) then 'the finance email' else 'the supplier' end ||
          case when nullif(e.cc_email, '') is not null then ' with a copy to the finance email' else '' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.supplier_email_status(p_provider text, p_event text, p_at timestamptz)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e    public.supplier_emails;
  i    public.invoice_emails;
  ce   public.client_emails;
  te   public.team_emails;
  cm   public.creator_emails;
  se   public.system_emails;
  rank constant jsonb := '{"sending":0,"unknown":1,"sent":1,"failed":4,"delivered":2,"opened":3,"complained":4,"bounced":4}';
  st   text := case p_event when 'email.delivered' then 'delivered' when 'email.opened' then 'opened'
                when 'email.clicked' then 'opened' when 'email.bounced' then 'bounced'
                when 'email.complained' then 'complained' when 'email.sent' then 'sent'
                when 'email.failed' then 'failed' end;
begin
  if st is null then return jsonb_build_object('ok', true, 'ignored', true); end if;
  select * into e from public.supplier_emails x where x.provider_id = p_provider for update;
  if e.id is not null then
    update public.email_log x set
      status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
      sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
      delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
      opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
      bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
     where x.section = 'supplier' and x.id = e.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into ce from public.client_emails x where x.provider_id = p_provider for update;
  if ce.id is not null then
    update public.email_log x set
      status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
      sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
      delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
      opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
      bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
     where x.section = 'client' and x.id = ce.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into cm from public.creator_emails x where x.provider_id = p_provider for update;
  if cm.id is not null then
    update public.email_log x set
      status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
      sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
      delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
      opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
      bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
     where x.section = 'creator' and x.id = cm.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into te from public.team_emails x where x.provider_id = p_provider for update;
  if te.id is not null then
    update public.email_log x set
      status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
      sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
      delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
      opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
      bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
     where x.section = 'team' and x.id = te.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into se from public.system_emails x where x.provider_id = p_provider for update;
  if se.id is not null then
    update public.email_log x set
      status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
      sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
      delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
      opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
      bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
     where x.section = 'system' and x.id = se.id;
    return jsonb_build_object('ok', true);
  end if;
  select * into i from public.invoice_emails x where x.provider_id = p_provider for update;
  if i.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set
    status = case when (rank->>st)::int > (rank->>x.status)::int then st else x.status end,
    sent_at = coalesce(x.sent_at, case when st not in ('bounced', 'failed') then p_at end),
    delivered_at = case when st in ('delivered', 'opened') then coalesce(x.delivered_at, p_at) else x.delivered_at end,
    opened_at = case when st = 'opened' then coalesce(x.opened_at, p_at) else x.opened_at end,
    bounced_at = case when st = 'bounced' then coalesce(x.bounced_at, p_at) else x.bounced_at end
   where x.section = 'invoice' and x.id = i.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quote_details_mail_begin(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_ds  text;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
  v_to  text;
  v_ct  uuid;
  v_id  uuid;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  v_ds := public.quote_details_state(q);
  if v_ds not in ('asked', 'late') or q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  v_to := lower(btrim(coalesce(q.contact->>'email', '')));
  if not (v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then return jsonb_build_object('error', 'no-email'); end if;
  w := public.quote_details_words(q.id, array(select jsonb_array_elements_text(q.details_ask->'fields')),
    q.details_ask->>'note', q.details_due, 'email');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject'; v_b := w->>'body'; v_btn := w->>'button';
  select k.id into v_ct from public.client_contacts k
   where k.client_id = q.client_id and k.archived_at is null and lower(btrim(coalesce(k.email, ''))) = v_to
   order by k.is_primary desc, k.created_at limit 1;
  insert into public.email_log (section, status, client_id, kind, ref_id, reference, contact_id, to_email, reply_to, subject, body, sent_by_id)
  values ('client', 'sending', q.client_id, 'details', q.id, q.ref, v_ct, v_to, public.mail_sender('clients')->>'reply_to', v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to_email', v_to,
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'),
    'subject', v_s, 'body', v_b, 'button', v_btn, 'key', q.access_key);
end $$;

create or replace function public.system_email_file(p jsonb)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ref  uuid := nullif(p ->> 'ref', '')::uuid;
  v_cand uuid;
  v_id   uuid;
begin
  /* An email Resend has already answered with this id is filed once: a
     sender that stopped after the send and sent again under the same
     idempotency key meets the row it filed. */
  if nullif(p ->> 'provider', '') is not null then
    select x.id into v_id from public.email_log x where x.section = 'system' and x.provider_id = p ->> 'provider' order by x.created_at limit 1;
    if v_id is not null then return v_id; end if;
  end if;
  if v_ref is not null and (p ->> 'kind') like 'hiring%' then
    v_cand := coalesce((select i.candidate_id from public.hiring_interviews i where i.id = v_ref),
                       (select d.candidate_id from public.hiring_docs d where d.id = v_ref),
                       (select c.id from public.hiring_candidates c where c.id = v_ref));
  end if;
  insert into public.email_log (section, kind, candidate_id, client_id, to_email, to_name, subject, body, reference, sent_by_id,
                                status, provider_id, error, sent_at, ref_id, again_of)
  values ('system', p ->> 'kind', v_cand, nullif(p ->> 'client', '')::uuid, coalesce(p ->> 'to', ''), nullif(p ->> 'to_name', ''),
          coalesce(p ->> 'subject', ''), nullif(p ->> 'body', ''), nullif(p ->> 'reference', ''),
          (select t.id from public.team_members t where nullif(p ->> 'by', '') is not null
              and lower(t.email) = lower(p ->> 'by') order by t.active desc limit 1),
          coalesce(nullif(p ->> 'status', ''), 'sent'), nullif(p ->> 'provider', ''), nullif(p ->> 'error', ''),
          case when coalesce(p ->> 'status', 'sent') = 'sent' then now() end,
          v_ref, nullif(p ->> 'again_of', '')::uuid)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.auth_users_mail_note()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n      jsonb := to_jsonb(new);
  o      jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_mail text := lower(btrim(coalesce(new.email, '')));
  v_what text;
  v_team public.team_members;
  v_k    public.client_contacts;
begin
  if v_mail = '' then return new; end if;
  if n ->> 'invited_at' is not null
     and (n ->> 'invited_at' is distinct from o ->> 'invited_at' or (n ->> 'invited_at')::timestamptz > now() - interval '1 minute') then
    return new;
  end if;
  v_what := case
    when n ->> 'recovery_sent_at' is not null and n ->> 'recovery_sent_at' is distinct from o ->> 'recovery_sent_at' then 'Sign-in code'
    when n ->> 'confirmation_sent_at' is not null and n ->> 'confirmation_sent_at' is distinct from o ->> 'confirmation_sent_at' then 'Sign-in code'
    when n ->> 'email_change_sent_at' is not null and n ->> 'email_change_sent_at' is distinct from o ->> 'email_change_sent_at' then 'Email change confirmation'
    when n ->> 'reauthentication_sent_at' is not null and n ->> 'reauthentication_sent_at' is distinct from o ->> 'reauthentication_sent_at' then 'Verification code'
    /* Supabase's own notices (SIGN-OUT 2): nothing in the portal sets a
       password or moves a login's address, so each change is one notice
       sent, the address change's to the address it left. */
    when tg_op = 'UPDATE' and coalesce(n ->> 'encrypted_password', '') <> ''
         and n ->> 'encrypted_password' is distinct from o ->> 'encrypted_password' then 'Password changed notice'
    when tg_op = 'UPDATE' and coalesce(o ->> 'email', '') <> '' and lower(btrim(o ->> 'email')) <> v_mail then 'Email address changed notice'
  end;
  if v_what is null then return new; end if;
  if v_what = 'Email address changed notice' then v_mail := lower(btrim(o ->> 'email')); end if;
  select t.* into v_team from public.team_members t
   where t.auth_user_id = new.id or (t.auth_user_id is null and lower(btrim(t.email)) = v_mail)
   order by (t.auth_user_id = new.id) desc nulls last, t.active desc nulls last limit 1;
  if v_team.id is null then
    select k.* into v_k from public.client_contacts k
     where k.archived_at is null and (k.auth_user_id = new.id or lower(btrim(k.email)) = v_mail)
     order by (k.auth_user_id = new.id) desc nulls last limit 1;
  end if;
  insert into public.email_log (section, kind, client_id, to_email, to_name, subject, status, sent_at)
  values ('system', 'auth_code', v_k.client_id, v_mail,
          coalesce(v_team.name, nullif(btrim(coalesce(v_k.salutation, '') || ' ' || coalesce(v_k.name, '')), '')),
          v_what, 'sent', now());
  return new;
exception when others then
  raise warning 'sign-in email not filed: %', sqlerrm;
  return new;
end $$;

create or replace function public.mail_queue_claim(p_n int default 5)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare q public.mail_queue; v jsonb := '[]'::jsonb;
begin
  for q in
    select * from public.mail_queue x where x.status = 'queued' and x.send_at <= now()
     order by x.send_at limit greatest(1, least(coalesce(p_n, 5), 20)) for update skip locked
  loop
    -- A decision's email whose decision was reopened meanwhile (Undo,
    -- Reopen) is never sent: cancelled, as the decision is.
    if q.source = 'system' and q.close->>'fn' = 'outcome' and not exists (
         select 1 from public.hiring_candidates c where c.id = (q.close->>'ref')::uuid and c.removed_at is null
            and c.outcome in ('pool', 'not') and c.outcome_mail = 'queued') then
      update public.mail_queue x set status = 'cancelled', cancelled_at = now(), closed_at = now(), msg = '{}'::jsonb where x.id = q.id;
      update public.email_log x set status = 'cancelled' where x.section = 'system' and x.id = q.log_id and x.status = 'queued';
      continue;
    end if;
    update public.mail_queue x set status = 'sending', claimed_at = now() where x.id = q.id;
    perform public.mail_queue_mark(q, 'sending');
    v := v || jsonb_build_array(jsonb_build_object('id', q.id, 'msg', q.msg, 'idem', q.idem));
  end loop;
  return v;
end $$;

create or replace function public.mail_queue_close(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  q   public.mail_queue;
  m   public.team_members;
  r   jsonb;
  was text := current_setting('request.jwt.claims', true);
  hdr text := current_setting('request.headers', true);
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into q from public.mail_queue x where x.id = p_id and x.status = 'sending' for update;
  if q.id is null then return jsonb_build_object('error', 'not-claimed'); end if;
  update public.mail_queue x set status = p_status, provider_id = nullif(p_provider, ''), error = left(nullif(p_error, ''), 480),
    closed_at = now(), msg = '{}'::jsonb where x.id = q.id;
  select * into m from public.team_members t where t.id = q.queued_by;
  if q.source = 'invoice' then
    r := public.invoice_email_done(q.log_id, p_status, p_provider, p_error);
  else
    -- Acting as the colleague who queued it: their own close, their access.
    perform set_config('request.jwt.claims', jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
    perform set_config('request.headers', '{}', true);
    r := case q.source
      when 'supplier' then public.supplier_email_done(q.log_id, p_status, p_provider, p_error)
      when 'client' then public.client_email_done(q.log_id, p_status, p_provider, p_error)
      when 'manual' then public.email_new_done(q.log_id, p_status, p_provider, p_error)
      when 'feedback' then public.feedback_mail_done(q.log_id, p_status, p_provider, p_error)
      else null end;
    if q.source = 'system' then
      update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''), error = left(nullif(p_error, ''), 480),
        sent_at = case when p_status = 'sent' then now() end
       where x.section = 'system' and x.id = q.log_id and x.status = 'sending';
      r := case q.close->>'fn'
        when 'interview' then public.hiring_mail_done((q.close->>'ref')::uuid, q.close->>'kind', p_status, p_error)
        when 'doc' then public.hiring_doc_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        when 'confirmed' then public.hiring_confirmed_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        when 'outcome' then public.hiring_outcome_mail_done((q.close->>'ref')::uuid, p_status, p_error)
        else jsonb_build_object('ok', true) end;
    end if;
    perform set_config('request.jwt.claims', coalesce(was, ''), true);
    perform set_config('request.headers', coalesce(hdr, ''), true);
  end if;
  -- A close refused (the colleague who queued it no longer active, their
  -- access gone, the row moved on) still sets the email's own row straight,
  -- as the invoice close always has: it went, or it did not.
  if r is null or r ? 'error' then
    perform public.mail_queue_settle(q, p_status, p_provider, p_error);
    perform public.mail_queue_note(q, case p_status when 'sent' then 'sent' when 'failed' then 'not sent' else 'not confirmed' end, m.name);
    return jsonb_build_object('ok', true, 'closed', r, 'settled', true);
  end if;
  return jsonb_build_object('ok', true, 'closed', r);
end $$;

create or replace function public.mail_queue_mark(q public.mail_queue, p_state text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_was text := case p_state when 'queued' then 'sending' when 'sending' then 'queued' else 'queued' end;
begin
  if q.source = 'supplier' then update public.email_log x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.section = 'supplier' and x.id = q.log_id and x.status = v_was;
  elsif q.source = 'client' then update public.email_log x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.section = 'client' and x.id = q.log_id and x.status = v_was;
  elsif q.source = 'manual' then update public.email_log x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.section = 'team' and x.id = q.log_id and x.status = v_was;
  elsif q.source = 'invoice' then update public.email_log x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.section = 'invoice' and x.id = q.log_id and x.status = v_was;
  elsif q.source = 'feedback' then
    -- A feedback request whose email is cancelled is withdrawn, as one that
    -- failed; one also copied for WhatsApp, or emailed before, stays open.
    update public.feedback_requests x set mail_status = p_state,
      channel = case when p_state = 'cancelled' and x.channel = 'both' then 'whatsapp' else x.channel end,
      closed_at = case when p_state = 'cancelled' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then now() else x.closed_at end,
      closed_reason = case when p_state = 'cancelled' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then 'withdrawn' else x.closed_reason end
     where x.id = q.log_id and x.mail_status = v_was;
  elsif q.source = 'system' then
    update public.email_log x set status = p_state where x.section = 'system' and x.id = q.log_id and x.status = v_was;
    if p_state <> 'sending' then
      if q.close->>'fn' = 'interview' then
        update public.hiring_interviews i set
          invite_mail = case when q.close->>'kind' = 'invite' then p_state else i.invite_mail end,
          confirm_mail = case when q.close->>'kind' = 'confirm' then p_state else i.confirm_mail end,
          reschedule_mail = case when q.close->>'kind' = 'rescheduled' then p_state else i.reschedule_mail end,
          cancel_mail = case when q.close->>'kind' = 'cancelled' then p_state else i.cancel_mail end,
          held_mail = case when q.close->>'kind' in ('held', 'moved') then p_state else i.held_mail end,
          updated_at = now()
         where i.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'doc' then update public.hiring_docs d set mail = p_state, mail_at = now() where d.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'confirmed' then update public.hiring_docs d set confirm_mail = p_state, confirm_mail_at = now() where d.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'outcome' then update public.hiring_candidates c set outcome_mail = p_state, outcome_mail_at = now(), updated_at = now() where c.id = (q.close->>'ref')::uuid;
      end if;
    end if;
  end if;
end $$;

create or replace function public.mail_queue_settle(q public.mail_queue, p_status text, p_provider text, p_error text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  v_pid text := nullif(p_provider, '');
  v_err text := left(nullif(p_error, ''), 480);
  v_at  timestamptz := case when p_status = 'sent' then now() end;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return; end if;
  if q.source = 'supplier' then
    update public.email_log x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.section = 'supplier' and x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'client' then
    update public.email_log x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.section = 'client' and x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'manual' then
    update public.email_log x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.section = 'team' and x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'invoice' then
    update public.email_log x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.section = 'invoice' and x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'feedback' then
    -- One emailed before stays open when a send again fails.
    update public.feedback_requests x set mail_status = p_status, mail_provider = v_pid, mail_error = v_err, mailed_at = coalesce(v_at, x.mailed_at),
      channel = case when p_status = 'failed' and x.channel = 'both' then 'whatsapp' else x.channel end,
      closed_at = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then now() else x.closed_at end,
      closed_reason = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then 'withdrawn' else x.closed_reason end
     where x.id = q.log_id and x.mail_status = 'sending';
  elsif q.source = 'system' then
    update public.email_log x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.section = 'system' and x.id = q.log_id and x.status = 'sending';
    -- A candidate's step reads Queued until its email is closed (the claim
    -- moves its log alone).
    if q.close->>'fn' = 'interview' then
      update public.hiring_interviews i set
        invite_mail = case when q.close->>'kind' = 'invite' and i.invite_mail in ('queued', 'sending') then p_status else i.invite_mail end,
        confirm_mail = case when q.close->>'kind' = 'confirm' and i.confirm_mail in ('queued', 'sending') then p_status else i.confirm_mail end,
        reschedule_mail = case when q.close->>'kind' = 'rescheduled' and i.reschedule_mail in ('queued', 'sending') then p_status else i.reschedule_mail end,
        cancel_mail = case when q.close->>'kind' = 'cancelled' and i.cancel_mail in ('queued', 'sending') then p_status else i.cancel_mail end,
        held_mail = case when q.close->>'kind' in ('held', 'moved') and i.held_mail in ('queued', 'sending') then p_status else i.held_mail end,
        updated_at = now()
       where i.id = (q.close->>'ref')::uuid;
    elsif q.close->>'fn' = 'doc' then
      update public.hiring_docs d set mail = p_status, mail_at = now() where d.id = (q.close->>'ref')::uuid and d.mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'confirmed' then
      update public.hiring_docs d set confirm_mail = p_status, confirm_mail_at = now() where d.id = (q.close->>'ref')::uuid and d.confirm_mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'outcome' then
      update public.hiring_candidates c set outcome_mail = p_status, outcome_mail_at = now(), updated_at = now()
       where c.id = (q.close->>'ref')::uuid and c.outcome_mail in ('queued', 'sending');
    end if;
  end if;
end $$;

create or replace function public.mail_sweep()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  n integer := 0;
  k integer;
  v_q public.mail_queue;
begin
  update public.email_log x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.section = 'invoice' and x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.section = 'supplier' and x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.section = 'client' and x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.section = 'team' and x.status = 'sending'
     and coalesce((select q.claimed_at from public.mail_queue q where q.log_id = x.id), x.created_at) < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed')
   where x.section = 'creator' and x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- A row left at Sending may stand in the sheet: never tried again by itself
  -- (audit 2026-11-15), so the bank details are never added twice.
  update public.creator_sheet_rows x set status = 'failed', tries = 5,
         error = 'Not confirmed. Check the Google Sheet before adding the creator again.'
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  -- An email the shared queue claimed and never closed: not confirmed,
  -- never sent again by itself (UNDO SEND, 2026-11-28). Its own row reads
  -- so whatever its sender: a feedback request, a candidate's email and
  -- the step that sent it as much as the four logs above.
  for v_q in select * from public.mail_queue x where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes' loop
    perform public.mail_queue_settle(v_q, 'unknown', null, 'unknown: not closed');
  end loop;
  update public.mail_queue x set status = 'unknown', error = coalesce(x.error, 'unknown: not closed'), msg = '{}'::jsonb, closed_at = now()
   where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

create or replace function public.mail_retention()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  n integer := 0;
  k integer;
begin
  update public.email_log x set to_email = '', to_name = null, cc_email = null, reply_to = null, body = ''
   where x.section = 'team' and x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set to_email = '', cc_email = null, reply_to = null, body = ''
   where x.section = 'client' and x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set to_email = '', cc_email = null, body = ''
   where x.section = 'supplier' and x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set to_email = '', cc_email = null, body = ''
   where x.section = 'invoice' and x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set to_email = '', body = ''
   where x.section = 'creator' and x.created_at < now() - interval '12 months' and x.status not in ('queued', 'sending') and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.email_log x set to_email = '', to_name = null, body = null
   where x.section = 'system' and x.created_at < now() - interval '12 months' and (x.to_email <> '' or x.body is not null);
  get diagnostics k = row_count; n := n + k;
  -- A message copied for WhatsApp: its words and whom it was for
  -- (EVERY SEND IN MESSAGES, 2026-12-01).
  update public.wa_copies x set body = '', to_name = null
   where x.created_at < now() - interval '12 months' and (x.body <> '' or x.to_name is not null);
  get diagnostics k = row_count; n := n + k;
  -- The queue's name for whom an email went, once it left the queue (audit
  -- 2026-11-29, 16): its message is emptied as it closes.
  update public.mail_queue x set to_name = null
   where x.created_at < now() - interval '12 months' and x.status not in ('queued', 'sending') and x.to_name is not null;
  get diagnostics k = row_count; n := n + k;
  -- A signing code's details: an unused one 30 days after it expired, a
  -- used one a year on (the signature itself is kept on its quotation).
  update public.quote_sign_codes x set email = '', payload = '{}'::jsonb
   where (x.email <> '' or x.payload <> '{}'::jsonb)
     and ((x.used_at is null and x.expires_at < now() - interval '30 days') or x.used_at < now() - interval '12 months');
  get diagnostics k = row_count; n := n + k;
  -- An address an email filed in the Activity record before 2026-11-04,
  -- deleted on the email's own clock (audit 2026-11-04): the senders' own
  -- lines alone (emailed to …), never a contact or supplier edit's from
  -- and to, which the record keeps its three years (audit 2026-11-04, 4).
  update public.activity_log x
     set detail = regexp_replace(x.detail, '[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+', '(address deleted)', 'g')
   where x.action in ('email.sent', 'client.edited', 'supplier.edited') and x.created_at < now() - interval '12 months'
     and (x.action = 'email.sent' or x.detail ~ '(^| )(not )?emailed(, not confirmed,| \(not confirmed\))? to ')
     and x.detail ~ '[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

select public.functions_tidy();
