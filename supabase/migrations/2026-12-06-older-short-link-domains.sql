-- ===========================================================================
-- OLDER SHORT LINK DOMAINS — codes printed on an earlier short link domain
-- open from /scan/ (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, relayed by the coordinator): /scan/ opens a code on the
-- portal's host or the short-link host and refuses every other. Codes
-- already printed on the earlier short link domain (go.adspace.me, phased
-- out but still answering) must open too, read from the agency profile and
-- never typed in code.
-- LAYERS (DESIGN.md §7): agency (one profile value); no table, no word.
-- WHAT IT CHANGES
--   * `agency_profile` gains `link_hosts_more`, Previous short link domains: a
--     comma list of hosts, seeded once with go.adspace.me (a key already
--     set keeps its value).
--   * `agency_profile_public` answers it (the Pages build writes it into
--     js/config.js; `.github/agency.js` fails a build where it is empty).
--   * `agency_profile_set`: the System account's, with the other web
--     addresses (Settings › Agency profile › Short links); `https://`,
--     spaces and slashes taken off, lower case, one to ten hosts, refused
--     `bad-value` otherwise.
-- ORDER: this file, then the pages. A build before this file reads the
--   profile with no `link_hosts_more` and fails (deploying nothing), so the
--   file goes first; a page from before reads no older hosts and refuses a
--   go.adspace.me code as it does today.
-- ROLLBACK: restate `agency_profile_public` from
--   2026-11-29-email-redesign.sql and `agency_profile_set` from
--   2026-12-05-document-template-signing.sql (their schema.sql text before
--   this file); delete from public.agency_profile where key =
--   'link_hosts_more'; then deploy pages whose js/config.js holds no
--   `link_hosts_more`. Safe to run twice.
-- ===========================================================================

-- OLDER SHORT LINK DOMAINS ---------------------------------------------------

insert into public.agency_profile (key, value) values ('link_hosts_more', 'go.adspace.me')
on conflict (key) do nothing;

create or replace function public.agency_profile_public()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_object_agg(a.key, a.value) from public.agency_profile a
     where a.key = any (array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
       'short_domain', 'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'portal_domain', 'link_domain', 'link_hosts_more', 'sender_domain', 'cdn_base',
       'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold',
       'font_medium', 'font_mark', 'verify_url', 'service_terms_url', 'ink_token', 'accent_token', 'ground_token',
       'time_zone', 'country', 'currency', 'currency_sign', 'locale', 'tax_label'])), '{}'::jsonb)
    || jsonb_build_object('email', (select b.address from public.mail_boxes b where b.key = 'general'));
$$;
revoke all on function public.agency_profile_public() from public;
grant execute on function public.agency_profile_public() to anon, authenticated, service_role;

