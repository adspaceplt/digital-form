-- ===========================================================================
-- RATE CARD FIELDS (audit 2, release 15.1 remainder; QR, 2026-12-11)
-- ===========================================================================
-- WHY: the Rate Card's words (templates, kind `rate-card`) still typed
-- figures that are settings or the agency profile's: the currency, the tax
-- and its rate, the plans' minimum term, the sign before a talent fee; and
-- one line stood typed in three blocks (audit 2, T7; held from r15.1, QR
-- approved 11 Dec).
--
-- LAYERS (DESIGN.md §7): agency (the currency's name joins the profile,
-- edited in Settings, Agency profile); content (the words keep fields, the
-- figures read where they are set); no figure or wording typed here: every
-- replacement below is found from the words, the profile and the settings
-- as they stand.
--
-- WHAT IT CHANGES
--   * `agency_profile` key `currency_name` (Currency name, 1 to 40
--     characters, `agency_profile_set` restated with it). Seeded empty; where
--     empty, taken once from the Terms of Service's own words, the name
--     before the sign in brackets.
--   * `rate_card_text.shared`: a block other blocks include by its field, its
--     key's words (`account_management` is `{account management}`). The line
--     the three What's Included blocks share (Social Media Accounts, Without
--     Ads, With Ads) becomes the block `account_management` (Shared lines),
--     its words copied from them, and each of the three takes the field in
--     its place.
--   * `rate_card_values(p_lines)`: the card's fields and their values today:
--     {currency name}, {currency sign}, {tax name} (profile), {tax rate} (the
--     `sst_pct` setting, as 8%), {minimum term} and {minimum term in words}
--     (the longest minimum of the live plans, six), and each shared block's
--     words where `p_lines`. `number_words(n)`: one to ninety-nine in words.
--   * New versions, live from today, of each block whose words carry those
--     figures, each figure replaced by its field; earlier versions stay.
--   * `rate_card_draft` (and so Publish) fills the fields: the draft's words
--     read as before, word for word, and the shared block is not a block
--     of its own there. `rate_card_text_read` adds `shown` (the words
--     filled) and `shared`; `rate_card_text_save` refuses a field the card
--     does not fill (`unknown-field`, with the list) and answers the blocks.
--     {valid until} is the Terms of Service's alone, as the PDF fills it.
--
-- ORDER: this file; then the pages (Services' Review compares `shown`;
--   Settings, Agency profile shows Currency name). Safe to run twice: the
--   column and key if not exists; each replacement finds nothing the second
--   time.
-- An open tab: until it reloads, the wording list shows the fields as
--   typed and Review counts each changed block as changed; a save from it
--   still works (its answer's blocks are read on its next open).
-- ROLLBACK: restate `rate_card_text_read`, `rate_card_text_save`,
--   `rate_card_draft` from RATE CARD WORDING ON TEMPLATES and
--   `agency_profile_set` from its last band (git show HEAD~1:supabase/schema.sql);
--   drop function public.rate_card_values(boolean), public.number_words(integer);
--   then publish each block's earlier words again from Settings, Templates,
--   Rate card wording (a live version is never deleted); then
--   delete from public.rate_card_text where shared;
--   alter table public.rate_card_text drop column if exists shared;
--   delete from public.agency_profile where key = 'currency_name';
-- ===========================================================================

-- RATE CARD FIELDS -----------------------------------------------------------

alter table public.rate_card_text add column if not exists shared boolean not null default false;
comment on column public.rate_card_text.shared is
  'A block other blocks include by its field: the key''s words ({account management}). Not a block of the draft on its own.';

insert into public.agency_profile (key, value) values ('currency_name', '') on conflict (key) do nothing;

/* One to ninety-nine in words (six, twenty-four); another number as its
   figure. */
create or replace function public.number_words(p_n integer) returns text
language sql immutable set search_path = public as $$
  select case
    when p_n is null then null
    when p_n between 0 and 19 then (array['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
      'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'])[p_n + 1]
    when p_n between 20 and 99 then (array['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'])[p_n / 10 - 1]
      || case when p_n % 10 = 0 then '' else '-' || (array['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'])[p_n % 10] end
    else p_n::text end $$;
revoke all on function public.number_words(integer) from public, anon, authenticated;

/* The Rate Card's fields and their values today: the profile's currency and
   tax, the tax rate setting, the live plans' minimum term; and, where
   p_lines, each shared block's words in force. A field left blank stays as
   typed. */
create or replace function public.rate_card_values(p_lines boolean default true) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
      'currency name', nullif(public.agency('currency_name'), ''),
      'currency sign', nullif(public.agency('currency_sign'), ''),
      'tax name', nullif(public.agency('tax_label'), ''),
      'tax rate', (select trim_scale(x.v)::text || '%' from (select public.app_setting('sst_pct', (now() at time zone public.agency_tz())::date) as v) x where x.v is not null),
      'minimum term', (select max(s.min_months)::text from public.services s where s.active and s.spec ->> 'role' = 'plan'),
      'minimum term in words', (select public.number_words(max(s.min_months)) from public.services s where s.active and s.spec ->> 'role' = 'plan'))
    || case when p_lines then coalesce((select jsonb_object_agg(replace(t.key, '_', ' '), coalesce(w.body, ''))
                                          from public.rate_card_text t
                                          left join lateral public.template_in_force('ratecard.' || t.key, 'en', (now() at time zone public.agency_tz())::date) w on true
                                         where t.shared), '{}'::jsonb)
            else '{}'::jsonb end $$;
