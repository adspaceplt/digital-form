-- PLATFORMS BY KEY (2026-12-09): every page and function reads the one list
--
-- WHY (audit release 5b, left open by 2026-12-08-platforms.sql): a video
-- script still held a platform's name ("Instagram"), the client pages and
-- edge functions kept their own lists of names, the quotation catalogue
-- keyed rednote as `rednote` while the list keys it `xhs`, and a booking's
-- platforms were still read from its comma list.
--
-- WHAT:
--   * `platform_name(text)`: a key, a name or an alias as the list's name,
--     else null; `platform_pos(text)`: its place in the list (1000 for none);
--     `quote_plat_pos(snap, text)`: its management line's place on a Rate
--     Card, else after the card's, in the list's order.
--   * `reference_lists()` answers `platforms` (key, name, 中文, glyph,
--     aliases, kinds, active), so a page signed out reads the list too.
--   * `video_scripts.platform` holds a key: the live names written as keys,
--     `platform_held` and a foreign key, as the other columns.
--   * The catalogue: a service's `spec.platform` is written as its key
--     (`services_spec_platform`, `bad-platform` else), `mgmt-xhs` moves from
--     `rednote` to `xhs`; `service_spec_ok` no longer types the four. An
--     issued card or quotation keeps what it holds: every quote function
--     reads a platform through `platform_key` (rednote is xhs), its order
--     through `quote_plat_pos` and its name through `platform_name`
--     (`quote_price`, `quote_web_changes`, `quote_website_sel`,
--     `quote_change_sel`, `quote_change_request`, `quote_catalogue`,
--     `quote_website_preview`), as do `quotation_cycle_lines` and
--     `profiles_diff`. Words unchanged, but an advertising budget on a
--     platform the four did not name reads the list's name (YouTube, not
--     Youtube).
--   * A booking's platforms are read from `campaign_option_platforms`
--     (`get_creator`, `get_campaign`, `creator_post_save`), and written by
--     `campaign_option_platforms_set(option, keys)` at Creators Work. Until
--     2026-12-09-platforms-list-dropped.sql it writes the comma list, whose
--     trigger keeps the rows.
--
-- ORDER: this file, then the pages, then script-draft, caption-draft and
-- report-draft, then 2026-12-09-platforms-list-dropped.sql. An old tab
-- meanwhile: it writes a booking's comma list (kept as rows by its trigger),
-- a script's name (written as its key) and reads a script's key in its
-- select as a value it does not list (the field reads blank until it
-- reloads; Save keeps it). Safe to run twice.
--
-- ROLLBACK: restore the thirteen functions from origin/main's schema.sql;
--   drop trigger if exists video_scripts_platform_held on public.video_scripts;
--   alter table public.video_scripts drop constraint if exists video_scripts_platform_fkey;
--   update public.video_scripts v set platform = p.name from public.platforms p where p.key = v.platform;
--   drop trigger if exists services_spec_platform on public.services;
--   update public.services set spec = jsonb_set(spec, '{platform}', '"rednote"') where spec->>'platform' = 'xhs';
--   alter table public.campaign_options alter column platforms drop default;
--   drop function if exists public.campaign_option_platforms_set(uuid, text[]),
--     public.services_spec_platform(), public.platform_name(text), public.platform_pos(text),
--     public.quote_plat_pos(jsonb, text);

create or replace function public.platform_name(p text)
returns text
language sql stable security definer set search_path = public as $$
  select p2.name from public.platforms p2 where p2.key = public.platform_key(p)
$$;
revoke all on function public.platform_name(text) from public, anon;
grant execute on function public.platform_name(text) to authenticated;

create or replace function public.platform_pos(p text)
returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select p2.position from public.platforms p2 where p2.key = public.platform_key(p)), 1000)
$$;
revoke all on function public.platform_pos(text) from public, anon, authenticated;

/* A platform's place on a Rate Card: its management line's place on the
   card, so the card orders its own platforms; else after them, in the
   list's order. */
create or replace function public.quote_plat_pos(p_snap jsonb, p text)
returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select (s->>'position')::int from jsonb_array_elements(coalesce(p_snap->'services', '[]'::jsonb)) s
                    where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = public.platform_key(p)
                      and coalesce(s->>'position', '') ~ '^-?[0-9]{1,9}$'
                    order by (s->>'position')::int limit 1),
                  1000 + public.platform_pos(p))
$$;
revoke all on function public.quote_plat_pos(jsonb, text) from public, anon, authenticated;

create or replace function public.reference_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'banks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'word', b.word, 'country', b.country,
                         'payroll_name', b.payroll_name, 'payroll_sort', b.payroll_sort) order by b.sort)
                         from public.banks b where b.active), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name) order by c.sort)
                             from public.countries c), '[]'::jsonb),
    'employment_types', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'key', e.key, 'name', e.name,
                                    'candidate_word', e.candidate_word, 'ac_status', e.ac_status, 'ac_type', e.ac_type,
                                    'offered', e.offered, 'needs_end', e.needs_end) order by e.sort)
                                    from public.employment_types e where e.active), '[]'::jsonb),
    'platforms', coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_zh', p.name_zh,
                             'glyph', p.glyph, 'aliases', to_jsonb(p.aliases), 'social', p.social, 'ads', p.ads,
                             'active', p.active) order by p.position, lower(p.name))
                             from public.platforms p), '[]'::jsonb))
$$;
revoke all on function public.reference_lists() from public;
grant execute on function public.reference_lists() to anon, authenticated;

/* A script's platform as its key, as every other column. */
alter table public.video_scripts disable trigger user;
update public.video_scripts set platform = public.platform_key(platform)
 where public.platform_key(platform) is not null and platform <> public.platform_key(platform);
alter table public.video_scripts enable trigger user;
drop trigger if exists video_scripts_platform_held on public.video_scripts;
create trigger video_scripts_platform_held before insert or update on public.video_scripts
  for each row execute function public.platform_held('platform');
alter table public.video_scripts drop constraint if exists video_scripts_platform_fkey;
alter table public.video_scripts add constraint video_scripts_platform_fkey
  foreign key (platform) references public.platforms(key) on delete restrict not valid;
alter table public.video_scripts validate constraint video_scripts_platform_fkey;

/* A service's platform as its key. */
create or replace function public.service_spec_ok(p jsonb)
returns boolean
language sql immutable set search_path = public as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and coalesce(p->>'role', '') in ('', 'plan', 'platform', 'ads', 'booster', 'language', 'content', 'kol', 'koc', 'verify', 'addon')
    and (p->>'role' is distinct from 'plan' or (
      coalesce(p->>'plan', '') ~ '^[A-Z]$'
      and coalesce(p->>'platforms', '') ~ '^[1-9][0-9]?$'
      and coalesce(p->>'contents', '') ~ '^[1-9][0-9]?$'
      and jsonb_typeof(coalesce(p->'mix', 'null'::jsonb)) = 'array'
      and jsonb_array_length(p->'mix') between 1 and 3
      and (p->>'ad_budget' is null or coalesce(p->>'ad_budget', '') ~ '^[0-9]+(\.[0-9]+)?$')))
    and (p->>'role' not in ('ads', 'booster') or coalesce(p->>'budget', '') ~ '^[1-9][0-9]*$')
    and (p->>'role' is distinct from 'platform' or coalesce(p->>'platform', '') ~ '^[a-z][a-z0-9_]{0,23}$'))
$$;

create or replace function public.services_spec_platform()
returns trigger
language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  if new.spec ->> 'platform' is null then return new; end if;
  v_key := public.platform_key(new.spec ->> 'platform');
  if v_key is null then raise exception 'bad-platform' using errcode = '23514'; end if;
  if v_key <> new.spec ->> 'platform' then new.spec := jsonb_set(new.spec, '{platform}', to_jsonb(v_key)); end if;
  return new;
end $$;
revoke all on function public.services_spec_platform() from public, anon, authenticated;
drop trigger if exists services_spec_platform on public.services;
create trigger services_spec_platform before insert or update on public.services
  for each row execute function public.services_spec_platform();

alter table public.services disable trigger user;
update public.services set spec = jsonb_set(spec, '{platform}', to_jsonb(public.platform_key(spec ->> 'platform')))
 where spec ->> 'platform' is not null and public.platform_key(spec ->> 'platform') is not null
   and spec ->> 'platform' <> public.platform_key(spec ->> 'platform');
alter table public.services enable trigger user;

