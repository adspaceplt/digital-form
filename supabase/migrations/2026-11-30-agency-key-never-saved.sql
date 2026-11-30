-- ===========================================================================
-- AGENCY PROFILE: A KEY NEVER SAVED (2026-11-30)
-- ===========================================================================
-- WHY (the user, 30 Nov): Settings › Agency profile › Deploy key expires on
-- refused every save as "changed by someone else". The key had never been
-- saved: the page read it as empty and sent '' as expected, the database
-- held no row (null), and the stale check took null against '' as a change.
-- Any optional key never saved met the same refusal. Safe to run twice.
--
-- WHAT IT CHANGES
--   * `agency_profile_set`: an absent key and an empty value agree, in the
--     stale check and in the "nothing changed" check (an empty value for a
--     key never saved writes nothing and files nothing).
--
-- Restates `agency_profile_set` (REGISTRATION LABELS' band).
--
-- ORDER: this file alone; no page or function changes. An open tab saves
-- as soon as it is applied.
--
-- ROLLBACK: restore `agency_profile_set` from the REGISTRATION LABELS band
-- as it stood before this file (the two comparisons without coalesce).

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
  v_admin text[] := array['deploy_key_expires'];
  v_label jsonb := jsonb_build_object('trading_name', 'Trading name', 'legal_name', 'Legal name',
    'reg_no', 'Business Registration Number (BRN)', 'tax_no', 'Tax Registration Number', 'address', 'Address', 'phone', 'Phone',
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
    'linkedin_icon_url', 'LinkedIn icon', 'linkedin_icon_light_url', 'LinkedIn icon, dark mode',
    'deploy_key_expires', 'Deploy key expires on');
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
    if not (v_k = any(v_edit) or v_k = any(v_lock) or v_k = any(v_admin)) then
      return jsonb_build_object('error', 'bad-key', 'key', v_k);
    end if;
    if (v_k = any(v_lock) or v_k = any(v_admin)) and not (coalesce(me.is_admin, false) or me.role = 'admin') then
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

revoke all on function public.agency_profile_set(jsonb, jsonb) from public, anon;
grant execute on function public.agency_profile_set(jsonb, jsonb) to authenticated;