revoke all on function public.rate_card_values(boolean) from public, anon, authenticated;

do $rcf$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_sign  text := coalesce(public.agency('currency_sign'), '');
  v_tax   text := coalesce(public.agency('tax_label'), '');
  v_name  text;
  v_rate  text;
  v_min   integer;
  v_line  text;
  v_n     integer;
  v_esc   text;
  r       record;
  v_new   text;
begin
  -- The line the three What's Included blocks share, a block of its own.
  if not exists (select 1 from public.rate_card_text t where t.key = 'account_management') then
    select count(*), min(x.l) into v_n, v_line
      from (select l from public.rate_card_text t
              join lateral public.template_in_force('ratecard.' || t.key, 'en', v_today) w on true
              cross join lateral regexp_split_to_table(w.body, E'\n') l
             where t.key in ('accounts_included', 'plans_included', 'plans_ads_included') and btrim(l) <> ''
             group by l having count(distinct t.key) = 3) x;
    if v_n = 1 then
      insert into public.rate_card_text (key, label, page, position, shared)
      values ('account_management', 'Account management line', 'Shared lines', 9, true);
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
      values ('ratecard.account_management', 'rate-card', 'en', 1, '', v_line, 'live', v_today, now())
      on conflict do nothing;
    end if;
  end if;
  select w.body into v_line
    from public.rate_card_text t
    join lateral public.template_in_force('ratecard.' || t.key, 'en', v_today) w on true
   where t.key = 'account_management' and t.shared;

  -- The currency's name, once, from the words before the sign in brackets.
  v_esc := regexp_replace(v_sign, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g');
  if coalesce(public.agency('currency_name'), '') = '' and v_sign <> '' then
    select substring(w.body from '([[:upper:]][[:alpha:]]*(?: [[:upper:]][[:alpha:]]*)*) \(' || v_esc || '\)') into v_name
      from public.template_in_force('ratecard.terms', 'en', v_today) w;
    if coalesce(v_name, '') <> '' then
      update public.agency_profile set value = v_name, updated_at = now() where key = 'currency_name' and value = '';
    end if;
  end if;
  v_name := coalesce(public.agency('currency_name'), '');
  v_rate := (select trim_scale(public.app_setting('sst_pct', v_today))::text);
  v_min := (select max(s.min_months) from public.services s where s.active and s.spec ->> 'role' = 'plan');

  -- Each block's figures as their fields: a new version, live from today.
  for r in select t.key, w.body
             from public.rate_card_text t
             join lateral public.template_in_force('ratecard.' || t.key, 'en', v_today) w on true
            where not t.shared
            order by t.position, t.key loop
    v_new := r.body;
    if v_line is not null and v_line <> '' then
      v_new := array_to_string(array(select case when l = v_line then '{account management}' else l end
                                       from regexp_split_to_table(v_new, E'\n') with ordinality as x (l, o) order by o), E'\n');
    end if;
    if v_name <> '' and v_sign <> '' then
      v_new := replace(v_new, v_name || ' (' || v_sign || ')', '{currency name} ({currency sign})');
    end if;
    if v_sign <> '' then
      v_new := replace(v_new, '(' || v_sign || ')', '({currency sign})');
      v_new := regexp_replace(v_new, '(^|[^[:alpha:]])' || v_esc || '( ?[0-9])', '\1{currency sign}\2', 'g');
    end if;
    if v_tax <> '' then
      v_new := replace(v_new, '(' || v_tax || ')', '({tax name})');
    end if;
    if v_rate is not null then
      v_new := regexp_replace(v_new, '(^|[^0-9.,])' || replace(v_rate, '.', '\.') || '%', '\1{tax rate}', 'g');
    end if;
    if v_min is not null then
      v_new := replace(v_new, public.number_words(v_min) || ' (' || v_min || ')', '{minimum term in words} ({minimum term})');
    end if;
    if v_new <> r.body then
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
      values ('ratecard.' || r.key, 'rate-card', 'en',
              (select max(x.version) + 1 from public.templates x where x.key = 'ratecard.' || r.key and x.language = 'en'),
              '', v_new, 'live', v_today, now());
    end if;
  end loop;
end $rcf$;

/* The blocks in their order, the words in force today as typed (value) and
   filled (shown), for Services View. */
create or replace function public.rate_card_text_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'page', t.page, 'position', t.position,
           'value', coalesce(w.body, ''), 'shared', t.shared,
           'shown', public.template_fill(coalesce(w.body, ''), public.rate_card_values(not t.shared)) ->> 'text') order by t.position, t.key), '[]'::jsonb)
    from public.rate_card_text t
    left join lateral public.template_in_force('ratecard.' || t.key, 'en', (now() at time zone public.agency_tz())::date) w on true
   where public.allowed('services', 'view')
