-- ===========================================================================
-- ONE EMAIL LOG: THE READERS (audit 2, release 18, step 3 of 4; T11;
-- approved for QR by the coordinator, 2026-12-11)
-- ===========================================================================
-- WHY: step 2 made `email_log` the one log written; every reader still read
-- the six old logs, kept level by `email_log_back`. This step makes
-- `email_log` the one read, so step 4 can drop the old logs.
--
-- WHAT IT CHANGES
--   * Every function that reads an old log reads `email_log`, its rows the
--     section's, its answer unchanged: client_emails_of, invoice_reminders,
--     campaign_options_posted_mail, creator_pay_list, quotation_record,
--     mail_queue_note, team_emails_of, supplier_emails_of, usage_month_of,
--     mail_queue_put, client_email_prepare, supplier_email_prepare,
--     mail_log, jobs_watch; and the reads left in step 2's writers
--     (client_email_begin, client_email_done, email_new_begin,
--     email_new_done, invoice_mail_begin, invoice_email_done,
--     creator_mail_claim, creator_mail_done, creator_email_again,
--     supplier_email_begin, supplier_email_done, supplier_email_status).
--     `purpose` and `audience` are read as `kind`, `sent_by` as `sent_by_id`,
--     an invoice email's contact, client and list and a team email's
--     attachment and finance mark from `extra`.
--   * `creator_mail_claim` answers the same columns by name (`purpose`,
--     `sent_by`), so creator-mail reads what it read; a new return type, so
--     it is dropped and made again, granted to the service role alone.
--   * The Activity record's client and creator notes and a quotation's sent
--     stamp fire on `email_log` (by section) and no longer on the old logs.
--   * `mail_queue.email_log_id`: the queue's email, keyed to `email_log`
--     (generated from `log_id`, a feedback request's left out).
--   * An index on an invoice email's Bukku contact.
--   * The creator emails' drain (`creator-mail-drain`, pg_cron) wakes on a
--     creator email queued in `email_log`.
--   * The old logs stay, kept level, until step 4. No page changes.
--
-- ORDER: this file alone. An old tab meets nothing new.
-- ROLLBACK: restate the 26 functions from their previous definitions
-- (`origin/main` schema.sql before this band; creator_mail_claim dropped
-- first), then
--   drop trigger if exists email_log_activity_client on public.email_log;
--   drop trigger if exists email_log_activity_client_gone on public.email_log;
--   drop trigger if exists email_log_activity_creator on public.email_log;
--   drop trigger if exists email_log_activity_creator_gone on public.email_log;
--   drop trigger if exists email_log_quotation_sent on public.email_log;
--   create trigger client_emails_activity_client after insert or update or delete on public.client_emails
--     for each row execute function public.activity_client_note();
--   create trigger invoice_emails_activity_client after insert or update or delete on public.invoice_emails
--     for each row execute function public.activity_client_note();
--   create trigger creator_emails_activity_creator after insert or update or delete on public.creator_emails
--     for each row execute function public.activity_creator_note();
--   create trigger client_emails_quotation_sent after insert or update of status on public.client_emails
--     for each row execute function public.quotation_sent_by_message();
--   alter table public.mail_queue drop column if exists email_log_id;
--   and CREATOR PAYMENTS SHEET's cron block run again (the drain on creator_emails).
--   drop index if exists public.email_log_contact_idx;
-- Nothing is lost: the old logs were kept level throughout.
-- ===========================================================================

-- ONE EMAIL LOG: THE READERS -------------------------------------------------

/* An invoice email found by its Bukku contact, as the old log's index did. */
create index if not exists email_log_contact_idx on public.email_log (((extra ->> 'bukku_contact')::bigint), created_at desc)
  where section = 'invoice';

/* The readers: every read of an old log made on email_log, its section
   named, its answer the same. */

create or replace function public.client_emails_of(p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.client_seen(p_client, 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'ref_id', e.ref_id, 'reference', e.reference,
             'to', e.to_email, 'cc', e.cc_email, 'subject', e.subject, 'status', e.status, 'created_at', e.created_at,
             'delivered_at', e.delivered_at, 'opened_at', e.opened_at, 'bounced_at', e.bounced_at, 'by', m.name)
             order by e.created_at desc)
      from public.email_log e
      left join public.team_members m on m.id = e.sent_by_id
     where e.section = 'client' and e.client_id = p_client and public.client_email_may(e.kind, 'view')), '[]'::jsonb));
end $$;
revoke all on function public.client_emails_of(uuid) from public, anon;
grant execute on function public.client_emails_of(uuid) to authenticated;

create or replace function public.invoice_reminders(p_contacts bigint[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_all boolean;
begin
  if me.id is null or not public.allowed('clients.billing', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  v_all := public.client_scope_free('view');
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(r order by (r->>'at') desc) from (
      select jsonb_build_object('id', e.id, 'contact', (e.extra ->> 'bukku_contact')::bigint, 'client', e.client_id,
               'purpose', e.kind, 'invoices', e.extra -> 'invoices', 'to', e.to_email, 'cc', e.cc_email, 'subject', e.subject,
               'status', e.status, 'error', e.error, 'at', e.created_at, 'delivered_at', e.delivered_at,
               'opened_at', e.opened_at, 'bounced_at', e.bounced_at, 'by', m.name) as r
        from public.email_log e
        left join public.team_members m on m.id = e.sent_by_id
       where e.section = 'invoice' and (e.extra ->> 'bukku_contact')::bigint = any(coalesce(p_contacts, '{}'::bigint[]))
         and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
       order by e.created_at desc
       limit 500) q), '[]'::jsonb));
end $$;
revoke all on function public.invoice_reminders(bigint[]) from public, anon;
grant execute on function public.invoice_reminders(bigint[]) to authenticated;

create or replace function public.campaign_options_posted_mail()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.creators; m public.campaigns; v_ref text;
begin
  if new.state is distinct from 'posted' or old.state in ('posted', 'completed') then return null; end if;
  -- Told once a booking: a revert and a second move into Posted tell nobody again.
  if exists (select 1 from public.email_log e where e.section = 'creator' and e.option_id = new.id and e.kind in ('request', 'posted')) then return null; end if;
  begin
    perform public.creator_mail_job('request', new.id);
    perform public.creator_mail_job('posted', new.id);
    select * into c from public.creators x where x.id = new.creator_id;
    select * into m from public.campaigns x where x.id = new.campaign_id;
    v_ref := public.creator_job_ref(new.id);
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select tm.id, 'creator.payment', 'Creator payment request · ' || coalesce(v_ref, c.name),
           c.name || ' · ' || coalesce(m.title, '') || coalesce(' · Pay by ' || public.register_day(new.pay_by) || ' (' || trim(to_char(new.pay_by, 'FMDay')) || ')', ''),
           'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=payments&row=' || new.id,
           'creator.payment:' || new.id || ':' || tm.id
      from public.team_members tm
     where tm.active and tm.removed_at is null and not coalesce(tm.system, false)
       and public.allowed_of(tm.id, 'campaigns.pay', 'work')
    on conflict (dedupe_key) do nothing;
  exception when others then
    return null;
  end;
  return null;
