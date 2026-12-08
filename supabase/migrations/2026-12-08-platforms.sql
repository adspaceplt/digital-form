-- PLATFORMS (2026-12-08): one list of the platforms, kept in Settings
--
-- WHY (audit release 5, QR's one-source-per-list audit, 8 Dec): a platform
-- had no table. Nine text columns held it in four spellings (xhs, rednote,
-- RedNote and a comma list in `campaign_options.platforms`), and nine copies
-- in the code each typed the names.
--
-- WHAT:
--   * `platforms` (key, name, name_zh, glyph, aliases, social, ads, active,
--     position): the key is what a record holds and never changes; the name
--     is what every page shows (中文 where it differs); the glyph names the
--     icon (`ADspaceIcons`); aliases are other spellings a typed value or an
--     older row may hold. `social` is a platform an account, a post or a
--     creator is on; `ads` one an advertising budget is paid to. RLS on, no
--     policy, no grant. Seeded once, into an empty table, with the
--     platforms in use: rednote is `xhs`, as every placement already reads.
--   * `platform_key(text)`: a key, a name or an alias (any case) as its key,
--     else null. `post_platform_key` reads it (stable, no longer immutable).
--   * `platform_held` (trigger): a platform written is a key of the list,
--     a name or alias written as its key, else `bad-platform`; a post may
--     also be a `cover`. On `creator_profiles`, `option_posts`, `posts`,
--     `post_versions`, `sm_report_ads`, `sm_report_platforms` and
--     `clients.restricted_platform`. `video_scripts.platform` is held for
--     the client pages' release: /script/ and its PDF print it as stored.
--   * Each column but the posts' (`cover` is a post, not a platform) links
--     by a foreign key to `platforms(key)`, on delete restrict.
--     `sm_platforms_platform`'s typed list goes; `clients_restricted_shape`
--     keeps its shape without one.
--   * `campaign_option_platforms` (option, platform, position): a booking's
--     platforms, one row each, written by `campaign_options_platforms`
--     from the booking's `platforms` words (kept as keys, comma joined,
--     for the pages and functions reading it until they read the rows).
--   * The live values as keys: RedNote, rednote → xhs; Instagram →
--     instagram (bookings, their posts, report accounts). An `other` report
--     account keeps its typed name.
--   * `platforms_list()` (the team): each in its order with how many
--     records hold it. `platform_save` adds or renames, `platform_set_active`,
--     `platform_move` (one place) at Business settings Work;
--     `platform_delete` at Manage, refused `in-use` and for Other. Each
--     filed `team.changed` under Platforms.
--
-- ORDER: this file, then the pages. An old tab writes a name ("Instagram",
-- "RedNote") or a key, each taken as its key by the trigger; it reads keys
-- in `platforms`, each already read as its word by every page.
-- Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists campaign_options_platforms on public.campaign_options;
--   drop trigger if exists campaign_options_platforms_sync on public.campaign_options;
--   drop table if exists public.campaign_option_platforms;
--   alter table public.creator_profiles drop constraint if exists creator_profiles_platform_fkey;
--   alter table public.option_posts drop constraint if exists option_posts_platform_fkey;
--   alter table public.sm_report_ads drop constraint if exists sm_report_ads_platform_fkey;
--   alter table public.sm_report_platforms drop constraint if exists sm_report_platforms_platform_fkey;
--   alter table public.clients drop constraint if exists clients_restricted_platform_fkey;
--   drop trigger if exists {table}_platform_held on each of the seven tables;
--   update public.sm_report_platforms set platform = 'rednote' where platform = 'xhs';
--     (with `adspace.sm_fn` on), then restore `sm_platforms_platform` and
--     `clients_restricted_shape` from 2026-10-06 and 2026-11-12;
--   restore `post_platform_key` from 2026-11-03-creator-posts.sql;
--   drop function if exists public.platforms_list(), public.platform_save(text, text, text, text),
--     public.platform_set_active(text, boolean), public.platform_move(text, int),
--     public.platform_delete(text), public.platform_held(), public.platforms_guard(),
--     public.platform_used(text), public.platform_key(text),
--     public.campaign_options_platforms(), public.campaign_options_platforms_sync();
--   drop table if exists public.platforms;
-- The words a booking held before ("RedNote", "Instagram") are not put back:
-- every page reads the key as the same word.

