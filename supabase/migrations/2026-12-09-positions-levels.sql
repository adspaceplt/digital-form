-- POSITIONS AND LEVELS (2026-12-08): two lists in Settings › People, each
-- row a uuid, every place that names one linked to it
--
-- WHY (audit release 3, approved by QR 2026-12-08): a colleague's position,
-- a candidate's position and an offer's or a contract's position were words
-- typed three times (`team_members.designation`, `hiring_candidates.position`,
-- `hiring_docs.terms`), so one job stood under two spellings. The levels of
-- the access grid were a list typed in two checks
-- (`access_grid_level_check`, `team_roles_level_check`), two functions
-- (`team_member_place`, `access_cell_set`) and `js/team.js`.
--
-- WHAT:
--   * `positions` (id, name, active, sort): RLS on, no policy, no grant.
--     Seeded once, into an empty table, with every position a colleague or a
--     live candidate holds today, word for word; each record holding those
--     exact words is linked to its row. Words held by a removed candidate
--     alone make no row and stay as typed, unlinked.
--   * `levels` (id, key, name, active, sort): the key is what the access grid
--     and a group hold and never changes; the name is what every page shows.
--     Seeded into an empty table with Intern, Executive, Lead and Director.
--   * `team_members.position_id`, `hiring_candidates.position_id`,
--     `hiring_docs.position_id`: foreign keys, on delete restrict (a
--     position a record holds is never deleted). The words stay beside the
--     id, stamped from it (`position_stamp`): words written apart from the
--     list (an old tab) unlink the record. An offer's or a contract's id is
--     its terms' `position_id`, stamped into the column (`hiring_doc_position`).
--   * `access_grid.level` references `levels(key)` (on update cascade, on
--     delete cascade) in place of its check; `team_roles.level` is held to
--     the list, or Admin's and a set's own markers, by `team_roles_level_held`
--     in place of its check.
--   * `team_member_place` and `access_cell_set` read the list: an active
--     level, its name in the group's name and the Activity line.
--   * `hiring_values`, `hiring_save`, `hiring_add`, `hiring_doc_terms` and
--     `hiring_make_colleague` take `position_id`, the name written from it;
--     `hiring_row` answers it.
--   * `positions_list()`, `levels_list()` (the team), each row with how many
--     records hold it; `position_save`, `position_set_active`,
--     `position_move`, `position_delete`, and the same for levels, an
--     admin's alone, filed `team.changed` under Positions or Levels. A
--     position renamed carries its new name onto every colleague, candidate
--     and draft holding it (a letter sent keeps its words); a level renamed,
--     onto the access groups named after it. A level a colleague stands at
--     is never set inactive; a level a group holds is never deleted.
--
-- ORDER: after 2026-12-08-reference-lists.sql (whose `hiring_doc_terms` and
-- `hiring_make_colleague` this file restates, carrying both changes), then
-- the pages. An old tab still types the words; the
-- record is then unlinked, as before. Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists team_members_position_stamp on public.team_members;
--   drop trigger if exists hiring_candidates_position_stamp on public.hiring_candidates;
--   drop trigger if exists hiring_docs_position on public.hiring_docs;
--   drop trigger if exists team_roles_level_held on public.team_roles;
--   alter table public.access_grid drop constraint if exists access_grid_level_fkey;
--   alter table public.access_grid add constraint access_grid_level_check
--     check (level in ('intern', 'executive', 'lead', 'director')) not valid;
--   alter table public.team_roles add constraint team_roles_level_check
--     check (level is null or level in ('intern', 'executive', 'lead', 'director', 'admin', 'set')) not valid;
--   (restore team_member_place and access_cell_set from 2026-12-07-hiring-full-control.sql
--    and the access-grid files; hiring_values, hiring_save, hiring_add from
--    2026-12-07-sources.sql and its hiring names file; hiring_doc_terms and
--    hiring_make_colleague from their last migrations)
--   alter table public.team_members drop column if exists position_id;
--   alter table public.hiring_candidates drop column if exists position_id;
--   alter table public.hiring_docs drop column if exists position_id;
--   drop function if exists public.positions_list(), public.position_save(uuid, text),
--     public.position_set_active(uuid, boolean), public.position_move(uuid, int), public.position_delete(uuid),
--     public.levels_list(), public.level_save(uuid, text), public.level_set_active(uuid, boolean),
--     public.level_move(uuid, int), public.level_delete(uuid), public.position_used(uuid),
--     public.level_used(text), public.position_stamp(), public.hiring_doc_position(),
--     public.team_roles_level_held();
--   drop table if exists public.positions, public.levels;
-- ============================================================================

create table if not exists public.positions (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  active     boolean not null default true,
  sort       int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.team_members(id) on delete set null
);
alter table public.positions enable row level security;
revoke all on table public.positions from public, anon, authenticated;
create unique index if not exists positions_name_idx on public.positions (lower(name));

create table if not exists public.levels (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique check (key ~ '^[a-z][a-z0-9_]{1,23}$'),
  name       text not null check (char_length(name) between 2 and 40),
  active     boolean not null default true,
  sort       int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.team_members(id) on delete set null
);
alter table public.levels enable row level security;
revoke all on table public.levels from public, anon, authenticated;
create unique index if not exists levels_name_idx on public.levels (lower(name));