end $$;
revoke all on function public.campaign_options_posted_mail() from public, anon, authenticated;
revoke all on function public.campaign_options_posted_mail() from public, anon, authenticated;
revoke all on function public.campaign_options_posted_mail() from public, anon, authenticated;
revoke all on function public.campaign_options_posted_mail() from public, anon, authenticated;

create or replace function public.creator_pay_list(p_creator uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_whole boolean := public.ops_granted('campaigns.pay', 'view');
begin
  if (public.ops_me()).id is null or not public.allowed('campaigns.creators', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'whole', v_whole, 'decide', public.ops_granted('campaigns.pay', 'work'),
    'rows', coalesce((select jsonb_agg(public.creator_pay_json(r, v_whole)
                                       || jsonb_build_object('decided_by', m.name, 'added_by', a.name) order by r.seq desc)
                        from public.creator_pay_requests r
                        left join public.team_members m on m.id = r.decided_by
                        left join public.team_members a on a.id = r.entered_by
                       where r.creator_id = p_creator), '[]'::jsonb),
    'emails', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'purpose', e.kind, 'to_email', e.to_email,
                          'status', e.status, 'created_at', e.created_at) order by e.created_at desc)
                         from public.email_log e where e.section = 'creator' and e.creator_id = p_creator), '[]'::jsonb));
end $$;
revoke all on function public.creator_pay_list(uuid) from public, anon;
grant execute on function public.creator_pay_list(uuid) to authenticated;

create or replace function public.quotation_record(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q public.quotations;
  s jsonb;
  v_steps jsonb := '[]'::jsonb;
begin
  if not public.is_team() or not public.allowed('clients.quotes', 'view') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'view') then
    return jsonb_build_object('error', 'not-found');
  end if;
  s := q.signed;
  v_steps := jsonb_build_array(jsonb_build_object('step', 'issued', 'at', q.issued_at,
    'by', case when q.source = 'website' then null else q.made_by end, 'team', q.source <> 'website',
    'note', 'Rate Card v.' || q.version));
  if q.source = 'website' and q.released_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'sent', 'at', q.released_at, 'by', q.released_by,
      'team', true, 'via', 'link'));
  end if;
  v_steps := v_steps || coalesce((
    select jsonb_agg(jsonb_build_object('step', 'sent', 'at', w.created_at, 'by', coalesce(w.created_by, public.agency('trading_name')), 'team', true,
             'via', 'whatsapp', 'to', w.to_name,
             'state', case when w.read_at is not null then 'read' when w.delivered_at is not null then 'delivered' else w.state end))
      from public.wa_outbox w
     where w.ref_kind = 'quotation' and w.ref_id = q.id and coalesce(w.state, '') <> 'failed'), '[]'::jsonb);
  v_steps := v_steps || coalesce((
    select jsonb_agg(jsonb_build_object('step', 'sent', 'at', e.created_at,
             'by', coalesce((select m.name from public.team_members m where m.id = e.sent_by_id), public.agency('trading_name')), 'team', true,
             'via', 'email', 'to', e.to_email, 'state', e.status))
      from public.email_log e
     where e.section = 'client' and e.kind = 'quotation' and e.ref_id = q.id and e.status <> 'failed'), '[]'::jsonb);
  v_steps := v_steps || coalesce((
    select jsonb_agg(jsonb_build_object('step', g.step, 'at', g.at, 'team', false, 'email', g.email,
             'in_contacts', g.in_contacts, 'ip', g.ip, 'country', g.country, 'device', g.device))
      from public.signing_steps g
     where g.doc_kind = 'quotation' and g.doc_id = q.id), '[]'::jsonb);
  if q.signed_at is not null and s is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'signed', 'at', q.signed_at, 'team', false,
      'by', s->'signer'->>'name', 'role', s->'signer'->>'designation', 'via', coalesce(s->>'via', 'online'),
      'company', s->'company'->>'legal_name',
      'email', s->'record'->>'email', 'in_contacts', (s->'record'->>'in_contacts')::boolean,
      'ip', s->'record'->>'ip', 'country', s->'record'->>'country',
      'device', coalesce(s->'record'->>'device', s->'record'->>'agent'),
      'entered_by', case when s->>'via' = 'paper' then s->'record'->>'by' end));
  end if;
  if q.submitted_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'submitted', 'at', q.submitted_at, 'team', true,
      'by', q.submitted_by, 'to', q.reviewer_name));
  end if;
  if q.returned_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'returned', 'at', q.returned_at, 'team', true,
      'by', q.returned_by, 'note', q.return_note));
  end if;
  if q.reviewed_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'confirmed', 'at', q.reviewed_at, 'team', true,
      'by', q.reviewed_by, 'role', q.reviewed_role));
  end if;
  if q.withdrawn_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'withdrawn', 'at', q.withdrawn_at, 'team', true,
      'by', q.withdrawn_by, 'note', 'From ' || public.register_day(q.withdrawn_on) || ' · ' || q.withdrawn_reason));
  end if;
  if q.sealed_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'sealed', 'at', q.sealed_at, 'team', true,
      'by', q.sealed_by, 'note', q.seal_sha));
  end if;
  return jsonb_build_object('id', q.id, 'ref', q.ref, 'brand', q.brand, 'company', s->'company'->>'legal_name',
    'signed', q.signed_at is not null, 'confirmed', q.reviewed_at is not null,
    'withdrawn', q.withdrawn_at is not null, 'declined', q.declined_at is not null,
    'seal', case when q.seal_key is null then null else jsonb_build_object('sha', q.seal_sha, 'pages_sha', q.seal_pages_sha,
                 'at', q.sealed_at, 'by', q.sealed_by) end,
    'steps', coalesce((select jsonb_agg(x order by (x->>'at')::timestamptz, x->>'step') from jsonb_array_elements(v_steps) x), '[]'::jsonb));
end $$;
revoke all on function public.quotation_record(uuid) from public, anon;
grant execute on function public.quotation_record(uuid) to authenticated;