create table if not exists public.platforms (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{0,23}$'),
  name       text not null check (char_length(name) between 1 and 40),
  name_zh    text check (name_zh is null or char_length(name_zh) between 1 and 40),
  glyph      text check (glyph is null or glyph ~ '^[a-z][a-z0-9_]{0,23}$'),
  aliases    text[] not null default '{}',
  social     boolean not null default true,
  ads        boolean not null default false,
  active     boolean not null default true,
  position   int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.team_members(id) on delete set null
);
alter table public.platforms enable row level security;
revoke all on table public.platforms from public, anon, authenticated;
create unique index if not exists platforms_name_idx on public.platforms (lower(name));

do $$
begin
  if not exists (select 1 from public.platforms) then
    insert into public.platforms (key, name, name_zh, glyph, aliases, social, ads, position) values
      ('instagram', 'Instagram', null, 'instagram', '{ig}', true, false, 1),
      ('facebook', 'Facebook', null, 'facebook', '{fb}', true, false, 2),
      ('tiktok', 'TikTok', null, 'tiktok', '{tt,tik tok}', true, true, 3),
      ('xhs', 'rednote', '小红书', 'rednote', '{rednote,red note,red,xiaohongshu,小红书}', true, true, 4),
      ('youtube', 'YouTube', null, null, '{yt}', true, true, 5),
      ('linkedin', 'LinkedIn', null, null, '{}', true, true, 6),
      ('x', 'X', null, null, '{twitter}', true, false, 7),
      ('threads', 'Threads', null, null, '{}', true, false, 8),
      ('meta', 'Meta', null, null, '{}', false, true, 9),
      ('google', 'Google', null, null, '{}', false, true, 10),
      ('other', 'Other', '其他', null, '{}', true, false, 99);
  end if;
end $$;

/* A key, a name or an alias, in any case, as its key; else null. */
create or replace function public.platform_key(p text)
returns text
language sql stable security definer set search_path = public as $$
  select p2.key from public.platforms p2
   where lower(btrim(coalesce(p, ''))) <> ''
     and (p2.key = lower(btrim(p)) or lower(p2.name) = lower(btrim(p))
          or lower(btrim(p)) = any (select lower(a) from unnest(p2.aliases) a))
   order by (p2.key = lower(btrim(p))) desc, p2.position
   limit 1;
$$;
revoke all on function public.platform_key(text) from public, anon, authenticated;

/* A placement's printed name ("rednote", "Instagram") or an older key, as
   one key: the list's, else the words as written. */
create or replace function public.post_platform_key(p text)
returns text
language sql stable security definer set search_path = public as $$
  select coalesce(public.platform_key(p), lower(btrim(coalesce(p, ''))))
$$;
grant execute on function public.post_platform_key(text) to anon, authenticated;

/* A platform written is a key of the list (tg_argv[0] the column; a post's
   may also be `cover`, tg_argv[1]); a name or an alias is written as its
   key. A record whose platform did not change is not asked. */
create or replace function public.platform_held()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_col text := tg_argv[0];
  v     text := to_jsonb(new) ->> tg_argv[0];
  v_key text;
begin
  if v is null then return new; end if;
  if tg_op = 'UPDATE' and v is not distinct from (to_jsonb(old) ->> v_col) then return new; end if;
  if v = 'cover' and tg_argv[1] = 'cover' then return new; end if;
  v_key := public.platform_key(v);
  if v_key is null then raise exception 'bad-platform' using errcode = '23514'; end if;
  if v_key <> v then new := jsonb_populate_record(new, jsonb_build_object(v_col, v_key)); end if;
  return new;