/* The quote functions read a platform by its key. */
create or replace function public.quote_price(p_snap jsonb, p_sel jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_svc jsonb := coalesce(p_snap->'services', '[]'::jsonb);
  v_set jsonb := coalesce(p_snap->'settings', '{}'::jsonb);
  v_text jsonb := coalesce(p_snap->'text', '{}'::jsonb);
  v_lines jsonb := '[]'::jsonb;
  v_req text[] := '{}';
  v_plan jsonb; v_spec jsonb; v_mix jsonb; v_opt jsonb;
  v_term int; v_mixi int := 0; v_slots int := 0; v_contents int := 0;
  v_meta numeric; v_fee numeric; v_val numeric; v_best numeric := 0; v_factor numeric;
  v_cover numeric := 0; v_budget numeric := 0; v_cost numeric; v_from numeric;
  v_plats text[] := '{}'; v_in text[] := '{}'; v_p text; v_k text; v_n int; v_q int;
  v_s jsonb; v_rate numeric; v_langs text[] := '{}'; v_l text; v_base text;
  v_pct numeric := 0; v_qtot jsonb;
  v_sst_pct numeric := coalesce((v_set->>'sst_pct')::numeric, 0);
  v_detail text[]; v_words text[]; v_tot int := 0; v_x jsonb; v_month boolean := false;
  v_hint jsonb := '{}'::jsonb;
  v_lname constant jsonb := '{"en":"English","zh":"Chinese","ms":"Malay"}';
begin
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-selection'); end if;
  if coalesce(p_sel->>'term', '') !~ '^[0-9]{1,2}$' then return jsonb_build_object('error', 'bad-term'); end if;
  v_term := (p_sel->>'term')::int;
  /* The terms a quotation is offered on (the user, 2026-10-14); 1 is
     one-off items alone, refused below where a monthly line is held. */
  if v_term not in (1, 3, 6, 12, 18, 24) then return jsonb_build_object('error', 'bad-term'); end if;
  select (s->>'rate')::numeric into v_meta from jsonb_array_elements(v_svc) s
   where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = 'meta' limit 1;
  v_meta := coalesce(v_meta, 0);

  -- Platforms asked for, known and once each, cheapest first.
  select coalesce(array_agg(p order by f, o), '{}') into v_plats
    from (select x.p, x.o, (select (s->>'rate')::numeric from jsonb_array_elements(v_svc) s
                             where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = x.p
                               and coalesce((s->>'active')::boolean, true) limit 1) f
            from (select distinct on (k) k as p, public.quote_plat_pos(p_snap, k) o
                    from (select public.platform_key(v) k from jsonb_array_elements_text(coalesce(p_sel->'platforms', '[]'::jsonb)) v) v
                   where k is not null) x) y
   where f is not null;

  if nullif(p_sel->>'plan', '') is not null then
    v_plan := public.quote_svc(p_snap, p_sel->>'plan');
    v_spec := v_plan->'spec';
    if v_plan is null or v_spec->>'role' is distinct from 'plan' or v_plan->>'rate' is null then
      return jsonb_build_object('error', 'bad-plan');
    end if;
    if coalesce(p_sel->>'mix', '0') ~ '^[0-9]$' then v_mixi := coalesce((p_sel->>'mix')::int, 0); end if;
    if v_mixi >= jsonb_array_length(v_spec->'mix') then v_mixi := 0; end if;
    v_mix := v_spec->'mix'->v_mixi;
    v_slots := (v_spec->>'platforms')::int;
    v_contents := (v_spec->>'contents')::int;
    v_cover := coalesce((v_spec->>'ad_budget')::numeric, 0);
    if array_length(v_plats, 1) is null then return jsonb_build_object('error', 'no-platform'); end if;
    v_in := v_plats[1:v_slots];

    -- The plan's whole saving: its fee against everything in it at Ala Carte,
    -- on the option worth more.
    for v_opt in select * from jsonb_array_elements(v_spec->'mix') loop
      v_val := v_slots * v_meta + coalesce(public.quote_ads_cost(p_snap, v_cover), 0);
      for v_k in select jsonb_object_keys(v_opt) loop
        select (s->>'rate')::numeric into v_rate from jsonb_array_elements(v_svc) s
         where s->'spec'->>'role' = 'content' and s->'spec'->>'kind' = v_k limit 1;
        v_val := v_val + coalesce(v_rate, 0) * (v_opt->>v_k)::int;
      end loop;
      v_best := greatest(v_best, v_val);
    end loop;
    v_factor := case when v_best > 0 then (v_plan->>'rate')::numeric / v_best else 1 end;
    -- What one more of each content costs on this plan, for the builder.
    select coalesce(jsonb_object_agg(s->>'slug', round((s->>'rate')::numeric * v_factor / 10) * 10), '{}'::jsonb) into v_hint
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'content' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true);

    v_words := '{}';
    for v_k in select k from jsonb_object_keys(v_mix) k
                order by array_position(array['graphic', 'reel'], k) nulls last, k loop
      v_n := (v_mix->>v_k)::int;
      v_words := v_words || (v_n || ' ' || case v_k when 'graphic' then case when v_n = 1 then 'graphic' else 'graphics' end
        when 'reel' then case when v_n = 1 then 'reel' else 'reels' end else v_k end);
    end loop;
    v_detail := array[v_contents || ' content pieces per month: ' || array_to_string(v_words, ' and ') ||
      case when v_mix ? 'reel' then ', up to 60 seconds each' else '' end];
    if v_cover > 0 then
      v_detail := v_detail || ('Advertising budget coverage up to ' || public.quote_rm(v_cover) || ' per month');
    end if;
    v_detail := v_detail || string_to_array(coalesce(v_text->>case when v_cover > 0 then 'plans_ads_included' else 'plans_included' end, ''), E'\n');
    v_lines := v_lines || jsonb_build_object('slug', v_plan->>'slug', 'kind', 'plan', 'basis', 'month',
      'label', 'Social Media Services · Plan ' || (v_spec->>'plan') || ' (' ||
        regexp_replace((select string_agg(public.platform_name(x), ', ' order by o) from unnest(v_in) with ordinality u(x, o)),
                       ', ([^,]*)$', ' and \1') || ')',
      'detail', (select jsonb_agg(d) from unnest(v_detail) d where btrim(d) <> ''),
      'qty', 1, 'rate', (v_plan->>'rate')::numeric);

    -- A dearer platform in a Meta-rate place adds the difference.
    foreach v_p in array v_in loop
      select (s->>'rate')::numeric, s->>'slug' into v_fee, v_k from jsonb_array_elements(v_svc) s
       where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = v_p limit 1;
      if v_fee > v_meta then
        v_lines := v_lines || jsonb_build_object('slug', v_k, 'kind', 'platform_in', 'basis', 'month',
          'label', public.platform_name(v_p) || ' within the plan', 'detail', '[]'::jsonb, 'qty', 1, 'rate', v_fee - v_meta);
      end if;
    end loop;
    foreach v_p in array coalesce(v_plats[v_slots + 1:], '{}') loop
      select (s->>'rate')::numeric, s->>'slug' into v_fee, v_k from jsonb_array_elements(v_svc) s
       where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = v_p limit 1;
      v_lines := v_lines || jsonb_build_object('slug', v_k, 'kind', 'platform', 'basis', 'month',
        'label', 'Additional platform · ' || public.platform_name(v_p), 'detail', '[]'::jsonb, 'qty', 1, 'rate', v_fee);
    end loop;

    -- Extra contents, at the plan's whole saving, to the nearest RM 10.
    if jsonb_typeof(p_sel->'extra') = 'object' then
      for v_k in select k from jsonb_object_keys(p_sel->'extra') k
                 order by array_position(array['static-graphic', 'gif', 'carousel', 'reels-30', 'reels-60', 'short-video-120'], k) nulls last, k loop
        if coalesce(p_sel->'extra'->>v_k, '') !~ '^[0-9]{1,2}$' then return jsonb_build_object('error', 'bad-extra'); end if;
        v_q := (p_sel->'extra'->>v_k)::int;
        continue when v_q = 0;
        v_s := public.quote_svc(p_snap, v_k);
        if v_s is null or v_s->'spec'->>'role' is distinct from 'content' or v_s->>'rate' is null then
          return jsonb_build_object('error', 'bad-extra');
        end if;
        v_lines := v_lines || jsonb_build_object('slug', v_k, 'kind', 'extra', 'basis', 'month',
          'label', 'Additional ' || lower(left(case v_s->'spec'->>'kind' when 'graphic' then 'Graphic (Static)' when 'carousel' then 'Graphic (Carousel)'
                        when 'gif' then 'Graphic (GIF)' else v_s->>'name' end, 1)) || substr(case v_s->'spec'->>'kind' when 'graphic' then 'Graphic (Static)' when 'carousel' then 'Graphic (Carousel)'
                        when 'gif' then 'Graphic (GIF)' else v_s->>'name' end, 2),
          'detail', '[]'::jsonb, 'qty', v_q,
          'rate', round((v_s->>'rate')::numeric * v_factor / 10) * 10);
        v_tot := v_tot + v_q;
      end loop;
    end if;
    v_tot := v_tot + v_contents;

    -- Translation, a content for each language after the first.
    select coalesce(array_agg(l order by array_position(array['en', 'zh', 'ms'], l)), '{}') into v_langs
      from (select distinct l from jsonb_array_elements_text(coalesce(p_sel->'langs', '[]'::jsonb)) l
             where l in ('en', 'zh', 'ms')) z;
    if coalesce((p_sel->>'translate')::boolean, false) and array_length(v_langs, 1) > 1 then
      v_s := (select s from jsonb_array_elements(v_svc) s where s->'spec'->>'role' = 'language'
               and coalesce((s->>'active')::boolean, true) limit 1);
      if v_s is null then return jsonb_build_object('error', 'no-translation'); end if;
      foreach v_l in array v_langs[2:] loop
        v_lines := v_lines || jsonb_build_object('slug', v_s->>'slug', 'kind', 'translation', 'basis', 'month',
          'label', 'Translation into ' || (v_lname->>v_l) || ', per content piece', 'detail', '[]'::jsonb,
          'qty', v_tot, 'rate', (v_s->>'rate')::numeric);
      end loop;
    end if;
  else
    -- No plan: each platform managed at its own fee.
    foreach v_p in array v_plats loop
      select (s->>'rate')::numeric, s->>'slug' into v_fee, v_k from jsonb_array_elements(v_svc) s
       where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = v_p limit 1;
      v_lines := v_lines || jsonb_build_object('slug', v_k, 'kind', 'platform', 'basis', 'month',
        'label', 'Account management · ' || public.platform_name(v_p), 'detail', '[]'::jsonb, 'qty', 1, 'rate', v_fee);
    end loop;
  end if;

  -- The advertising budget past what the plan covers.
  if coalesce(p_sel->>'budget', '0') !~ '^-?[0-9]{1,7}$' then return jsonb_build_object('error', 'bad-budget'); end if;
  v_budget := (coalesce(p_sel->>'budget', '0'))::numeric;
  if v_budget < 0 then
    v_req := v_req || 'budget'::text;
  elsif v_budget > v_cover then
    v_cost := public.quote_ads_cost(p_snap, v_budget);
    if v_cost is null then
      v_req := v_req || 'budget'::text;
    elsif v_cover > 0 then
      v_lines := v_lines || jsonb_build_object('slug', null, 'kind', 'ads', 'basis', 'month',
        'label', 'Additional advertising budget coverage, ' || public.quote_rm(v_cover) || ' to ' || public.quote_rm(v_budget),
        'detail', '[]'::jsonb, 'qty', 1, 'rate', v_cost - public.quote_ads_cost(p_snap, v_cover));
    else
      select s into v_s from jsonb_array_elements(v_svc) s
       where s->'spec'->>'role' = 'ads' and coalesce((s->>'active')::boolean, true)
       order by ((s->'spec'->>'budget')::numeric >= v_budget) desc,
                case when (s->'spec'->>'budget')::numeric >= v_budget then (s->'spec'->>'budget')::numeric
                     else -(s->'spec'->>'budget')::numeric end
       limit 1;
      v_from := least(v_budget, (v_s->'spec'->>'budget')::numeric);
      v_lines := v_lines || jsonb_build_object('slug', v_s->>'slug', 'kind', 'ads', 'basis', 'month',
        'label', 'Meta advertising · budget up to ' || public.quote_rm(greatest(v_budget, (v_s->'spec'->>'budget')::numeric)),
        'detail', coalesce((select jsonb_agg(d) from unnest(string_to_array(coalesce(v_text->>'ads_included', ''), E'\n')) d
                             where btrim(d) <> ''), '[]'::jsonb),
        'qty', 1, 'rate', greatest(v_cost, (v_s->>'rate')::numeric));
    end if;
  end if;

  -- One-off items; a KOL campaign and a custom KOC list are quoted on request.
  if jsonb_typeof(p_sel->'once') = 'array' then
    for v_x in select * from jsonb_array_elements(p_sel->'once') loop
      if coalesce(v_x->>'qty', '') !~ '^[0-9]{1,3}$' or (v_x->>'qty')::int < 1 then
        return jsonb_build_object('error', 'bad-once');
      end if;
      v_s := public.quote_svc(p_snap, v_x->>'slug');
      if v_s is null or coalesce(v_s->'spec'->>'role', '') not in ('content', 'verify', 'koc', 'kol', 'addon') then
        return jsonb_build_object('error', 'bad-once');
      end if;
      if v_s->>'rate' is null then v_req := v_req || (v_s->>'name')::text; continue; end if;
      v_lines := v_lines || jsonb_build_object('slug', v_s->>'slug', 'kind', v_s->'spec'->>'role', 'basis', 'once',
        'label', case v_s->'spec'->>'kind' when 'graphic' then 'Graphic (Static)' when 'carousel' then 'Graphic (Carousel)'
                        when 'gif' then 'Graphic (GIF)' else v_s->>'name' end,
        'detail', coalesce((select jsonb_agg(btrim(regexp_replace(d, '^\s*::\s*', '')) order by o)
                              from unnest(string_to_array(coalesce(v_s->>'detail', ''), E'\n')) with ordinality as t(d, o)
                             where btrim(regexp_replace(d, '^\s*::\s*', '')) <> ''), '[]'::jsonb), 'qty', (v_x->>'qty')::int, 'rate', (v_s->>'rate')::numeric);
    end loop;
  end if;

  if jsonb_array_length(v_lines) = 0 and array_length(v_req, 1) is null then
    return jsonb_build_object('error', 'empty');
  end if;

  select coalesce(bool_or(l->>'basis' = 'month'), false) into v_month from jsonb_array_elements(v_lines) l;
  if v_month and v_term = 1 then return jsonb_build_object('error', 'bad-term'); end if;
  v_pct := case when not v_month then 0 else public.quote_term_pct(v_set, v_term) end;
  -- The figures, from the one calculation every quotation and letter shares.
  v_qtot := public.quote_totals(v_lines, v_term, v_pct, v_sst_pct);

  return jsonb_build_object(
    'lines', (select jsonb_agg(l || jsonb_build_object('amount', round((l->>'qty')::numeric * (l->>'rate')::numeric, 2)))
                from jsonb_array_elements(v_lines) l),
    'on_request', to_jsonb(v_req),
    'extra_rates', v_hint,
    'totals', jsonb_build_object(
      'term', v_term, 'term_pct', v_pct, 'sst_pct', v_sst_pct, 'budget', greatest(v_budget, 0),
      'month', v_qtot->'month', 'once', v_qtot->'once', 'commitment', v_qtot->'commitment'));