create or replace function public.mail_queue_note(q public.mail_queue, p_word text, p_actor text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_action text; v_subject text; v_cand uuid;
begin
  if q.source = 'system' then
    select coalesce(i.candidate_id, d.candidate_id, c.id) into v_cand
      from (select 1) z
      left join public.hiring_interviews i on q.close->>'fn' = 'interview' and i.id = (q.close->>'ref')::uuid
      left join public.hiring_docs d on q.close->>'fn' in ('doc', 'confirmed') and d.id = (q.close->>'ref')::uuid
      left join public.hiring_candidates c on q.close->>'fn' = 'outcome' and c.id = (q.close->>'ref')::uuid;
    if v_cand is not null then
      insert into public.hiring_events (candidate_id, actor, action, detail)
      values (v_cand, coalesce(p_actor, 'system'), 'candidate.email', coalesce(q.what, 'Email') || ' ' || p_word || '.');
    end if;
    return;
  end if;
  if q.source = 'supplier' then
    v_action := 'supplier.edited';
    select coalesce(s.name, s.code, 'Supplier') into v_subject from public.email_log e join public.suppliers s on s.id = e.supplier_id where e.section = 'supplier' and e.id = q.log_id;
  elsif q.source = 'manual' then
    v_action := 'email.sent';
    select coalesce(c.name, s.name, 'Other recipient') into v_subject from public.email_log e
      left join public.clients c on c.id = e.client_id left join public.suppliers s on s.id = e.supplier_id where e.section = 'team' and e.id = q.log_id;
  else
    v_action := 'client.edited';
    v_subject := case q.source
      when 'client' then (select c.name from public.email_log e join public.clients c on c.id = e.client_id where e.section = 'client' and e.id = q.log_id)
      when 'invoice' then (select coalesce(c.name, e.extra ->> 'client_name') from public.email_log e left join public.clients c on c.id = e.client_id where e.section = 'invoice' and e.id = q.log_id)
      else (select c.name from public.feedback_requests e join public.clients c on c.id = e.client_id where e.id = q.log_id) end;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(p_actor, 'system'), v_action, coalesce(v_subject, 'Email'),
          coalesce(q.what, 'Email') || ' · email to ' || coalesce(nullif(q.to_name, ''), 'the recipient') || ' ' || p_word);
end $$;
revoke all on function public.mail_queue_note(public.mail_queue, text, text) from public, anon, authenticated;

create or replace function public.team_emails_of(p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.allowed('clients.contacts', 'view') or not public.client_seen(p_client, 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    /* In the Email log's own shape, so its sheet opens one as it is. */
    select jsonb_agg(jsonb_build_object('source', 'manual', 'id', e.id, 'kind', 'message', 'to_email', e.to_email,
             'to_name', e.to_name, 'cc_email', e.cc_email, 'subject', e.subject, 'body', e.body, 'reference', e.extra ->> 'attachment',
             'status', e.status, 'error', e.error, 'created_at', e.created_at, 'sent_at', e.sent_at,
             'delivered_at', e.delivered_at, 'opened_at', e.opened_at, 'bounced_at', e.bounced_at,
             'sent_by', m.name, 'sent_by_id', e.sent_by_id, 'client_id', e.client_id) order by e.created_at desc)
      from public.email_log e
      left join public.team_members m on m.id = e.sent_by_id
     where e.section = 'team' and e.client_id = p_client and (not coalesce((e.extra ->> 'finance')::boolean, false) or public.allowed('clients.billing', 'view'))), '[]'::jsonb));
end $$;
revoke all on function public.team_emails_of(uuid) from public, anon;
grant execute on function public.team_emails_of(uuid) to authenticated;

create or replace function public.supplier_emails_of(p_supplier uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.allowed('suppliers', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(x.r order by x.at desc) from (
      select jsonb_build_object('id', e.id, 'purpose', e.kind, 'to', e.to_email, 'cc', e.cc_email,
               'subject', e.subject, 'status', e.status, 'error', e.error, 'created_at', e.created_at,
               'delivered_at', e.delivered_at, 'opened_at', e.opened_at, 'bounced_at', e.bounced_at,
               'by', m.name, 'by_id', e.sent_by_id, 'source', 'supplier', 'document', d.serial) as r, e.created_at as at
        from public.email_log e
        left join public.team_members m on m.id = e.sent_by_id
        left join public.documents d on d.id = e.document_id
       where e.section = 'supplier' and e.supplier_id = p_supplier
      union all
      select jsonb_build_object('id', e.id, 'purpose', 'message', 'to', e.to_email, 'cc', e.cc_email,
               'subject', e.subject, 'status', e.status, 'error', e.error, 'created_at', e.created_at,
               'delivered_at', e.delivered_at, 'opened_at', e.opened_at, 'bounced_at', e.bounced_at,
               'by', m.name, 'by_id', e.sent_by_id, 'source', 'manual', 'document', e.extra ->> 'attachment'), e.created_at
        from public.email_log e
        left join public.team_members m on m.id = e.sent_by_id
       where e.section = 'team' and e.supplier_id = p_supplier) x), '[]'::jsonb));
end $$;
revoke all on function public.supplier_emails_of(uuid) from public, anon;
grant execute on function public.supplier_emails_of(uuid) to authenticated;