end $$;
revoke all on function public.platform_held() from public, anon, authenticated;

/* The live values as keys, before any check: written with the tables' own
   triggers off (no activity line, no stamp, no guard for a published
   report), since no person changed anything. */
alter table public.option_posts disable trigger user;
update public.option_posts set platform = public.platform_key(platform)
 where public.platform_key(platform) is not null and platform <> public.platform_key(platform);
alter table public.option_posts enable trigger user;
alter table public.sm_report_platforms drop constraint if exists sm_platforms_platform;
alter table public.sm_report_platforms disable trigger user;
update public.sm_report_platforms set platform = public.platform_key(platform)
 where public.platform_key(platform) is not null and platform <> public.platform_key(platform);
alter table public.sm_report_platforms enable trigger user;
alter table public.campaign_options disable trigger user;
update public.campaign_options o set platforms = x.keys
  from (select o2.id, string_agg(k.key, ', ' order by k.n) keys
          from public.campaign_options o2,
               lateral (select distinct on (coalesce(public.platform_key(btrim(s)), btrim(s)))
                               coalesce(public.platform_key(btrim(s)), btrim(s)) key, n
                          from unnest(string_to_array(coalesce(o2.platforms, ''), ',')) with ordinality u(s, n)
                         where btrim(s) <> ''
                         order by coalesce(public.platform_key(btrim(s)), btrim(s)), n) k
         group by o2.id) x
 where x.id = o.id and o.platforms is distinct from x.keys;
alter table public.campaign_options enable trigger user;

drop trigger if exists creator_profiles_platform_held on public.creator_profiles;
create trigger creator_profiles_platform_held before insert or update on public.creator_profiles
  for each row execute function public.platform_held('platform');
drop trigger if exists option_posts_platform_held on public.option_posts;
create trigger option_posts_platform_held before insert or update on public.option_posts
  for each row execute function public.platform_held('platform');
drop trigger if exists posts_platform_held on public.posts;
create trigger posts_platform_held before insert or update on public.posts
  for each row execute function public.platform_held('platform', 'cover');
drop trigger if exists post_versions_platform_held on public.post_versions;
create trigger post_versions_platform_held before insert or update on public.post_versions
  for each row execute function public.platform_held('platform', 'cover');
drop trigger if exists sm_report_ads_platform_held on public.sm_report_ads;
create trigger sm_report_ads_platform_held before insert or update on public.sm_report_ads
  for each row execute function public.platform_held('platform');
drop trigger if exists sm_report_platforms_platform_held on public.sm_report_platforms;
create trigger sm_report_platforms_platform_held before insert or update on public.sm_report_platforms
  for each row execute function public.platform_held('platform');
drop trigger if exists clients_platform_held on public.clients;
create trigger clients_platform_held before insert or update on public.clients
  for each row execute function public.platform_held('restricted_platform');

/* The typed lists give way to the one list. */
alter table public.clients drop constraint if exists clients_restricted_shape;
alter table public.clients add constraint clients_restricted_shape check (
  ((restricted_platform is null) = (restricted_since is null))
  and ((restricted_note is null) or ((restricted_platform is not null) and (char_length(restricted_note) <= 500)))) not valid;
alter table public.clients validate constraint clients_restricted_shape;

do $$
declare t record;
begin
  for t in select * from (values
      ('creator_profiles', 'platform', 'creator_profiles_platform_fkey'),
      ('option_posts', 'platform', 'option_posts_platform_fkey'),
      ('sm_report_ads', 'platform', 'sm_report_ads_platform_fkey'),
      ('sm_report_platforms', 'platform', 'sm_report_platforms_platform_fkey'),
      ('clients', 'restricted_platform', 'clients_restricted_platform_fkey')) v(tbl, col, con) loop
    if not exists (select 1 from pg_constraint where conname = t.con and conrelid = ('public.' || t.tbl)::regclass) then
      execute format('alter table public.%I add constraint %I foreign key (%I) references public.platforms(key) on delete restrict not valid',
                     t.tbl, t.con, t.col);
    end if;
    execute format('alter table public.%I validate constraint %I', t.tbl, t.con);
  end loop;
