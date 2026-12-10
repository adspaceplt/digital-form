-- ===========================================================================
-- APP FLAGS HOLD THE PAGES' STATE (audit 2, release 16a; QR, 2026-12-09;
-- approved by the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: the agency profile holds facts about the agency; two of its keys are
-- the pages' own running state (the deploy key's day and GitHub's last
-- refusal), and `ops_settings` holds one marker no page reads. Operational
-- state lives in `app_flags` (S4's storage part, S5).
--
-- WHAT IT CHANGES
--   * `deploy_key_expires` and `deploy_refused_at` move from
--     `agency_profile` to `app_flags` (same keys; the value in `note`,
--     `on_now` true where it is set). Settings › Agency profile keeps Deploy
--     key expires on where it is, read and saved the same:
--     `agency_profile_read` answers both keys as before, `agency_profile_set`
--     reads and writes them in `app_flags` (every check, refusal, stale
--     answer and Activity line as before), `agency_deploy_note` writes the
--     refusal there.
--   * `ops_settings`' one row (`test_tasks_cleared`) is copied to
--     `app_flags` (its time and count as the note), so the 2026-09-24 clear
--     still finds its marker. The table is dropped by
--     2026-12-11-ops-settings-dropped.sql.
--   * `agency_profile_drift()`: the stored addresses built from other keys
--     (the Verify address from the portal address, the wordmark on the
--     files' base, an email's eight pictures on the portal address), each
--     one that no longer matches its parts as {key, stored, built}; the
--     service role's alone (`tests/profiledriftsql.js`).
--
-- ORDER: this file alone (no page changes; the Pages build reads
--   `agency_profile_public`, which lists neither key). An old tab reads and
--   saves the same answer.
--
-- ROLLBACK: restate `agency_profile_read` (AGENCY PROFILE),
--   `agency_deploy_note` (DEPLOY KEY EXPIRY) and `agency_profile_set` (its
--   definition before this band, on main before 2026-12-11) as they stood;
--   insert into public.agency_profile (key, value) select f.key, coalesce(f.note, '')
--     from public.app_flags f where f.key in ('deploy_key_expires', 'deploy_refused_at')
--     on conflict (key) do update set value = excluded.value;
--   delete from public.app_flags where key in ('deploy_key_expires', 'deploy_refused_at', 'test_tasks_cleared');
--   drop function public.agency_profile_drift();
--   Safe to run twice.
-- ===========================================================================

-- APP FLAGS HOLD THE PAGES' STATE --------------------------------------------

insert into public.app_flags (key, on_now, note, set_by, set_at)
select a.key, coalesce(a.value, '') <> '', coalesce(a.value, ''), 'migration', now()
  from public.agency_profile a
 where a.key in ('deploy_key_expires', 'deploy_refused_at')
on conflict (key) do nothing;
delete from public.agency_profile where key in ('deploy_key_expires', 'deploy_refused_at');

do $$
begin
  if to_regclass('public.ops_settings') is not null then
    execute $q$insert into public.app_flags (key, on_now, note, set_by, set_at)
      select o.key, true, o.value::text, 'migration', o.updated_at
        from public.ops_settings o where o.key = 'test_tasks_cleared'
      on conflict (key) do nothing$q$;
  end if;
end $$;

create or replace function public.agency_profile_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_team() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    return jsonb_build_object('error', 'denied');
  end if;
  -- The deploy key's two keys are kept in app_flags (r16a) and answered
  -- here as the profile's, as before.
  return coalesce((select jsonb_object_agg(a.key, a.value) from public.agency_profile a), '{}'::jsonb)
      || coalesce((select jsonb_object_agg(f.key, coalesce(f.note, '')) from public.app_flags f
                    where f.key in ('deploy_key_expires', 'deploy_refused_at')), '{}'::jsonb)
      || jsonb_build_object('email', (select b.address from public.mail_boxes b where b.key = 'general'));
end $$;

create or replace function public.agency_deploy_note(p_refused boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.ops_granted('team.settings', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  insert into public.app_flags (key, on_now, note, set_by, set_at)
  values ('deploy_refused_at', coalesce(p_refused, false),
          case when coalesce(p_refused, false) then to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') else '' end,
          (public.ops_me()).name, now())
  on conflict (key) do update set on_now = excluded.on_now, note = excluded.note, set_by = excluded.set_by, set_at = excluded.set_at;
  return jsonb_build_object('ok', true);
end $$;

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
      v_old := case when v_k = any(v_system) then (select f.note from public.app_flags f where f.key = v_k)
                    else (select a.value from public.agency_profile a where a.key = v_k) end;
      if coalesce(v_old, '') is distinct from coalesce(v_v, '') then
        return jsonb_build_object('error', 'stale', 'profile', public.agency_profile_read());
      end if;
    end loop;
  end if;
  for v_k, v_v in select e.key, e.value from jsonb_each_text(v_new) e loop
    v_old := case when v_k = any(v_system) then (select f.note from public.app_flags f where f.key = v_k)
                  else (select a.value from public.agency_profile a where a.key = v_k) end;
    if coalesce(v_old, '') = v_v then continue; end if;
    -- The deploy key's day is the pages' state, kept in app_flags (r16a).
    if v_k = any(v_system) then
      insert into public.app_flags (key, on_now, note, set_by, set_at) values (v_k, v_v <> '', v_v, me.name, now())
        on conflict (key) do update set on_now = excluded.on_now, note = excluded.note, set_by = excluded.set_by, set_at = excluded.set_at;
    else
      insert into public.agency_profile (key, value) values (v_k, v_v)
        on conflict (key) do update set value = excluded.value;
    end if;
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

/* The stored addresses that are built from other keys, each one that no
   longer matches its parts (r16a, S4's storage part): read by the release
   and `tests/profiledriftsql.js`; the service role's alone. */
create or replace function public.agency_profile_drift()
returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (select a.key, a.value from public.agency_profile a),
  b(key, built) as (
    select 'verify_url', (select value from p where key = 'portal_domain') || '/verify'
    union all select 'wordmark_url', (select value from p where key = 'cdn_base') || '/'
      || regexp_replace((select value from p where key = 'wordmark_url'), '^.*/', '')
    union all select x.key, 'https://' || (select value from p where key = 'portal_domain') || '/img/mail/' || x.file || '.png'
      from (values ('mail_wordmark_url', 'wordmark'), ('mail_wordmark_light_url', 'wordmark-light'),
                   ('facebook_icon_url', 'facebook'), ('facebook_icon_light_url', 'facebook-light'),
                   ('instagram_icon_url', 'instagram'), ('instagram_icon_light_url', 'instagram-light'),
                   ('linkedin_icon_url', 'linkedin'), ('linkedin_icon_light_url', 'linkedin-light')) x(key, file))
  select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'stored', p.value, 'built', b.built) order by b.key), '[]'::jsonb)
    from b left join p on p.key = b.key
   where p.value is distinct from b.built;
$$;
revoke all on function public.agency_profile_drift() from public, anon, authenticated;
grant execute on function public.agency_profile_drift() to service_role;

-- END OF APP FLAGS HOLD THE PAGES' STATE -------------------------------------

select public.functions_tidy();