end $$;
revoke all on function public.quote_price(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.quote_web_changes(p_sel jsonb, p_snap jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_s   jsonb;
  v_k   text;
  v_o   jsonb;
  v_fit jsonb;
begin
  if jsonb_typeof(p_sel) is distinct from 'object' then return v_out; end if;
  if nullif(p_sel->>'plan', '') is not null then
    v_s := public.quote_svc(p_snap, p_sel->>'plan');
    if v_s is null or v_s->'spec'->>'role' is distinct from 'plan' or v_s->>'rate' is null then
      v_out := v_out || jsonb_build_object('kind', 'plan', 'slug', p_sel->>'plan');
    elsif coalesce(p_sel->>'mix', '') ~ '^[0-9]{1,2}$'
          and (p_sel->>'mix')::int >= coalesce(jsonb_array_length(case when jsonb_typeof(v_s->'spec'->'mix') = 'array' then v_s->'spec'->'mix' end), 1) then
      v_out := v_out || jsonb_build_object('kind', 'mix', 'slug', p_sel->>'plan');
    end if;
  end if;
  for v_k in select distinct public.platform_key(x) from jsonb_array_elements_text(
               case when jsonb_typeof(p_sel->'platforms') = 'array' then p_sel->'platforms' else '[]'::jsonb end) x
              where public.platform_key(x) is not null loop
    if not exists (select 1 from jsonb_array_elements(coalesce(p_snap->'services', '[]'::jsonb)) s
                    where s->'spec'->>'role' = 'platform' and public.platform_key(s->'spec'->>'platform') = v_k
                      and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)) then
      v_out := v_out || jsonb_build_object('kind', 'platform', 'slug', v_k);
    end if;
  end loop;
  if jsonb_typeof(p_sel->'extra') = 'object' then
    for v_k in select k from jsonb_object_keys(p_sel->'extra') k order by k loop
      continue when coalesce(p_sel->'extra'->>v_k, '0') in ('0', '');
      v_s := public.quote_svc(p_snap, v_k);
      if v_s is null or v_s->'spec'->>'role' is distinct from 'content' or v_s->>'rate' is null then
        v_out := v_out || jsonb_build_object('kind', 'extra', 'slug', v_k);
      end if;
    end loop;
  end if;
  if p_sel->'translate' = 'true'::jsonb
     and not exists (select 1 from jsonb_array_elements(coalesce(p_snap->'services', '[]'::jsonb)) s
                      where s->'spec'->>'role' = 'language' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)) then
    v_out := v_out || jsonb_build_object('kind', 'translate');
  end if;
  -- The website's commitments; 1 is one-time items alone.
  if coalesce(p_sel->>'term', '') !~ '^[0-9]{1,2}$'
     or not ((p_sel->>'term')::int = 1 or (p_sel->>'term')::int = any (public.quote_web_terms())) then
    v_out := v_out || jsonb_build_object('kind', 'term', 'slug', left(coalesce(p_sel->>'term', ''), 4));
  end if;
  for v_o in select * from jsonb_array_elements(case when jsonb_typeof(p_sel->'once') = 'array' then p_sel->'once' else '[]'::jsonb end) loop
    if not coalesce(public.quote_web_once_ok(public.quote_svc(p_snap, v_o->>'slug')), false) then
      v_out := v_out || jsonb_build_object('kind', 'once', 'slug', left(coalesce(v_o->>'slug', ''), 80));
    end if;
  end loop;
  -- A file counted past the pieces the selection makes, as QUOTE FILES
  -- CAPPED counts them (quote_files_fit, the one count; the create holds it so).
  if not exists (select 1 from jsonb_array_elements(v_out) c where c->>'kind' in ('once', 'plan')) and jsonb_typeof(p_sel->'once') = 'array' then
    v_fit := public.quote_files_fit(p_sel, p_snap, null);
    for v_o in select * from jsonb_array_elements(p_sel->'once') loop
      continue when jsonb_typeof(v_o->'qty') is distinct from 'number';
      if coalesce((select sum((f->>'qty')::numeric) from jsonb_array_elements(v_fit->'once') f where f->>'slug' = v_o->>'slug'), 0) < (v_o->>'qty')::numeric then
        v_out := v_out || jsonb_build_object('kind', 'cap', 'slug', left(coalesce(v_o->>'slug', ''), 80));
      end if;
    end loop;
  end if;
  return v_out;
