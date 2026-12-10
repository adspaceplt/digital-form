-- SECURITY LOWS F (2026-12-10): Clients, Services, Reports, Analytics,
-- Messages and Bukku fixes from the whole-portal security audit of 10 Dec 2026
--
-- WHY (QR's go, 10 Dec): the audit's low findings for these areas, closed at
-- their cause.
--
-- WHAT:
--   * A service-role call acts for one colleague (`act_as`): the AI saves
--     (`brand_analysis_save`, `analytics_read_save`) are filed as the
--     colleague whose press it is; a quotation's invoice
--     (`quotation_invoice_link`, `quotation_invoice_done`) and a WhatsApp
--     send (`wa_send_begin`, `wa_send_done`) take the caller's id from the
--     edge function. Their authenticated forms close in
--     2026-12-10-security-lows-f-close.sql, once the functions deploy.
--   * A WhatsApp send is closed by the colleague who began it, by id.
--   * A saved AI analytics version is read only by a colleague whose client
--     scope is as wide as its saver's (`analytics_reads.scope_free`).
--   * Client scope at every write: a supplier's client (`supplier_client_set`),
--     a billing entity from Bukku (`client_entity_from_bukku`), an entity's
--     registration no. (`client_entity_add`), a white label brand
--     (`client_brand_*`), the details form's key (`client_details_state`),
--     a My Work month, task and record link (`ops_engagement_upsert`,
--     `ops_scope_error`, `ops_create_task`, `ops_link_record`).
--   * Video Scripts' link reads as the client portal does
--     (`portal_client_open`).
--   * A quotation's opening is held to one an address in six hours and
--     twenty in all, behind the quotation pages' hourly limit (`quote_opened`).
--   * A website request joins a record only where a contact of it holds the
--     email and number (`quote_website_create`).
--   * A campaign's state log and a client's stage history are the
--     database's stamps (`campaigns_state_clock`, `clients_stage_log_guard`).
--   * A report's copy kept as sent is filed by its publisher or Manage
--     (`sm_report_keep_file`); its pictures are read once a version
--     (`sm_report_thumbs`).
--   * Checklist prefill reads Brand only for Brand's readers
--     (`checklist_prefill`); a feedback email's recipient only for Contacts'
--     (`feedback_mail_words`).
--   * A "by whom" id is the caller's (`whom_ids`).
--   * An email's fields fill as words, its preview held to an email's size
--     (`supplier_email_fill`, `email_words`).
--   * A contact removed or deleted withdraws its open feedback link
--     (`client_contacts_feedback_close`).
--
-- ORDER: the console's pages first (js/reports.js), then this file, then the
-- edge functions brand-analysis, analytics-read, bukku-sync and wa-send,
-- then 2026-12-10-security-lows-f-close.sql. Between this file and the
-- deploys, the old functions call the forms that still stand, so nothing
-- fails; an old open Reports tab keeps a report's copy only for its
-- publisher or Manage (another reader's download is drawn, not kept).
-- Safe to run twice.
--
-- ROLLBACK: restore the restated functions from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql),
-- then:
--   drop trigger if exists client_contacts_feedback_close on public.client_contacts;
--   drop function if exists public.client_contacts_feedback_close();
--   drop function if exists public.quotation_invoice_link(uuid, uuid, integer, text, bigint, text, numeric);
--   drop function if exists public.quotation_invoice_done(uuid, uuid, integer, text, bigint, text, numeric);
--   drop function if exists public.wa_send_begin(uuid, text, uuid, text, uuid, text, text, text, jsonb, boolean);
--   drop function if exists public.wa_send_done(uuid, uuid, boolean, text, text);
--   drop function if exists public.act_as(uuid);
--   alter table public.analytics_reads drop column if exists scope_free;

-- SECURITY LOWS F -----------------------------------------------------------

/* The colleague a service-role call acts for: the call's claims become
   theirs for the rest of the transaction, so every check that reads the
   caller (allowed, client_seen, ops_me) reads them. None when the id names
   no active colleague (SECURITY LOWS F, 2026-12-10). */
create or replace function public.act_as(p_member uuid)
returns public.team_members
language plpgsql volatile security definer set search_path = public as $$
declare
  m public.team_members;
begin
  select * into m from public.team_members t
   where t.id = p_member and t.active and t.removed_at is null and t.auth_user_id is not null;
  if m.id is null then return null; end if;
  perform set_config('request.jwt.claims',
    jsonb_build_object('email', m.email, 'sub', m.auth_user_id, 'role', 'authenticated')::text, true);
  return m;
end $$;
revoke all on function public.act_as(uuid) from public, anon, authenticated;

create or replace function public.brand_analysis_save(p_press uuid, p_analysis jsonb, p_sources jsonb,
                                                      p_basis jsonb, p_hypothesis boolean, p_model text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.team_members;
  d public.ai_drafts;
  c public.clients;
  a public.brand_analyses;
  v_no integer;
begin
  -- The AI's answer is filed by the brand-analysis function alone, as the
  -- colleague whose press it is (SECURITY LOWS F).
  select * into d from public.ai_drafts x where x.id = p_press for update;
  if d.id is null or d.purpose <> 'analysis' or d.outcome <> 'pending'
     or exists (select 1 from public.brand_analyses x where x.press_id = d.id) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if auth.uid() is not null and (public.ops_me()).id is distinct from d.team_member_id then
    return jsonb_build_object('error', 'not-found');
  end if;
  m := public.act_as(d.team_member_id);
  if m.id is null or not public.allowed('clients.brand', 'view') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.clients x where x.id = d.client_id;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'client-scope'); end if;
  if jsonb_typeof(p_analysis) is distinct from 'object' or char_length(p_analysis::text) > 60000 then
    return jsonb_build_object('error', 'bad-analysis');
  end if;
  perform pg_advisory_xact_lock(hashtext('brand_analysis:' || c.id::text));
  select coalesce(max(x.version), 0) + 1 into v_no from public.brand_analyses x where x.client_id = c.id;
  insert into public.brand_analyses (client_id, version, analysis, sources, basis, hypothesis, model, press_id, created_by)
  values (c.id, v_no, p_analysis,
          case when jsonb_typeof(p_sources) = 'array' and char_length(p_sources::text) <= 12000 then p_sources else '[]'::jsonb end,
          case when jsonb_typeof(p_basis) = 'object' then p_basis else '{}'::jsonb end,
          coalesce(p_hypothesis, false), left(nullif(btrim(coalesce(p_model, '')), ''), 80), d.id, m.id)
  returning * into a;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(m.name, m.email), 'client.brand', c.name,
          'Brand analysis: version ' || v_no || ' run with AI' ||
          case when coalesce(p_hypothesis, false) then ', a starting hypothesis to test' else '' end);
  return public.brand_analysis_row(a);
end $$;

grant execute on function public.brand_analysis_save(uuid, jsonb, jsonb, jsonb, boolean, text) to service_role;

alter table public.analytics_reads add column if not exists scope_free boolean not null default true;
comment on column public.analytics_reads.scope_free is 'Whether the colleague who saved this version saw every client (client_scope_free): a version saved from a narrower scope is read by its saver and by colleagues who see every client alone.';

create or replace function public.analytics_read_save(p_press uuid, p_period text, p_figures jsonb,
                                                      p_analysis jsonb, p_model text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.team_members;
  d public.ai_drafts;
  a public.analytics_reads;
  v_no integer;
begin
  -- The AI's answer is filed by the analytics-read function alone, as the
  -- colleague whose press it is (SECURITY LOWS F).
  select * into d from public.ai_drafts x where x.id = p_press for update;
  if d.id is null or d.purpose <> 'analytics' or d.outcome <> 'pending'
     or exists (select 1 from public.analytics_reads x where x.press_id = d.id) then
    return jsonb_build_object('error', 'not-found');
  end if;
  if auth.uid() is not null and (public.ops_me()).id is distinct from d.team_member_id then
    return jsonb_build_object('error', 'not-found');
  end if;
  m := public.act_as(d.team_member_id);
  if m.id is null or not public.ops_granted('team.analytics', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_analysis) is distinct from 'object' or char_length(p_analysis::text) > 40000
     or jsonb_typeof(p_figures) is distinct from 'object' or char_length(p_figures::text) > 60000
     or char_length(btrim(coalesce(p_period, ''))) not between 1 and 80 then
    return jsonb_build_object('error', 'bad-analysis');
  end if;
  perform pg_advisory_xact_lock(hashtext('analytics_reads'));
  select coalesce(max(x.version), 0) + 1 into v_no from public.analytics_reads x;
  insert into public.analytics_reads (version, period, figures, analysis, model, press_id, created_by, scope_free)
  values (v_no, btrim(p_period), p_figures, p_analysis, left(nullif(btrim(coalesce(p_model, '')), ''), 80), d.id, m.id,
          public.client_scope_free('view'))
  returning * into a;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(m.name, m.email), 'team.changed', 'Analytics',
          'Analysis version ' || v_no || ' written with AI · ' || btrim(p_period));
  return public.analytics_read_row(a);
