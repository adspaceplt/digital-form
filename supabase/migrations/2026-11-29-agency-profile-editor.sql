-- ===========================================================================
-- AGENCY PROFILE EDITOR — Settings › Agency (2026-11-29)
-- ===========================================================================
-- WHY: the Settings review of 2026-11-29, approved by the user ("Settings as
-- recommended"): the agency's own values (`agency_profile`, release 6) had
-- no editor; Settings › Agency › Agency profile now edits them.
-- WHAT IT CHANGES
--   * `agency_profile_set(p_values jsonb, p_expected jsonb)`: Business
--     settings at Manage (`ops_granted('team.settings', 'manage')`); the
--     web addresses (portal, short links, file access domain, sending domain,
--     files, the verify and Service Terms addresses) an admin's alone
--     (`admin-only`). Every value is checked before any is written
--     (`bad-key`, `bad-value` naming the key); `p_expected` holds the
--     values the page read, and one changed since refuses `stale` with the
--     profile as it stands. A changed sending domain moves every section's
--     sender to it in the same transaction (`mail_senders_domain` holds the
--     address to the profile). Filed `team.changed` under Agency profile,
--     from and to, one entry a save. Answers the profile, read back.
--   * `template_fields`, `template_fields_all`: the `ai-prompt` kind's
--     fields (brand, handle, what, ai.report-draft.avoid: the ones its
--     versions hold), so Settings › Templates saves an AI prompt as every
--     other kind; every other kind's list unchanged.
--   * `agency_profile_public()` (anon): the profile's public values on a
--     fixed list, and the General mailbox as `email`: what the Pages build
--     reads before it stamps (`.github/agency.js`), so `js/config.js` is
--     its output. Joins `open_to_anon`.
--   * `agency_deploy_ok()`: whether the caller may start the pages'
--     rebuild (`agency-deploy`), Business settings at Manage.
-- ORDER: FUNCTION HYGIENE (open_to_anon names agency_profile_public), this
--   file, the `agency-deploy` function, then the pages and the workflow
--   (an old tab never calls any of it; a build before this file fails at
--   its profile read and deploys nothing, the site staying as it was).
-- ROLLBACK: `drop function public.agency_profile_set(jsonb, jsonb); drop
--   function public.agency_profile_public(); drop function
--   public.agency_deploy_ok();`, and
--   the two template field functions from UNDO SEND (their last
--   definitions before this band).
--   Safe to run twice.
-- ===========================================================================

-- AGENCY PROFILE EDITOR ------------------------------------------------------

create or replace function public.agency_profile_set(p_values jsonb, p_expected jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_edit text[] := array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
    'facebook_url', 'map_url', 'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url',
    'font_text', 'font_bold', 'font_medium', 'font_mark', 'country', 'time_zone', 'currency', 'currency_sign',
    'locale', 'tax_label'];
  v_lock text[] := array['portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'cdn_base',
    'verify_url', 'service_terms_url'];
  v_label jsonb := jsonb_build_object('trading_name', 'Trading name', 'legal_name', 'Legal name',
    'reg_no', 'Registration number', 'tax_no', 'Tax registration number', 'address', 'Address', 'phone', 'Phone',
    'website', 'Website', 'facebook_url', 'Facebook', 'map_url', 'Map link', 'wordmark_url', 'Wordmark',
    'monogram_url', 'Monogram', 'favicon_url', 'Browser tab icon', 'touch_icon_url', 'Home screen icon',
    'icon_url', 'Install icon', 'font_text', 'Text font', 'font_bold', 'Heading font', 'font_medium', 'Medium font',
    'font_mark', 'Agency name font', 'country', 'Country', 'time_zone', 'Time zone', 'currency', 'Currency',
    'currency_sign', 'Currency sign', 'locale', 'Number format', 'tax_label', 'Tax name',
    'portal_domain', 'Portal address', 'link_domain', 'Short links', 'short_domain', 'File access domain',
    'sender_domain', 'Sending domain', 'cdn_base', 'Files', 'verify_url', 'Verify address',
    'service_terms_url', 'Service Terms address');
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
    if v_k in ('website', 'portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'verify_url', 'service_terms_url') then
      v_v := lower(regexp_replace(v_v, '^https?://', '', 'i'));
      v_v := regexp_replace(v_v, '/+$', '');
    end if;
    v_ok := case
      when v_k in ('trading_name', 'legal_name') then length(v_v) between 1 and 120
      when v_k in ('reg_no', 'tax_no') then length(v_v) <= 40
      when v_k = 'address' then length(v_v) between 1 and 400
      when v_k = 'phone' then v_v ~ '^[0-9]{8,15}$'
      when v_k in ('portal_domain', 'link_domain', 'short_domain', 'sender_domain') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      when v_k in ('website', 'verify_url', 'service_terms_url') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[^\s"''<>`\\]*)?$'
      when v_k in ('facebook_url', 'map_url', 'cdn_base', 'wordmark_url') then v_v ~ '^https://[^\s"''<>`\\]+$'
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


/* The AI prompts' fields (2026-11-29), so Settings › Templates saves a
   prompt as every other kind: the four its versions already hold. */
create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'sender name', 'agency', 'agency legal name']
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
    'ai-prompt', to_jsonb(public.template_fields('ai-prompt'))) end $$;
revoke all on function public.template_fields_all() from public, anon;

/* The profile's public values (2026-11-29, the user's option A): what the
   Pages build reads before it stamps, so `js/config.js` is the build's
   output. A fixed list of keys, each public by nature (names, address,
   registration, domains, files, faces, tokens, country), and the General
   mailbox as `email`; anything added to the profile later is answered only
   once named here (`agencysql` fails on a key it does not list). */
create or replace function public.agency_profile_public()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(a.key, a.value) from public.agency_profile a
     where a.key = any (array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
       'short_domain', 'facebook_url', 'map_url', 'portal_domain', 'link_domain', 'sender_domain', 'cdn_base',
       'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold',
       'font_medium', 'font_mark', 'verify_url', 'service_terms_url', 'ink_token', 'accent_token', 'ground_token',
       'time_zone', 'country', 'currency', 'currency_sign', 'locale', 'tax_label'])), '{}'::jsonb)
    || jsonb_build_object('email', (select b.address from public.mail_boxes b where b.key = 'general'));
$$;
revoke all on function public.agency_profile_public() from public;
grant execute on function public.agency_profile_public() to anon, authenticated, service_role;

/* Who may start the pages' rebuild after a save (`agency-deploy`): the
   profile's own editors, Business settings at Manage. */
create or replace function public.agency_deploy_ok()
returns boolean
language sql stable security definer set search_path = public as $$
  select (public.ops_me()).id is not null and public.ops_granted('team.settings', 'manage');
$$;
revoke all on function public.agency_deploy_ok() from public, anon;
grant execute on function public.agency_deploy_ok() to authenticated;

-- END OF AGENCY PROFILE EDITOR -----------------------------------------------

select public.functions_tidy();