end $$;
revoke all on function public.quote_web_changes(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.quote_website_sel(p_sel jsonb, p_snap jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_sel jsonb;
  v_ch  jsonb;
begin
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-selection'); end if;
  if jsonb_typeof(p_sel->'once') = 'array' and jsonb_array_length(p_sel->'once') > 20
     or jsonb_typeof(p_sel->'extra') = 'object' and (select count(*) from jsonb_object_keys(p_sel->'extra')) > 10 then
    return jsonb_build_object('error', 'bad-selection');
  end if;
  v_sel := jsonb_strip_nulls(jsonb_build_object(
    'mix', case when jsonb_typeof(p_sel->'mix') = 'string' and length(p_sel->>'mix') <= 20 then p_sel->'mix' end,
    'plan', case when jsonb_typeof(p_sel->'plan') = 'string' and length(p_sel->>'plan') <= 80 then p_sel->'plan' end,
    'term', case when jsonb_typeof(p_sel->'term') in ('number', 'string') and length(p_sel->>'term') <= 4 then p_sel->'term' end,
    'budget', case when jsonb_typeof(p_sel->'budget') in ('number', 'string') and length(p_sel->>'budget') <= 12 then p_sel->'budget' end,
    'platforms', (select jsonb_agg(distinct k) from (select public.platform_key(v) k from jsonb_array_elements_text(
                    case when jsonb_typeof(p_sel->'platforms') = 'array' then p_sel->'platforms' else '[]'::jsonb end) v) v
                   where k is not null),
    'langs', (select jsonb_agg(distinct l) from jsonb_array_elements_text(
                case when jsonb_typeof(p_sel->'langs') = 'array' then p_sel->'langs' else '[]'::jsonb end) l
               where l in ('en', 'zh', 'ms')),
    'translate', case when p_sel->'translate' = 'true'::jsonb then true end,
    'extra', case when jsonb_typeof(p_sel->'extra') = 'object' then
               (select jsonb_object_agg(left(k, 80), p_sel->'extra'->k) from jsonb_object_keys(p_sel->'extra') k) end,
    'once', case when jsonb_typeof(p_sel->'once') = 'array' then
              (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('slug', left(o->>'slug', 80), 'qty', o->'qty')))
                 from jsonb_array_elements(p_sel->'once') o where jsonb_typeof(o) = 'object') end));
  -- Bilingual with two languages or more alone.
  if v_sel ? 'translate' and coalesce(jsonb_array_length(v_sel->'langs'), 0) < 2 then v_sel := v_sel - 'translate'; end if;
  v_ch := public.quote_web_changes(v_sel, p_snap);
  if exists (select 1 from jsonb_array_elements(v_ch) c where c->>'kind' = 'term') then
    return jsonb_build_object('error', 'bad-term');
  end if;
  if exists (select 1 from jsonb_array_elements(v_ch) c where c->>'kind' = 'once') then
    return jsonb_build_object('error', 'bad-once');
  end if;
  -- The files held to the graphics and reels the selection makes (QUOTE FILES CAPPED).
  if v_sel ? 'once' then
    v_sel := public.quote_files_fit(v_sel, p_snap, null);
    if jsonb_array_length(v_sel->'once') = 0 then v_sel := v_sel - 'once'; end if;
  end if;
  return v_sel;