create or replace function public.agency_profile_set(p_values jsonb, p_expected jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_edit text[] := array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
    'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url',
    'font_text', 'font_bold', 'font_medium', 'font_mark', 'country', 'time_zone', 'currency', 'currency_sign',
    'locale', 'tax_label', 'mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
    'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url', 'chop_url'];
  v_lock text[] := array['portal_domain', 'link_domain', 'link_hosts_more', 'short_domain', 'sender_domain', 'cdn_base',
    'verify_url', 'service_terms_url', 'privacy_url'];
  v_system text[] := array['deploy_key_expires'];
  v_label jsonb := jsonb_build_object('trading_name', 'Trading name', 'legal_name', 'Legal name',
    'reg_no', 'Business Registration Number (BRN)', 'tax_no', 'Tax Registration Number', 'address', 'Address', 'phone', 'Phone',
    'website', 'Website', 'facebook_url', 'Facebook', 'instagram_url', 'Instagram', 'linkedin_url', 'LinkedIn', 'map_url', 'Map link', 'wordmark_url', 'Wordmark',
    'monogram_url', 'Monogram', 'favicon_url', 'Browser tab icon', 'touch_icon_url', 'Home screen icon',
    'icon_url', 'Install icon', 'font_text', 'Text font', 'font_bold', 'Heading font', 'font_medium', 'Medium font',
    'font_mark', 'Agency name font', 'country', 'Country', 'time_zone', 'Time zone', 'currency', 'Currency',
    'currency_sign', 'Currency sign', 'locale', 'Number format', 'tax_label', 'Tax name',
    'portal_domain', 'Portal address', 'link_domain', 'Short links', 'link_hosts_more', 'Previous short link domains', 'short_domain', 'File access domain',
    'sender_domain', 'Sending domain', 'cdn_base', 'Files', 'verify_url', 'Verify address',
    'service_terms_url', 'Service Terms address', 'privacy_url', 'Privacy Policy address',
    'mail_wordmark_url', 'Email wordmark', 'mail_wordmark_light_url', 'Email wordicon, dark mode',
    'facebook_icon_url', 'Facebook icon', 'facebook_icon_light_url', 'Facebook icon, dark mode',
    'instagram_icon_url', 'Instagram icon', 'instagram_icon_light_url', 'Instagram icon, dark mode',
    'linkedin_icon_url', 'LinkedIn icon', 'linkedin_icon_light_url', 'LinkedIn icon, dark mode',
    'deploy_key_expires', 'Deploy key expires on', 'chop_url', 'Company chop');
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
    if not (v_k = any(v_edit) or v_k = any(v_lock) or v_k = any(v_system)) then
      return jsonb_build_object('error', 'bad-key', 'key', v_k);
    end if;
    -- The web addresses and the deploy key's day: the System account's alone.
    if (v_k = any(v_lock) or v_k = any(v_system)) and not coalesce(me.system, false) then
      return jsonb_build_object('error', 'system-only', 'key', v_k);
    end if;
    if v_k = 'phone' then v_v := regexp_replace(v_v, '[^0-9]', '', 'g'); end if;
    if v_k in ('website', 'portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'verify_url', 'service_terms_url', 'privacy_url') then
      v_v := lower(regexp_replace(v_v, '^https?://', '', 'i'));
      v_v := regexp_replace(v_v, '/+$', '');
    end if;
    -- Previous short link domains: a list, a comma between (2026-12-06).
    if v_k = 'link_hosts_more' then
      v_v := lower(regexp_replace(regexp_replace(v_v, 'https?://', '', 'gi'), '[\s/]+', '', 'g'));
    end if;
    v_ok := case
      when v_k in ('trading_name', 'legal_name') then length(v_v) between 1 and 120
      when v_k in ('reg_no', 'tax_no') then length(v_v) <= 40
      when v_k = 'address' then length(v_v) between 1 and 400
      when v_k = 'phone' then v_v ~ '^[0-9]{8,15}$'
      when v_k in ('portal_domain', 'link_domain', 'short_domain', 'sender_domain') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      when v_k = 'link_hosts_more' then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(,[a-z0-9-]+(\.[a-z0-9-]+)+){0,9}$'
      when v_k in ('website', 'verify_url', 'service_terms_url', 'privacy_url') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[^\s"''<>`\\]*)?$'
      when v_k in ('facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'cdn_base', 'wordmark_url') then v_v ~ '^https://[^\s"''<>`\\]+$'
      -- An email's pictures: an address on the web alone, a mail app
      -- loading no other (2026-11-29).
      when v_k in ('mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
        'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url')
        then v_v ~ '^https://[^\s"''<>`\\]+\.png$'
      -- The company chop: a picture on the web or the site, or none.
      when v_k = 'chop_url' then v_v = '' or v_v ~ '^(https://|/)[^\s"''<>`\\]+$'
      when v_k in ('monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold', 'font_medium', 'font_mark')
        then v_v ~ '^(https://|/)[^\s"''<>`\\]+$'
      when v_k = 'country' then v_v ~ '^[A-Z]{2}$'
      when v_k = 'currency' then v_v ~ '^[A-Z]{3}$'
      when v_k = 'currency_sign' then length(v_v) between 1 and 6
      when v_k = 'locale' then v_v ~ '^[a-z]{2}-[A-Z]{2}$'
      when v_k = 'tax_label' then length(v_v) between 1 and 12
      when v_k = 'deploy_key_expires' then v_v = '' or (v_v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and pg_input_is_valid(v_v, 'date'))
      when v_k = 'time_zone' then exists (select 1 from pg_timezone_names z where z.name = v_v)
      else false end;
    if not v_ok then return jsonb_build_object('error', 'bad-value', 'key', v_k); end if;
    v_new := v_new || jsonb_build_object(v_k, v_v);
  end loop;
  -- A value changed since the page read it refuses the save whole.
  if p_expected is not null and jsonb_typeof(p_expected) = 'object' then
    for v_k, v_v in select e.key, e.value from jsonb_each_text(p_expected) e loop
      -- A key never saved reads as empty on the page: absent and empty agree.
      select a.value into v_old from public.agency_profile a where a.key = v_k;
      if coalesce(v_old, '') is distinct from coalesce(v_v, '') then
        return jsonb_build_object('error', 'stale', 'profile', public.agency_profile_read());
      end if;
    end loop;
  end if;
  for v_k, v_v in select e.key, e.value from jsonb_each_text(v_new) e loop
    select a.value into v_old from public.agency_profile a where a.key = v_k;
    if coalesce(v_old, '') = v_v then continue; end if;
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

-- END OF OLDER SHORT LINK DOMAINS --------------------------------------------