create or replace function public.usage_month_of(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public as $$
  /* One month's use, Malaysia's days [p_from, p_to). */
  with a as (
    select count(*) as runs, coalesce(sum(d.input_tokens), 0) as tin, coalesce(sum(d.output_tokens), 0) as tout,
           coalesce(sum((coalesce(d.input_tokens, 0) * public.app_setting_must('ai_price_in', (d.created_at at time zone public.agency_tz())::date)
                       + coalesce(d.output_tokens, 0) * public.app_setting_must('ai_price_out', (d.created_at at time zone public.agency_tz())::date)) / 1000000.0
                       + coalesce(d.web_searches, 0) * public.app_setting_must('ai_price_search', (d.created_at at time zone public.agency_tz())::date) / 1000.0
                       + case when d.purpose = 'picture' and coalesce(d.model, '') like 'gemini%'
                              then public.app_setting_must('ai_price_image', (d.created_at at time zone public.agency_tz())::date) else 0 end), 0) as usd
      from public.ai_drafts d
     where d.created_at >= p_from::timestamp at time zone public.agency_tz()
       and d.created_at < p_to::timestamp at time zone public.agency_tz()
  ), m as (
    select (select count(*) from public.email_log e where e.section = 'client' and e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.email_log e where e.section = 'creator' and e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.email_log e where e.section = 'supplier' and e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz())
         + (select count(*) from public.email_log e where e.section = 'system' and e.created_at >= p_from::timestamp at time zone public.agency_tz() and e.created_at < p_to::timestamp at time zone public.agency_tz()) as emails,
           (select count(*) from public.wa_outbox w where w.created_at >= p_from::timestamp at time zone public.agency_tz() and w.created_at < p_to::timestamp at time zone public.agency_tz()) as whatsapp
  )
  select jsonb_build_object('ai_runs', a.runs, 'ai_tokens_in', a.tin, 'ai_tokens_out', a.tout, 'ai_usd', round(a.usd::numeric, 2),
                            'emails', m.emails, 'whatsapp', m.whatsapp)
    from a, m
$$;
revoke all on function public.usage_month_of(date, date) from public, anon, authenticated;

create or replace function public.mail_queue_put(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_src  text := p->>'source';
  v_log  uuid := nullif(p->>'log_id', '')::uuid;
  v_by   uuid;
  v_secs int := greatest(0, least(600, public.app_setting_must('send_undo_seconds', (now() at time zone public.agency_tz())::date)::int));
  q      public.mail_queue;
begin
  if v_src is null or v_log is null or jsonb_typeof(p->'msg') <> 'object' or coalesce(p->>'idem', '') = '' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  v_by := case v_src
    when 'supplier' then (select e.sent_by_id from public.email_log e where e.section = 'supplier' and e.id = v_log)
    when 'client' then (select e.sent_by_id from public.email_log e where e.section = 'client' and e.id = v_log)
    when 'manual' then (select e.sent_by_id from public.email_log e where e.section = 'team' and e.id = v_log)
    when 'invoice' then (select e.sent_by_id from public.email_log e where e.section = 'invoice' and e.id = v_log)
    when 'feedback' then (select e.sent_by from public.feedback_requests e where e.id = v_log)
    else (select t.id from public.team_members t where t.auth_user_id = nullif(p->>'by', '')::uuid limit 1) end;
  insert into public.mail_queue (source, log_id, close, msg, idem, to_name, what, send_at, queued_by)
  values (v_src, v_log, coalesce(p->'close', '{}'::jsonb), p->'msg', p->>'idem', left(nullif(p->>'to_name', ''), 200),
          left(nullif(p->>'what', ''), 200), now() + make_interval(secs => v_secs), v_by)
  on conflict (source, log_id) do nothing
  returning * into q;
  if q.id is null then return jsonb_build_object('error', 'already'); end if;
  perform public.mail_queue_mark(q, 'queued');
  perform public.mail_queue_note(q, 'queued', (select t.name from public.team_members t where t.id = v_by));
  return jsonb_build_object('ok', true, 'queue', q.id, 'source', v_src, 'id', v_log, 'seconds', v_secs, 'send_at', q.send_at);
end $$;
revoke all on function public.mail_queue_put(jsonb) from public, anon, authenticated;
grant execute on function public.mail_queue_put(jsonb) to service_role;

create or replace function public.client_email_prepare(p_kind text, p_ref uuid, p_contact uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  c      public.clients;
  q      public.quotations;
  o      public.client_documents;
  d      public.documents;
  k      public.client_contacts;
  t      public.templates;
  v_cid  uuid;
  v_ref  text;
  v_tit  text;
  v_day  date;
  v_val  date;
  v      jsonb;
  ppl    jsonb;
  hours  numeric;
  r      public.email_log;
  v_cc   text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_kind not in ('quotation', 'offer', 'letter') then return jsonb_build_object('error', 'bad-request'); end if;
  if not public.client_email_may(p_kind, 'work') or not public.allowed('clients.contacts', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind = 'quotation' then
    select * into q from public.quotations x where x.id = p_ref;
    if q.id is null or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
    if q.status = 'not_proceeding' then return jsonb_build_object('error', 'void'); end if;
    if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'unreleased'); end if;
    if q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
    if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
    v_cid := q.client_id; v_ref := q.ref; v_tit := 'Quotation';
    v_day := (q.issued_at at time zone public.agency_tz())::date; v_val := q.valid_until;
  elsif p_kind = 'offer' then
    select * into o from public.client_documents x where x.id = p_ref;
    if o.id is null or o.kind not in ('offer', 'intent', 'cover') then return jsonb_build_object('error', 'not-found'); end if;
    if o.voided_at is not null or o.superseded_by is not null then return jsonb_build_object('error', 'void'); end if;
    v_cid := o.client_id; v_ref := o.number; v_tit := 'Letter of Offer'; v_day := o.issued_at;
  else
    select * into d from public.documents x where x.id = p_ref and x.family = 'client';
    if d.id is null or d.client_id is null then return jsonb_build_object('error', 'not-found'); end if;
    if d.voided_at is not null then return jsonb_build_object('error', 'void'); end if;
    if d.source <> 'portal' then return jsonb_build_object('error', 'no-file'); end if;
    v_cid := d.client_id; v_ref := d.serial; v_tit := coalesce(nullif(d.kind, ''), 'Letter'); v_day := d.issued_at;
  end if;
  select * into c from public.clients x where x.id = v_cid;
  if c.id is null or not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  t := public.template_in_force('client.' || p_kind, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'needs-update'); end if;

  /* The client's contacts holding an email, the billing contact first, then
     the primary, then by name. */
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', public.contact_named(x.salutation, x.name),
           'email', btrim(x.email), 'role', x.role, 'billing', coalesce(x.id = c.bill_contact_id, false), 'primary', x.is_primary)
           order by (x.id = c.bill_contact_id) desc nulls last, x.is_primary desc, x.name), '[]'::jsonb)
    into ppl
    from public.client_contacts x
   where x.client_id = c.id and x.archived_at is null and coalesce(btrim(x.email), '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  if jsonb_array_length(ppl) = 0 then return jsonb_build_object('error', 'no-email'); end if;
  if p_contact is not null then
    select * into k from public.client_contacts x
     where x.id = p_contact and x.client_id = c.id and x.archived_at is null
       and coalesce(btrim(x.email), '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
    if k.id is null then return jsonb_build_object('error', 'bad-contact'); end if;
  else
    select * into k from public.client_contacts x where x.id = (ppl->0->>'id')::uuid;
  end if;
  -- The finance email and registered name are Billing's (audit 2026-11-04).
  v_cc := case when public.allowed('clients.billing', 'view') then nullif(btrim(coalesce(c.finance_email, '')), '') end;
  if v_cc is not null and (lower(v_cc) = lower(btrim(k.email)) or v_cc !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then v_cc := null; end if;

  v := jsonb_build_object(
    'contact name', public.contact_named(k.salutation, k.name),
    'client name', c.name,
    'company name', coalesce(case when public.allowed('clients.billing', 'view') then nullif(c.legal_name, '') end, c.name),
    'document title', v_tit, 'document reference', v_ref,
    'document date', case when v_day is null then '' else to_char(v_day, 'FMDD FMMonth YYYY') end,
    'valid until', case when v_val is null then '' else to_char(v_val, 'FMDD FMMonth YYYY') end,
    'sender name', coalesce(me.name, ''));
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 then
    select * into r from public.email_log x
     where x.section = 'client' and x.kind = p_kind and x.ref_id = p_ref and x.status not in ('failed', 'cancelled')
       and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
  end if;
  return jsonb_build_object('ok', true,
    'client_id', c.id, 'client', c.name,
    'contacts', ppl,
    'to', jsonb_build_object('id', k.id, 'name', public.contact_named(k.salutation, k.name), 'email', btrim(k.email)),
    'cc', v_cc,
    'reply_to', nullif(btrim(coalesce(me.email, '')), ''),
    'values', v,
    'subject', public.supplier_email_fill(t.subject, v),
    'body', public.supplier_email_fill(t.body, v),
    'document', jsonb_build_object('id', p_ref, 'kind', p_kind, 'serial', v_ref, 'title', v_tit),
    'recent', case when r.id is null then null else jsonb_build_object('at', r.created_at, 'to', r.to_email,
      'by', (select m.name from public.team_members m where m.id = r.sent_by_id)) end);
end $$;
revoke all on function public.client_email_prepare(text, uuid, uuid) from public, anon;
grant execute on function public.client_email_prepare(text, uuid, uuid) to authenticated;

create or replace function public.supplier_email_prepare(p_supplier uuid, p_purpose text, p_document uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  d     public.documents;
  f     public.supplier_forms;
  t     public.templates;
  v     jsonb;
  hours numeric;
  r     public.email_log;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into s from public.suppliers x where x.id = p_supplier;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- The wording in force today (SUPPLIER EMAILS ON TEMPLATES, 2026-12-10).
  if p_purpose is null or p_purpose not in ('approved', 'document', 'request') then return jsonb_build_object('error', 'bad-purpose'); end if;
  t := public.template_in_force('supplier.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'bad-purpose'); end if;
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
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 then
    select * into r from public.email_log x
     where x.section = 'supplier' and x.supplier_id = s.id and x.kind = p_purpose and x.document_id is not distinct from d.id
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
      'by', (select m.name from public.team_members m where m.id = r.sent_by_id)) end);
end $$;
revoke all on function public.supplier_email_prepare(uuid, text, uuid) from public, anon;
grant execute on function public.supplier_email_prepare(uuid, text, uuid) to authenticated;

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
          select 'supplier'::text as source, e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by_id
            from public.email_log e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by_id
           where v_sup and e.section = 'supplier' and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by_id
            from public.email_log e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by_id
           where e.section = 'client' and e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.extra ->> 'client_name'), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.extra -> 'invoices') with ordinality as a (i, o)),
                 null, null, null, e.sent_by_id
            from public.email_log e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by_id
           where v_bill and e.section = 'invoice' and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.extra ->> 'attachment', e.to_name, null, null, e.sent_by_id
            from public.email_log e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by_id
           where e.section = 'team' and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not coalesce((e.extra ->> 'finance')::boolean, false) or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by_id
            from public.email_log e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by_id
           where v_cr and e.section = 'creator' and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by_id
            from public.email_log e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by_id
           where e.section = 'system' and e.created_at >= v_a and e.created_at < v_b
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
                       -- A colleague's reminder (TEAM EMAIL REMINDERS, 2026-12-05).
                       when e.kind in ('team_digest', 'team_urgent') then v_team
                       -- A document's request to sign and its signed copy (DOCUMENT
                       -- TEMPLATE SIGNING, 2026-12-05): at Documents, a client's in scope.
                       -- Read as its own document is read: its family's register
                       -- and, for a client's, the client in scope; one filed
                       -- without its document at HR's register too (SECURITY
                       -- MEDIUMS D, 2026-12-10).
                       when e.kind in ('doc_sign_request', 'doc_sign_copy') then
                            case when e.ref_id is not null then exists (select 1 from public.documents dd
                                   where dd.id = e.ref_id and public.register_may(dd.family, 'view')
                                     and (dd.client_id is null or public.client_seen(dd.client_id, 'view')))
                                 else public.register_may('hr', 'view')
                                   and public.register_may(case when e.client_id is null then 'other' else 'client' end, 'view')
                                   and (e.client_id is null or public.client_seen(e.client_id, 'view')) end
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
                   from public.template_in_force('feedback.' || q.kind, 'en', (now() at time zone public.agency_tz())::date) ft where ft.id is not null)),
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