do $$
begin
  if not exists (select 1 from public.levels) then
    insert into public.levels (key, name, sort) values
      ('intern', 'Intern', 1), ('executive', 'Executive', 2), ('lead', 'Lead', 3), ('director', 'Director', 4);
  end if;
  -- A level the grid or a group already holds joins the list, inactive.
  insert into public.levels (key, name, active, sort)
  select x.level, left(initcap(replace(x.level, '_', ' ')), 40), false, 900
    from (select level from public.access_grid union select level from public.team_roles
           where level is not null and level not in ('admin', 'set')) x
   where x.level ~ '^[a-z][a-z0-9_]{1,23}$'
     and not exists (select 1 from public.levels l where l.key = x.level)
  on conflict do nothing;
  -- Positions: a first run, from the words colleagues and live candidates hold.
  if not exists (select 1 from public.positions) then
    insert into public.positions (name, sort)
    select w.name, row_number() over (order by lower(w.name))
      from (select distinct on (lower(x.name)) x.name
              from (select btrim(t.designation) as name from public.team_members t where coalesce(btrim(t.designation), '') <> ''
                    union select btrim(h.position) from public.hiring_candidates h where h.removed_at is null) x
             where char_length(x.name) between 2 and 80
             order by lower(x.name), x.name) w;
  end if;
end $$;

alter table public.team_members add column if not exists position_id uuid references public.positions(id) on delete restrict;
alter table public.hiring_candidates add column if not exists position_id uuid references public.positions(id) on delete restrict;
alter table public.hiring_docs add column if not exists position_id uuid references public.positions(id) on delete restrict;
create index if not exists team_members_position_idx on public.team_members (position_id);
create index if not exists hiring_candidates_position_idx on public.hiring_candidates (position_id);
create index if not exists hiring_docs_position_idx on public.hiring_docs (position_id);
grant select (position_id) on public.team_members to authenticated;

/* The words beside a position's id (tg_argv[0], the column): written from
   the id when it is set or changed; words written apart from the list
   unlink the record. */
create or replace function public.position_stamp()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_text text := to_jsonb(new) ->> tg_argv[0];
begin
  if new.position_id is null then return new; end if;
  select p.name into v_name from public.positions p where p.id = new.position_id;
  if tg_op = 'INSERT' or new.position_id is distinct from old.position_id then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], v_name));
  elsif v_text is distinct from v_name and v_text is distinct from (to_jsonb(old) ->> tg_argv[0]) then
    new.position_id := null;
  end if;
  return new;
end $$;
revoke all on function public.position_stamp() from public, anon, authenticated;
drop trigger if exists team_members_position_stamp on public.team_members;
create trigger team_members_position_stamp before insert or update on public.team_members
  for each row execute function public.position_stamp('designation');
drop trigger if exists hiring_candidates_position_stamp on public.hiring_candidates;
create trigger hiring_candidates_position_stamp before insert or update on public.hiring_candidates
  for each row execute function public.position_stamp('position');

/* An offer's or a contract's position is its terms' id. */
create or replace function public.hiring_doc_position()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.position_id := case when nullif(new.terms ->> 'position_id', '') ~ '^[0-9a-f-]{36}$'
                          then (new.terms ->> 'position_id')::uuid end;
  return new;
end $$;
revoke all on function public.hiring_doc_position() from public, anon, authenticated;
drop trigger if exists hiring_docs_position on public.hiring_docs;
create trigger hiring_docs_position before insert or update on public.hiring_docs
  for each row execute function public.hiring_doc_position();

-- Today's records holding a position's exact words are linked to it.
update public.team_members t set position_id = p.id
  from public.positions p
 where t.position_id is null and p.name = btrim(t.designation);
update public.hiring_candidates h set position_id = p.id
  from public.positions p
 where h.position_id is null and p.name = btrim(h.position);

/* A level the grid's groups hold: the list, or Admin's and a set's own
   markers. */
create or replace function public.team_roles_level_held()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.level is not null and new.level not in ('admin', 'set')
     and (tg_op = 'INSERT' or new.level is distinct from old.level)
     and not exists (select 1 from public.levels l where l.key = new.level) then
    raise exception 'bad-level' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.team_roles_level_held() from public, anon, authenticated;
alter table public.team_roles drop constraint if exists team_roles_level_check;
drop trigger if exists team_roles_level_held on public.team_roles;
create trigger team_roles_level_held before insert or update on public.team_roles
  for each row execute function public.team_roles_level_held();

alter table public.access_grid drop constraint if exists access_grid_level_check;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'access_grid_level_fkey') then
    alter table public.access_grid add constraint access_grid_level_fkey
      foreign key (level) references public.levels(key) on update cascade on delete cascade;
  end if;
end $$;

/* How many records hold a position: colleagues, candidates, offers and
   contracts. */
create or replace function public.position_used(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'colleagues', (select count(*)::int from public.team_members t where t.position_id = p_id and t.removed_at is null),
    'candidates', (select count(*)::int from public.hiring_candidates h where h.position_id = p_id and h.removed_at is null),
    'held', (select count(*)::int from public.team_members t where t.position_id = p_id)
          + (select count(*)::int from public.hiring_candidates h where h.position_id = p_id)
          + (select count(*)::int from public.hiring_docs d where d.position_id = p_id));
$$;
revoke all on function public.position_used(uuid) from public, anon, authenticated;

/* How many colleagues stand at a level, and how many groups hold it. */
create or replace function public.level_used(p_key text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'colleagues', (select count(*)::int from public.team_members t join public.team_roles r on r.slug = t.role
                    where r.level = p_key and t.removed_at is null),
    'groups', (select count(*)::int from public.team_roles r where r.level = p_key));
