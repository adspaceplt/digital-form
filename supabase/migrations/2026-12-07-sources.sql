-- SOURCES (2026-12-07): where a candidate or a lead came from is a list kept
-- in Settings
--
-- WHY (QR, 2026-12-07: "build sources"): a candidate's Source stood typed in
-- js/hiring.js and fixed by `hiring_candidates_source_check`; a lead's Source
-- in js/crm.js. Neither could be added to, renamed or put in order.
--
-- WHAT:
--   * `sources` (area, key, name, active, position): one list an area,
--     `hiring` and `clients`. The key is what a record holds and never
--     changes; the name is what every page shows. RLS on, no policy, no grant.
--     Seeded once an area, into an empty area: Hiring with today's seven and
--     Email after Website; Clients with today's eleven unchanged. Any other
--     value a record already holds joins its area inactive, so it still reads.
--   * `source_held` (trigger, on `hiring_candidates` and `clients`): a source
--     written must be a key of its area's list, else `bad-source`. Replaces
--     `hiring_candidates_source_check`. A record left unchanged is not asked.
--   * `sources_guard` (trigger): a source a record holds is never deleted.
--   * `sources_list(p_area)` (the team; null for both areas): each source in
--     its order with how many records hold it.
--   * `source_save(p_area, p_key, p_name)`: adds (p_key null) or renames.
--     `source_set_active`, `source_move` (one place up or down) at Business
--     settings Work; `source_delete` at Manage, refused `in-use`. Each filed
--     `team.changed` under Candidate sources or Lead sources.
--   * `hiring_values` reads the list (stable, no longer immutable).
--
-- ORDER: this file, then the pages (an old tab still offers the old fixed
-- options, every one of which the list holds). Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists hiring_candidates_source_held on public.hiring_candidates;
--   drop trigger if exists clients_source_held on public.clients;
--   alter table public.hiring_candidates add constraint hiring_candidates_source_check
--     check (source in ('jobstreet', 'linkedin', 'indeed', 'referral', 'website', 'walk_in', 'other')) not valid;
--   (restore `hiring_values` from 2026-11-16-hiring.sql)
--   drop function if exists public.sources_list(text), public.source_save(text, text, text),
--     public.source_set_active(text, text, boolean), public.source_move(text, text, int),
--     public.source_delete(text, text), public.source_held(), public.sources_guard(),
--     public.source_area_word(text);
--   drop table if exists public.sources;
-- A candidate added with Email while rolled back fails the restored check:
-- the check is added `not valid` so old rows stand.

create table if not exists public.sources (
  area       text not null check (area in ('hiring', 'clients')),
  key        text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name       text not null check (char_length(name) between 2 and 40),
  active     boolean not null default true,
  position   int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.team_members(id) on delete set null,
  primary key (area, key)
);
alter table public.sources enable row level security;
revoke all on table public.sources from public, anon, authenticated;
create unique index if not exists sources_name_idx on public.sources (area, lower(name));

do $$
begin
  if not exists (select 1 from public.sources where area = 'hiring') then
    insert into public.sources (area, key, name, position) values
      ('hiring', 'jobstreet', 'JobStreet', 1), ('hiring', 'linkedin', 'LinkedIn', 2), ('hiring', 'indeed', 'Indeed', 3),
      ('hiring', 'referral', 'Referral', 4), ('hiring', 'website', 'Website', 5), ('hiring', 'email', 'Email', 6),
      ('hiring', 'walk_in', 'Walk-in', 7), ('hiring', 'other', 'Other', 8);
  end if;
  if not exists (select 1 from public.sources where area = 'clients') then
    insert into public.sources (area, key, name, position) values
      ('clients', 'referral', 'Referral', 1), ('clients', 'website', 'Website', 2), ('clients', 'instagram', 'Instagram', 3),
      ('clients', 'facebook', 'Facebook', 4), ('clients', 'tiktok', 'TikTok', 5), ('clients', 'rednote', 'rednote', 6),
      ('clients', 'whatsapp', 'WhatsApp', 7), ('clients', 'walk_in', 'Walk-in', 8), ('clients', 'event', 'Event', 9),
      ('clients', 'outreach', 'Outreach', 10), ('clients', 'other', 'Other', 11);
  end if;
  -- A value a record holds outside the list joins it, inactive, so it reads.
  insert into public.sources (area, key, name, active, position)
  select 'hiring', x.source, left(initcap(replace(x.source, '_', ' ')), 40), false, 900
    from (select distinct source from public.hiring_candidates) x
   where x.source ~ '^[a-z][a-z0-9_]{1,39}$'
     and not exists (select 1 from public.sources s where s.area = 'hiring' and s.key = x.source)
  on conflict do nothing;
  insert into public.sources (area, key, name, active, position)
  select 'clients', x.source, left(initcap(replace(x.source, '_', ' ')), 40), false, 900
    from (select distinct source from public.clients where coalesce(source, '') <> '') x
   where x.source ~ '^[a-z][a-z0-9_]{1,39}$'
     and not exists (select 1 from public.sources s where s.area = 'clients' and s.key = x.source)
  on conflict do nothing;