end $$;

grant execute on function public.analytics_read_save(uuid, text, jsonb, jsonb, text) to service_role;

create or replace function public.analytics_reads_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := public.client_scope_free('view');
  v_me  uuid := (public.ops_me()).id;
begin
  if not public.ops_granted('team.analytics', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- A version's figures are those its saver could see: one saved by a
  -- colleague who sees every client is read only by such a colleague, one
  -- saved from a narrower scope by its saver and by them (SECURITY LOWS F).
  return jsonb_build_object('versions', coalesce((select jsonb_agg(public.analytics_read_row(x) order by x.version desc)
    from (select * from public.analytics_reads a
           where v_all or (not a.scope_free and a.created_by = v_me)
           order by a.version desc limit 20) x), '[]'::jsonb));
end $$;

create or replace function public.quotation_invoice_link(p_actor uuid, p_id uuid, p_cycle int, p_kind text, p_bukku bigint, p_number text, p_amount numeric)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.act_as(p_actor);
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

revoke all on function public.quotation_invoice_link(uuid, uuid, integer, text, bigint, text, numeric) from public, anon, authenticated;

grant execute on function public.quotation_invoice_link(uuid, uuid, integer, text, bigint, text, numeric) to service_role;

create or replace function public.quotation_invoice_done(p_actor uuid, p_id uuid, p_cycle int, p_kind text, p_bukku bigint, p_number text, p_amount numeric)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.act_as(p_actor);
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
   where quotation_id = q.id and cycle = p_cycle and kind = p_kind and number is null and claimed_by = me.id;
  if found then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.billing', q.brand, q.ref || ' · ' ||
            case when p_kind = 'budget' then 'Advertising budget invoice ' else 'Invoice ' end ||
            v_num || ' created in Bukku as a draft · Month ' || p_cycle);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.quotation_invoice_done(uuid, uuid, integer, text, bigint, text, numeric) from public, anon, authenticated;

grant execute on function public.quotation_invoice_done(uuid, uuid, integer, text, bigint, text, numeric) to service_role;

