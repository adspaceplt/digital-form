-- ===========================================================================
-- EMAIL REDESIGN (2026-11-29)
-- ===========================================================================
-- WHY: the user approved the redrawn email (2026-11-29): a white page, the
-- agency's social pages under a hairline through its own short links, a
-- Privacy Policy link, no registration number in an email's footer, a
-- quotation's email opening the quotation's own page, and a new email
-- asking a supplier for its details.
-- WHAT IT CHANGES
--   * `agency_profile` gains `instagram_url`, `linkedin_url`,
--     `privacy_url` (an address without https://, as `service_terms_url`),
--     and an email's pictures: `mail_wordmark_url` and its light copy for
--     dark mode, and each social page's mark and its light copy
--     (`facebook_icon_url`, `facebook_icon_light_url`, and the same for
--     Instagram and LinkedIn). Seeded once; a key already set keeps its
--     value.
--   * `agency_profile_set`: the new keys edited at Business settings Manage
--     (`privacy_url` an admin's, with the other web addresses), each picture
--     an https:// PNG. `agency_profile_public` answers `instagram_url` and
--     `linkedin_url` (the feedback page's links, a field's example).
--   * Short Links: `linkedin` to the profile's LinkedIn page, as the team
--     made `facebook` and `instagram` (2026-11-23); an email's marks open
--     these three. Added once, never replacing a link already there.
--   * Supplier emails: a third purpose, `request` (Details request): the
--     supplier's open details form sent by email while the supplier is
--     Pending (`not-pending`, `no-form`), its `{reply by}` the form's last
--     day, its key answered to `supplier-mail` for the email's one button.
--     Seeded once in the agency's words through its fields. `reply by` joins
--     the supplier kind's fields (`template_fields`).
--   * The quotation's email (`client.quotation`): version 2, live from
--     today, the steps to confirm it; version 1 is kept, as every live
--     version is. Added once, never over a later version.
-- ORDER: this file, then the email functions (supplier-mail, bukku-sync and
--   every function sending through `_shared/mail.ts`), then the pages (the
--   Pages build reads the two new public keys; js/config.js names them).
--   An old tab offers no Details request; a function deployed before this
--   file draws no social marks (none set) and refuses Details request
--   (`bad-purpose`).
-- ROLLBACK: delete from public.agency_profile where key in ('instagram_url',
--   'linkedin_url', 'privacy_url', 'mail_wordmark_url',
--   'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
--   'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url',
--   'linkedin_icon_light_url'); restate the six functions from their earlier
--   bands; delete from public.supplier_email_templates where purpose =
--   'request' (once no supplier_emails row holds it) and the two checks
--   back to ('approved', 'document'); delete from public.links where slug =
--   'linkedin'; the quotation's version 2 is retired by a later version
--   (templates_guard keeps a live row). Safe to run twice.
-- ===========================================================================

-- EMAIL REDESIGN -------------------------------------------------------------

-- AGENCY PROFILE EMAIL FIELDS -----------------------------------------------

insert into public.agency_profile (key, value) values
  ('instagram_url', 'https://instagram.com/adspace.advertising'),
  ('linkedin_url', 'https://www.linkedin.com/company/adspacestudios'),
  ('privacy_url', 'adspace.me/legal/policies'),
  ('mail_wordmark_url', 'https://digital.adspace.me/img/mail/wordmark.png'),
  ('mail_wordmark_light_url', 'https://digital.adspace.me/img/mail/wordmark-light.png'),
  ('facebook_icon_url', 'https://digital.adspace.me/img/mail/facebook.png'),
  ('facebook_icon_light_url', 'https://digital.adspace.me/img/mail/facebook-light.png'),
  ('instagram_icon_url', 'https://digital.adspace.me/img/mail/instagram.png'),
  ('instagram_icon_light_url', 'https://digital.adspace.me/img/mail/instagram-light.png'),
  ('linkedin_icon_url', 'https://digital.adspace.me/img/mail/linkedin.png'),
  ('linkedin_icon_light_url', 'https://digital.adspace.me/img/mail/linkedin-light.png')
on conflict (key) do nothing;

-- END OF AGENCY PROFILE EMAIL FIELDS ----------------------------------------

create or replace function public.agency_profile_set(p_values jsonb, p_expected jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_edit text[] := array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
    'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url',
    'font_text', 'font_bold', 'font_medium', 'font_mark', 'country', 'time_zone', 'currency', 'currency_sign',
    'locale', 'tax_label', 'mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
    'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url'];
  v_lock text[] := array['portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'cdn_base',
    'verify_url', 'service_terms_url', 'privacy_url'];
  v_label jsonb := jsonb_build_object('trading_name', 'Trading name', 'legal_name', 'Legal name',
    'reg_no', 'Registration number', 'tax_no', 'Tax registration number', 'address', 'Address', 'phone', 'Phone',
    'website', 'Website', 'facebook_url', 'Facebook', 'instagram_url', 'Instagram', 'linkedin_url', 'LinkedIn', 'map_url', 'Map link', 'wordmark_url', 'Wordmark',
    'monogram_url', 'Monogram', 'favicon_url', 'Browser tab icon', 'touch_icon_url', 'Home screen icon',
    'icon_url', 'Install icon', 'font_text', 'Text font', 'font_bold', 'Heading font', 'font_medium', 'Medium font',
    'font_mark', 'Agency name font', 'country', 'Country', 'time_zone', 'Time zone', 'currency', 'Currency',
    'currency_sign', 'Currency sign', 'locale', 'Number format', 'tax_label', 'Tax name',
    'portal_domain', 'Portal address', 'link_domain', 'Short links', 'short_domain', 'File access domain',
    'sender_domain', 'Sending domain', 'cdn_base', 'Files', 'verify_url', 'Verify address',
    'service_terms_url', 'Service Terms address', 'privacy_url', 'Privacy Policy address',
    'mail_wordmark_url', 'Email wordmark', 'mail_wordmark_light_url', 'Email wordicon, dark mode',
    'facebook_icon_url', 'Facebook icon', 'facebook_icon_light_url', 'Facebook icon, dark mode',
    'instagram_icon_url', 'Instagram icon', 'instagram_icon_light_url', 'Instagram icon, dark mode',
    'linkedin_icon_url', 'LinkedIn icon', 'linkedin_icon_light_url', 'LinkedIn icon, dark mode');
  v_k text;
  v_v text;
  v_old text;
  v_ok boolean;
  v_new jsonb := '{}'::jsonb;
  v_said text[] := '{}';
  v_prof jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  perform pg_advisory_xact_lock(hashtext('agency_profile'));
  -- Every value checked before any is written.
  for v_k, v_v in select e.key, btrim(replace(coalesce(e.value, ''), E'\r', '')) from jsonb_each_text(p_values) e loop
    if not (v_k = any(v_edit) or v_k = any(v_lock)) then
      return jsonb_build_object('error', 'bad-key', 'key', v_k);
    end if;
    if v_k = any(v_lock) and not (coalesce(me.is_admin, false) or me.role = 'admin') then
      return jsonb_build_object('error', 'admin-only', 'key', v_k);
    end if;
    if v_k = 'phone' then v_v := regexp_replace(v_v, '[^0-9]', '', 'g'); end if;
    if v_k in ('website', 'portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'verify_url', 'service_terms_url', 'privacy_url') then
      v_v := lower(regexp_replace(v_v, '^https?://', '', 'i'));
      v_v := regexp_replace(v_v, '/+$', '');
    end if;
    v_ok := case
      when v_k in ('trading_name', 'legal_name') then length(v_v) between 1 and 120
      when v_k in ('reg_no', 'tax_no') then length(v_v) <= 40
      when v_k = 'address' then length(v_v) between 1 and 400
      when v_k = 'phone' then v_v ~ '^[0-9]{8,15}$'
      when v_k in ('portal_domain', 'link_domain', 'short_domain', 'sender_domain') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      when v_k in ('website', 'verify_url', 'service_terms_url', 'privacy_url') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[^\s"''<>`\\]*)?$'
      when v_k in ('facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'cdn_base', 'wordmark_url') then v_v ~ '^https://[^\s"''<>`\\]+$'
      -- An email's pictures: an address on the web alone, a mail app
      -- loading no other (2026-11-29).
      when v_k in ('mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
        'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url')
        then v_v ~ '^https://[^\s"''<>`\\]+\.png$'
      when v_k in ('monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold', 'font_medium', 'font_mark')
        then v_v ~ '^(https://|/)[^\s"''<>`\\]+$'
      when v_k = 'country' then v_v ~ '^[A-Z]{2}$'
      when v_k = 'currency' then v_v ~ '^[A-Z]{3}$'
      when v_k = 'currency_sign' then length(v_v) between 1 and 6
      when v_k = 'locale' then v_v ~ '^[a-z]{2}-[A-Z]{2}$'
      when v_k = 'tax_label' then length(v_v) between 1 and 12
      when v_k = 'time_zone' then exists (select 1 from pg_timezone_names z where z.name = v_v)
      else false end;
    if not v_ok then return jsonb_build_object('error', 'bad-value', 'key', v_k); end if;
    v_new := v_new || jsonb_build_object(v_k, v_v);
  end loop;
  -- A value changed since the page read it refuses the save whole.
  if p_expected is not null and jsonb_typeof(p_expected) = 'object' then
    for v_k, v_v in select e.key, e.value from jsonb_each_text(p_expected) e loop
      select a.value into v_old from public.agency_profile a where a.key = v_k;
      if v_old is distinct from v_v then
        return jsonb_build_object('error', 'stale', 'profile', public.agency_profile_read());
      end if;
    end loop;
  end if;
  for v_k, v_v in select e.key, e.value from jsonb_each_text(v_new) e loop
    select a.value into v_old from public.agency_profile a where a.key = v_k;
    if v_old is not distinct from v_v then continue; end if;
    insert into public.agency_profile (key, value) values (v_k, v_v)
      on conflict (key) do update set value = excluded.value;
    v_said := v_said || ((v_label ->> v_k) || ': ' || coalesce(nullif(replace(v_old, E'\n', ', '), ''), 'Not set')
      || ' → ' || coalesce(nullif(replace(v_v, E'\n', ', '), ''), 'Not set'));
    if v_k = 'sender_domain' then
      update public.mail_senders s set address = split_part(s.address, '@', 1) || '@' || v_v
       where split_part(s.address, '@', 2) is distinct from v_v;
    end if;
  end loop;
  if array_length(v_said, 1) is not null then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Agency profile', array_to_string(v_said, ' · '));
  end if;
  v_prof := public.agency_profile_read();
  return jsonb_build_object('ok', true, 'changed', coalesce(array_length(v_said, 1), 0), 'profile', v_prof);
end $$;
revoke all on function public.agency_profile_set(jsonb, jsonb) from public, anon;
grant execute on function public.agency_profile_set(jsonb, jsonb) to authenticated;

create or replace function public.agency_profile_public()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(a.key, a.value) from public.agency_profile a
     where a.key = any (array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
       'short_domain', 'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'portal_domain', 'link_domain', 'sender_domain', 'cdn_base',
       'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold',
       'font_medium', 'font_mark', 'verify_url', 'service_terms_url', 'ink_token', 'accent_token', 'ground_token',
       'time_zone', 'country', 'currency', 'currency_sign', 'locale', 'tax_label'])), '{}'::jsonb)
    || jsonb_build_object('email', (select b.address from public.mail_boxes b where b.key = 'general'));
$$;
revoke all on function public.agency_profile_public() from public;
grant execute on function public.agency_profile_public() to anon, authenticated, service_role;

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name', 'agency', 'agency legal name']
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name', 'agency', 'agency legal name']
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name', 'agency', 'agency legal name']
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices', 'agency', 'agency legal name']
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes', 'agency', 'agency legal name']
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link', 'agency', 'agency legal name']
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose']
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button']
    when 'feedback' then array['contact name', 'client name', 'link']
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link']
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid']
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

insert into public.links (slug, target_url, title, created_by)
select 'linkedin', a.value, 'LinkedIn', public.agency('trading_name')
  from public.agency_profile a
 where a.key = 'linkedin_url' and a.value ~ '^https://'
on conflict (slug) do nothing;

-- Supplier emails: Details request.
alter table public.supplier_email_templates drop constraint if exists supplier_email_templates_purpose_check;
alter table public.supplier_email_templates add constraint supplier_email_templates_purpose_check
  check (purpose in ('approved', 'document', 'request'));
alter table public.supplier_emails drop constraint if exists supplier_emails_purpose_check;
alter table public.supplier_emails add constraint supplier_emails_purpose_check
  check (purpose in ('approved', 'document', 'request'));

insert into public.supplier_email_templates (purpose, subject, body)
values ('request', 'Supplier details requested · {agency}',
  E'Dear {contact name},\n\n'
  || E'To register {supplier name} as a supplier of {agency legal name}, {agency} requires your company and bank details.\n\n'
  || E'1. Open the form with the button below.\n2. Enter your company, contact and bank details.\n'
  || E'3. Check the details and submit the form.\n\n'
  || E'Please provide the details by {reply by}. Should you have any questions, please reply to this email.\n\n'
  || E'Yours sincerely,\n{sender name}\n{agency legal name}')
on conflict (purpose) do nothing;

-- The quotation's email, version 2: the steps to confirm it.
insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
select 'client.quotation', 'client', 'en', 2, t.subject,
  E'Dear {contact name},\n\nThank you for your interest in {agency}. '
  || E'Please find attached our quotation {document reference} for {client name}, '
  || E'dated {document date} and valid until {valid until}.\n\n'
  || E'To confirm the quotation:\n\n1. Open the quotation with the button below.\n2. Review the services and the total.\n'
  || E'3. Sign the quotation with the code that will be emailed to you.\n\n'
  || E'Should you have any questions, please reply to this email.\n\nYours sincerely,\n{sender name}\n{agency legal name}',
  'live', (now() at time zone public.agency_tz())::date, now()
  from public.templates t
 where t.key = 'client.quotation' and t.language = 'en' and t.version = 1
   and not exists (select 1 from public.templates x where x.key = 'client.quotation' and x.language = 'en' and x.version >= 2);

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
    'currency', case s.currency when 'SGD' then 'SGD' else 'MYR' end,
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

create or replace function public.supplier_email_begin(p_supplier uuid, p_purpose text, p_document uuid,
  p_cc boolean, p_subject text, p_body text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  p   jsonb;
  v_s text;
  v_b text;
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
  v_s := btrim(regexp_replace(public.supplier_email_fill(p_subject, p->'values'), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(p_body, p->'values'), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  insert into public.supplier_emails (supplier_id, document_id, purpose, to_email, cc_email, subject, body, sent_by)
  values (p_supplier, case when p_purpose = 'document' then p_document end, p_purpose, p->'to'->>'email',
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
  e  public.supplier_emails;
  s  public.suppliers;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into e from public.supplier_emails x where x.id = p_id and x.sent_by = me.id and x.status = 'sending' for update;
  if e.id is null then return jsonb_build_object('error', 'not-found'); end if;
  update public.supplier_emails x set status = p_status, provider_id = nullif(p_provider, ''),
    error = left(nullif(p_error, ''), 480), sent_at = case when p_status = 'sent' then now() end
   where x.id = p_id;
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
revoke all on function public.supplier_email_done(uuid, text, text, text) from public, anon;
grant execute on function public.supplier_email_done(uuid, text, text, text) to authenticated;

create or replace function public.supplier_email_template_save(p_purpose text, p_subject text, p_body text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  t   public.supplier_email_templates;
  v_s text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.email_template_may('supplier') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.supplier_email_templates x where x.purpose = p_purpose for update;
  if t.purpose is null then return jsonb_build_object('error', 'bad-purpose'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b, 'supplier');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Body'::text; end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.supplier_email_templates x set subject = v_s, body = v_b, updated_at = now(), updated_by = me.id
   where x.purpose = p_purpose;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', 'Supplier emails',
          case p_purpose when 'approved' then 'Supplier approved' when 'request' then 'Supplier details request' else 'Document' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;

-- END OF EMAIL REDESIGN ------------------------------------------------------

select public.functions_tidy();