create or replace function public.jobs_watch(p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_jobs jsonb := '[]'::jsonb;
  v_runs integer := 0;
  v_self integer := 0;
  v_sweeps integer := 0;
  v_quiet boolean := false;
  v_words text;
  v_day text := to_char(p_now at time zone public.agency_tz(), 'YYYY-MM-DD');
  v_told integer := 0;
  v_rules integer := 0;
  v_wa integer := 0;
  v_agent integer := 0;
  v_mail integer := 0;
  v_hire integer := 0;
  v_qlate integer := 0;
  v_qfail integer := 0;
  v_kick text;
  v_bukku text;
  v_names text;
  v_task uuid;
  v_since timestamptz := p_now - interval '24 hours';
  v_last timestamptz;
  v_night timestamptz := date_trunc('day', p_now at time zone public.agency_tz()) at time zone public.agency_tz();
begin
  if to_regclass('cron.job_run_details') is not null then
    /* Back to this check's own last successful run, so a morning whose
       check failed is reported by the next: at least 24 hours, at most
       seven days. */
    select max(d.start_time) into v_last
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
     where j.jobname = 'jobs-watch' and d.status = 'succeeded' and d.start_time < p_now - interval '1 minute';
    v_since := greatest(p_now - interval '7 days', least(p_now - interval '24 hours', coalesce(v_last, p_now - interval '24 hours')));
    select coalesce(jsonb_agg(jsonb_build_object('job', x.name, 'failed', x.n) order by x.n desc, x.name), '[]'::jsonb),
           coalesce(sum(x.n), 0)::int
      into v_jobs, v_runs
      from (select coalesce(j.jobname, 'job ' || d.jobid) as name, count(*)::int as n
              from cron.job_run_details d
              left join cron.job j on j.jobid = d.jobid
             where d.status = 'failed' and d.start_time >= v_since and d.start_time < p_now
             group by 1) x;
    select coalesce(sum((e ->> 'failed')::int), 0)::int into v_self
      from jsonb_array_elements(v_jobs) e where e ->> 'job' = 'jobs-watch';
    /* The S3 report's job posts to its edge function and succeeds either
       way: a report that never arrived is a failure too. */
    v_quiet := exists (select 1 from cron.job j where j.jobname = 's3-sweep-daily' and j.active)
           and not exists (select 1 from public.s3_sweeps s where s.ran_at >= p_now - interval '26 hours' and s.ran_at < p_now);
  end if;
  select count(*)::int into v_sweeps from public.s3_sweeps s
   where s.mode = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;
  /* The WhatsApp messages the portal sends by itself (a reminder, a
     booking): one Meta refused, or that could not be sent at all. An
     expired token fails every one, and nobody sees it otherwise. */
  select count(*)::int into v_wa
    from (select coalesce(o.failed_at, case when o.state = 'failed' then coalesce(o.sent_at, o.claimed_at, o.created_at) end) as at
            from public.wa_outbox o where o.created_by = 'system') w
   where w.at >= v_since and w.at < p_now;
  /* What colleagues scheduled through the Assistant that could not be done
     (each colleague is told of their own at the run). */
  select count(*)::int into v_agent from public.agent_schedules s
   where s.state = 'failed' and s.ran_at >= v_since and s.ran_at < p_now;

  /* Each repeat rule that could not make its task, named: its client (else
     Internal), the rule or its task, and the task number. */
  select count(*)::int,
         string_agg(w.label, '; ' order by w.at) filter (where w.n <= 5),
         (array_agg(w.task order by w.at) filter (where w.task is not null))[1]
    into v_rules, v_names, v_task
    from (select coalesce(c.name, 'Internal') || ': ' || coalesce(nullif(btrim(x.name), ''), public.ops_title(t), 'Repeating task')
                 || coalesce(' (' || public.ops_serial(t.task_no) || ')', '') as label,
                 x.last_error_at as at, t.id as task,
                 row_number() over (order by x.last_error_at) as n
            from public.ops_recurring_rules x
            left join public.ops_tasks t on t.id = x.source_task_id
            left join public.clients c on c.id = coalesce(case when t.id is not null then case when t.scope = 'client' then t.client_id end
                                                              else x.client_id end, x.client_id)
           where x.active and x.last_error_at >= v_since and x.last_error_at < p_now) w;

  /* The creator emails the portal sends by itself that failed or were not
     confirmed, and the nightly Bukku read: its job only wakes an edge
     function and succeeds either way, so the run writes a beat when it ends
     (`job_beats`), and none in 26 hours, or one that failed, is told
     (audit 2026-11-15). */
  select count(*)::int into v_mail from public.email_log e
   where e.section = 'creator' and e.status in ('failed', 'unknown', 'bounced') and e.created_at >= v_since and e.created_at < p_now;
  -- And the candidate emails the portal sends by itself (RETENTION AND JOBS HELD).
  select (select count(*) from public.hiring_candidates c
           where c.outcome_mail in ('failed', 'unknown') and c.outcome_mail_at >= v_since and c.outcome_mail_at < p_now)
       + (select count(*) from public.hiring_docs d
           where d.expire_mail in ('failed', 'unknown') and d.expire_mail_at >= v_since and d.expire_mail_at < p_now)
    into v_hire;
  /* The emails colleagues sent through the queue (UNDO SEND): one still
     waiting a quarter of an hour past its time (the drain is not woken), one
     the drain closed Not sent or Not confirmed, and the wake itself refused. */
  select count(*)::int into v_qlate from public.mail_queue q
   where q.status = 'queued' and q.send_at < p_now - interval '15 minutes';
  select count(*)::int into v_qfail from public.mail_queue q
   where q.status in ('failed', 'unknown') and q.closed_at >= v_since and q.closed_at < p_now;
  select 'emails waiting to send could not be sent' into v_kick
    from public.job_beats b where b.job = 'mail-queue-kick' and not b.ok and b.ran_at >= v_since and b.ran_at < p_now;
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job j where j.jobname = 'bukku-read-nightly' and j.active) then
    /* Tonight's runs alone: the read is tried again each hour to the
       agency's 06:30 while it is not complete (BUKKU NIGHTLY RETRIED), so
       the beat this check reads at 08:20 is the night's last try. */
    select case when b.job is null or b.ran_at < v_night then 'the nightly read from Bukku did not run'
                when not b.ok then 'the nightly read from Bukku failed: ' || coalesce(b.detail, 'no reason given')
                when b.partly then 'the nightly read from Bukku did not finish, as '
                  || case when coalesce(b.detail, '') ilike '%ran out of time%' then 'it ran out of time'
                          else 'Bukku limited the number of requests' end || ', and will continue tonight' end
      into v_bukku
      from (select 1) one left join public.job_beats b on b.job = 'bukku-nightly';
    end if;
  end if;
  if v_runs = 0 and v_sweeps = 0 and not v_quiet and v_rules = 0 and v_wa = 0 and v_agent = 0 and v_mail = 0 and v_hire = 0 and v_bukku is null
     and v_qlate = 0 and v_qfail = 0 and v_kick is null then
    return jsonb_build_object('failed', 0, 'told', 0);
  end if;
  v_words := concat_ws('; ',
    case when v_self > 0 then 'the morning check of scheduled jobs failed ' || v_self ||
                              case when v_self = 1 then ' time' else ' times' end end,
    nullif((select string_agg((e ->> 'job') || ' failed ' || (e ->> 'failed') ||
                              case when (e ->> 'failed')::int = 1 then ' time' else ' times' end, '; ')
              from jsonb_array_elements(v_jobs) e where e ->> 'job' <> 'jobs-watch'), ''),
    case when v_sweeps > 0 then 'the S3 report was filed as failed' end,
    case when v_quiet then 'the S3 report did not arrive' end,
    case when v_wa > 0 then v_wa || case when v_wa = 1 then ' automatic WhatsApp message' else ' automatic WhatsApp messages' end
                            || ' failed to send' end,
    v_bukku,
    v_kick,
    case when v_qlate > 0 then v_qlate || case when v_qlate = 1 then ' email is' else ' emails are' end
                               || ' more than 15 minutes late to send' end,
    case when v_qfail > 0 then v_qfail || case when v_qfail = 1 then ' email from a colleague was not sent or not confirmed'
                                              else ' emails from colleagues were not sent or not confirmed' end end,
    case when v_mail > 0 then v_mail || case when v_mail = 1 then ' creator email was not sent or not confirmed'
                                            else ' creator emails were not sent or not confirmed' end end,
    case when v_hire > 0 then v_hire || case when v_hire = 1 then ' candidate email was not sent or not confirmed'
                                            else ' candidate emails were not sent or not confirmed' end end,
    case when v_agent > 0 then v_agent || case when v_agent = 1 then ' scheduled Assistant action' else ' scheduled Assistant actions' end
                               || ' could not be done' end,
    case when v_rules > 0 then v_rules || case when v_rules = 1 then ' repeating task could' else ' repeating tasks could' end
                               || ' not be made: ' || v_names
                               || case when v_rules > 5 then ' and ' || (v_rules - 5) || ' more' else '' end end) || '.';
  insert into public.ops_notifications (team_member_id, task_id, kind, title, body, dedupe_key)
  select t.id, v_task, 'jobs.failed',
         case when v_since < p_now - interval '25 hours' then 'Scheduled jobs failed since the last check'
              else 'Scheduled jobs failed in the last 24 hours' end,
         v_words, 'jobs.failed.' || v_day || '.' || t.id
    from public.team_members t
   where t.active
     and (t.is_admin
          or (not exists (select 1 from public.team_members o where o.active and o.is_admin)
              and public.level_rank(t.access ->> 'team') >= 3))
  on conflict (dedupe_key) do nothing;
  get diagnostics v_told = row_count;
  return jsonb_build_object('failed', v_runs + v_sweeps + case when v_quiet then 1 else 0 end + v_rules + v_wa + v_agent + v_mail + v_hire
      + case when v_bukku is null then 0 else 1 end + v_qlate + v_qfail + case when v_kick is null then 0 else 1 end,
    'queued_late', v_qlate, 'queue_failed', v_qfail, 'queue_kick', v_kick, 'whatsapp', v_wa, 'creator_mail', v_mail, 'candidate_mail', v_hire, 'bukku', v_bukku,
    'assistant', v_agent, 'jobs', v_jobs, 'self', v_self, 'since', v_since, 'sweeps', v_sweeps, 'sweep_missing', v_quiet,
    'repeats', v_rules, 'told', v_told);