end $$;

/* A booking's platforms, one row each, in the order they were given. */
create table if not exists public.campaign_option_platforms (
  option_id uuid not null references public.campaign_options(id) on delete cascade,
  platform  text not null references public.platforms(key) on delete restrict,
  position  int not null default 1,
  primary key (option_id, platform)
);
create index if not exists campaign_option_platforms_platform_idx on public.campaign_option_platforms (platform);
alter table public.campaign_option_platforms enable row level security;
revoke all on table public.campaign_option_platforms from public, anon, authenticated;
grant select on table public.campaign_option_platforms to authenticated;
drop policy if exists campaign_option_platforms_read on public.campaign_option_platforms;
create policy campaign_option_platforms_read on public.campaign_option_platforms for select to authenticated
  using (public.allowed('campaigns.campaigns', 'view'));

/* A booking's platforms as keys, each once, in the order given; a word the
   list does not hold is refused. */
create or replace function public.campaign_options_platforms()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_keys text[] := '{}';
  v_s text; v_k text;
begin
  if tg_op = 'UPDATE' and new.platforms is not distinct from old.platforms then return new; end if;
  foreach v_s in array string_to_array(coalesce(new.platforms, ''), ',') loop
    if btrim(v_s) = '' then continue; end if;
    v_k := public.platform_key(v_s);
    if v_k is null then raise exception 'bad-platform' using errcode = '23514'; end if;
    if not v_k = any (v_keys) then v_keys := v_keys || v_k; end if;
  end loop;
  new.platforms := array_to_string(v_keys, ', ');
  return new;
end $$;
revoke all on function public.campaign_options_platforms() from public, anon, authenticated;

create or replace function public.campaign_options_platforms_sync()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.platforms is not distinct from old.platforms then return null; end if;
  delete from public.campaign_option_platforms c where c.option_id = new.id;
  insert into public.campaign_option_platforms (option_id, platform, position)
  select new.id, btrim(s), n from unnest(string_to_array(coalesce(new.platforms, ''), ',')) with ordinality u(s, n)
   where btrim(s) <> ''
  on conflict do nothing;
  return null;
end $$;
revoke all on function public.campaign_options_platforms_sync() from public, anon, authenticated;

drop trigger if exists campaign_options_platforms on public.campaign_options;
create trigger campaign_options_platforms before insert or update on public.campaign_options
  for each row execute function public.campaign_options_platforms();
drop trigger if exists campaign_options_platforms_sync on public.campaign_options;
create trigger campaign_options_platforms_sync after insert or update on public.campaign_options
  for each row execute function public.campaign_options_platforms_sync();

insert into public.campaign_option_platforms (option_id, platform, position)
select o.id, btrim(s), n
  from public.campaign_options o, unnest(string_to_array(coalesce(o.platforms, ''), ',')) with ordinality u(s, n)
 where btrim(s) <> '' and exists (select 1 from public.platforms p where p.key = btrim(s))
on conflict do nothing;

/* How many records hold a platform. */
create or replace function public.platform_used(p_key text)
returns int
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from public.creator_profiles x where x.platform = p_key)
       + (select count(*)::int from public.campaign_option_platforms x where x.platform = p_key)
       + (select count(*)::int from public.option_posts x where x.platform = p_key)
       + (select count(*)::int from public.posts x where x.platform = p_key)
       + (select count(*)::int from public.post_versions x where x.platform = p_key)
       + (select count(*)::int from public.sm_report_ads x where x.platform = p_key)
       + (select count(*)::int from public.sm_report_platforms x where x.platform = p_key)
       + (select count(*)::int from public.clients x where x.restricted_platform = p_key);