create or replace function public.wa_send_begin(p_actor uuid, p_to_kind text, p_to uuid, p_purpose text, p_ref uuid, p_template text,
  p_lang text, p_category text, p_params jsonb, p_again boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     public.team_members := public.act_as(p_actor);
  p      jsonb;
  v_rc   jsonb;
  v_ref  uuid;
  v_tpl  text := coalesce(nullif(btrim(p_template), ''), '');
  v_id   uuid;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  p := public.wa_compose_prepare(p_to_kind, p_to, p_purpose, p_ref);
  if p ? 'error' then return p; end if;
  if v_tpl = '' then return jsonb_build_object('error', 'bad-request'); end if;
  -- the same message as wa_sent_recently reads it: a feedback request or a
  -- representative by its client, a plain message by its template,
  -- anything else its record
  v_ref := case when p_purpose in ('feedback', 'representative') then (p ->> 'client_id')::uuid
                when p_purpose = 'message' then null else p_ref end;
  -- one send at a time of one message to one person: a second press waits
  -- here until the first is filed, then reads it
  perform pg_advisory_xact_lock(hashtextextended('wa_send:' || p_to_kind || ':' || p_to::text || ':' || p_purpose || ':' ||
    coalesce(v_ref::text, '') || ':' || case when p_purpose = 'message' then v_tpl else '' end, 0));
  if exists (select 1 from public.wa_outbox x
              where x.to_kind = p_to_kind and x.to_id = p_to and x.purpose = p_purpose and x.state = 'sending'
                and x.ref_id is not distinct from v_ref and (p_purpose <> 'message' or x.template = v_tpl)
                and x.claimed_at > now() - interval '5 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  if not coalesce(p_again, false) then
    v_rc := public.wa_sent_recently(p_to_kind, p_to, p_purpose, p_ref, v_tpl);
    if coalesce((v_rc ->> 'recent')::boolean, false) then return jsonb_build_object('error', 'recent', 'recent', v_rc); end if;
  end if;
  insert into public.wa_outbox (purpose, to_number, to_name, template, lang, params, ref_kind, ref_id, client_id, state,
                                created_by, claimed_at, tries, to_kind, to_id, category)
  values (p_purpose, p ->> 'number', p ->> 'name', v_tpl, coalesce(nullif(btrim(p_lang), ''), 'en'),
          case when jsonb_typeof(p_params) = 'array' then p_params else '[]'::jsonb end,
          case p_purpose when 'report' then 'report' when 'creator' then 'option' when 'feedback' then 'client'
                         when 'representative' then 'client' when 'overdue' then 'client'
                         when 'approval' then p ->> 'ref_kind' when 'quotation' then 'quotation' when 'offer' then 'offer' end,
          case when p_purpose in ('report', 'creator', 'approval', 'quotation', 'offer', 'overdue') then p_ref
               when p_purpose in ('feedback', 'representative') then (p ->> 'client_id')::uuid end,
          (p ->> 'client_id')::uuid, 'sending', me.name, now(), 1, p_to_kind, p_to,
          nullif(lower(btrim(coalesce(p_category, ''))), ''))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

revoke all on function public.wa_send_begin(uuid, text, uuid, text, uuid, text, text, text, jsonb, boolean) from public, anon, authenticated;

grant execute on function public.wa_send_begin(uuid, text, uuid, text, uuid, text, text, text, jsonb, boolean) to service_role;

create or replace function public.wa_send_done(p_actor uuid, p_id uuid, p_ok boolean, p_wa_id text, p_error text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     public.team_members := public.act_as(p_actor);
  w      public.wa_outbox;
  p      jsonb;
  v_word text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into w from public.wa_outbox x
   where x.id = p_id and x.state = 'sending' and x.created_by_id = me.id and x.to_kind is not null for update;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.wa_outbox x
     set state = case when coalesce(p_ok, false) then 'sent'
                      when coalesce(p_error, '') like 'unknown:%' then 'unknown' else 'failed' end,
         wa_id = left(p_wa_id, 200), error = left(p_error, 500),
         sent_at = case when coalesce(p_ok, false) then now() end
   where x.id = w.id;
  if coalesce(p_ok, false) then
    p := public.wa_compose_prepare(w.to_kind, w.to_id, w.purpose,
           case when w.purpose in ('feedback', 'representative', 'message') then null else w.ref_id end);
    v_word := case w.purpose when 'report' then 'Report' when 'feedback' then 'Feedback request'
                             when 'creator' then 'Booking' when 'approval' then 'Approval reminder'
                             when 'quotation' then 'Quotation' when 'offer' then 'Letter of Offer'
                             when 'representative' then 'Representative introduction'
                             when 'overdue' then 'Overdue reminder' else 'Message' end;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'wa.sent', coalesce(p ->> 'subject', w.to_name),
            case when w.purpose = 'creator' then w.to_name || ' · Booking sent on WhatsApp'
                 else v_word || ' sent on WhatsApp to ' || coalesce(nullif(btrim(w.to_name), ''), 'the contact') end);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.wa_send_done(uuid, uuid, boolean, text, text) from public, anon, authenticated;

grant execute on function public.wa_send_done(uuid, uuid, boolean, text, text) to service_role;

create or replace function public.supplier_client_set(p_id uuid, p_client uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  s      public.suppliers;
  was_w  text;
  now_w  text;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into s from public.suppliers x where x.id = p_id for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- The client a supplier is filed under now is one the caller sees too.
  if s.client_id is not null
     and (not public.allowed('clients', 'view') or not public.client_seen(s.client_id, 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_client is not null then
    if not public.allowed('clients', 'view') then return jsonb_build_object('error', 'denied'); end if;
    if not exists (select 1 from public.clients c where c.id = p_client) or not public.client_seen(p_client, 'view') then
      return jsonb_build_object('error', 'no-client');
    end if;
  end if;
  if s.client_id is not distinct from p_client then return jsonb_build_object('ok', true); end if;
  select coalesce(c.client_code || ' · ', '') || c.name into was_w from public.clients c where c.id = s.client_id;
  select coalesce(c.client_code || ' · ', '') || c.name into now_w from public.clients c where c.id = p_client;
  update public.suppliers x set client_id = p_client, updated_at = now() where x.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', coalesce(s.name, s.code),
          s.code || ' · Client: ' || coalesce(was_w, 'not set') || ' → ' || coalesce(now_w, 'not set'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.client_entity_from_bukku(p_client uuid, p_contact bigint, p_code text, p_values jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_held uuid;
  v_add  jsonb;
  v_link jsonb;
begin
  if not public.billing_entity_may(p_client, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-contact'); end if;
  select case l.kind when 'entity' then l.record_id else public.client_main_entity(l.record_id) end
    into v_held
    from public.bukku_links l
   where l.contact_id = p_contact and l.kind in ('entity', 'client')
   order by (l.kind = 'entity') desc
   limit 1;
  if v_held is not null then
    return public.client_entity_add(p_client, v_held, null) || jsonb_build_object('held', true);
  end if;
  if exists (select 1 from public.bukku_links l where l.contact_id = p_contact) then
    return jsonb_build_object('error', 'taken');
  end if;
  v_add := public.client_entity_add(p_client, null, coalesce(p_values, '{}'::jsonb) - 'bill_contact_id');
  if v_add ? 'error' then return v_add; end if;
  v_link := public.bukku_link_only('entity', (v_add ->> 'id')::uuid, p_contact, p_code);
  if v_link ? 'error' then
    raise exception using errcode = 'P0001', message = 'bukku-link:' || (v_link ->> 'error');
  end if;
  return v_add;
exception when raise_exception then
  if sqlerrm like 'bukku-link:%' then return jsonb_build_object('error', substr(sqlerrm, 12)); end if;
  raise;
end $$;

create or replace function public.client_entity_add(p_client uuid, p_entity uuid default null, p_values jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_name  text;
  v_vals  jsonb;
  v_ent   uuid := p_entity;
  v_main  boolean;
  v_held  public.billing_entities;
begin
  if not public.billing_entity_may(p_client, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select x.name into v_name from public.clients x where x.id = p_client;
  if v_name is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_ent is not null then
    if not exists (select 1 from public.billing_entities e where e.id = v_ent) then
      return jsonb_build_object('error', 'not-found');
    end if;
    if not public.billing_entity_reached(v_ent) then
      return jsonb_build_object('error', 'denied');
    end if;
    if exists (select 1 from public.client_entities ce where ce.entity_id = v_ent and ce.client_id = p_client) then
      return jsonb_build_object('error', 'taken');
    end if;
  else
    v_vals := public.billing_entity_clean(p_values);
    if v_vals ? 'error' then return v_vals; end if;
    if v_vals ->> 'bill_contact_id' is not null and not exists (
         select 1 from public.client_contacts k
          where k.id = (v_vals ->> 'bill_contact_id')::uuid and k.client_id = p_client and k.archived_at is null) then
      return jsonb_build_object('error', 'bad-contact');
    end if;
    if length(regexp_replace(coalesce(v_vals ->> 'company_no', ''), '\D', '', 'g')) > 0 then
    -- One BRN is checked and taken at a time across every client, so two
    -- presses at once never make it twice (audit 2026-11-04).
    perform pg_advisory_xact_lock(hashtextextended('entity-brn:' || regexp_replace(v_vals ->> 'company_no', '\D', '', 'g'), 0));
      select * into v_held from public.billing_entities e
       where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = regexp_replace(v_vals ->> 'company_no', '\D', '', 'g')
       order by e.created_at limit 1;
      if v_held.id is not null then
        -- The entity is named only to a colleague who may reach it.
        if not public.billing_entity_reached(v_held.id) then return jsonb_build_object('error', 'brn-taken'); end if;
        return jsonb_build_object('error', 'brn-taken', 'entity',
                                  jsonb_build_object('id', v_held.id, 'legal_name', v_held.legal_name));
      end if;
    end if;
    insert into public.billing_entities (legal_name, company_no, company_no_old, tin, sst_no, bill_contact_id,
                                         finance_email, billing_address, created_by)
    values (v_vals ->> 'legal_name', v_vals ->> 'company_no', v_vals ->> 'company_no_old', v_vals ->> 'tin',
            v_vals ->> 'sst_no', (v_vals ->> 'bill_contact_id')::uuid, v_vals ->> 'finance_email',
            v_vals ->> 'billing_address', me.id)
    returning id into v_ent;
  end if;
  -- One first entity at a time for a client (audit 2026-10-30).
  perform 1 from public.clients x where x.id = p_client for update;
  v_main := not exists (select 1 from public.client_entities ce where ce.client_id = p_client and ce.is_main);
  insert into public.client_entities (client_id, entity_id, is_main, added_by) values (p_client, v_ent, v_main, me.id);
  update public.billing_entities e set orphan_of = null where e.id = v_ent and e.orphan_of is not null;
  if v_main then perform public.billing_entity_put(v_ent, p_client); end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.billing', v_name,
          case when p_entity is null then 'Billing entity added' else 'Billing entity added (already in the portal)' end
          || case when v_main then ' · primary' else '' end);
  return jsonb_build_object('ok', true, 'id', v_ent, 'main', v_main);
end $$;

create or replace function public.get_scripts(p_token text)
returns jsonb
language plpgsql security definer volatile set search_path = public as $$
declare
  v_lock integer;
  v_cl public.clients;
begin
  select * into v_cl from public.clients c
   where c.script_key = p_token and p_token is not null and public.portal_client_open(c.id);
  v_lock := public.key_try('script', v_cl.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if v_cl.id is null then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object(
    'client', jsonb_build_object('name', v_cl.name, 'logo_url', v_cl.logo_url),
    'scripts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'code', s.code, 'period', s.period, 'kind', s.kind,
               'title', s.title, 'reference_url', s.reference_url, 'platform', s.platform,
               'language', s.language, 'shoot_on', s.shoot_on, 'shoot_time', s.shoot_time,
               'venue', s.venue, 'duration_minutes', s.duration_minutes, 'cast_names', s.cast_names,
               'aspect', s.aspect, 'length_seconds', s.length_seconds, 'plan', s.plan,
               'context', s.context, 'vo', s.vo, 'remarks', s.remarks,
               'shared_at', s.shared_at, 'updated_at', s.updated_at,
               'scenes', coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'position', sc.position,
                                                     'visual', sc.visual, 'line', sc.line,
                                                     't_from', sc.t_from, 't_to', sc.t_to,
                                                     'shot_size', sc.shot_size, 'angle', sc.angle,
                                                     'camera_move', sc.camera_move, 'on_screen', sc.on_screen,
                                                     'sound', sc.sound,
                                                     -- the scene's picture: the small copies and the
                                                     -- drawing, never the stored file or who added it
                                                     'photo_thumb', sc.photo_thumb, 'ai_thumb', sc.ai_thumb,
                                                     'ai_frame', sc.ai_frame)
                                                     order by sc.position)
                                     from public.video_script_scenes sc where sc.script_id = s.id), '[]'::jsonb))
             order by s.period desc, s.seq)
        from public.video_scripts s
       where s.client_id = v_cl.id and s.status = 'shared'), '[]'::jsonb),
    'lang', public.client_lang(v_cl.id));
end $$;

create or replace function public.doc_code_of_key(p_kind text, p_id uuid, p_key text)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text;
  k text := btrim(coalesce(p_key, ''));
begin
  if p_id is null then return null; end if;
  if k = '' or public.is_team() then return public.doc_code_of(p_kind, p_id); end if;
  v := case p_kind
    when 'quotation' then (select x.doc_code from public.quotations x
                            where x.id = p_id and x.access_key = k and x.removed_at is null)
    when 'hiring'    then (select x.doc_code from public.hiring_docs x join public.hiring_candidates c on c.id = x.candidate_id
                            where x.id = p_id and c.link_key = lower(k) and x.sent_at is not null and x.state <> 'draft')
    when 'script'    then (select x.doc_code from public.video_scripts x join public.clients c on c.id = x.client_id
                            where x.id = p_id and c.script_key = k and x.status = 'shared' and public.portal_client_open(c.id))
  end;
  if v is null then return null; end if;
  return substr(v, 1, 4) || '-' || substr(v, 5, 4);
end $$;

create or replace function public.quote_opened(p_key text, p_device text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w public.quotations;
  q public.quotations;
  v_ip  text := nullif(public.request_ip(), '');
  v_dev text := public.seal_device(p_device);
  v_team boolean := false;
begin
  if not public.quote_throttle() then return jsonb_build_object('error', 'limit'); end if;
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  if public.is_team() then return jsonb_build_object('ok', true, 'kept', false); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if q.id is null or (q.source = 'website' and q.released_at is null) then
    return jsonb_build_object('ok', true, 'kept', false);
  end if;
  -- An opening from where a colleague copied this quotation's link in the
  -- last 30 days is the team's own, never the client's.
  v_team := v_ip is not null and exists (select 1 from public.quotation_link_copies c
              where c.quotation_id in (w.id, q.id) and c.ip = v_ip and c.at > now() - interval '30 days');
  -- A team's quotation reaches the client the first time its own link is
  -- opened by anyone but a colleague: it is sent out then, once. The
  -- quotation the key belongs to, never a revision still being made, nor
  -- one not proceeding.
  if w.source = 'console' and w.sent_out_at is null and w.status <> 'not_proceeding' and not v_team then
    update public.quotations set sent_out_at = now() where id = w.id and sent_out_at is null;
  end if;
  -- The confirmed revision the link shows is sent out with it, so its
  -- prices freeze and the stage reaches Proposal sent (review J5).
  if q.id <> w.id and q.source = 'console' and q.confirmed_at is not null and q.sent_out_at is null
     and q.status <> 'not_proceeding' and not v_team then
    update public.quotations set sent_out_at = now() where id = q.id and sent_out_at is null;
  end if;
  -- One opening an address in six hours, twenty in all, whatever device
  -- the page says it is (SECURITY LOWS F).
  if exists (select 1 from public.signing_steps s
              where s.doc_kind = 'quotation' and s.doc_id = q.id and s.step = 'opened'
                and s.at > now() - interval '6 hours'
                and s.ip is not distinct from v_ip)
     or (select count(*) from public.signing_steps s
          where s.doc_kind = 'quotation' and s.doc_id = q.id and s.step = 'opened'
            and s.ip is not distinct from v_ip) >= 20
     or (select count(*) from public.signing_steps s
          where s.doc_kind = 'quotation' and s.doc_id = q.id and s.step = 'opened') >= 100 then
    return jsonb_build_object('ok', true, 'kept', false);
  end if;
  insert into public.signing_steps (doc_kind, doc_id, step, ip, country, device)
  values ('quotation', q.id, 'opened', v_ip, nullif(public.request_country(), ''), v_dev);
  -- The same opening, kept once, is the Activity record's line.
  perform public.quote_activity(q, 'quotation.opened', q.ref || case when v_team then ' · Opened by the team' else '' end, q.contact);
  return jsonb_build_object('ok', true, 'kept', true);
end $$;

create or replace function public.ops_engagement_upsert(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.team_members;
  cid uuid;
  per text;
  eid uuid;
  k text;
  fresh boolean := false;
  prev public.ops_engagements;
  v_day integer;
  v_reports text[];
  v_was_day integer;
  v_new boolean := coalesce((p_payload ->> 'new')::boolean, false);
  v_line uuid;
begin
  p_payload := p_payload - 'new';
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;
  cid := (p_payload ->> 'client_id')::uuid;
  per := p_payload ->> 'period';
  -- A client the caller may not work on reads as none (SECURITY LOWS F).
  if cid is null or not exists (select 1 from public.clients where id = cid) or not public.client_seen(cid, 'work') then
    return jsonb_build_object('error', 'client-required');
  end if;
  if per is null or per !~ '^\d{4}-\d{2}$' then return jsonb_build_object('error', 'bad-period'); end if;
  if p_payload ? 'start_day' and (nullif(p_payload ->> 'start_day', '') is null
     or (p_payload ->> 'start_day') !~ '^\d{1,2}$' or (p_payload ->> 'start_day')::integer not between 1 and 28) then
    return jsonb_build_object('error', 'bad-start-day');
  end if;
  if p_payload ? 'reports' then
    if jsonb_typeof(p_payload -> 'reports') <> 'array' then return jsonb_build_object('error', 'bad-reports'); end if;
    select coalesce(array_agg(distinct x), '{}') into v_reports from jsonb_array_elements_text(p_payload -> 'reports') x;
    if not (v_reports <@ array['social', 'ads']::text[]) then return jsonb_build_object('error', 'bad-reports'); end if;
  end if;
  if nullif(p_payload ->> 'service_line_id', '') is not null then
    if (p_payload ->> 'service_line_id') !~ '^[0-9a-fA-F-]{36}$' then return jsonb_build_object('error', 'bad-line'); end if;
    v_line := (p_payload ->> 'service_line_id')::uuid;
    if not exists (select 1 from public.client_services s
                    where s.id = v_line and s.client_id = cid and s.archived_at is null) then
      return jsonb_build_object('error', 'bad-line');
    end if;
  end if;

  select e.id into eid from public.ops_engagements e where e.client_id = cid and e.period = per;
  /* New month never edits a month the client holds (2026-10-22, WRK-1). */
  if eid is not null and v_new then return jsonb_build_object('error', 'exists', 'period', per); end if;
  if eid is null then
    select * into prev from public.ops_engagements o
     where o.client_id = cid and o.period < per order by o.period desc limit 1;
    v_day := coalesce((p_payload ->> 'start_day')::integer, prev.start_day, 1);
    v_reports := coalesce(v_reports, prev.reports, '{}');
    insert into public.ops_engagements (client_id, period, manager_id, planned_count, drive_url, created_by,
                                        reports, start_day, service_line_id)
    values (cid, per, coalesce((p_payload ->> 'manager_id')::uuid, m.id),
            coalesce((p_payload ->> 'planned_count')::integer, 0),
            nullif(p_payload ->> 'drive_url', ''), m.id, v_reports, v_day, v_line)
    on conflict (client_id, period) do nothing
    returning id into eid;
    /* Somebody else made it between the read and the write: theirs stands. */
    if eid is null then
      if v_new then return jsonb_build_object('error', 'exists', 'period', per); end if;
      select e.id into eid from public.ops_engagements e where e.client_id = cid and e.period = per;
    else
      fresh := true;
    end if;
  end if;
  if fresh then
    if not exists (select 1 from public.ops_engagements o where o.client_id = cid and o.id <> eid) then
    foreach k in array array['onboarding', 'pre_ads'] loop
      insert into public.ops_engagement_checks (engagement_id, key) values (eid, k)
      on conflict do nothing;
    end loop;
    end if;
    perform public.ops_engagement_log(eid, 'created', p_payload - 'client_id');
  else
    if not public.ops_may_see_engagement(eid) then return jsonb_build_object('error', 'denied'); end if;
    /* Asked for with nothing to change, the month is answered as it stands:
       a task made for a month joins it without editing it. */
    if (p_payload - 'client_id' - 'period') = '{}'::jsonb then
      return public.ops_engagement_json(eid) || jsonb_build_object('created', false);
    end if;
    select o.start_day into v_was_day from public.ops_engagements o where o.id = eid;
    update public.ops_engagements set
      manager_id = coalesce((p_payload ->> 'manager_id')::uuid, manager_id),
      planned_count = coalesce((p_payload ->> 'planned_count')::integer, planned_count),
      drive_url = case when p_payload ? 'drive_url' then nullif(p_payload ->> 'drive_url', '') else drive_url end,
      reports = coalesce(v_reports, reports),
      start_day = coalesce((p_payload ->> 'start_day')::integer, start_day),
      service_line_id = case when p_payload ? 'service_line_id' then v_line else service_line_id end,
      updated_at = now(), version = version + 1
    where id = eid;
    perform public.ops_engagement_log(eid, 'edited', p_payload - 'client_id' - 'period');
  end if;
  perform public.ops_engagement_sync_reports(eid,
    v_was_day is not null and v_was_day is distinct from (select o.start_day from public.ops_engagements o where o.id = eid));
  return public.ops_engagement_json(eid) || jsonb_build_object('created', fresh);
end $$;

create or replace function public.ops_scope_error(p_scope text, p_client uuid)
returns text
language plpgsql stable as $$
declare st text;
begin
  if p_scope = 'internal' then
    return case when p_client is not null and not public.client_seen(p_client, 'work') then 'client-scope' end;
  end if;
  if p_scope not in ('client', 'lead') then return 'bad-scope'; end if;
  if p_client is null then return 'client-required'; end if;
  select stage into st from public.clients where id = p_client;
  if st is null then return 'client-required'; end if;
  if p_scope = 'client' and st not in ('active', 'paused', 'past') then return 'client-not-active'; end if;
  if p_scope = 'lead' and st not in ('lead', 'contacted', 'proposal') then return 'not-a-lead'; end if;
  if not public.client_seen(p_client, 'work') then return 'client-scope'; end if;
  return null;
end $$;

create or replace function public.ops_create_task(p_payload jsonb, p_idem text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m     public.team_members;
  tpl   public.ops_task_templates;
  fam   public.ops_template_variants;
  byfmt boolean := false;
  wf    uuid;
  tid   uuid;
  owner uuid;
  publish timestamptz;
  fd    timestamptz;
  fin   timestamptz;
  item  jsonb;
  i     integer := 0;
  scope text;
  ttype text;
  cid   uuid;
  bad   text;
  descr text;
  period text;
  cper  text;
  week  integer;
  seq   integer;
  code  text;
  title text;
  first_stage text;
  wkey  text;
  base  timestamptz;
  eng   public.ops_engagements;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;

  -- The same press twice is one task, two presses at once included: the
  -- key's lock is taken before it is looked up (audit 2026-11-15).
  if p_idem is not null then
    perform pg_advisory_xact_lock(hashtext('ops_create_task:' || p_idem));
    select id into tid from public.ops_tasks where idem_key = p_idem;
    if tid is not null then return public.ops_task_json(tid); end if;
  end if;

  scope := coalesce(p_payload ->> 'scope', 'client');
  cid := (p_payload ->> 'client_id')::uuid;
  /* A task linked to a month's engagement takes the client from it: the
     person names the month once and the client comes with it. */
  if (p_payload ->> 'engagement_id') is not null then
    select * into eng from public.ops_engagements where id = (p_payload ->> 'engagement_id')::uuid;
    -- A month the caller sees, and the task's own client's (SECURITY LOWS F).
    if eng.id is null or not public.ops_may_see_engagement(eng.id)
       or (cid is not null and cid is distinct from eng.client_id) then
      return jsonb_build_object('error', 'not-found');
    end if;
    if cid is null then cid := eng.client_id; scope := 'client'; end if;
  end if;
  bad := public.ops_scope_error(scope, cid);
  if bad is not null then return jsonb_build_object('error', bad); end if;

  ttype := coalesce(p_payload ->> 'task_type', 'adhoc');
  if ttype not in ('engagement', 'adhoc', 'goodwill', 'special') then
    return jsonb_build_object('error', 'bad-task-type');
  end if;

  /* The description is the team's to edit and may start blank on a task that
     carries a code; a task with no code is named by its description alone, so
     there it is required. `title` is accepted from older callers as the
     description. */
  descr := nullif(btrim(coalesce(p_payload ->> 'content_desc', p_payload ->> 'title', '')), '');

  if (p_payload ->> 'template_id') is not null then
    select * into tpl from public.ops_task_templates
     where id = (p_payload ->> 'template_id')::uuid;
    descr := coalesce(descr, nullif(btrim(coalesce(tpl.default_title, tpl.name, '')), ''));
  end if;
  /* No template named: the family that owns the chosen format fills the task
     (its checklist, complexity, draft and final offsets, owner) and the
     format's own variant its hours (TEMPLATE FAMILIES, 2026-09-28). */
  if tpl.id is null and nullif(p_payload ->> 'deliverable_type', '') is not null then
    select v.* into fam from public.ops_template_variants v
      join public.ops_task_templates t on t.id = v.template_id and t.active
     where v.format = p_payload ->> 'deliverable_type';
    if fam.id is not null then
      select * into tpl from public.ops_task_templates where id = fam.template_id;
      byfmt := true;
    end if;
  end if;
  /* New work goes on the content workflow. A caller may still name another
     (a template's own, or one somebody adds), and a task already on a retired
     workflow is never moved. */
  wf := coalesce((p_payload ->> 'workflow_id')::uuid,
                 (select id from public.ops_workflows where key = p_payload ->> 'workflow_key' and active),
                 case when byfmt then null else tpl.workflow_id end,
                 (select id from public.ops_workflows where key = 'content' and active),
                 (select id from public.ops_workflows where active order by created_at limit 1));
  if wf is null then return jsonb_build_object('error', 'workflow-required'); end if;
  select key into first_stage from public.ops_workflow_stages
   where workflow_id = wf order by position limit 1;
  select key into wkey from public.ops_workflows where id = wf;

  publish := (p_payload ->> 'publish_at')::timestamptz;
  fd := coalesce((p_payload ->> 'first_draft_due_at')::timestamptz,
        case when publish is not null and tpl.first_draft_offset_business_days is not null
             then public.ops_add_business_days(publish, -tpl.first_draft_offset_business_days)
             when tpl.first_draft_offset_business_days is not null
             then public.ops_add_business_days(now(), tpl.first_draft_offset_business_days)
        end);
  /* A template's due date is a number of calendar days from the day the
     work is made for (the base date the caller names, else today). */
  base := coalesce((p_payload ->> 'base_date')::timestamptz, now());
  fin := coalesce((p_payload ->> 'final_due_at')::timestamptz,
        case when tpl.due_offset_days is not null and not byfmt
             then ((base at time zone public.agency_tz())::date + tpl.due_offset_days)::timestamp at time zone 'UTC'
             when publish is not null and tpl.final_offset_business_days is not null
             then public.ops_add_business_days(publish, -tpl.final_offset_business_days)
             when tpl.final_offset_business_days is not null
             then public.ops_add_business_days(now(), tpl.final_offset_business_days)
        end);
  /* Dates a person typed stand as typed, and a date left blank stays blank:
     nothing is worked out from a template's offsets (the user, 2026-10-05). */
  if coalesce((p_payload ->> 'dates_as_given')::boolean, false) then
    fd := (p_payload ->> 'first_draft_due_at')::timestamptz;
    fin := (p_payload ->> 'final_due_at')::timestamptz;
  end if;
  if fd is not null and fin is not null and not public.ops_due_order_ok(fd, fin) then
    return jsonb_build_object('error', 'draft-not-before-final');
  end if;

  /* The name. The month is the content month (the scheduled publish date's,
     else the one the caller names, else this one); the week is the planned
     publishing week, chosen by the caller and prefilled by the page from the
     date; the running number is the client's for the month. Generated once,
     under the lock, and never rewritten: a publish date that moves later
     leaves the name as it was, because the name is a label and not a fact
     about the date. */
  if wkey = 'task' then
    /* An everyday task is named by what it is. It carries no content code,
       because the code numbers a client's deliverables for the month and a
       task is not one; the content month is kept where it is known, so the
       task can be grouped with the month it belongs to. */
    if descr is null then return jsonb_build_object('error', 'title-required'); end if;
    title := descr;
    period := coalesce(nullif(p_payload ->> 'code_period', ''), eng.period);
  elsif scope <> 'internal' then
    period := coalesce(nullif(p_payload ->> 'code_period', ''),
                       case when publish is not null then to_char(publish, 'YYYY-MM') end,
                       to_char((now() at time zone public.agency_tz())::date, 'YYYY-MM'));
    if period !~ '^\d{4}-\d{2}$' then return jsonb_build_object('error', 'bad-period'); end if;
    /* A client's deliverable belongs to a month the team has planned: one
       that exists, is still open, and has its content meeting set or marked
       not applicable. The same three refusals Bulk add gives. */
    if scope = 'client' then
      cper := period;
      if eng.id is null or eng.period <> cper then
        select * into eng from public.ops_engagements x where x.client_id = cid and x.period = cper;
      end if;
      if eng.id is null then return jsonb_build_object('error', 'no-month'); end if;
      if eng.status in ('completed', 'cancelled') then return jsonb_build_object('error', 'month-closed'); end if;
      if eng.meeting_at is null and not eng.meeting_na then
        return jsonb_build_object('error', 'month-not-confirmed');
      end if;
    end if;
    week := coalesce((p_payload ->> 'code_week')::integer,
                     case when publish is not null
                          then least(5, ((extract(day from publish)::integer - 1) / 7) + 1) end,
                     1);
    if week < 1 or week > 5 then return jsonb_build_object('error', 'bad-week'); end if;
    seq := public.ops_next_seq(cid, period);
    code := public.ops_code_of(period, week, seq);
    title := btrim(code || ' ' || coalesce(descr, ''));
  else
    if descr is null then return jsonb_build_object('error', 'title-required'); end if;
    title := descr;
  end if;

  insert into public.ops_tasks (
    scope, client_id, campaign_id, batch_id, source_type, source_id, template_id,
    workflow_id, stage_key, title, description, remarks, deliverable_type,
    language_codes, priority_level, complexity, estimate_minutes, publish_at,
    original_first_draft_due_at, current_first_draft_due_at,
    original_final_due_at, current_final_due_at, created_by, idem_key,
    legacy_source, legacy_key, data_quality,
    task_type, code, code_period, code_week, code_seq, content_desc,
    engagement_id, manager_id, parent_task_id)
  values (
    scope, cid,
    (p_payload ->> 'campaign_id')::uuid,
    (p_payload ->> 'batch_id')::uuid,
    p_payload ->> 'source_type',
    (p_payload ->> 'source_id')::uuid,
    tpl.id, wf, coalesce(first_stage, 'intake'),
    title, p_payload ->> 'description', p_payload ->> 'remarks',
    coalesce(p_payload ->> 'deliverable_type', tpl.deliverable_type, 'other'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(
               coalesce(p_payload -> 'language_codes', '[]'::jsonb)) x), '{}'),
    coalesce((p_payload ->> 'priority_level')::smallint, 3),
    coalesce(p_payload ->> 'complexity', tpl.default_complexity),
    coalesce((p_payload ->> 'estimate_minutes')::integer, fam.estimate_minutes, tpl.default_estimate_minutes),
    publish, fd, fd, fin, fin, m.id, p_idem,
    p_payload ->> 'legacy_source', p_payload ->> 'legacy_key',
    coalesce(p_payload ->> 'data_quality', 'complete'),
    ttype, code, period, week, seq, descr,
    coalesce(eng.id, (p_payload ->> 'engagement_id')::uuid),
    coalesce((p_payload ->> 'manager_id')::uuid, m.id),
    (p_payload ->> 'parent_task_id')::uuid)
  returning id into tid;

  /* Every task has an owner from the moment it exists: the one named, the
     template's, or else whoever made it. */
  owner := coalesce((p_payload ->> 'owner_id')::uuid, tpl.default_owner_id, m.id);
  if owner is not null then
    insert into public.ops_task_assignees (task_id, team_member_id, responsibility, assigned_by)
    values (tid, owner, 'owner', m.id);
    perform public.ops_log(tid, 'assignment_changed', null,
      jsonb_build_object('owner_id', owner), '{}'::jsonb);
  end if;
  if (p_payload ->> 'reviewer_id') is not null then
    insert into public.ops_task_assignees (task_id, team_member_id, responsibility, assigned_by)
    values (tid, (p_payload ->> 'reviewer_id')::uuid, 'reviewer', m.id);
  end if;

  -- The template's checklist, or the one the caller hands over (a duplicate
  -- carries its source's labels, unticked), in the order stated.
  for item in select * from jsonb_array_elements(
      coalesce(p_payload -> 'checklist', tpl.checklist, '[]'::jsonb)) loop
    i := i + 1;
    insert into public.ops_task_checklist_items (task_id, label, position)
    values (tid, item #>> '{}', i);
  end loop;

  if (p_payload -> 'video') is not null then
    insert into public.ops_video_details (
      task_id, output_duration_seconds, footage_duration_seconds,
      subtitle_required, motion_graphics_required, aspect_ratios,
      script_ready, footage_ready, shoot_required, shoot_at, variant_count)
    values (tid,
      ((p_payload -> 'video') ->> 'output_duration_seconds')::integer,
      ((p_payload -> 'video') ->> 'footage_duration_seconds')::integer,
      coalesce(((p_payload -> 'video') ->> 'subtitle_required')::boolean, false),
      coalesce(((p_payload -> 'video') ->> 'motion_graphics_required')::boolean, false),
      coalesce((select array_agg(x) from jsonb_array_elements_text(
                 coalesce((p_payload -> 'video') -> 'aspect_ratios', '[]'::jsonb)) x), '{}'),
      ((p_payload -> 'video') ->> 'script_ready')::boolean,
      ((p_payload -> 'video') ->> 'footage_ready')::boolean,
      coalesce(((p_payload -> 'video') ->> 'shoot_required')::boolean, false),
      ((p_payload -> 'video') ->> 'shoot_at')::timestamptz,
      coalesce(((p_payload -> 'video') ->> 'variant_count')::integer, 1));
  end if;

  perform public.ops_log(tid, 'task_created', null,
    jsonb_build_object('title', title, 'code', code,
                       'first_draft_due_at', fd, 'final_due_at', fin),
    case when (p_payload ->> 'duplicated_from') is null then '{}'::jsonb
         else jsonb_build_object('duplicated_from', p_payload ->> 'duplicated_from') end);
  return public.ops_task_json(tid);
end $$;

create or replace function public.ops_link_record(
  p_task uuid, p_type text, p_ref uuid, p_version integer default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me  public.team_members;
  v_t   public.ops_tasks;
  v_ref jsonb;
  v_l   public.ops_task_links;
begin
  v_me := public.ops_me();
  if v_me.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.ops_may_see_task(p_task) then return jsonb_build_object('error', 'denied'); end if;
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_type is null or p_type not in ('campaign', 'set') then
    return jsonb_build_object('error', 'bad-kind');
  end if;
  select * into v_t from public.ops_tasks where id = p_task for update;
  if v_t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_version is not null and p_version <> v_t.version then
    return jsonb_build_object('error', 'stale', 'task', public.ops_task_json(p_task));
  end if;
  v_ref := public.ops_ref_of(p_type, p_ref);
  -- A record the caller may not open reads as missing (SECURITY LOWS F).
  if v_ref is null
     or not public.allowed(case p_type when 'campaign' then 'campaigns' else 'review' end, 'view')
     or not public.client_seen((v_ref->>'client_id')::uuid, 'view') then
    return jsonb_build_object('error', 'record-not-found');
  end if;
  if v_t.client_id is null or (v_ref->>'client_id') is null
     or (v_ref->>'client_id')::uuid <> v_t.client_id then
    return jsonb_build_object('error', 'other-client');
  end if;
  select * into v_l from public.ops_task_links k
   where k.task_id = p_task and k.ref_type = p_type and k.ref_id = p_ref and k.archived_at is null
   limit 1;
  if v_l.id is not null then
    return jsonb_build_object('link_id', v_l.id, 'already', true, 'task', public.ops_task_json(p_task));
  end if;

  insert into public.ops_task_links (task_id, kind, label, url, created_by, ref_type, ref_id)
  values (p_task, 'record', v_ref->>'title', v_ref->>'url', v_me.id, p_type, p_ref)
  returning * into v_l;
  update public.ops_tasks set version = version + 1, updated_at = now() where id = p_task;
  perform public.ops_ref_file(v_l, 'linked');
  return jsonb_build_object('link_id', v_l.id, 'task', public.ops_task_json(p_task));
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
  -- The record is joined only where one of its contacts holds the same
  -- email and number too; the registration and brand alone mark it as
  -- matching (SECURITY LOWS F).
  select c.* into v_c from public.clients c
    join public.client_entities ce on ce.client_id = c.id
    join public.billing_entities e on e.id = ce.entity_id
   where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     and public.quote_brand_key(c.name) = v_key
     and exists (select 1 from public.client_contacts k
                  where k.client_id = c.id and k.archived_at is null and lower(k.email) = v_email
                    and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone)))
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

create or replace function public.client_brand_save(p_id uuid, p_client uuid, p_name text, p_active boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  b public.client_brands;
  v_client text;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.client_seen(p_client, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select c.name into v_client from public.clients c where c.id = p_client;
  if v_client is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_name is null or char_length(v_name) > 120 then return jsonb_build_object('error', 'bad-name'); end if;
  select * into b from public.client_brands x where x.client_id = p_client and lower(btrim(x.name)) = lower(v_name)
     and x.id is distinct from p_id for update;
  if b.id is not null and (b.removed_at is null or p_id is not null) then
    return jsonb_build_object('error', 'taken');
  end if;
  if b.id is not null then
    update public.client_brands set removed_at = null, removed_by = null, name = v_name, active = coalesce(p_active, true),
           updated_at = now() where id = b.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.brand', v_client, 'White label brand restored: ' || v_name);
    return jsonb_build_object('ok', true, 'id', b.id);
  end if;
  if p_id is null then
    insert into public.client_brands (client_id, name, active) values (p_client, v_name, coalesce(p_active, true))
    returning id into v_id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.brand', v_client, 'White label brand added: ' || v_name);
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  select * into b from public.client_brands where id = p_id and client_id = p_client and removed_at is null for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if b.name = v_name and b.active = coalesce(p_active, b.active) then return jsonb_build_object('ok', true, 'id', b.id); end if;
  update public.client_brands set name = v_name, active = coalesce(p_active, b.active), updated_at = now() where id = p_id;
  if b.name <> v_name then
    perform set_config('adspace.sm_fn', 'on', true);
    update public.sm_reports set brand_name = v_name where brand_id = p_id and status <> 'published';
    perform set_config('adspace.sm_fn', 'off', true);
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client, concat_ws(' · ',
    case when b.name <> v_name then 'White label brand: ' || b.name || ' → ' || v_name end,
    case when b.active <> coalesce(p_active, b.active)
         then 'White label brand ' || v_name || (case when p_active then ': inactive → active' else ': active → inactive' end) end));
  return jsonb_build_object('ok', true, 'id', b.id);
end $$;

create or replace function public.client_brand_remove(p_id uuid, p_restore boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  b public.client_brands;
  v_client text;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into b from public.client_brands where id = p_id for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(b.client_id, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if (b.removed_at is not null) = not coalesce(p_restore, false) then return jsonb_build_object('ok', true); end if;
  if coalesce(p_restore, false) and exists (select 1 from public.client_brands x where x.client_id = b.client_id
       and x.id <> b.id and x.removed_at is null and lower(btrim(x.name)) = lower(btrim(b.name))) then
    return jsonb_build_object('error', 'taken');
  end if;
  select c.name into v_client from public.clients c where c.id = b.client_id;
  if coalesce(p_restore, false) then
    update public.client_brands set removed_at = null, removed_by = null, updated_at = now() where id = p_id;
  else
    update public.client_brands set removed_at = now(), removed_by = me.id, updated_at = now() where id = p_id;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client,
    'White label brand ' || case when coalesce(p_restore, false) then 'restored: ' else 'removed: ' end || b.name);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.client_brand_delete(p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  b public.client_brands;
  v_client text;
  n int;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into b from public.client_brands where id = p_id for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(b.client_id, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(b.name)) then return jsonb_build_object('error', 'mismatch'); end if;
  select count(*) into n from public.sm_reports r where r.brand_id = b.id;
  if n > 0 then return jsonb_build_object('error', 'in-use', 'reports', n); end if;
  select c.name into v_client from public.clients c where c.id = b.client_id;
  delete from public.client_brands where id = b.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client, 'White label brand deleted: ' || b.name);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.campaigns_state_clock()
returns trigger
language plpgsql
as $$
begin
  -- The log is the database's own stamp: a colleague's write never
  -- supplies it (SECURITY LOWS F); a backfill run by the owner still may.
  if tg_op = 'INSERT' then
    if auth.uid() is not null or new.state_log is null or jsonb_array_length(new.state_log) = 0 then
      new.state_log := jsonb_build_array(
        jsonb_build_object('state', new.state, 'at', coalesce(new.created_at, now())));
    end if;
    return new;
  end if;
  if auth.uid() is not null then new.state_log := coalesce(old.state_log, '[]'::jsonb); end if;
  if new.state is distinct from old.state then
    new.state_log := coalesce(old.state_log, '[]'::jsonb) ||
      jsonb_build_array(jsonb_build_object('state', new.state, 'at', now()));
  end if;
  return new;
end $$;

create or replace function public.sm_report_keep_file(p_version uuid, p_key text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v public.sm_report_versions;
  v_client uuid;
begin
  if me.id is null or not public.allowed('reports', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v from public.sm_report_versions where id = p_version for update;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- The copy kept as sent is filed by the version's publisher, or Manage.
  if v.published_by_id is distinct from me.id and not public.allowed('reports', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  select r.client_id into v_client from public.sm_reports r where r.id = v.report_id;
  if v_client is null or not public.client_seen(v_client, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if v.file_key is not null and v.file_at >= v.published_at then
    return jsonb_build_object('ok', true, 'kept', true, 'key', v.file_key);
  end if;
  if coalesce(p_key, '') !~ ('^private/' || v_client::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$') then
    return jsonb_build_object('error', 'bad-key');
  end if;
  perform set_config('adspace.keep_file', 'on', true);
  update public.sm_report_versions set file_key = p_key, file_at = now(), file_by = me.name where id = v.id;
  perform set_config('adspace.keep_file', 'off', true);
  return jsonb_build_object('ok', true, 'key', p_key);
end $$;

create or replace function public.checklist_prefill(p_client uuid, p_kind text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c public.clients;
  q text;
  sw jsonb;
  j text := E'\n';
  v_brand boolean := public.allowed('clients.brand', 'view');
begin
  select * into c from public.clients where id = p_client;
  if c.id is null or p_kind <> 'pre_ads' then return '{}'::jsonb; end if;
  select x.ref into q from public.quotations x
   where x.client_id = p_client and x.removed_at is null order by x.issued_at desc limit 1;
  select b.analysis->'swot' into sw from public.brand_analyses b
   where b.client_id = p_client and b.confirmed_at is not null order by b.version desc limit 1;
  return jsonb_strip_nulls(jsonb_build_object(
    -- The registered name is Billing's, and a quotation Quotations' (audit S4):
    -- each is prefilled only for a reader who may open it.
    'details.entity', nullif(coalesce(case when public.allowed('clients.billing', 'view') or public.register_may('client', 'work')
                                           then nullif(btrim(c.legal_name), '') end, c.name), ''),
    'details.quotation', case when public.allowed('clients.quotes', 'view') then q end,
    -- Brand's own reading, for a reader who may open Brand.
    'competitors.direct', case when v_brand then nullif(btrim(coalesce(c.brief->>'competitors', '')), '') end,
    'competitors.strength', case when v_brand then nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(sw->'strengths', '[]'::jsonb))), j), '') end,
    'competitors.weakness', case when v_brand then nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(sw->'weaknesses', '[]'::jsonb))), j), '') end,
    'competitors.opportunities', case when v_brand then nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(sw->'opportunities', '[]'::jsonb))), j), '') end,
    'competitors.threats', case when v_brand then nullif(array_to_string(array(select jsonb_array_elements_text(coalesce(sw->'threats', '[]'::jsonb))), j), '') end));