end $$;
revoke all on function public.jobs_watch(timestamptz) from public, anon, authenticated;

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
  if exists (select 1 from public.email_log x where x.section = 'client' and x.kind = p_kind and x.ref_id = p_ref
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
revoke all on function public.client_email_begin(text, uuid, uuid, boolean, text, text, boolean) from public, anon;
grant execute on function public.client_email_begin(text, uuid, uuid, boolean, text, text, boolean) to authenticated;

create or replace function public.client_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.email_log;
  c  public.clients;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.email_log x where x.section = 'client' and x.id = p_id and x.sent_by_id = me.id and x.status = 'sending' for update;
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
revoke all on function public.client_email_done(uuid, text, text, text) from public, anon;
grant execute on function public.client_email_done(uuid, text, text, text) to authenticated;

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
  if exists (select 1 from public.email_log x where x.section = 'team' and x.sent_by_id = me.id and x.idem = p_idem) then
    return jsonb_build_object('error', 'again',
      'status', (select x.status from public.email_log x where x.section = 'team' and x.sent_by_id = me.id and x.idem = p_idem limit 1));
  end if;
  if (select count(*) from public.email_log x where x.section = 'team' and x.sent_by_id = me.id and x.created_at > now() - interval '24 hours') >= 100 then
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
revoke all on function public.email_new_begin(text, uuid, uuid, uuid, text, text[], text, text, text, text) from public, anon;
grant execute on function public.email_new_begin(text, uuid, uuid, uuid, text, text[], text, text, text, text) to authenticated;

create or replace function public.email_new_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.email_log;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.email_log x where x.section = 'team' and x.id = p_id and x.sent_by_id = me.id and x.status = 'sending' for update;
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
          coalesce(e.to_name, case e.kind when 'client' then 'the client' when 'supplier' then 'the supplier' else 'another address' end) ||
          case when nullif(e.cc_email, '') is null then ''
               when array_length(string_to_array(e.cc_email, ', '), 1) = 1 then ', with a copy to 1 other address'
               else ', with a copy to ' || array_length(string_to_array(e.cc_email, ', '), 1) || ' other addresses' end ||
          coalesce(' · ' || (e.extra ->> 'attachment'), ''));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.email_new_done(uuid, text, text, text) from public, anon;