end $$;
revoke all on function public.quote_website_sel(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.quote_change_sel(p_base jsonb, p_sel jsonb, p_snap jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v jsonb := coalesce(p_base, '{}'::jsonb);
  s jsonb;
  k text;
  n int;
  v_ex jsonb := '{}'::jsonb;
  v_once jsonb := '[]'::jsonb;
begin
  if p_sel is null then return v; end if;
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-selection'); end if;
  if v ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  if p_sel ? 'plan' then
    s := public.quote_svc(p_snap, p_sel->>'plan');
    if jsonb_typeof(p_sel->'plan') <> 'string' or s is null or s->'spec'->>'role' is distinct from 'plan' or s->>'rate' is null then
      return jsonb_build_object('error', 'bad-plan');
    end if;
    if p_sel->>'plan' is distinct from v->>'plan' then
      -- A plan with ads carries its budget; a plan without leaves it.
      if coalesce((public.quote_svc(p_snap, v->>'plan')->'spec'->>'ads')::boolean, false)
         and not coalesce((s->'spec'->>'ads')::boolean, false) then v := v - 'budget'; end if;
      v := v - 'mix' - 'extra';
    end if;
    v := v || jsonb_build_object('plan', p_sel->>'plan');
  end if;
  if p_sel ? 'mix' then
    if jsonb_typeof(p_sel->'mix') <> 'string' or p_sel->>'mix' !~ '^[0-9]$' then return jsonb_build_object('error', 'bad-selection'); end if;
    v := v || jsonb_build_object('mix', p_sel->>'mix');
  end if;
  if p_sel ? 'platforms' then
    if jsonb_typeof(p_sel->'platforms') <> 'array' then return jsonb_build_object('error', 'bad-selection'); end if;
    v := v || jsonb_build_object('platforms', coalesce((select jsonb_agg(x order by public.quote_plat_pos(p_snap, x))
                                                          from (select distinct public.platform_key(y) x from jsonb_array_elements_text(p_sel->'platforms') y
                                                                 where public.platform_key(y) is not null) d), '[]'::jsonb));
  end if;
  if p_sel ? 'extra' then
    if jsonb_typeof(p_sel->'extra') <> 'object' or (select count(*) from jsonb_object_keys(p_sel->'extra')) > 10 then
      return jsonb_build_object('error', 'bad-extra');
    end if;
    for k in select jsonb_object_keys(p_sel->'extra') loop
      s := public.quote_svc(p_snap, k);
      if s is null or s->'spec'->>'role' is distinct from 'content' or coalesce(p_sel->'extra'->>k, '') !~ '^[0-9]{1,2}$' then
        return jsonb_build_object('error', 'bad-extra');
      end if;
      n := (p_sel->'extra'->>k)::int;
      if n > 0 then v_ex := v_ex || jsonb_build_object(k, n); end if;
    end loop;
    v := v || jsonb_build_object('extra', v_ex);
  end if;
  if p_sel ? 'files' then
    if jsonb_typeof(p_sel->'files') <> 'object' or (select count(*) from jsonb_object_keys(p_sel->'files')) > 5 then
      return jsonb_build_object('error', 'bad-once');
    end if;
    -- the files asked for replace the files held; every other one-time item stays
    select coalesce(jsonb_agg(o), '[]'::jsonb) into v_once from jsonb_array_elements(coalesce(v->'once', '[]'::jsonb)) o
     where not (coalesce(public.quote_svc(p_snap, o->>'slug')->'spec'->>'role', '') = 'addon'
                and public.quote_web_once_ok(public.quote_svc(p_snap, o->>'slug')));
    for k in select jsonb_object_keys(p_sel->'files') loop
      s := public.quote_svc(p_snap, k);
      if s is null or s->'spec'->>'role' is distinct from 'addon' or not public.quote_web_once_ok(s)
         or coalesce(p_sel->'files'->>k, '') !~ '^[0-9]{1,2}$' then
        return jsonb_build_object('error', 'bad-once');
      end if;
      n := (p_sel->'files'->>k)::int;
      if n > 0 then v_once := v_once || jsonb_build_array(jsonb_build_object('slug', k, 'qty', n)); end if;
    end loop;
    v := v || jsonb_build_object('once', v_once);
  end if;
  if p_sel ? 'term' then
    if coalesce(p_sel->>'term', '') !~ '^[0-9]{1,2}$'
       or not ((p_sel->>'term')::int = any (public.quote_web_terms()) or (p_sel->>'term')::int = (p_base->>'term')::int) then
      return jsonb_build_object('error', 'bad-term');
    end if;
    v := v || jsonb_build_object('term', (p_sel->>'term')::int);
  end if;
  -- The files held to the graphics and reels the changed selection makes.
  if v ? 'once' then v := public.quote_files_fit(v, p_snap, p_base); end if;
  return v;
end $$;
revoke all on function public.quote_change_sel(jsonb, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.quote_change_request(p_key text, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  o jsonb := public.quote_change_open(p_key);
  q public.quotations;
  cl public.clients;
  c jsonb;
  v_fx numeric;
  v_sel jsonb;
  v_p jsonb;
  v_now timestamptz := now();
  v_body text;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid for update;
  -- Asked again under the row's lock, as signing is: a quotation signed a
  -- moment before takes no change request (review J14).
  o := public.quote_change_open(p_key);
  if o ? 'error' then return o; end if;
  select * into cl from public.clients where id = q.client_id;
  -- Ten requests or withdrawals a link an hour (MINOR ABUSE PATHS HELD):
  -- each tells the team, and a withdrawal clears the minute's wait.
  if (select count(*) from public.activity_log a
       where a.action in ('quotation.changes', 'quotation.withdrawn') and a.meta->>'ref' = q.ref
         and a.created_at > v_now - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'busy');
  end if;
  if p_sel is null then
    if q.change_requested_at is null then return jsonb_build_object('ok', true, 'again', true); end if;
    update public.quotations set change_request = null, change_requested_at = null where id = q.id;
    perform public.quote_activity(q, 'quotation.withdrawn', q.ref, q.contact);
    return jsonb_build_object('ok', true);
  end if;
  if q.selection ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  if q.change_requested_at > v_now - interval '1 minute' then return jsonb_build_object('error', 'recent'); end if;
  c := public.quote_change_snap(q);
  if c is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := (c->>'fx')::numeric;
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_sel := public.quote_change_sel(q.selection, p_sel, c->'snap');
  if v_sel ? 'error' then return v_sel; end if;
  -- Unchanged whatever order the platforms were held in.
  if (v_sel - 'platforms') = (q.selection - 'platforms')
     and (select coalesce(jsonb_agg(distinct public.post_platform_key(x)), '[]'::jsonb) from jsonb_array_elements_text(coalesce(v_sel->'platforms', '[]'::jsonb)) x)
       = (select coalesce(jsonb_agg(distinct public.post_platform_key(x)), '[]'::jsonb) from jsonb_array_elements_text(coalesce(q.selection->'platforms', '[]'::jsonb)) x) then
    return jsonb_build_object('error', 'unchanged');
  end if;
  v_p := public.quote_fx_out(public.quote_compose(c->'snap', v_sel, q.source <> 'website'), v_fx);
  if v_p ? 'error' then return jsonb_build_object('error', v_p->>'error'); end if;
  update public.quotations
     set change_request = jsonb_build_object('selection', v_sel,
           'month', v_p->'totals'->'month'->'incl', 'once', v_p->'totals'->'once'->'incl', 'version', c->>'version'),
         change_requested_at = v_now, reply_due = public.quote_reply_by(v_now)
   where id = q.id
   returning * into q;
  perform public.quote_activity(q, 'quotation.changes', q.ref || coalesce(' · ' || coalesce(q.totals->>'currency', public.agency('currency_sign')) || ' ' ||
    to_char((v_p->'totals'->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', ''), q.contact);
  v_body := q.ref || coalesce(' · ' || coalesce(q.totals->>'currency', public.agency('currency_sign')) || ' ' ||
              to_char((v_p->'totals'->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', '')
            || ' · Send by ' || public.register_day((q.reply_due at time zone public.agency_tz())::date)
            || ' (' || trim(to_char(q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
            lower(to_char(q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam'));
  -- Who prepared it and the person in charge are told; where neither is
  -- here, the team who work leads.
  if public.quote_sign_member(q.made_by_id) is null and public.quote_sign_member(cl.owner_id) is null then
    perform public.quote_tell(q.client_id, 'quote.changes', 'Changes requested · ' || q.brand, v_body,
      q.id::text || ':' || v_now::text);
  else
    perform public.quote_sign_tell(array[public.quote_sign_member(q.made_by_id), public.quote_sign_member(cl.owner_id)],
      'quote.changes', 'Changes requested · ' || q.brand, v_body, q.client_id, q.id::text || ':' || v_now::text);
  end if;
  return jsonb_build_object('ok', true, 'reply_due', q.reply_due);
end $$;
revoke all on function public.quote_change_request(text, jsonb) from public;
grant execute on function public.quote_change_request(text, jsonb) to anon, authenticated;

create or replace function public.quote_catalogue()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_card jsonb := public.quote_card();
  v_svc jsonb;
  v_text jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if v_card is null then return jsonb_build_object('error', 'no-card'); end if;
  v_svc := coalesce(v_card->'snapshot'->'services', '[]'::jsonb);
  v_text := coalesce(v_card->'snapshot'->'text', '{}'::jsonb);
  return jsonb_build_object(
    'version', v_card->>'version',
    'valid_days', public.app_setting_must('quote_valid_days', v_today)::int,
    'terms', to_jsonb(public.quote_web_terms()),
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', s->>'slug', 'plan', s->'spec'->>'plan', 'ads', coalesce((s->'spec'->>'ads')::boolean, false),
        'platforms', (s->'spec'->>'platforms')::int, 'contents', (s->'spec'->>'contents')::int,
        'mix', s->'spec'->'mix', 'ad_budget', (s->'spec'->>'ad_budget')::numeric, 'best_for', s->'spec'->>'best_for',
        'included', coalesce((select jsonb_agg(btrim(d)) from unnest(string_to_array(coalesce(v_text->>
            case when coalesce((s->'spec'->>'ad_budget')::numeric, 0) > 0 then 'plans_ads_included' else 'plans_included' end, ''), E'\n')) d
           where btrim(d) <> ''), '[]'::jsonb))
        order by s->'spec'->>'plan')
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'plan' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'platforms', coalesce((select jsonb_agg(public.post_platform_key(s->'spec'->>'platform')
        order by public.quote_plat_pos(v_card->'snapshot', s->'spec'->>'platform'))
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'platform' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'contents', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name', 'kind', s->'spec'->>'kind',
        'piece', public.quote_piece_class(s->'spec'->>'kind'))
        order by (s->>'rate')::numeric)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'content' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(b order by b) from (
        select distinct (s->'spec'->>'budget')::numeric b from jsonb_array_elements(v_svc) s
         where s->'spec'->>'role' in ('ads', 'booster') and s->>'rate' is not null
           and coalesce((s->>'active')::boolean, true)) z), '[]'::jsonb),
    'verify', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        -- the platform it verifies: its own, else the platform its name names
        'platform', coalesce(public.platform_key(s->'spec'->>'platform'),
                             (select public.platform_key(m->'spec'->>'platform') from jsonb_array_elements(v_svc) m
                               where m->'spec'->>'role' = 'platform'
                                 and s->>'name' ~* ('\m' || public.platform_name(m->'spec'->>'platform') || '\M')
                               order by public.quote_plat_pos(v_card->'snapshot', m->'spec'->>'platform') limit 1))))
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'verify' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'koc', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        'creators', (s->'spec'->>'creators')::int) order by (s->'spec'->>'creators')::int nulls last)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'koc' and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    'kol', (select s->>'slug' from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'kol' and coalesce((s->>'active')::boolean, true) limit 1),
    'files', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name',
        'covers', public.quote_file_covers(s)) order by (s->>'rate')::numeric)
      from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'addon' and public.quote_web_once_ok(s) and s->>'rate' is not null
       and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
    -- Whether the card prices a translation, never its rate.
    'translation', exists (select 1 from jsonb_array_elements(v_svc) s
     where s->'spec'->>'role' = 'language' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)));
end $$;
revoke all on function public.quote_catalogue() from public;
grant execute on function public.quote_catalogue() to anon, authenticated;

create or replace function public.quote_website_preview(p_key text, p_sel jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o jsonb := public.quote_change_open(p_key);
  q public.quotations;
  c jsonb;
  v_snap jsonb;
  v_fx numeric;
  v_sel jsonb;
  v_p jsonb;
  v_set jsonb;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid;
  if q.selection ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  c := public.quote_change_snap(q);
  if c is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := (c->>'fx')::numeric;
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_snap := c->'snap';
  v_set := coalesce(v_snap->'settings', '{}'::jsonb);
  v_sel := public.quote_change_sel(q.selection, p_sel, v_snap);
  if v_sel ? 'error' then return v_sel; end if;
  v_p := public.quote_fx_out(public.quote_compose(v_snap, v_sel, q.source <> 'website'), v_fx);
  if v_p ? 'error' then return jsonb_build_object('error', v_p->>'error'); end if;
  return jsonb_build_object(
    'selection', v_sel,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('slug', l->>'slug', 'kind', l->>'kind', 'basis', l->>'basis',
        'label', l->>'label', 'qty', (l->>'qty')::numeric, 'months', l->'months', 'sst', coalesce(l->'sst', l->'tax_pct'),
        'amount', coalesce((l->>'amount')::numeric, round((l->>'qty')::numeric * (l->>'rate')::numeric, 2))) order by n)
      from jsonb_array_elements(v_p->'lines') with ordinality x(l, n)), '[]'::jsonb),
    'on_request', coalesce(v_p->'on_request', '[]'::jsonb),
    'extra_rates', coalesce(v_p->'extra_rates', '{}'::jsonb),
    'totals', jsonb_build_object('term', v_p->'totals'->'term', 'term_pct', v_p->'totals'->'term_pct',
      'sst_pct', v_p->'totals'->'sst_pct', 'budget', v_p->'totals'->'budget', 'month', v_p->'totals'->'month',
      'once', v_p->'totals'->'once', 'term_rows', v_p->'totals'->'term_rows',
      'currency', q.totals->'currency', 'fx', q.totals->'fx', 'layout', q.totals->'layout',
      'ads', q.totals->'ads', 'ads_total', q.totals->'ads_total'),
    'card', jsonb_build_object(
      'plans', coalesce((select jsonb_object_agg(s->>'slug', (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'plan' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '{}'::jsonb),
      'platforms', coalesce((select jsonb_object_agg(public.post_platform_key(s->'spec'->>'platform'), (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'platform' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '{}'::jsonb),
      'files', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name', 'rate', (s->>'rate')::numeric)
                            order by (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'addon' and public.quote_web_once_ok(s) and s->>'rate' is not null
                            and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
      'terms', (select jsonb_agg(jsonb_build_object('months', m, 'pct', public.quote_term_pct(v_set, m)) order by m)
                  from (select distinct m from unnest(public.quote_web_terms() || coalesce((q.selection->>'term')::int, 12)) m where m > 1) t)),
    'change', case when q.change_requested_at is not null then q.change_request || jsonb_build_object('at', q.change_requested_at, 'reply_due', q.reply_due) end,
    'version', c->>'version');
end $$;
revoke all on function public.quote_website_preview(text, jsonb) from public;
grant execute on function public.quote_website_preview(text, jsonb) to anon, authenticated;

create or replace function public.quotation_cycle_lines(p_id uuid, p_cycle int, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  q public.quotations;
  v_out jsonb := '[]'::jsonb;
  e jsonb;
  v_months int; v_month boolean; v_pct numeric; v_rate numeric; v_unit numeric;
  v_sst numeric; v_tax text; v_sku text;
  g record; v_last int; v_amt numeric; v_q numeric;
begin
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null then return v_out; end if;
  if p_kind = 'budget' then
    for e in select x from jsonb_array_elements(coalesce(q.totals->'ads', '[]'::jsonb)) x loop
      v_month := coalesce(e->>'freq', 'monthly') = 'monthly';
      v_months := greatest(1, coalesce((e->>'months')::int, 1));
      if (v_month and p_cycle <= v_months) or (not v_month and p_cycle = 1) then
        v_unit := round(coalesce((e->>'budget')::numeric, (e->>'amount')::numeric, 0), 2);
        if v_unit > 0 then
          -- a brand's own budget named after its brand (QUOTATION ADVERTISING PER BRAND)
          v_out := v_out || jsonb_build_object('label', public.quote_line_label(q.totals, jsonb_build_object('brand', e->'brand', 'label', 'Advertising budget · ' ||
            coalesce(public.platform_name(e->>'platform'), initcap(coalesce(e->>'platform', 'Other'))))),
            'qty', 1, 'unit', v_unit, 'sst', 0);
        end if;
      end if;
    end loop;
    return v_out;
  end if;
  for e in select x from jsonb_array_elements(coalesce(q.lines, '[]'::jsonb)) x loop
    if coalesce((e->>'in_plan')::boolean, false) then continue; end if;
    v_month := e->>'basis' = 'month';
    v_months := greatest(1, coalesce((e->>'months')::int, (q.totals->>'term')::int, 1));
    if not ((v_month and p_cycle <= v_months) or (not v_month and p_cycle = 1)) then continue; end if;
    v_rate := coalesce((e->>'rate')::numeric, 0);
    v_pct := case when v_month then coalesce((e->>'pct')::numeric, (q.totals->>'term_pct')::numeric, 0) else 0 end;
    v_unit := round(v_rate * (1 + v_pct / 100), 2);
    v_sst := coalesce((e->>'tax_pct')::numeric, (e->>'sst')::numeric, (q.totals->>'sst_pct')::numeric, 0);
    v_tax := null;
    -- The line's chosen tax code (`tax_code`, the quotation's own word;
    -- `tax`, an older line's).
    if coalesce(nullif(e->>'tax_code', ''), e->>'tax', '') <> '' then
      select t.bukku_id into v_tax from public.tax_codes t where t.code = coalesce(nullif(e->>'tax_code', ''), e->>'tax');
    end if;
    if v_tax is null and v_sst > 0 then
      select t.bukku_id into v_tax from public.tax_codes t
       where t.active and t.rate = v_sst and t.bukku_id is not null
       order by (t.code ilike 'SV%') desc, t.code limit 1;
    end if;
    v_sku := null;
    if coalesce(e->>'slug', '') <> '' then
      select nullif(btrim(s.sku), '') into v_sku from public.services s where s.slug = e->>'slug';
    end if;
    v_out := v_out || jsonb_strip_nulls(jsonb_build_object('label', public.quote_line_label(q.totals, e),
      'qty', coalesce((e->>'qty')::numeric, 1), 'unit', v_unit, 'sst', v_sst, 'tax', v_tax, 'sku', v_sku,
      'pct', case when v_pct <> 0 then v_pct end, 'month', v_month,
      '_g', case when v_month and v_pct <> 0 then v_sst::text || '|' || v_pct::text end,
      '_v', coalesce((e->>'qty')::numeric, 1) * v_rate));
  end loop;
  for g in
    select x->>'_g' as k, max((x->>'pct')::numeric) as p, sum((x->>'_v')::numeric) as gsub,
           sum((x->>'qty')::numeric * (x->>'unit')::numeric) as billed, max(i) as last
      from jsonb_array_elements(v_out) with ordinality t(x, i)
     where x ? '_g' group by x->>'_g'
  loop
    v_amt := g.gsub + round(g.gsub * g.p / 100, 2) - g.billed;
    if v_amt <> 0 then
      v_last := g.last::int - 1;
      v_q := (v_out->v_last->>'qty')::numeric;
      v_amt := round(v_q * (v_out->v_last->>'unit')::numeric + v_amt, 2);
      v_out := jsonb_set(v_out, array[v_last::text], (v_out->v_last) || jsonb_build_object('qty', 1, 'unit', v_amt,
        'label', case when v_q <> 1 then trim(to_char(v_q, 'FM999990.##')) || ' × ' else '' end || (v_out->v_last->>'label')));
    end if;
  end loop;
  select coalesce(jsonb_agg((x - '_g') - '_v' order by i), '[]'::jsonb) into v_out
    from jsonb_array_elements(v_out) with ordinality t(x, i);
  return v_out;
end $$;
revoke all on function public.quotation_cycle_lines(uuid, integer, text) from public, anon, authenticated;

create or replace function public.profiles_diff(p_before jsonb, p_after jsonb)
returns text
language plpgsql stable set search_path = public as $$
declare
  gone  jsonb;
  came  jsonb;
  g     jsonb;
  c     jsonb;
  x     jsonb;
  pl    text;
  parts text[] := '{}';
begin
  select coalesce(jsonb_agg(b), '[]'::jsonb) into gone
    from jsonb_array_elements(coalesce(p_before, '[]'::jsonb)) b
   where not exists (select 1 from jsonb_array_elements(coalesce(p_after, '[]'::jsonb)) a
                      where a ->> 'url' = b ->> 'url');
  select coalesce(jsonb_agg(a), '[]'::jsonb) into came
    from jsonb_array_elements(coalesce(p_after, '[]'::jsonb)) a
   where not exists (select 1 from jsonb_array_elements(coalesce(p_before, '[]'::jsonb)) b
                      where b ->> 'url' = a ->> 'url');
  for pl in select distinct y ->> 'platform' from jsonb_array_elements(gone || came) y order by 1 loop
    select coalesce(jsonb_agg(y), '[]'::jsonb) into g from jsonb_array_elements(gone) y where y ->> 'platform' = pl;
    select coalesce(jsonb_agg(y), '[]'::jsonb) into c from jsonb_array_elements(came) y where y ->> 'platform' = pl;
    if jsonb_array_length(g) = 1 and jsonb_array_length(c) = 1 then
      parts := parts || (coalesce(public.platform_name(pl), pl) || ': ' || (g -> 0 ->> 'url') || ' → ' || (c -> 0 ->> 'url'));
    else
      for x in select * from jsonb_array_elements(g) loop
        parts := parts || (coalesce(public.platform_name(pl), pl) || ' removed: ' || (x ->> 'url'));
      end loop;
      for x in select * from jsonb_array_elements(c) loop
        parts := parts || (coalesce(public.platform_name(pl), pl) || ' added: ' || (x ->> 'url'));
      end loop;
    end if;
  end loop;
  return array_to_string(parts, ' · ');
end $$;
grant execute on function public.profiles_diff(jsonb, jsonb) to authenticated;

/* A booking's platforms from its rows. */
create or replace function public.get_creator(p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cr     creators%rowtype;
  v_id   uuid;
  v_lock integer;
begin
  select t.o_creator, t.o_locked into v_id, v_lock from public.creator_code_try(p_code) t;
  if v_lock is not null then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  select * into cr from creators where id = v_id;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  if not cr.active then return jsonb_build_object('error', 'inactive'); end if;

  return jsonb_build_object(
    /* Who they are to us: the name the team keyed, since when, and the
       profile links the client's selection page opens, which they may keep
       up to date themselves. Never `client_rate`: that is the client's
       price, not theirs to read. */
    'creator', jsonb_build_object('name', cr.name, 'code', cr.access_code,
      'since', cr.created_at,
      'profiles', coalesce((
        select jsonb_agg(jsonb_build_object('platform', p.platform, 'handle', p.handle, 'url', p.url)
                         order by p.platform, p.url)
          from creator_profiles p where p.creator_id = cr.id), '[]'::jsonb)),
    'bookings', coalesce((
      select jsonb_agg(b order by b->>'sort')
      from (
        select jsonb_build_object(
          'id', o.id,
          'sort', coalesce(o.visit_date::text, '9999') || c.title,
          'campaign', c.title,
          'campaign_zh', c.title_zh,
          'brand', cl.name,
          'brief', c.brief,
          'brief_zh', c.brief_zh,
          'deliverable', c.deliverable,
          'push_format', c.push_format,
          'platforms', (select string_agg(cop.platform, ', ' order by cop.position) from public.campaign_option_platforms cop where cop.option_id = o.id),
          /* NO RATE, AND NO CURRENCY. `campaign_options.rate` is what the
             client is quoted for this booking and carries our markup, so it
             is not the creator's to read and is certainly not "their fee";
             what a creator is paid is agreed with them and claimed on AP01,
             which the page links to once the work is approved. `currency`
             existed only to format that one figure and names the client's
             market, which is a fact about the client. */
          'state', o.state,
          'visit_date', o.visit_date,
          'visit_time', o.visit_time,
          'visit_location', o.visit_location,
          'visit_pic', o.visit_pic,
          'visit_pic_phone', o.visit_pic_phone,
          'tracking_no', o.tracking_no,
          'submission_due', o.submission_due,
          'planned_publish', o.planned_publish,
          'revision_round', o.revision_round,
          /* The open request's note, whoever made it: the client's through
             their page, the team's through the send-back (2026-09-27). A
             team round sent back before the record held it is in
             `drop_reason`. */
          'change_note', case when o.state = 'changes' then coalesce(
            (select r.note from public.option_reviews r
              where r.option_id = o.id and r.decision = 'changes' and r.undone_at is null
                and r.source = case when coalesce(o.changes_by, 'client') = 'team' then 'team' else 'client' end
              order by r.created_at desc limit 1),
            case when o.changes_by = 'team' then o.drop_reason end) end,
          /* Each placement's post and its numbers, and the period the team
             set to count them over: the creator fills in the link and the
             figures here (2026-09-27). */
          'posts', coalesce((
            select jsonb_agg(jsonb_build_object(
              'platform', pp.platform, 'post_url', pp.post_url,
              'published_at', pp.published_at,
              'measure_from', pp.measure_from, 'measure_to', pp.measure_to,
              'impressions', pp.impressions, 'engagements', pp.engagements,
              'views', pp.views, 'measured_at', pp.measured_at,
              'entered_by', pp.entered_by) order by pp.platform)
            from public.option_posts pp where pp.option_id = o.id), '[]'::jsonb),
          'caption', o.draft_caption,
          'submitted_at', o.submitted_at,
          'rating', o.creator_rating,
          'can_deliver', public.creator_can_deliver(o.state),
          'files', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', d.id, 'url', d.url, 'name', d.name, 'kind', d.kind,
              'bytes', d.bytes, 'round', d.round)
              order by d.uploaded_at)
            from campaign_deliverables d
             where d.option_id = o.id and d.removed_at is null), '[]'::jsonb)
        ) as b
        from campaign_options o
        join campaigns c on c.id = o.campaign_id
        join clients cl on cl.id = c.client_id
        where o.creator_id = cr.id
          and c.state <> 'draft'
          and o.state in ('confirmed', 'pending_visit', 'pending_delivery',
                          'pending_draft', 'submitted', 'reviewing', 'changes',
                          'scheduled', 'posted', 'completed', 'withdrawn', 'replaced')
      ) rows), '[]'::jsonb));
end $$;
grant execute on function public.get_creator(text) to anon, authenticated;

create or replace function public.get_campaign(p_token text, p_passcode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c campaigns%rowtype;
  cl clients%rowtype;
  billable boolean;
begin
  select * into c from campaigns where access_token = p_token;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  select * into cl from clients where id = c.client_id;
  -- A past client's links close (second audit, item 5): answered as a key
  -- nobody knows, so the page says the link is not recognised. A completed
  -- campaign stays readable for its results, read only (the user,
  -- 2026-10-18: a client moved to Past before reading them lost the link);
  -- every write on the link still refuses a Past client.
  if cl.stage = 'past' and c.state <> 'completed' then
    return jsonb_build_object('error', 'not-found');
  end if;

  -- An invoice belongs to an accepted booking. Until the client has chosen and
  -- the team has confirmed at least one creator, the number and the PDF stay
  -- off the client's page, and reverting the last confirmation takes them off
  -- it again. The gate is here rather than on the page so nothing the client
  -- can open carries what it should not show.
  select exists (
    select 1 from campaign_options o
     where o.campaign_id = c.id
       and o.state in ('confirmed', 'pending_visit', 'pending_draft', 'submitted',
                       'reviewing', 'changes', 'scheduled', 'posted', 'completed')
  ) into billable;

  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4); a passcode asked for names nobody (item 6).
  case public.link_passcode('selection', c.access_token, c.passcode, p_passcode)
    when 'locked' then return public.link_locked('selection', c.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode');
    else null;
  end case;

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'title', c.title, 'title_zh', c.title_zh,
      'purpose', c.purpose, 'purpose_zh', c.purpose_zh, 'slots', c.slots,
      -- A Past client's completed campaign offers nothing to choose.
      'backups_open', coalesce(c.backups_open, false) and cl.stage <> 'past',
      'selection_closed', c.selection_closed_at is not null or cl.stage = 'past',
      'deadline', c.deadline, 'state', c.state, 'deliverable', c.deliverable,
      'push_format', c.push_format, 'brief', c.brief, 'brief_zh', c.brief_zh,
      'invoice_no', case when billable then c.invoice_no end,
      'invoice_url', case when billable then c.invoice_url end,
      /* The client's last confirmation: who, when, and the creators it
         named, so a page opened again says the selection was confirmed and
         asks again only once the picks differ (2026-10-14). */
      'confirmed', (
        select jsonb_build_object('person', k.person, 'at', k.created_at,
                 'selected', coalesce((select jsonb_agg(x->>'id') from jsonb_array_elements(coalesce(k.snapshot, '[]'::jsonb)) x
                                        where x->>'as' = 'shortlisted'), '[]'::jsonb))
          from campaign_confirmations k
         where k.campaign_id = c.id and k.kind = 'client'
         order by k.created_at desc limit 1)),
    -- Currency and tax travel with the campaign, because the client's page
    -- prints both and must not assume Malaysia.
    'client', jsonb_build_object('name', cl.name, 'logo_url', cl.logo_url,
      'market', coalesce(cl.market, 'MY'), 'bill_market', public.client_bill_market(cl.market, cl.bill_sgd), 'sst_applies', coalesce(cl.sst_applies, true)),
    /* A draft reaches the client when the team releases it, and not a moment
       before. `submitted` is the team's own step, so it is reported as
       `pending_draft`: the client is not asked to approve something they
       cannot open, and does not learn that a round exists. A `changes` the
       team raised is the same round going back to the creator, so it is
       withheld the same way; a `changes` the client raised is their own and
       is reported as it is. The mapping is here and not on the page, because
       what a client may not see is withheld by this function. */
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', cr.name,
        'rate', o.rate, 'platforms', (select string_agg(cop.platform, ', ' order by cop.position) from public.campaign_option_platforms cop where cop.option_id = o.id), 'state', s.shown,
        'is_replacement', o.is_replacement, 'added_at', o.added_at,
        -- Production. Present once a creator is locked; null before that, so
        -- the page can tell "not started" from "nothing to say".
        'visit_date', o.visit_date, 'visit_time', o.visit_time,
        'visit_location', o.visit_location, 'visit_pic', o.visit_pic,
        'visit_pic_phone', o.visit_pic_phone, 'tracking_no', o.tracking_no,
        'draft_url', case when s.released then o.draft_url end,
        /* The client's own rounds: a round the team sent back, or a request
           taken back, is not one the client made (2026-09-27). */
        'revision_round', (select count(*) from public.option_reviews r
                            where r.option_id = o.id and r.source = 'client'
                              and r.decision = 'changes' and r.undone_at is null)::int + 1,
        'planned_publish', o.planned_publish,
        /* What the creator uploaded, once it has been released: the round
           the team last released (`released_round`, stamped at release), so
           a creator's next round, uploaded after the client asked for
           changes, stays with the team until it is released in its turn
           (audit S5, 2026-10-10). A file hidden after the client's approval
           is never sent (audit S6). */
        'files', case when s.released then coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', d.id, 'url', d.url, 'name', d.name, 'kind', d.kind,
              'bytes', d.bytes) order by d.uploaded_at)
            from campaign_deliverables d
            where d.option_id = o.id and d.removed_at is null and d.hidden_at is null
              and d.round = coalesce(o.released_round,
                            (select max(d2.round) from campaign_deliverables d2
                              where d2.option_id = o.id and d2.removed_at is null))
          ), '[]'::jsonb) else '[]'::jsonb end,
        -- The caption is part of what is being approved, so it travels with
        -- the files and is withheld with them.
        'caption', case when s.released then o.draft_caption end,
        'profiles', coalesce((
          select jsonb_agg(jsonb_build_object('platform', p.platform, 'url', p.url))
          from creator_profiles p where p.creator_id = cr.id), '[]'::jsonb),
        -- One row per platform posted on, so two placements stay two numbers.
        'posts', coalesce((
          select jsonb_agg(jsonb_build_object(
            'platform', pp.platform, 'post_url', pp.post_url,
            'published_at', pp.published_at, 'window_days', pp.window_days,
            'impressions', pp.impressions, 'engagements', pp.engagements,
            'views', pp.views, 'measured_at', pp.measured_at) order by pp.platform)
          from option_posts pp where pp.option_id = o.id), '[]'::jsonb),
        /* What was last decided, so the card can say who approved it and
           when rather than jumping to the next step with nothing to show for
           the decision. The client's own decisions, and an approval the team
           gave on the client's behalf (`by_team`, read "Proceeded by"); a
           team send-back stays withheld. Withheld with the draft it is about. */
        'review', case when s.released then (
            select jsonb_build_object('decision', r.decision, 'reviewer', r.reviewer,
                                      'note', case when r.source = 'client' then r.note end,
                                      'at', r.created_at, 'by_team', r.source = 'team')
            from option_reviews r where r.option_id = o.id
              and (r.source = 'client' or r.decision = 'approved') and r.undone_at is null
            order by r.created_at desc limit 1) end)
        order by o.position, o.added_at)
      from campaign_options o
      join creators cr on cr.id = o.creator_id
      cross join lateral (
        select sh.shown,
               sh.shown in ('reviewing', 'changes', 'scheduled', 'posted', 'completed')
                 as released
        from (select case
                       when o.state = 'submitted' then 'pending_draft'
                       when o.state = 'changes'
                            and coalesce(o.changes_by, 'client') = 'team' then 'pending_draft'
                       else o.state
                     end as shown) sh
      ) s
      where o.campaign_id = c.id and o.state <> 'replaced'), '[]'::jsonb)
  ) || jsonb_build_object('lang', public.client_lang(cl.id));