end $$;

/* A source written is a key of its area's list (tg_argv[0]); a record whose
   source did not change is not asked. */
create or replace function public.source_held()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.source, '') <> ''
     and (tg_op = 'INSERT' or new.source is distinct from old.source)
     and not exists (select 1 from public.sources s where s.area = tg_argv[0] and s.key = new.source) then
    raise exception 'bad-source' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.source_held() from public, anon, authenticated;

alter table public.hiring_candidates drop constraint if exists hiring_candidates_source_check;
drop trigger if exists hiring_candidates_source_held on public.hiring_candidates;
create trigger hiring_candidates_source_held before insert or update on public.hiring_candidates
  for each row execute function public.source_held('hiring');
drop trigger if exists clients_source_held on public.clients;
create trigger clients_source_held before insert or update on public.clients
  for each row execute function public.source_held('clients');

/* How many records hold a source. */
create or replace function public.source_used(p_area text, p_key text)
returns int
language sql stable security definer set search_path = public as $$
  select case p_area
    when 'hiring' then (select count(*)::int from public.hiring_candidates h where h.source = p_key)
    when 'clients' then (select count(*)::int from public.clients c where c.source = p_key)
    else 0 end;
$$;
revoke all on function public.source_used(text, text) from public, anon, authenticated;

/* A source a record holds is never deleted, whoever asks. */
create or replace function public.sources_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.source_used(old.area, old.key) > 0 then
    raise exception 'in-use' using errcode = '23503';
  end if;
  return old;
end $$;
revoke all on function public.sources_guard() from public, anon, authenticated;
drop trigger if exists sources_guard on public.sources;
create trigger sources_guard before delete on public.sources
  for each row execute function public.sources_guard();

/* The heading an area's changes are filed under. */
create or replace function public.source_area_word(p_area text)
returns text
language sql immutable set search_path = public as $$
  select case p_area when 'hiring' then 'Candidate sources' when 'clients' then 'Lead sources' end;
$$;
revoke all on function public.source_area_word(text) from public, anon, authenticated;

/* Every source of an area (null: both), in its order, with how many records
   hold it. */
create or replace function public.sources_list(p_area text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'area', s.area, 'key', s.key, 'name', s.name, 'active', s.active,
      'used', public.source_used(s.area, s.key))
      order by s.area, s.position, lower(s.name))
    from public.sources s where p_area is null or s.area = p_area), '[]'::jsonb);
end $$;
revoke all on function public.sources_list(text) from public, anon;
grant execute on function public.sources_list(text) to authenticated;

/* Adds a source (p_key null), last in its area, or renames one. */
create or replace function public.source_save(p_area text, p_key text, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_old public.sources;
  v_key text; v_base text; v_n int := 1;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_area is null or p_area not in ('hiring', 'clients') then return jsonb_build_object('error', 'bad-area'); end if;
  v_me := public.ops_me();
  if char_length(v_name) < 2 or char_length(v_name) > 40 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_key is not null then
    select * into v_old from public.sources s where s.area = p_area and s.key = p_key for update;
    if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if v_old.key is null then
    v_base := left(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), '_'), 30);
    if v_base !~ '^[a-z]' then v_base := left('src_' || v_base, 30); end if;
    if char_length(v_base) < 2 then v_base := 'src'; end if;
    v_key := v_base;
    while exists (select 1 from public.sources s where s.area = p_area and s.key = v_key) loop
      v_n := v_n + 1; v_key := v_base || v_n;
    end loop;
    -- A name the area holds already is refused by its unique index.
    begin
      insert into public.sources (area, key, name, active, position, updated_at, updated_by)
      values (p_area, v_key, v_name, true,
              coalesce((select max(s.position) from public.sources s where s.area = p_area and s.position < 900), 0) + 1, now(),
              (select m.id from public.team_members m where m.id = v_me.id));
    exception when unique_violation then return jsonb_build_object('error', 'taken');
    end;
    insert into public.activity_log (actor, action, subject, detail)
    values (coalesce(v_me.name, 'admin'), 'team.changed', public.source_area_word(p_area), 'Added: ' || v_name);
    return jsonb_build_object('ok', true, 'key', v_key);
  end if;
  if v_old.name = v_name then return jsonb_build_object('ok', true, 'key', v_old.key); end if;
  begin
    update public.sources s set name = v_name, updated_at = now(),
           updated_by = (select m.id from public.team_members m where m.id = v_me.id)
     where s.area = p_area and s.key = v_old.key;
  exception when unique_violation then return jsonb_build_object('error', 'taken');
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', public.source_area_word(p_area), 'Name: ' || v_old.name || ' → ' || v_name);
  return jsonb_build_object('ok', true, 'key', v_old.key);
end $$;
revoke all on function public.source_save(text, text, text) from public, anon;
grant execute on function public.source_save(text, text, text) to authenticated;

/* Offer a source, or stop offering it: an inactive one still names the
   records that hold it. */