$$;
revoke all on function public.rate_card_text_read() from public, anon;
grant execute on function public.rate_card_text_read() to authenticated;

create or replace function public.rate_card_text_save(p_key text, p_value text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_row public.rate_card_text;
  v_val text := btrim(coalesce(p_value, ''));
  v_today date := (now() at time zone public.agency_tz())::date;
  v_now public.templates;
  v_fields text[];
  v_bad text;
begin
  if me.id is null or not public.allowed('services', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_row from public.rate_card_text t where t.key = p_key;
  if v_row.key is null then return jsonb_build_object('error', 'bad-key'); end if;
  if length(v_val) > 4000 then return jsonb_build_object('error', 'too-long'); end if;
  v_val := public.agency_unfill(v_val);
  -- Only the fields the card fills (RATE CARD FIELDS, 2026-12-11): a shared
  -- block includes no other, {valid until} the Terms of Service's alone.
  v_fields := public.agency_field_names()
    || array(select k from jsonb_object_keys(public.rate_card_values(not v_row.shared)) k order by k)
    || case when v_row.key = 'terms' then array['valid until'] else '{}'::text[] end;
  select '{' || m[1] || '}' into v_bad
    from regexp_matches(v_val, '\{\s*([^{}]*?)\s*\}', 'g') as m
   where public.template_norm(m[1]) <> all (v_fields)
   limit 1;
  if v_bad is not null then return jsonb_build_object('error', 'unknown-field', 'field', v_bad, 'fields', to_jsonb(v_fields)); end if;
  -- The words in force today (RATE CARD WORDING ON TEMPLATES, 2026-12-11).
  perform pg_advisory_xact_lock(hashtext('templates:ratecard.' || v_row.key));
  v_now := public.template_in_force('ratecard.' || v_row.key, 'en', v_today);
  if v_val = coalesce(v_now.body, '') then return jsonb_build_object('ok', true, 'same', true, 'blocks', public.rate_card_text_read()); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('ratecard.' || v_row.key, 'rate-card', 'en',
          coalesce((select max(x.version) from public.templates x where x.key = 'ratecard.' || v_row.key and x.language = 'en'), 0) + 1,
          '', v_val, 'live', v_today, me.id, me.id, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'service.changed', 'Rate Card wording', v_row.label || ' changed');
  return jsonb_build_object('ok', true, 'blocks', public.rate_card_text_read());
end $$;
revoke all on function public.rate_card_text_save(text, text) from public, anon;
grant execute on function public.rate_card_text_save(text, text) to authenticated;

create or replace function public.rate_card_draft()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'services', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', s.slug, 'category', s.category, 'name', s.name, 'rate', s.rate, 'unit', s.unit,
        'position', s.position, 'active', s.active, 'note', s.note, 'detail', s.detail,
        'min_months', s.min_months, 'spec', s.spec) order by s.position, s.slug)
      from public.services s), '[]'::jsonb),
    -- Each block's words with the card's fields filled (RATE CARD FIELDS,
    -- 2026-12-11); a shared block is read in the blocks that include it.
    'text', coalesce((select jsonb_object_agg(t.key, public.template_fill(coalesce(w.body, ''), v.vals) ->> 'text')
                        from public.rate_card_text t
                        cross join (select public.rate_card_values(true) as vals) v
                        left join lateral public.template_in_force('ratecard.' || t.key, 'en', (now() at time zone public.agency_tz())::date) w on true
                       where not t.shared),
                     '{}'::jsonb),
    'settings', (select jsonb_object_agg(k, public.app_setting(k, (now() at time zone public.agency_tz())::date))
      from unnest(array['sst_pct', 'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24']) k))
$$;
revoke all on function public.rate_card_draft() from public, anon, authenticated;

create or replace function public.agency_profile_set(p_values jsonb, p_expected jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_edit text[] := array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
    'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url',
    'font_text', 'font_bold', 'font_medium', 'font_mark', 'country', 'time_zone', 'currency', 'currency_name', 'currency_sign',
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
    'currency_name', 'Currency name', 'currency_sign', 'Currency sign', 'locale', 'Number format', 'tax_label', 'Tax name',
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
      -- The currency's name, as the Rate Card's words read it (RATE CARD FIELDS, 2026-12-11).
      when v_k = 'currency_name' then length(v_v) between 1 and 40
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

-- END OF RATE CARD FIELDS ----------------------------------------------------

select public.functions_tidy();