end $$;
revoke all on function public.get_campaign(text, text) from public;
grant execute on function public.get_campaign(text, text) to anon, authenticated;

create or replace function public.creator_post_save(
  p_code text, p_option uuid, p_platform text, p_url text, p_published date,
  p_impressions bigint, p_engagements bigint, p_views bigint)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id   uuid;
  v_lock integer;
  cr     creators%rowtype;
  o      campaign_options%rowtype;
  p      option_posts%rowtype;
  v_plat text;
  v_url  text := nullif(btrim(coalesce(p_url, '')), '');
  v_nums boolean := p_impressions is not null or p_engagements is not null or p_views is not null;
  v_live boolean := false;
begin
  -- The code through creator_code_try, so a wrong one is counted (audit 2026-11-15).
  select t.o_creator, t.o_locked into v_id, v_lock from public.creator_code_try(p_code) t;
  if v_lock is not null then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  select * into cr from creators where id = v_id and active;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  select * into o from campaign_options where id = p_option and creator_id = cr.id for update;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  if o.state not in ('scheduled', 'posted') then return jsonb_build_object('error', 'closed'); end if;

  -- One of the placements this booking is for, by its printed name.
  select cop.platform into v_plat
    from public.campaign_option_platforms cop
   where cop.option_id = o.id and cop.platform = public.post_platform_key(p_platform)
   limit 1;
  if v_plat is null then return jsonb_build_object('error', 'platform'); end if;
  if v_url is not null and not public.post_link_ok(v_plat, v_url) then
    return jsonb_build_object('error', 'link');
  end if;
  if coalesce(p_impressions, 0) < 0 or coalesce(p_engagements, 0) < 0 or coalesce(p_views, 0) < 0 then
    return jsonb_build_object('error', 'number');
  end if;
  if p_published is not null and (p_published > (now() at time zone public.agency_tz())::date + 1 or p_published < date '2023-08-14') then
    return jsonb_build_object('error', 'date');
  end if;

  select * into p from option_posts
   where option_id = p_option and public.post_platform_key(platform) = public.post_platform_key(v_plat)
   limit 1;
  if p.id is null then
    insert into option_posts (option_id, platform, window_days)
    values (p_option, v_plat, 7) returning * into p;
  end if;
  -- The numbers are counted over the period the team set, and wait for it.
  if v_nums and (p.measure_from is null or p.measure_to is null) then
    return jsonb_build_object('error', 'period');
  end if;

  update option_posts
     set post_url = coalesce(v_url, post_url),
         published_at = coalesce(p_published, published_at, case when v_url is not null then (now() at time zone public.agency_tz())::date end),
         impressions = case when v_nums then p_impressions else impressions end,
         engagements = case when v_nums then p_engagements else engagements end,
         views = case when v_nums then p_views else views end,
         measured_at = case when v_nums then (now() at time zone public.agency_tz())::date else measured_at end,
         entered_by = 'creator', entered_at = now()
   where id = p.id;

  -- The post is out: the booking says so, on the creator's word.
  if o.state = 'scheduled' and v_url is not null then
    update campaign_options set state = 'posted' where id = p_option;
    v_live := true;
  end if;

  insert into public.activity_log (actor, action, subject, detail)
  select cr.name, 'campaign.results', c.title,
         cr.name || ' · ' || v_plat ||
         case when v_url is not null and v_url is distinct from p.post_url then ' · link' else '' end ||
         case when v_nums then ' · ' || coalesce(p_views::text, '—') || ' views, ' ||
              coalesce(p_engagements::text, '—') || ' engagements, ' ||
              coalesce(p_impressions::text, '—') || ' impressions' else '' end ||
         case when v_live then ' · Posted' else '' end
    from campaigns c where c.id = o.campaign_id;

  return jsonb_build_object('ok', true, 'posted', v_live);