grant execute on function public.email_new_done(uuid, text, text, text) to authenticated;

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
  r      public.email_log;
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
  select * into r from public.email_log x
   where x.section = 'invoice' and (x.extra ->> 'bukku_contact')::bigint = p_contact and x.status = 'sending' and x.created_at > now() - interval '10 minutes'
   order by x.created_at desc limit 1;
  if r.id is not null then return jsonb_build_object('error', 'sending'); end if;
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 and not coalesce(p_again, false) then
    select * into r from public.email_log x
     where x.section = 'invoice' and (x.extra ->> 'bukku_contact')::bigint = p_contact and x.kind = p_purpose and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
    if r.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', r.created_at, 'to', r.to_email,
        'by', (select m.name from public.team_members m where m.id = r.sent_by_id)));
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
revoke all on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) to service_role;

create or replace function public.invoice_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.email_log;
  m public.team_members;
begin
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.email_log x where x.section = 'invoice' and x.id = p_id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'invoice' and x.id = p_id;
  select * into m from public.team_members x where x.id = e.sent_by_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(m.name, 'system'), 'client.edited',
          coalesce((select c.name from public.clients c where c.id = e.client_id), e.extra ->> 'client_name'),
          case e.kind when 'invoice' then 'Invoice ' else 'Overdue reminder ' end ||
          case p_status when 'sent' then 'emailed to ' when 'unknown' then 'emailed (not confirmed) to ' else 'not emailed to ' end ||
          coalesce((select nullif(public.contact_named(k.salutation, k.name), '') from public.client_contacts k
                     where k.client_id = e.client_id and lower(btrim(coalesce(k.email, ''))) = lower(btrim(e.to_email))
                     order by k.archived_at nulls first limit 1),
                   case when exists (select 1 from public.clients c where c.id = e.client_id and lower(btrim(coalesce(c.finance_email, ''))) = lower(btrim(e.to_email)))
                        then 'the finance email' else 'the client' end) ||
          case when nullif(e.cc_email, '') is null then ''
               when array_length(string_to_array(e.cc_email, ','), 1) = 1 then ', with a copy to 1 other address'
               else ', with a copy to ' || array_length(string_to_array(e.cc_email, ','), 1) || ' other addresses' end || ' · ' ||
          (select string_agg(x->>'number', ', ') from jsonb_array_elements(e.extra -> 'invoices') x));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.invoice_email_done(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.invoice_email_done(uuid, text, text, text) to service_role;

drop function if exists public.creator_mail_claim(int);

create or replace function public.creator_mail_claim(p_n int default 5)
returns table (id uuid, purpose text, creator_id uuid, request_id uuid, to_email text, subject text, body text,
  created_at timestamptz, status text, claimed_at timestamptz, provider_id text, error text, sent_at timestamptz,
  delivered_at timestamptz, opened_at timestamptz, bounced_at timestamptz, option_id uuid, sent_by uuid, again_of uuid)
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
revoke all on function public.creator_mail_claim(int) from public, anon, authenticated;
grant execute on function public.creator_mail_claim(int) to service_role;

create or replace function public.creator_mail_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.email_log;
begin
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.email_log x where x.section = 'creator' and x.id = p_id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'creator' and x.id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.creator_mail_done(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.creator_mail_done(uuid, text, text, text) to service_role;

create or replace function public.creator_email_again(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.email_log;
  v_id uuid;
begin
  if me.id is null or not public.allowed('whatsapp', 'work') or not public.allowed('campaigns.creators', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into e from public.email_log x where x.section = 'creator' and x.id = p_id for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if e.status not in ('failed', 'bounced', 'unknown') then return jsonb_build_object('error', 'not-failed'); end if;
  if coalesce(btrim(e.to_email), '') = '' or e.body is null then return jsonb_build_object('error', 'gone'); end if;
  if exists (select 1 from public.email_log x where x.section = 'creator' and x.again_of = e.id and x.status not in ('failed', 'bounced')) then
    return jsonb_build_object('error', 'already');
  end if;
  insert into public.email_log (section, kind, creator_id, request_id, option_id, to_email, subject, body, status, sent_by_id, again_of)
  values ('creator', e.kind, e.creator_id, e.request_id, e.option_id, e.to_email, e.subject, e.body, 'queued', me.id, e.id)
  returning id into v_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'email.sent', coalesce((select c.name from public.creators c where c.id = e.creator_id), 'Creator'),
          e.subject || ' · sent again');
  perform public.creator_mail_kick();
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.creator_email_again(uuid) from public, anon;
grant execute on function public.creator_email_again(uuid) to authenticated;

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
  if exists (select 1 from public.email_log x where x.section = 'supplier' and x.supplier_id = p_supplier and x.kind = p_purpose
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
revoke all on function public.supplier_email_begin(uuid, text, uuid, boolean, text, text, boolean) from public, anon;
grant execute on function public.supplier_email_begin(uuid, text, uuid, boolean, text, text, boolean) to authenticated;

create or replace function public.supplier_email_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  e  public.email_log;
  s  public.suppliers;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.email_log x where x.section = 'supplier' and x.id = p_id and x.sent_by_id = me.id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.email_log x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.section = 'supplier' and x.id = p_id;
  select * into s from public.suppliers x where x.id = e.supplier_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', coalesce(s.name, s.code, 'Supplier'),
          coalesce(s.code, '') || ' · ' ||
          case e.kind when 'approved' then 'Supplier approved' when 'request' then 'Supplier details request'
            else coalesce((select d.kind || ' ' || d.serial from public.documents d where d.id = e.document_id), 'Document') end ||
          case p_status when 'sent' then ' emailed to ' when 'unknown' then ' emailed (not confirmed) to ' else ' not emailed to ' end ||
          case when lower(btrim(coalesce(s.email, ''))) = lower(btrim(e.to_email)) then coalesce(nullif(btrim(s.contact_name), ''), 'the supplier')
               when lower(btrim(coalesce(s.finance_email, ''))) = lower(btrim(e.to_email)) then 'the finance email' else 'the supplier' end ||
          case when nullif(e.cc_email, '') is not null then ' with a copy to the finance email' else '' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.supplier_email_done(uuid, text, text, text) from public, anon;
grant execute on function public.supplier_email_done(uuid, text, text, text) to authenticated;

create or replace function public.supplier_email_status(p_provider text, p_event text, p_at timestamptz)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e    public.email_log;
  i    public.email_log;
  ce   public.email_log;
  te   public.email_log;
  cm   public.email_log;
  se   public.email_log;
  rank constant jsonb := '{"sending":0,"unknown":1,"sent":1,"failed":4,"delivered":2,"opened":3,"complained":4,"bounced":4}';
  st   text := case p_event when 'email.delivered' then 'delivered' when 'email.opened' then 'opened'
                when 'email.clicked' then 'opened' when 'email.bounced' then 'bounced'
                when 'email.complained' then 'complained' when 'email.sent' then 'sent'
                when 'email.failed' then 'failed' end;
begin
  if st is null then return jsonb_build_object('ok', true, 'ignored', true); end if;
  select * into e from public.email_log x where x.section = 'supplier' and x.provider_id = p_provider for update;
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
  select * into ce from public.email_log x where x.section = 'client' and x.provider_id = p_provider for update;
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
  select * into cm from public.email_log x where x.section = 'creator' and x.provider_id = p_provider for update;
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
  select * into te from public.email_log x where x.section = 'team' and x.provider_id = p_provider for update;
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
  select * into se from public.email_log x where x.section = 'system' and x.provider_id = p_provider for update;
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
  select * into i from public.email_log x where x.section = 'invoice' and x.provider_id = p_provider for update;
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
revoke all on function public.supplier_email_status(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.supplier_email_status(text, text, timestamptz) to service_role;

/* The Activity record's notes and a quotation's sent stamp, on email_log by
   section (a delete's own trigger: a WHEN on a delete cannot name NEW), off
   the old logs. */
drop trigger if exists client_emails_activity_client on public.client_emails;
drop trigger if exists invoice_emails_activity_client on public.invoice_emails;
drop trigger if exists creator_emails_activity_creator on public.creator_emails;
drop trigger if exists client_emails_quotation_sent on public.client_emails;
drop trigger if exists email_log_activity_client on public.email_log;
create trigger email_log_activity_client after insert or update on public.email_log
  for each row when (new.section in ('client', 'invoice')) execute function public.activity_client_note();
drop trigger if exists email_log_activity_client_gone on public.email_log;
create trigger email_log_activity_client_gone after delete on public.email_log
  for each row when (old.section in ('client', 'invoice')) execute function public.activity_client_note();
drop trigger if exists email_log_activity_creator on public.email_log;
create trigger email_log_activity_creator after insert or update on public.email_log
  for each row when (new.section = 'creator') execute function public.activity_creator_note();
drop trigger if exists email_log_activity_creator_gone on public.email_log;
create trigger email_log_activity_creator_gone after delete on public.email_log
  for each row when (old.section = 'creator') execute function public.activity_creator_note();
drop trigger if exists email_log_quotation_sent on public.email_log;
create trigger email_log_quotation_sent after insert or update of status on public.email_log
  for each row when (new.section = 'client') execute function public.quotation_sent_by_message();

/* The queue's email, keyed: a feedback request's row points at the request
   (not an email), so the key is a column generated from log_id without it.
   A generated column cannot be set null, so a delete is refused while the
   queue names the email (nothing deletes an email). */
alter table public.mail_queue add column if not exists email_log_id uuid
  generated always as (case when source <> 'feedback' then log_id end) stored;
comment on column public.mail_queue.email_log_id is 'derived: log_id when the queued email is in email_log (every source but feedback)';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mail_queue_email_log_id_fkey') then
    alter table public.mail_queue add constraint mail_queue_email_log_id_fkey
      foreign key (email_log_id) references public.email_log (id) not valid;
  end if;
  if not exists (select 1 from public.mail_queue q where q.email_log_id is not null
                   and not exists (select 1 from public.email_log l where l.id = q.email_log_id)) then
    alter table public.mail_queue validate constraint mail_queue_email_log_id_fkey;
  end if;
end $$;

/* The creator emails' drain, woken by a creator email queued in email_log. */
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not enabled: creator emails and sheet rows are woken by their writes alone until it is.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'creator-mail-drain';
  perform cron.schedule('creator-mail-drain', '*/5 * * * *',
    'select public.creator_mail_kick() where exists (select 1 from public.email_log e where e.section = ''creator'' and e.status = ''queued'') ' ||
    'or exists (select 1 from public.creator_sheet_rows r where r.status = ''queued'' or (r.status = ''failed'' and r.tries < 5))');
end $$;

select public.functions_tidy();