end $$;

create or replace function public.clients_stage_log_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n_old int := jsonb_array_length(coalesce(old.stage_log, '[]'::jsonb));
begin
  -- Work may only add to the stage history: every entry before stands as it
  -- was; anything else is Manage's (SECURITY LOWS F).
  if auth.uid() is not null
     and (jsonb_array_length(coalesce(new.stage_log, '[]'::jsonb)) < n_old
          or exists (select 1 from generate_series(0, n_old - 1) i
                      where (new.stage_log -> i) is distinct from (old.stage_log -> i)))
     and not public.allowed('clients', 'manage') then
    raise exception 'stage-log' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.sm_report_thumbs(p_report uuid, p_keys text[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_client uuid;
  v_snap   text[];
  v_pre    text;
  v_ok     text[];
begin
  if auth.jwt() ->> 'email' is null then return jsonb_build_object('error', 'not-signed-in'); end if;
  if coalesce(array_length(p_keys, 1), 0) = 0 or array_length(p_keys, 1) > 400 then
    return jsonb_build_object('error', 'bad-keys');
  end if;
  select r.client_id into v_client from public.sm_reports r where r.id = p_report;
  if v_client is null then return jsonb_build_object('error', 'not-found'); end if;
  v_pre := 'private/' || v_client::text || '/thumbs/';
  -- Each version's pictures read once, never once a key asked.
  select coalesce(array_agg(distinct m[1]), '{}') into v_snap
    from public.sm_report_versions v,
         regexp_matches(v.snapshot::text, '"(private/[0-9a-f-]{36}/thumbs/[0-9a-f-]{36}\.jpg)"', 'g') m
   where v.report_id = p_report
     and (public.is_team() or (v.withdrawn_at is null and v.published_at is not null));
  if public.is_team() then
    if not (public.allowed('reports', 'view') or public.allowed('clients', 'view'))
       or not public.client_seen(v_client, 'view') then
      return jsonb_build_object('error', 'not-found');
    end if;
    select coalesce(array_agg(distinct k), '{}') into v_ok
      from unnest(p_keys) k
     where left(k, length(v_pre)) = v_pre
       and k ~ '^private/[0-9a-f-]{36}/thumbs/[0-9a-f-]{36}\.jpg$'
       and (exists (select 1 from public.sm_report_posts q where q.report_id = p_report and q.thumb_data = k)
         or exists (select 1 from public.sm_report_ads a where a.report_id = p_report and a.thumb_data = k)
         or k = any (v_snap));
  elsif v_client in (select public.portal_clients()) then
    select coalesce(array_agg(distinct k), '{}') into v_ok
      from unnest(p_keys) k
     where left(k, length(v_pre)) = v_pre
       and k ~ '^private/[0-9a-f-]{36}/thumbs/[0-9a-f-]{36}\.jpg$'
       and k = any (v_snap);
  else
    return jsonb_build_object('error', 'not-found');
  end if;
  return jsonb_build_object('client', v_client, 'keys', to_jsonb(v_ok));
end $$;

create or replace function public.client_details_state(p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me   public.team_members := public.ops_me();
  v_f  public.client_detail_forms;
  work boolean;
begin
  if me.id is null or not public.allowed('clients.billing', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not public.client_seen(p_client, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  work := public.allowed('clients.billing', 'work') and public.client_seen(p_client, 'work');
  select * into v_f from public.client_detail_forms f
   where f.client_id = p_client and f.voided_at is null
   order by f.created_at desc limit 1;
  if v_f.id is null then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'form', jsonb_strip_nulls(jsonb_build_object(
    'id', v_f.id,
    'key', case when work and v_f.submitted_at is null and v_f.expires_at > now() then v_f.access_key end,
    'state', case when v_f.used_at is not null then 'used' when v_f.submitted_at is not null then 'submitted'
                  when v_f.expires_at <= now() then 'expired' else 'open' end,
    'created_at', v_f.created_at, 'expires_at', v_f.expires_at,
    'submitted_at', v_f.submitted_at, 'used_at', v_f.used_at, 'request_ref', v_f.request_ref,
    'answers', case when v_f.submitted_at is not null then v_f.answers end)));
end $$;

create or replace function public.whom_ids()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n     jsonb := to_jsonb(new);
  o     jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  p     jsonb := '{}'::jsonb;
  me    public.team_members;
  got   boolean := false;
  i     int := 0;
  v     text;
  vid   text;
  named boolean;
begin
  -- A "by whom" id is the caller's: a colleague's write keeps one it gives
  -- only where it is their own, and an id moved alone is held to the name
  -- beside it; the database's own writes (a backfill, a scheduled job, the
  -- service) keep theirs (SECURITY LOWS F).
  while i < tg_nargs loop
    v := nullif(btrim(coalesce(n ->> tg_argv[i], '')), '');
    vid := n ->> tg_argv[i + 1];
    named := tg_op = 'INSERT' or (n ->> tg_argv[i]) is distinct from (o ->> tg_argv[i]);
    if tg_op = 'UPDATE' and not named and vid is not distinct from (o ->> tg_argv[i + 1]) then
      null;
    elsif v is null then
      p := p || jsonb_build_object(tg_argv[i + 1], null);
    else
      if not got then me := public.ops_me(); got := true; end if;
      if vid is not null and (tg_op = 'INSERT' or not named) and (me.id is null or vid = me.id::text) then
        null;
      else
        p := p || jsonb_build_object(tg_argv[i + 1],
          case when me.id is not null and (v is not distinct from btrim(me.name) or lower(v) is not distinct from lower(me.email))
               then me.id end);
      end if;
    end if;
    i := i + 2;
  end loop;
  if p <> '{}'::jsonb then new := jsonb_populate_record(new, p); end if;
  return new;
end $$;

create or replace function public.supplier_email_fill(p_text text, p_values jsonb)
returns text
language plpgsql stable set search_path = public as $$
declare
  t text := coalesce(p_text, '');
  k text;
  v jsonb := public.agency_fields() || coalesce(p_values, '{}'::jsonb);
begin
  for k in select jsonb_object_keys(v) loop
    if coalesce(v->>k, '') <> '' then
      -- the field's name read as words, never as a pattern
      t := regexp_replace(t, '\{\s*' || replace(regexp_replace(k, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'), ' ', '\s+') || '\s*\}',
                          replace(v->>k, E'\\', E'\\\\'), 'gi');
    end if;
  end loop;
  return t;
end $$;

create or replace function public.email_words(p_subject text, p_body text, p_values jsonb)
returns jsonb
language sql stable security definer set search_path = public as $$
  -- A preview's words held to an email's size: a subject of 300, a body
  -- of 20,000 and 60 fields, each named in 60 (SECURITY LOWS F).
  select case when (public.ops_me()).id is null then jsonb_build_object('error', 'denied')
    when char_length(coalesce(p_subject, '')) > 300 or char_length(coalesce(p_body, '')) > 20000
      or (jsonb_typeof(p_values) = 'object' and ((select count(*) from jsonb_object_keys(p_values)) > 60
          or exists (select 1 from jsonb_object_keys(p_values) k where char_length(k) > 60)))
      then jsonb_build_object('error', 'too-long')
    else jsonb_build_object(
    'subject', btrim(regexp_replace(public.supplier_email_fill(p_subject, p_values), '\s+', ' ', 'g')),
    'body', btrim(replace(public.supplier_email_fill(p_body, p_values), E'\r', ''))) end $$;

create or replace function public.feedback_mail_words(p_client uuid, p_kind text, p_channel text, p_contact uuid, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_t   public.feedback_email_templates;
  v_zh  boolean;
  v_url text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('quick', 'review') or p_channel is null or p_channel not in ('email', 'whatsapp') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if p_contact is not null then
    select * into v_ct from public.client_contacts k where k.id = p_contact and k.client_id = p_client;
  else
    select * into v_ct from public.client_contacts k
     where k.client_id = p_client and k.is_primary and k.archived_at is null
       and (p_channel = 'whatsapp' or nullif(btrim(coalesce(k.email, '')), '') is not null)
     limit 1;
  end if;
  if v_ct.id is null then
    return jsonb_build_object('error', case when p_channel = 'whatsapp' then 'no-primary' else 'no-contact' end);
  end if;
  -- Every email in English, whatever the contact's language (the user,
  -- 2026-11-28); a WhatsApp copy in the contact's own.
  v_zh := p_channel = 'whatsapp' and coalesce(v_ct.lang, 'en') = 'zh';
  select * into v_t from public.feedback_email_templates x
   where x.kind = p_kind and x.lang = case when v_zh then 'zh' else 'en' end;
  v_url := 'https://' || public.agency('portal_domain') || '/feedback/?k=' || coalesce(p_key, '');
  v_s := public.agency_fill(v_t.subject);
  v_b := public.agency_fill(v_t.body);
  v_btn := public.agency_fill(v_t.button);
  foreach v_k in array array['contact name', 'client name', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(v_ct.salutation, v_ct.name)
      when 'client name' then v_cl.name else v_url end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    -- The email's button is the link's words here; a message already
    -- holding the link keeps it where it was written.
    if position(v_url in v_b) = 0 then
      v_b := btrim(v_b) || E'\n\n' || btrim(v_btn) || case when v_zh then '：' else ': ' end || v_url;
    end if;
    return jsonb_build_object('ok', true, 'text', v_b, 'lang', case when v_zh then 'zh' else 'en' end,
      'to_name', case when public.allowed('clients.contacts', 'view') then v_ct.name end);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'lang', 'en',
    -- whom it goes to, for a colleague who may read Contacts
    'to_name', case when public.allowed('clients.contacts', 'view') then v_ct.name end,
    'to_email', case when public.allowed('clients.contacts', 'view') then nullif(lower(btrim(coalesce(v_ct.email, ''))), '') end);
end $$;

/* A feedback link handed to a contact ends when the contact is removed,
   or deleted: its open request is withdrawn (SECURITY LOWS F). */
create or replace function public.client_contacts_feedback_close()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  if tg_op = 'DELETE' or (new.archived_at is not null and old.archived_at is null) then
    update public.feedback_requests r set closed_at = now(), closed_reason = 'withdrawn'
     where r.contact_id = v_id and r.closed_at is null;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function public.client_contacts_feedback_close() from public, anon, authenticated;

drop trigger if exists client_contacts_feedback_close on public.client_contacts;
create trigger client_contacts_feedback_close before update or delete on public.client_contacts
  for each row execute function public.client_contacts_feedback_close();

update public.feedback_requests r set closed_at = now(), closed_reason = 'withdrawn'
 where r.closed_at is null
   and exists (select 1 from public.client_contacts k where k.id = r.contact_id and k.archived_at is not null);

-- END OF SECURITY LOWS F ---------------------------------------------------
select public.functions_tidy();