$$;
revoke all on function public.platform_used(text) from public, anon, authenticated;

/* A platform a record holds is never deleted, whoever asks (the posts hold
   no key to it). */
create or replace function public.platforms_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.platform_used(old.key) > 0 then
    raise exception 'in-use' using errcode = '23503';
  end if;
  return old;
end $$;
revoke all on function public.platforms_guard() from public, anon, authenticated;
drop trigger if exists platforms_guard on public.platforms;
create trigger platforms_guard before delete on public.platforms
  for each row execute function public.platforms_guard();

/* Every platform in its order, with how many records hold it. */
create or replace function public.platforms_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'key', p.key, 'name', p.name, 'name_zh', p.name_zh, 'glyph', p.glyph, 'aliases', to_jsonb(p.aliases),
      'social', p.social, 'ads', p.ads, 'active', p.active, 'used', public.platform_used(p.key))
      order by p.position, lower(p.name))
    from public.platforms p), '[]'::jsonb);
end $$;
revoke all on function public.platforms_list() from public, anon;
grant execute on function public.platforms_list() to authenticated;

/* Adds a platform (p_key null), last before Other, or renames one. Other
   keeps its name. */
create or replace function public.platform_save(p_key text, p_name text, p_name_zh text, p_kind text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   public.team_members;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_zh   text := nullif(btrim(regexp_replace(coalesce(p_name_zh, ''), '\s+', ' ', 'g')), '');
  v_old  public.platforms;
  v_key  text; v_base text; v_n int := 1;
  v_moved text[];
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_kind, '') not in ('social', 'ads', 'both') then return jsonb_build_object('error', 'bad-kind'); end if;
  v_me := public.ops_me();
  if char_length(v_name) < 1 or char_length(v_name) > 40 then return jsonb_build_object('error', 'bad-name'); end if;
  if v_zh is not null and char_length(v_zh) > 40 then return jsonb_build_object('error', 'bad-name-zh'); end if;
  perform pg_advisory_xact_lock(hashtextextended('platforms', 0));
  if p_key is not null then
    select * into v_old from public.platforms p where p.key = p_key for update;
    if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
    if v_old.key = 'other' and v_name <> v_old.name then return jsonb_build_object('error', 'fixed'); end if;
  end if;
  -- A name another platform answers to is taken; one it holds, by the
  -- unique index.
  if exists (select 1 from public.platforms p, unnest(p.aliases) a
              where p.key is distinct from v_old.key and lower(a) = lower(v_name)) then
    return jsonb_build_object('error', 'taken');
  end if;
  if v_old.key is null then
    v_base := left(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), '_'), 20);
    if v_base !~ '^[a-z]' then v_base := left('p_' || v_base, 20); end if;
    v_key := v_base;
    while exists (select 1 from public.platforms p where p.key = v_key) loop
      v_n := v_n + 1; v_key := v_base || v_n;
    end loop;
    begin
      insert into public.platforms (key, name, name_zh, social, ads, active, position, updated_at, updated_by)
      values (v_key, v_name, v_zh, p_kind in ('social', 'both'), p_kind in ('ads', 'both'), true,
              coalesce((select max(p.position) from public.platforms p where p.key <> 'other'), 0) + 1, now(),
              (select m.id from public.team_members m where m.id = v_me.id));
    exception when unique_violation then return jsonb_build_object('error', 'taken');
    end;
    insert into public.activity_log (actor, action, subject, detail)
    values (coalesce(v_me.name, 'admin'), 'team.changed', 'Platforms', 'Added: ' || v_name);
    return jsonb_build_object('ok', true, 'key', v_key);
  end if;
  v_moved := array_remove(array[
    case when v_old.name <> v_name then 'Name: ' || v_old.name || ' → ' || v_name end,
    case when v_old.name_zh is distinct from v_zh then 'Chinese name: ' || coalesce(v_old.name_zh, 'not set') || ' → ' || coalesce(v_zh, 'not set') end,
    case when (v_old.social, v_old.ads) is distinct from (p_kind in ('social', 'both'), p_kind in ('ads', 'both'))
         then 'Used for: ' || case when v_old.social and v_old.ads then 'Both' when v_old.ads then 'Advertising' else 'Accounts and posts' end
              || ' → ' || case p_kind when 'both' then 'Both' when 'ads' then 'Advertising' else 'Accounts and posts' end end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true, 'key', v_old.key); end if;
  begin
    update public.platforms p set name = v_name, name_zh = v_zh,
           social = p_kind in ('social', 'both'), ads = p_kind in ('ads', 'both'), updated_at = now(),
           updated_by = (select m.id from public.team_members m where m.id = v_me.id)
     where p.key = v_old.key;
  exception when unique_violation then return jsonb_build_object('error', 'taken');
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Platforms', v_name || ' · ' || array_to_string(v_moved, ' · '));
  return jsonb_build_object('ok', true, 'key', v_old.key);
end $$;
revoke all on function public.platform_save(text, text, text, text) from public, anon;
grant execute on function public.platform_save(text, text, text, text) to authenticated;

/* Offer a platform, or stop offering it: an inactive one still names the
   records that hold it. */
create or replace function public.platform_set_active(p_key text, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.platforms;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.platforms p where p.key = p_key for update;
  if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.active = coalesce(p_on, false) then return jsonb_build_object('ok', true); end if;
  update public.platforms p set active = coalesce(p_on, false), updated_at = now(),
         updated_by = (select m.id from public.team_members m where m.id = v_me.id)
   where p.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Platforms',
    v_old.name || ' · ' || case when p_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.platform_set_active(text, boolean) from public, anon;
grant execute on function public.platform_set_active(text, boolean) to authenticated;

/* Moves a platform one place up (p_step -1) or down (1). */
create or replace function public.platform_move(p_key text, p_step int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members;
  v_keys text[];
  v_i int; v_j int; v_t text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_step, 0) not in (-1, 1) then return jsonb_build_object('error', 'bad-step'); end if;
  v_me := public.ops_me();
  perform 1 from public.platforms p for update;
  select array_agg(p.key order by p.position, lower(p.name)) into v_keys from public.platforms p;
  v_i := array_position(v_keys, p_key);
  if v_i is null then return jsonb_build_object('error', 'not-found'); end if;
  v_j := v_i + p_step;
  if v_j < 1 or v_j > cardinality(v_keys) then return jsonb_build_object('ok', true); end if;
  v_t := v_keys[v_i]; v_keys[v_i] := v_keys[v_j]; v_keys[v_j] := v_t;
  update public.platforms p set position = array_position(v_keys, p.key)
   where p.position is distinct from array_position(v_keys, p.key);
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Platforms',
    (select p.name from public.platforms p where p.key = p_key) || ' · moved '
      || case when p_step < 0 then 'up' else 'down' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.platform_move(text, int) from public, anon;
grant execute on function public.platform_move(text, int) to authenticated;

/* Deletes a platform no record holds; Other stays. */
create or replace function public.platform_delete(p_key text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.platforms; v_n int;
begin
  if not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.platforms p where p.key = p_key for update;
  if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.key = 'other' then return jsonb_build_object('error', 'fixed'); end if;
  v_n := public.platform_used(p_key);
  if v_n > 0 then return jsonb_build_object('error', 'in-use', 'used', v_n); end if;
  delete from public.platforms p where p.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', 'Platforms', 'Deleted: ' || v_old.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.platform_delete(text) from public, anon;
grant execute on function public.platform_delete(text) to authenticated;

-- END OF PLATFORMS -----------------------------------------------------------
select public.functions_tidy();