end $$;
revoke all on function public.creator_post_save(text, uuid, text, text, date, bigint, bigint, bigint) from public;
grant execute on function public.creator_post_save(text, uuid, text, text, date, bigint, bigint, bigint) to anon, authenticated;

/* A booking is added before its platforms are written. */
alter table public.campaign_options alter column platforms set default '';

/* A booking's platforms, written as keys in the order given (Creators
   Work). Until the comma list is dropped it is written there, and its
   trigger keeps the rows. */
create or replace function public.campaign_option_platforms_set(p_option uuid, p_keys text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_keys text[] := '{}'; v_s text; v_k text;
begin
  if not public.allowed('campaigns.campaigns', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.campaign_options o where o.id = p_option) then
    return jsonb_build_object('error', 'not-found');
  end if;
  foreach v_s in array coalesce(p_keys, '{}') loop
    if btrim(coalesce(v_s, '')) = '' then continue; end if;
    v_k := public.platform_key(v_s);
    if v_k is null then return jsonb_build_object('error', 'bad-platform'); end if;
    if not v_k = any (v_keys) then v_keys := v_keys || v_k; end if;
  end loop;
  update public.campaign_options o set platforms = array_to_string(v_keys, ', ') where o.id = p_option;
  return jsonb_build_object('ok', true, 'platforms', to_jsonb(v_keys));
end $$;
revoke all on function public.campaign_option_platforms_set(uuid, text[]) from public, anon;
grant execute on function public.campaign_option_platforms_set(uuid, text[]) to authenticated;

-- END OF PLATFORMS BY KEY ----------------------------------------------------
select public.functions_tidy();