create or replace function public.source_set_active(p_area text, p_key text, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.sources;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.sources s where s.area = p_area and s.key = p_key for update;
  if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.active = coalesce(p_on, false) then return jsonb_build_object('ok', true); end if;
  update public.sources s set active = coalesce(p_on, false), updated_at = now(),
         updated_by = (select m.id from public.team_members m where m.id = v_me.id)
   where s.area = p_area and s.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', public.source_area_word(p_area),
    v_old.name || ' · ' || case when p_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.source_set_active(text, text, boolean) from public, anon;
grant execute on function public.source_set_active(text, text, boolean) to authenticated;

/* Moves a source one place up (p_step -1) or down (1) in its area. */
create or replace function public.source_move(p_area text, p_key text, p_step int)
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
  perform 1 from public.sources s where s.area = p_area for update;
  select array_agg(s.key order by s.position, lower(s.name)) into v_keys from public.sources s where s.area = p_area;
  v_i := array_position(v_keys, p_key);
  if v_i is null then return jsonb_build_object('error', 'not-found'); end if;
  v_j := v_i + p_step;
  if v_j < 1 or v_j > cardinality(v_keys) then return jsonb_build_object('ok', true); end if;
  v_t := v_keys[v_i]; v_keys[v_i] := v_keys[v_j]; v_keys[v_j] := v_t;
  update public.sources s set position = array_position(v_keys, s.key)
   where s.area = p_area and s.position is distinct from array_position(v_keys, s.key);
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', public.source_area_word(p_area),
    (select s.name from public.sources s where s.area = p_area and s.key = p_key) || ' · moved '
      || case when p_step < 0 then 'up' else 'down' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.source_move(text, text, int) from public, anon;
grant execute on function public.source_move(text, text, int) to authenticated;

/* Deletes a source no record holds. */
create or replace function public.source_delete(p_area text, p_key text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members; v_old public.sources; v_n int;
begin
  if not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_old from public.sources s where s.area = p_area and s.key = p_key for update;
  if v_old.key is null then return jsonb_build_object('error', 'not-found'); end if;
  v_n := public.source_used(p_area, p_key);
  if v_n > 0 then return jsonb_build_object('error', 'in-use', 'used', v_n); end if;
  delete from public.sources s where s.area = p_area and s.key = p_key;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_me.name, 'admin'), 'team.changed', public.source_area_word(p_area), 'Deleted: ' || v_old.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.source_delete(text, text) from public, anon;
grant execute on function public.source_delete(text, text) to authenticated;

/* The checks every write of a candidate's details makes. */
create or replace function public.hiring_values(p jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  o jsonb := '{}'::jsonb;
  v text;
  d text;
begin
  if p ? 'name' then
    v := regexp_replace(btrim(coalesce(p->>'name', '')), '\s+', ' ', 'g');
    if char_length(v) < 2 or char_length(v) > 120 then return jsonb_build_object('error', 'bad-name'); end if;
    o := o || jsonb_build_object('name', v);
  end if;
  if p ? 'email' then
    v := lower(btrim(coalesce(p->>'email', '')));
    if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v) > 160 then return jsonb_build_object('error', 'bad-email'); end if;
    o := o || jsonb_build_object('email', v);
  end if;
  if p ? 'phone' then
    v := btrim(coalesce(p->>'phone', ''));
    d := regexp_replace(v, '[^0-9]', '', 'g');
    if v <> '' and (char_length(d) < 8 or char_length(d) > 15 or v !~ '^\+?[0-9 ()-]+$') then
      return jsonb_build_object('error', 'bad-phone');
    end if;
    o := o || jsonb_build_object('phone', nullif(v, ''));
  end if;
  if p ? 'position' then
    v := regexp_replace(btrim(coalesce(p->>'position', '')), '\s+', ' ', 'g');
    if char_length(v) < 2 or char_length(v) > 80 then return jsonb_build_object('error', 'bad-position'); end if;
    o := o || jsonb_build_object('position', v);
  end if;
  -- A key of Hiring's list (SOURCES, 2026-12-07); an inactive one stands on
  -- the record that holds it, the sheet offering it only there.
  if p ? 'source' then
    v := coalesce(p->>'source', '');
    if not exists (select 1 from public.sources s where s.area = 'hiring' and s.key = v) then
      return jsonb_build_object('error', 'bad-source');
    end if;
    o := o || jsonb_build_object('source', v);
  end if;
  if p ? 'cv_url' then
    v := btrim(coalesce(p->>'cv_url', ''));
    if v <> '' and (v !~ '^https://[^\s"''<>`\\]+$' or char_length(v) > 500) then return jsonb_build_object('error', 'bad-cv'); end if;
    o := o || jsonb_build_object('cv_url', nullif(v, ''));
  end if;
  if p ? 'note' then
    v := btrim(coalesce(p->>'note', ''));
    if char_length(v) > 2000 then return jsonb_build_object('error', 'too-long'); end if;
    o := o || jsonb_build_object('note', nullif(v, ''));
  end if;
  return o;
end $$;
revoke all on function public.hiring_values(jsonb) from public, anon, authenticated;

-- END OF SOURCES -------------------------------------------------------------
select public.functions_tidy();