$$;
revoke all on function public.level_used(text) from public, anon, authenticated;

/* Every position, in its order, with how many hold it. */
create or replace function public.positions_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'active', p.active)
      || public.position_used(p.id) order by p.sort, lower(p.name))
    from public.positions p), '[]'::jsonb);
end $$;
revoke all on function public.positions_list() from public, anon;
grant execute on function public.positions_list() to authenticated;

/* Every level, in its order, with how many stand at it. */
create or replace function public.levels_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'key', l.key, 'name', l.name, 'active', l.active)
      || public.level_used(l.key) order by l.sort, lower(l.name))
    from public.levels l), '[]'::jsonb);
end $$;
revoke all on function public.levels_list() from public, anon;
grant execute on function public.levels_list() to authenticated;

/* Adds a position (p_id null), last, or renames one: the new name carried
   onto every colleague, candidate and draft holding it. */
create or replace function public.position_save(p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_old public.positions;
  v_new public.positions;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_id is not null then
    select * into v_old from public.positions p where p.id = p_id for update;
    if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if v_old.id is null then
    begin
      insert into public.positions (name, sort, updated_by)
      values (v_name, coalesce((select max(p.sort) from public.positions p where p.sort < 900), 0) + 1, v_me.id)
      returning * into v_new;
    exception when unique_violation then return jsonb_build_object('error', 'taken');
    end;
    insert into public.activity_log (actor, action, subject, detail)
    values (v_me.name, 'team.changed', 'Positions', 'Added: ' || v_name);
    return jsonb_build_object('ok', true, 'id', v_new.id);
  end if;
  if v_old.name = v_name then return jsonb_build_object('ok', true, 'id', v_old.id); end if;
  begin
    update public.positions p set name = v_name, updated_at = now(), updated_by = v_me.id where p.id = v_old.id;
  exception when unique_violation then return jsonb_build_object('error', 'taken');
  end;
  update public.team_members t set designation = v_name where t.position_id = v_old.id and t.designation is distinct from v_name;
  update public.hiring_candidates h set position = v_name where h.position_id = v_old.id and h.position is distinct from v_name;
  update public.hiring_docs d set terms = d.terms || jsonb_build_object('position', v_name)
   where d.position_id = v_old.id and d.state = 'draft' and d.terms ->> 'position' is distinct from v_name;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Positions', 'Name: ' || v_old.name || ' → ' || v_name);
  return jsonb_build_object('ok', true, 'id', v_old.id);
end $$;
revoke all on function public.position_save(uuid, text) from public, anon;
grant execute on function public.position_save(uuid, text) to authenticated;

/* Offer a position, or stop offering it: an inactive one still names the
   records that hold it. */
create or replace function public.position_set_active(p_id uuid, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members := public.ops_me(); v_old public.positions;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  select * into v_old from public.positions p where p.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.active = coalesce(p_on, false) then return jsonb_build_object('ok', true); end if;
  update public.positions p set active = coalesce(p_on, false), updated_at = now(), updated_by = v_me.id where p.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Positions',
    v_old.name || ' · ' || case when p_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.position_set_active(uuid, boolean) from public, anon;
grant execute on function public.position_set_active(uuid, boolean) to authenticated;

/* Moves a position one place up (p_step -1) or down (1). */
create or replace function public.position_move(p_id uuid, p_step int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_ids uuid[];
  v_i int; v_j int; v_t uuid;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if coalesce(p_step, 0) not in (-1, 1) then return jsonb_build_object('error', 'bad-step'); end if;
  perform 1 from public.positions p for update;
  select array_agg(p.id order by p.sort, lower(p.name)) into v_ids from public.positions p;
  v_i := array_position(v_ids, p_id);
  if v_i is null then return jsonb_build_object('error', 'not-found'); end if;
  v_j := v_i + p_step;
  if v_j < 1 or v_j > cardinality(v_ids) then return jsonb_build_object('ok', true); end if;
  v_t := v_ids[v_i]; v_ids[v_i] := v_ids[v_j]; v_ids[v_j] := v_t;
  update public.positions p set sort = array_position(v_ids, p.id) where p.sort is distinct from array_position(v_ids, p.id);
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Positions',
    (select p.name from public.positions p where p.id = p_id) || ' · moved ' || case when p_step < 0 then 'up' else 'down' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.position_move(uuid, int) from public, anon;
grant execute on function public.position_move(uuid, int) to authenticated;

/* Deletes a position no record holds, a removed one included. */
create or replace function public.position_delete(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members := public.ops_me(); v_old public.positions; v_u jsonb;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  select * into v_old from public.positions p where p.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_u := public.position_used(p_id);
  if (v_u ->> 'held')::int > 0 then return jsonb_build_object('error', 'in-use') || v_u; end if;
  delete from public.positions p where p.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Positions', 'Deleted: ' || v_old.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.position_delete(uuid) from public, anon;
grant execute on function public.position_delete(uuid) to authenticated;

/* Adds a level (p_id null), last, its key made from its name, or renames
   one: the access groups named after it take the new name. */
create or replace function public.level_save(p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_old public.levels;
  v_new public.levels;
  v_base text; v_key text; v_n int := 1;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_id is not null then
    select * into v_old from public.levels l where l.id = p_id for update;
    if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if v_old.id is null then
    v_base := left(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), '_'), 20);
    if v_base !~ '^[a-z]' then v_base := left('lv_' || v_base, 20); end if;
    if char_length(v_base) < 2 then v_base := 'lv'; end if;
    v_key := v_base;
    while v_key in ('admin', 'set') or exists (select 1 from public.levels l where l.key = v_key) loop
      v_n := v_n + 1; v_key := v_base || v_n;
    end loop;
    begin
      insert into public.levels (key, name, sort, updated_by)
      values (v_key, v_name, coalesce((select max(l.sort) from public.levels l where l.sort < 900), 0) + 1, v_me.id)
      returning * into v_new;
    exception when unique_violation then return jsonb_build_object('error', 'taken');
    end;
    insert into public.activity_log (actor, action, subject, detail)
    values (v_me.name, 'team.changed', 'Levels', 'Added: ' || v_name);
    return jsonb_build_object('ok', true, 'id', v_new.id, 'key', v_new.key);
  end if;
  if v_old.name = v_name then return jsonb_build_object('ok', true, 'id', v_old.id); end if;
  begin
    update public.levels l set name = v_name, updated_at = now(), updated_by = v_me.id where l.id = v_old.id;
  exception when unique_violation then return jsonb_build_object('error', 'taken');
  end;
  update public.team_roles r
     set name = left(r.name, char_length(r.name) - char_length(v_old.name)) || v_name
   where r.level = v_old.key and r.jobs is not null and not coalesce(r.is_admin, false)
     and right(r.name, char_length(v_old.name) + 3) = ' · ' || v_old.name;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Levels', 'Name: ' || v_old.name || ' → ' || v_name);
  return jsonb_build_object('ok', true, 'id', v_old.id);
end $$;
revoke all on function public.level_save(uuid, text) from public, anon;
grant execute on function public.level_save(uuid, text) to authenticated;

/* Offer a level, or stop offering it: never while a colleague stands at it. */
create or replace function public.level_set_active(p_id uuid, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members := public.ops_me(); v_old public.levels; v_u jsonb;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  select * into v_old from public.levels l where l.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_old.active = coalesce(p_on, false) then return jsonb_build_object('ok', true); end if;
  if not coalesce(p_on, false) then
    v_u := public.level_used(v_old.key);
    if (v_u ->> 'colleagues')::int > 0 then return jsonb_build_object('error', 'in-use') || v_u; end if;
  end if;
  update public.levels l set active = coalesce(p_on, false), updated_at = now(), updated_by = v_me.id where l.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Levels',
    v_old.name || ' · ' || case when p_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.level_set_active(uuid, boolean) from public, anon;
grant execute on function public.level_set_active(uuid, boolean) to authenticated;

/* Moves a level one place up (p_step -1) or down (1). */
create or replace function public.level_move(p_id uuid, p_step int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_ids uuid[];
  v_i int; v_j int; v_t uuid;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if coalesce(p_step, 0) not in (-1, 1) then return jsonb_build_object('error', 'bad-step'); end if;
  perform 1 from public.levels l for update;
  select array_agg(l.id order by l.sort, lower(l.name)) into v_ids from public.levels l;
  v_i := array_position(v_ids, p_id);
  if v_i is null then return jsonb_build_object('error', 'not-found'); end if;
  v_j := v_i + p_step;
  if v_j < 1 or v_j > cardinality(v_ids) then return jsonb_build_object('ok', true); end if;
  v_t := v_ids[v_i]; v_ids[v_i] := v_ids[v_j]; v_ids[v_j] := v_t;
  update public.levels l set sort = array_position(v_ids, l.id) where l.sort is distinct from array_position(v_ids, l.id);
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Levels',
    (select l.name from public.levels l where l.id = p_id) || ' · moved ' || case when p_step < 0 then 'up' else 'down' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.level_move(uuid, int) from public, anon;
grant execute on function public.level_move(uuid, int) to authenticated;

/* Deletes a level no group holds; its empty cells of the grid go with it. */
create or replace function public.level_delete(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me public.team_members := public.ops_me(); v_old public.levels; v_u jsonb;
begin
  if v_me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  select * into v_old from public.levels l where l.id = p_id for update;
  if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_u := public.level_used(v_old.key);
  if (v_u ->> 'groups')::int > 0 then return jsonb_build_object('error', 'in-use') || v_u; end if;
  delete from public.levels l where l.id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (v_me.name, 'team.changed', 'Levels', 'Deleted: ' || v_old.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.level_delete(uuid) from public, anon;
grant execute on function public.level_delete(uuid) to authenticated;

/* The functions that read the lists, restated. */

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
  -- A position of the list (POSITIONS AND LEVELS, 2026-12-08): its id, its
  -- name the words the record shows. Words typed alone (an old tab) stand
  -- unlinked.
  if nullif(p->>'position_id', '') is not null then
    begin
      select x.id::text, x.name into d, v from public.positions x where x.id = (p->>'position_id')::uuid;
    exception when others then d := null;
    end;
    if d is null then return jsonb_build_object('error', 'bad-position'); end if;
    o := o || jsonb_build_object('position', v, 'position_id', d);
  elsif p ? 'position' then
    v := regexp_replace(btrim(coalesce(p->>'position', '')), '\s+', ' ', 'g');
    if char_length(v) < 2 or char_length(v) > 80 then return jsonb_build_object('error', 'bad-position'); end if;
    o := o || jsonb_build_object('position', v, 'position_id', null);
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

create or replace function public.hiring_save(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v jsonb;
  v_path text;
  v_said text[] := '{}';
  k text;
  w text[] := array['name', 'Name', 'email', 'Email', 'phone', 'Phone', 'position', 'Position', 'source', 'Source',
                    'cv_url', 'CV link', 'note', 'Note'];
  i int;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and c.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'updated_at', c.updated_at);
  end if;
  v := public.hiring_values(coalesce(p_values, '{}'::jsonb) - 'cv_path' - 'cv_name');
  if v ? 'error' then return v; end if;
  if p_values ? 'cv_path' then
    v_path := nullif(btrim(coalesce(p_values->>'cv_path', '')), '');
    if v_path is not null and (v_path not like c.id::text || '/%' or v_path ~ '\.\.' or char_length(v_path) > 300) then
      return jsonb_build_object('error', 'bad-cv');
    end if;
    if v_path is distinct from c.cv_path then v_said := v_said || case when v_path is null then 'CV file removed' else 'CV file added' end; end if;
  end if;
  if v ? 'email' and lower(v->>'email') is distinct from lower(c.email) and exists (
       select 1 from public.hiring_candidates x where lower(x.email) = v->>'email' and x.id <> c.id
          and x.removed_at is null and x.stage not in ('hired', 'closed')) then
    return jsonb_build_object('error', 'taken');
  end if;
  for i in 1 .. array_length(w, 1) by 2 loop
    k := w[i];
    if v ? k and (v->>k) is distinct from (to_jsonb(c)->>k) then
      v_said := v_said || (w[i + 1] || case when k in ('note', 'cv_url', 'email', 'phone') then ' changed'
                  when k = 'source' then ': ' || coalesce(public.source_name('hiring', c.source), 'not set') || ' → ' ||
                    coalesce(public.source_name('hiring', v->>'source'), 'not set')
                  else ': ' || coalesce(to_jsonb(c)->>k, 'not set') || ' → ' || coalesce(v->>k, 'not set') end);
    end if;
  end loop;
  if array_length(v_said, 1) is null then return jsonb_build_object('ok', true, 'same', true, 'updated_at', c.updated_at); end if;
  update public.hiring_candidates x set
    name = coalesce(v->>'name', x.name), email = coalesce(v->>'email', x.email),
    phone = case when v ? 'phone' then v->>'phone' else x.phone end,
    position = coalesce(v->>'position', x.position), source = coalesce(v->>'source', x.source),
    position_id = case when v ? 'position_id' then (v->>'position_id')::uuid else x.position_id end,
    cv_url = case when v ? 'cv_url' then v->>'cv_url' else x.cv_url end,
    cv_path = case when p_values ? 'cv_path' then v_path else x.cv_path end,
    cv_name = case when p_values ? 'cv_path' then case when v_path is null then null
                else left(coalesce(nullif(btrim(p_values->>'cv_name'), ''), 'CV'), 200) end else x.cv_name end,
    note = case when v ? 'note' then v->>'note' else x.note end,
    updated_at = now()
   where x.id = p_id returning * into c;
  perform public.hiring_log(p_id, 'candidate.edited', array_to_string(v_said, ' · '));
  return jsonb_build_object('ok', true, 'updated_at', c.updated_at);
end $$;
grant execute on function public.hiring_save(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.hiring_add(p_values jsonb, p_idem text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v jsonb;
  c public.hiring_candidates;
  v_dup public.hiring_candidates;
  v_owner uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_idem, '') !~ '^[A-Za-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtext('hiring_add:' || p_idem));
  select * into c from public.hiring_candidates where idem = p_idem;
  if c.id is not null then return jsonb_build_object('ok', true, 'id', c.id, 'again', true); end if;
  /* The Owner: the colleague adding it unless the sheet names another, or
     none (HR may leave it; 2026-11-29, the user: the portal suggests, the
     person decides). */
  if p_values ? 'owner' then
    if nullif(p_values->>'owner', '') is not null then
      begin v_owner := (p_values->>'owner')::uuid; exception when others then return jsonb_build_object('error', 'bad-colleague'); end;
      if not exists (select 1 from public.team_members t where t.id = v_owner and t.active and t.removed_at is null and not t.system) then
        return jsonb_build_object('error', 'bad-colleague');
      end if;
    end if;
  else
    v_owner := me.id;
  end if;
  v := public.hiring_values((p_values - 'owner') || jsonb_build_object(
    'name', coalesce(p_values->>'name', ''), 'email', coalesce(p_values->>'email', ''),
    'position', coalesce(p_values->>'position', ''), 'source', coalesce(p_values->>'source', '')));
  if v ? 'error' then return v; end if;
  select * into v_dup from public.hiring_candidates
   where lower(email) = v->>'email' and removed_at is null and stage not in ('hired', 'closed') limit 1;
  if v_dup.id is not null then
    return jsonb_build_object('error', 'taken', 'id', v_dup.id, 'name', v_dup.name);
  end if;
  insert into public.hiring_candidates (name, email, phone, position, position_id, source, cv_url, note, link_key, idem, created_by)
  values (v->>'name', v->>'email', v->>'phone', v->>'position', (v->>'position_id')::uuid, v->>'source', v->>'cv_url', v->>'note',
          public.new_link_key(), p_idem, me.id)
  returning * into c;
  if v_owner is not null then
    insert into public.hiring_people (candidate_id, team_member_id, role, added_by) values (c.id, v_owner, 'owner', me.id);
    if v_owner <> me.id then
      insert into public.ops_notifications (team_member_id, kind, title, body, link)
      values (v_owner, 'hiring.added', 'You were added to a candidate', c.position || ' · Owner · added by ' || me.name,
              'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id);
    end if;
  end if;
  perform public.hiring_log(c.id, 'candidate.added', c.position || ' · ' || public.source_name('hiring', c.source) || coalesce(' · ' || c.request_ref, ''));
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;
grant execute on function public.hiring_add(jsonb, text) to authenticated;

create or replace function public.hiring_doc_terms(p_kind text, p jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  t jsonb := coalesce(p, '{}'::jsonb);
  v_type text := coalesce(t->>'type', '');
  v_prob int; v_reply int; v_start date; v_end date;
  v_txt text;
  e public.employment_types;
  v_pid uuid;
begin
  -- A position of the list (POSITIONS AND LEVELS, 2026-12-08): its name is
  -- the words the letter prints, its id kept beside them.
  if nullif(t->>'position_id', '') is not null then
    begin
      select x.id into v_pid from public.positions x where x.id = (t->>'position_id')::uuid;
    exception when others then v_pid := null;
    end;
    if v_pid is null then return jsonb_build_object('error', 'bad-position'); end if;
    t := t || jsonb_build_object('position', (select x.name from public.positions x where x.id = v_pid));
  end if;
  if char_length(btrim(coalesce(t->>'position', ''))) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  select * into e from public.employment_types x where x.key = v_type and x.offered and x.active;
  if e.id is null then return jsonb_build_object('error', 'bad-type'); end if;
  begin
    v_prob := coalesce(nullif(t->>'probation_months', ''), '0')::int;
    v_reply := coalesce(nullif(t->>'reply_days', ''), case when p_kind = 'offer' then '3' else '7' end)::int;
    v_start := nullif(t->>'start', '')::date;
    v_end := nullif(t->>'end', '')::date;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  if v_prob < 0 or v_prob > 12 then return jsonb_build_object('error', 'bad-probation'); end if;
  if v_reply < 1 or v_reply > 14 then return jsonb_build_object('error', 'bad-reply'); end if;
  if v_start is null or v_start < date '2023-08-14' or v_start > date '2099-12-31' then return jsonb_build_object('error', 'bad-start'); end if;
  if e.needs_end and (v_end is null or v_end <= v_start) then return jsonb_build_object('error', 'bad-end'); end if;
  if not e.needs_end then v_end := null; end if;
  foreach v_txt in array array['scope', 'duties', 'place'] loop
    if char_length(coalesce(t->>v_txt, '')) > (case v_txt when 'duties' then 2000 else 300 end) then
      return jsonb_build_object('error', 'too-long', 'field', v_txt);
    end if;
  end loop;
  if p_kind = 'offer' and char_length(btrim(coalesce(t->>'scope', ''))) < 2 then return jsonb_build_object('error', 'bad-scope'); end if;
  if p_kind = 'contract' and char_length(btrim(coalesce(t->>'duties', ''))) < 2 then return jsonb_build_object('error', 'bad-duties'); end if;
  return jsonb_build_object('ok', true, 'terms', jsonb_strip_nulls(jsonb_build_object(
    'position', btrim(t->>'position'), 'position_id', v_pid, 'type', v_type, 'probation_months', v_prob, 'reply_days', v_reply,
    -- the type's words as the document is made, kept with it
    'type_name', e.name, 'type_word', e.candidate_word, 'type_doc', e.doc_word, 'type_mark', e.doc_mark,
    'statutory', e.statutory,
    'start', v_start, 'end', v_end,
    'scope', nullif(btrim(coalesce(t->>'scope', '')), ''), 'duties', nullif(btrim(coalesce(t->>'duties', '')), ''),
    'place', nullif(btrim(coalesce(t->>'place', '')), ''))));
end $$;
revoke all on function public.hiring_doc_terms(text, jsonb) from public, anon, authenticated;

create or replace function public.hiring_make_colleague(p_id uuid, p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  ctr public.hiring_docs;
  v jsonb := coalesce(p_values, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v->>'email', '')));
  v_role text := btrim(coalesce(v->>'role', ''));
  v_staff text := upper(btrim(coalesce(v->>'staff_code', '')));
  v_dept text := btrim(coalesce(v->>'department', ''));
  v_pos text := btrim(coalesce(v->>'designation', ''));
  v_pid uuid;
  v_day date;
  v_dm uuid;
  v_mobile text;
  v_type text;
  v_et public.employment_types;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  /* A sign-in is made as Add member makes one: Team Full Access too. */
  if not public.allowed('team', 'manage') then return jsonb_build_object('error', 'team-access'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.member_id is not null then return jsonb_build_object('ok', true, 'id', c.member_id, 'again', true); end if;
  select * into ctr from public.hiring_docs where candidate_id = c.id and kind = 'contract' and state = 'confirmed'
   order by confirmed_at desc limit 1;
  if ctr.id is null or not exists (select 1 from public.hiring_docs d where d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed') then
    return jsonb_build_object('error', 'not-ready');
  end if;
  begin
    v_day := nullif(v->>'first_day', '')::date;
    v_dm := nullif(v->>'dm', '')::uuid;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  if char_length(v_email) not between 5 and 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if not exists (select 1 from public.team_roles r where r.slug = v_role) then return jsonb_build_object('error', 'bad-role'); end if;
  if v_staff !~ '^[A-Z0-9]{3,8}$' then return jsonb_build_object('error', 'bad-staff'); end if;
  if not exists (select 1 from public.departments d where d.key = v_dept and d.active) then return jsonb_build_object('error', 'bad-department'); end if;
  -- A position of the list (POSITIONS AND LEVELS, 2026-12-08).
  if nullif(v->>'position_id', '') is not null then
    begin
      select x.id, x.name into v_pid, v_pos from public.positions x where x.id = (v->>'position_id')::uuid;
    exception when others then v_pid := null;
    end;
    if v_pid is null then return jsonb_build_object('error', 'bad-position'); end if;
  end if;
  if char_length(v_pos) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  if v_day is null or v_day < date '2023-08-14' or v_day > date '2099-12-31' then return jsonb_build_object('error', 'bad-day'); end if;
  if v_dm is null or not exists (select 1 from public.team_members t where t.id = v_dm and t.active) then return jsonb_build_object('error', 'bad-dm'); end if;
  if exists (select 1 from public.team_members t where lower(t.email) = v_email and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'email');
  end if;
  if exists (select 1 from public.team_members t where t.staff_code = v_staff and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'staff_code');
  end if;
  if exists (select 1 from public.team_members t where lower(t.name) = lower(c.name) and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'name');
  end if;
  v_mobile := case when char_length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) between 8 and 15 then btrim(c.phone) end;
  begin
    insert into public.team_members (name, email, role, staff_code, designation, position_id, department, mobile, active)
    values (c.name, v_email, v_role, v_staff, v_pos, v_pid, v_dept, v_mobile, true)
    returning id into v_id;
  exception
    when unique_violation then return jsonb_build_object('error', 'taken');
    when raise_exception or insufficient_privilege then return jsonb_build_object('error', 'refused', 'reason', sqlerrm);
  end;
  v_type := ctr.terms->>'type';
  select * into v_et from public.employment_types e where e.key = v_type;
  insert into public.personnel_records (team_member_id, join_date, employment_type_id, employee_status, employee_type, probation_months,
                                        contract_end, superior_id, updated_by)
  values (v_id, v_day, v_et.id, v_et.ac_status, v_et.ac_type,
    coalesce(nullif(ctr.terms->>'probation_months', '')::int, 0),
    nullif(ctr.terms->>'end', '')::date, v_dm, me.id)
  on conflict (team_member_id) do nothing;
  insert into public.team_welcome (member_id, first_day, dm_id, made_by) values (v_id, v_day, v_dm, me.id)
  on conflict (member_id) do nothing;
  insert into public.team_onboarding (member_id) values (v_id) on conflict (member_id) do nothing;
  update public.hiring_candidates set stage = 'hired', member_id = v_id, hired_at = now(), last_step_at = now(), updated_at = now()
   where id = c.id;
  perform public.hiring_log(c.id, 'candidate.hired', v_staff || ' · first day ' || public.register_day(v_day));
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.added', c.name, v_email || ' · ' || coalesce((select r.name from public.team_roles r where r.slug = v_role), v_role)
    || ' · made from a candidate');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.hiring_make_colleague(uuid, jsonb) from public, anon;
grant execute on function public.hiring_make_colleague(uuid, jsonb) to authenticated;

create or replace function public.team_member_place(p_member uuid, p_department text, p_level text, p_set text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  g public.access_grid;
  r public.team_roles;
  was public.team_roles;
  v_dept text;
  v_slug text;
  v_plus jsonb;
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into was from public.team_roles x where x.slug = m.role;
  if p_set is not null then
    select * into r from public.team_roles x where x.slug = p_set and x.jobs is null;
    if r.slug is null then return jsonb_build_object('error', 'not-found'); end if;
  else
    if p_level is null or not exists (select 1 from public.levels l where l.key = p_level and l.active) then
      return jsonb_build_object('error', 'bad-level');
    end if;
    select d.name into v_dept from public.departments d where d.key = p_department;
    if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
    select * into g from public.access_grid x where x.department = p_department and x.level = p_level;
    if g.department is null then return jsonb_build_object('error', 'no-cell'); end if;
    select * into r from public.team_roles x
     where x.jobs is not null and x.department = p_department and x.level = p_level
       and not coalesce(x.is_admin, false)
     order by x.position, x.slug limit 1;
    if r.slug is null then
      v_slug := p_department || '-' || p_level;
      if exists (select 1 from public.team_roles x where x.slug = v_slug) then
        v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
      end if;
      insert into public.team_roles (slug, name, position, department, level, jobs, ai_on, email_on,
                                     whatsapp_on, client_scope, access, sensitive_on)
      values (v_slug, v_dept || ' · ' || coalesce((select l.name from public.levels l where l.key = p_level), p_level),
              coalesce((select max(x.position) from public.team_roles x), 0) + 1,
              g.department, g.level, g.jobs, g.ai_on, g.email_on, g.whatsapp_on, g.client_scope,
              public.access_compose(g.jobs),
              coalesce(g.jobs ->> 'client_money', 'none') <> 'none' or coalesce(g.jobs ->> 'payments', 'none') <> 'none')
      returning * into r;
    end if;
  end if;
  if r.slug = m.role then return jsonb_build_object('ok', true, 'same', true, 'role', r.slug); end if;
  /* An exception equal to the new cell is no exception; a set or Admin
     holds none. */
  v_plus := case when r.jobs is null then '{}'::jsonb else
    coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each_text(m.access_plus) e
               where e.value is distinct from coalesce(r.jobs ->> e.key, 'none')), '{}'::jsonb) end;
  if coalesce(r.client_scope, 'all') = 'own' and v_plus <> '{}'::jsonb
     and exists (select 1 from jsonb_each_text(public.access_compose(r.jobs || v_plus)) e
                  where (e.key = 'activity' or e.key like 'activity.%') and e.value <> 'none') then
    return jsonb_build_object('error', 'scope-activity');
  end if;
  update public.team_members x
     set role = r.slug, access_plus = v_plus,
         department = coalesce(r.department, x.department)
   where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name, 'Access: ' || coalesce(was.name, 'None') || ' → ' || r.name);
  return jsonb_build_object('ok', true, 'role', r.slug);
end $$;
revoke all on function public.team_member_place(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_member_place(uuid, text, text, text) to authenticated;

create or replace function public.access_cell_set(p_department text, p_level text, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  g public.access_grid;
  v_jobs jsonb;
  v_was text;
  v_dept text;
  n int;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_level is null or not exists (select 1 from public.levels l where l.key = p_level and l.active) then
    return jsonb_build_object('error', 'bad-level');
  end if;
  select d.name into v_dept from public.departments d where d.key = p_department;
  if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_key in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
               'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    if p_value is null or p_value not in ('none', 'view', 'work', 'manage')
       or (p_key = 'settings' and p_value not in ('none', 'manage'))
       or (p_key = 'hiring' and p_value not in ('none', 'work', 'manage')) then
      return jsonb_build_object('error', 'bad-value');
    end if;
  elsif p_key in ('ai_on', 'email_on', 'whatsapp_on') then
    if p_value is null or p_value not in ('on', 'off') then return jsonb_build_object('error', 'bad-value'); end if;
  elsif p_key = 'client_scope' then
    if p_value is null or p_value not in ('all', 'own') then return jsonb_build_object('error', 'bad-value'); end if;
  else
    return jsonb_build_object('error', 'bad-key');
  end if;

  insert into public.access_grid (department, level, jobs)
  values (p_department, p_level,
          '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "hiring": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb)
  on conflict (department, level) do nothing;
  select * into g from public.access_grid x where x.department = p_department and x.level = p_level for update;

  v_was := case p_key
    when 'ai_on' then case when g.ai_on then 'on' else 'off' end
    when 'email_on' then case when g.email_on then 'on' else 'off' end
    when 'whatsapp_on' then case when g.whatsapp_on then 'on' else 'off' end
    when 'client_scope' then g.client_scope
    else coalesce(g.jobs ->> p_key, 'none') end;
  if v_was = p_value then return jsonb_build_object('ok', true, 'same', true); end if;

  v_jobs := case when p_key in ('ai_on', 'email_on', 'whatsapp_on', 'client_scope') then g.jobs
                 else g.jobs || jsonb_build_object(p_key, p_value) end;
  begin
    update public.access_grid x
       set jobs = v_jobs,
           ai_on = case when p_key = 'ai_on' then p_value = 'on' else x.ai_on end,
           email_on = case when p_key = 'email_on' then p_value = 'on' else x.email_on end,
           whatsapp_on = case when p_key = 'whatsapp_on' then p_value = 'on' else x.whatsapp_on end,
           client_scope = case when p_key = 'client_scope' then p_value else x.client_scope end
     where x.department = p_department and x.level = p_level
    returning * into g;
    update public.team_roles r
       set jobs = g.jobs, ai_on = g.ai_on, email_on = g.email_on, whatsapp_on = g.whatsapp_on,
           client_scope = g.client_scope, access = public.access_compose(g.jobs),
           sensitive_on = coalesce(g.jobs ->> 'client_money', 'none') <> 'none'
                          or coalesce(g.jobs ->> 'payments', 'none') <> 'none',
           updated_at = now()
     where r.jobs is not null and r.department = p_department and r.level = p_level
       and not coalesce(r.is_admin, false);
    get diagnostics n = row_count;
  exception when others then
    if sqlerrm = 'scope-activity' then return jsonb_build_object('error', 'scope-activity'); end if;
    raise;
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_dept || ' · ' || coalesce((select l.name from public.levels l where l.key = p_level), p_level),
          public.access_job_word(p_key) || ': ' || public.access_value_word(v_was) || ' → ' || public.access_value_word(p_value));
  return jsonb_build_object('ok', true, 'groups', n,
    'cell', jsonb_build_object('department', g.department, 'level', g.level, 'jobs', g.jobs, 'ai_on', g.ai_on,
                               'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on, 'client_scope', g.client_scope));
end $$;
revoke all on function public.access_cell_set(text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_cell_set(text, text, text, text) to authenticated;

create or replace function public.hiring_row(c public.hiring_candidates, p_role text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position, 'position_id', c.position_id, 'source', c.source, 'stage', c.stage,
    'created_at', c.created_at, 'request_ref', c.request_ref, 'last_step_at', c.last_step_at, 'removed_at', c.removed_at, 'role', p_role,
    'owners', coalesce((select jsonb_agg(t.name order by t.name) from public.hiring_people p
                         join public.team_members t on t.id = p.team_member_id
                        where p.candidate_id = c.id and p.role = 'owner'), '[]'::jsonb))
    || coalesce((select jsonb_build_object('step', s->>'step', 'step_at', s->'at') from public.hiring_step(c.id) s
                  where s is not null
                    and ((p_role = 'admin' and (public.hiring_hr() or s->>'step' in ('picked', 'none')))
                         or (p_role = 'owner' and s->>'step' in ('picked', 'none')))), '{}'::jsonb);
$$;
revoke all on function public.hiring_row(public.hiring_candidates, text) from public, anon, authenticated;

-- END OF POSITIONS AND LEVELS ------------------------------------------------
select public.functions_tidy();
