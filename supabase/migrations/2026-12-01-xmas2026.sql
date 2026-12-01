-- ===========================================================================
-- XMAS2026 (2026-12-01): the Christmas party's drawing board, one package
-- ===========================================================================
-- WHY: the user approved the board for the party on Thu 4 Dec 2026
-- ("Xmas go + music + countdown"), used for one day and then removed
-- whole: guests draw an ornament on their phone (/christmas2026/), it hangs
-- on a tree on the big screen (/christmas2026/screen/, the TV's own
-- browser), and the team runs the evening from /christmas2026/host/.
--
-- WHAT IT ADDS, all in the schema `xmas2026` (exposed to the API beside
-- public; teardown: 2026-12-xx-xmas2026-teardown.sql, held):
--   * `event` (one row): the schedule (party starts, tree closes, the
--     reveal's time and whether it runs by itself), Pause, the tree (18
--     drawing ids, the first on top), how the top spot moves, the reveal
--     and its winner, the music (a YouTube link, the MP3s, shuffle) and the
--     last remote command for the screen.
--   * `people`: one row a phone (its random device key), the name and email
--     typed there and its receipt number. The email is read by the
--     thank-you send alone (service role) and emptied once it has gone.
--   * `drawings`: one row a drawing; its pictures in the bucket `xmas2026`
--     at d/{id}.{webp|png} (512 px) and t/{id}.{ext} (160 px).
--   * `tries`: who asked to hang a drawing in the last hour, for the limit.
--   * Anon, through security definer functions alone (no table grants):
--     `state()`, `hang(device, name, email)` (one drawing every 5 seconds a
--     phone, 30 a minute an address, closed before the party, after the
--     tree closes, while paused and after the reveal), `upload_ok(path)`
--     (the bucket's insert policy), `done(device, id, ext)`, `tree()` (the
--     tree: id, name, picture paths, never an email), `tick()` (moves the
--     tree one step: a new drawing every 3 seconds, else an older one every
--     12; runs an automatic reveal at its time).
--   * The team (any active colleague, `public.ops_me()`): `host(filter,
--     page)` (60 drawings a page), `save(p)`, `act(id, act)`, `reveal(on)`,
--     `command(cmd)` (the screen's remote), `host_ok()`; `purge()` (Remove
--     event data) an admin's alone.
--   * The service role: `mail_batch(n)`, `mail_done(email, status)`,
--     `guest_drawings(email)`, read by the `xmas2026` edge function.
--   * The bucket `xmas2026` (drawings, thumbnails, zips, music, codes):
--     anon inserts a pending drawing's own two pictures; the team adds
--     music; an admin removes.
--   * Each change is sent to the screen on Realtime (topic `xmas2026`,
--     public), carrying no data: the screen reads `tree()` again.
--   * Outside the schema, kept after teardown as Messages' history:
--     `public.system_emails` takes the kind `xmas_thanks`, filed without
--     the address, and `public.mail_log` reads it at Team View.
--
-- ORDER: this file, `xmas2026` added to the API's exposed schemas, the
-- `xmas2026` function, then the pages. An old tab meets nothing.
-- ROLLBACK: the teardown file (drops the schema and the bucket), then
-- `mail_log` and the kind check from FEEDBACK IN THE EMAIL LOG after
-- `delete from public.system_emails where kind = 'xmas_thanks'`.
-- Safe to run twice.
-- ===========================================================================

-- XMAS2026 -------------------------------------------------------------------

create schema if not exists xmas2026;
grant usage on schema xmas2026 to anon, authenticated, service_role;

create table if not exists xmas2026.event (
  id          integer primary key default 1 check (id = 1),
  party_at    timestamptz not null default '2026-12-04 19:00:00+08',
  close_at    timestamptz,
  reveal_plan timestamptz,
  reveal_auto boolean not null default false,
  paused      boolean not null default false,
  top_mode    text not null default 'climb' check (top_mode in ('climb', 'pinned')),
  tree        uuid[] not null default '{}',
  top_since   timestamptz,
  moved_at    timestamptz,
  reveal_at   timestamptz,
  winner_id   uuid,
  music       jsonb not null default '{"tracks": [], "shuffle": true}',
  cmd         jsonb,
  updated_at  timestamptz not null default now()
);
insert into xmas2026.event (id) values (1) on conflict (id) do nothing;

create sequence if not exists xmas2026.receipt_seq start 1;

create table if not exists xmas2026.people (
  id          uuid primary key default gen_random_uuid(),
  device      text not null unique,
  name        text not null,
  email       text,
  receipt     integer not null default nextval('xmas2026.receipt_seq'),
  mailed_at   timestamptz,
  mail_status text,
  created_at  timestamptz not null default now()
);

create table if not exists xmas2026.drawings (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references xmas2026.people(id) on delete cascade,
  name        text not null,
  state       text not null default 'pending' check (state in ('pending', 'live', 'hidden')),
  ext         text not null default 'png' check (ext in ('png', 'webp')),
  created_at  timestamptz not null default now(),
  live_at     timestamptz,
  shown_at    timestamptz,
  shown_count integer not null default 0,
  next_at     timestamptz
);
create index if not exists drawings_person on xmas2026.drawings (person_id, created_at desc);
create index if not exists drawings_state on xmas2026.drawings (state, live_at desc);

create table if not exists xmas2026.tries (
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists tries_ip on xmas2026.tries (ip, at);

alter table xmas2026.event enable row level security;
alter table xmas2026.people enable row level security;
alter table xmas2026.drawings enable row level security;
alter table xmas2026.tries enable row level security;
revoke all on all tables in schema xmas2026 from public, anon, authenticated;
revoke all on all sequences in schema xmas2026 from public, anon, authenticated;

alter table xmas2026.event drop constraint if exists event_winner_fkey;
alter table xmas2026.event add constraint event_winner_fkey
  foreign key (winner_id) references xmas2026.drawings(id) on delete set null;

/* The screen hears of every change on a public Realtime topic, with no
   data in it (a no-op where Realtime is not installed). */
create or replace function xmas2026.ping()
returns void
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    execute 'select realtime.send($1, $2, $3, false)' using jsonb_build_object('at', now()), 'tree', 'xmas2026';
  end if;
exception when others then null;
end $$;

/* Any active colleague hosts the evening. */
create or replace function xmas2026.host_ok()
returns boolean
language sql stable security definer set search_path = xmas2026, public as $$
  select (public.ops_me()).id is not null
$$;

/* Whether a phone may hang a drawing now, and why not. */
create or replace function xmas2026.closed_why(e xmas2026.event)
returns text
language sql stable set search_path = xmas2026, public as $$
  select case when e.reveal_at is not null then 'revealed'
              when e.close_at is not null and now() >= e.close_at then 'closed'
              when e.paused then 'paused'
              when now() < e.party_at then 'not-yet'
         end
$$;

/* What a phone needs to know: open or not, and when it opens. */
create or replace function xmas2026.state()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object('party_at', e.party_at, 'close_at', e.close_at, 'why', xmas2026.closed_why(e),
                            'open', xmas2026.closed_why(e) is null, 'now', now())
    from xmas2026.event e where e.id = 1
$$;

/* A phone asks to hang a drawing: its device key, the name and email typed
   there. Answers the drawing's id; the phone uploads d/{id} and t/{id}. */
create or replace function xmas2026.hang(p_device text, p_name text, p_email text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_dev  text := btrim(coalesce(p_device, ''));
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_mail text := lower(btrim(coalesce(p_email, '')));
  v_ip   text := coalesce(public.request_ip(), '');
  v_ev   xmas2026.event;
  v_why  text;
  v_pid  uuid;
  v_last timestamptz;
  v_id   uuid;
begin
  if v_dev !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  if v_name = '' then return jsonb_build_object('error', 'no-name'); end if;
  if length(v_name) > 40 then return jsonb_build_object('error', 'too-long'); end if;
  if length(v_mail) > 254 or v_mail !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'bad-email');
  end if;
  select * into v_ev from xmas2026.event e where e.id = 1;
  v_why := xmas2026.closed_why(v_ev);
  if v_why is not null then return jsonb_build_object('error', 'closed', 'why', v_why, 'party_at', v_ev.party_at); end if;
  if (select count(*) from xmas2026.drawings) >= 5000 then return jsonb_build_object('error', 'closed', 'why', 'full'); end if;
  delete from xmas2026.tries t where t.at < now() - interval '1 hour';
  if v_ip <> '' and (select count(*) from xmas2026.tries t where t.ip = v_ip and t.at > now() - interval '1 minute') >= 30 then
    return jsonb_build_object('error', 'too-many', 'wait', 60);
  end if;
  select p.id into v_pid from xmas2026.people p where p.device = v_dev for update;
  if v_pid is not null then
    select max(d.created_at) into v_last from xmas2026.drawings d where d.person_id = v_pid;
    if v_last is not null and v_last > now() - interval '5 seconds' then
      return jsonb_build_object('error', 'too-soon', 'wait', ceil(extract(epoch from v_last + interval '5 seconds' - now())));
    end if;
    if (select count(*) from xmas2026.drawings d where d.person_id = v_pid and d.state = 'pending'
          and d.created_at > now() - interval '10 minutes') >= 3 then
      return jsonb_build_object('error', 'too-many', 'wait', 60);
    end if;
    update xmas2026.people p set name = v_name, email = v_mail where p.id = v_pid;
  else
    insert into xmas2026.people (device, name, email) values (v_dev, v_name, v_mail) returning id into v_pid;
  end if;
  if v_ip <> '' then insert into xmas2026.tries (ip) values (v_ip); end if;
  insert into xmas2026.drawings (person_id, name) values (v_pid, v_name) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

/* The bucket's insert policy for a phone: a pending drawing's own picture
   or thumbnail, asked for in the last 10 minutes. */
create or replace function xmas2026.upload_ok(p_path text)
returns boolean
language sql stable security definer set search_path = xmas2026, public as $$
  select coalesce(p_path, '') ~ '^[dt]/[0-9a-f-]{36}\.(png|webp)$'
     and exists (select 1 from xmas2026.drawings d
                  where d.id::text = substring(p_path from 3 for 36)
                    and d.state = 'pending' and d.created_at > now() - interval '10 minutes')
$$;

/* The phone says its upload is done: the drawing goes live, queued for the
   tree. Answers how many of this phone's are live. */
create or replace function xmas2026.done(p_device text, p_id uuid, p_ext text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_d   xmas2026.drawings;
  v_ext text := case when p_ext = 'webp' then 'webp' else 'png' end;
begin
  select d.* into v_d from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id
   where d.id = p_id and p.device = btrim(coalesce(p_device, '')) for update of d;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_d.state = 'pending' then
    if to_regclass('storage.objects') is not null then
      if (select count(*) from storage.objects o where o.bucket_id = 'xmas2026'
            and o.name in ('d/' || v_d.id || '.' || v_ext, 't/' || v_d.id || '.' || v_ext)) < 2 then
        return jsonb_build_object('error', 'not-uploaded');
      end if;
    end if;
    update xmas2026.drawings d set state = 'live', live_at = now(), ext = v_ext where d.id = v_d.id;
    perform xmas2026.ping();
  end if;
  return jsonb_build_object('ok', true, 'mine', (select count(*) from xmas2026.drawings d
                                                   where d.person_id = v_d.person_id and d.state = 'live'));
end $$;

/* One drawing as a page draws it: its name and two pictures, never an email. */
create or replace function xmas2026.pic(d xmas2026.drawings)
returns jsonb
language sql immutable set search_path = xmas2026, public as $$
  select jsonb_build_object('id', d.id, 'name', d.name, 'full', 'd/' || d.id || '.' || d.ext, 'thumb', 't/' || d.id || '.' || d.ext)
$$;

/* What the big screen draws: the schedule, the tree (the first on top), the
   figures, the music, the last remote command and, once revealed, the
   winner. */
create or replace function xmas2026.tree()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object(
    'party_at', e.party_at, 'close_at', e.close_at, 'reveal_plan', e.reveal_plan, 'reveal_auto', e.reveal_auto,
    'paused', e.paused, 'top_since', e.top_since, 'top_mode', e.top_mode, 'reveal_at', e.reveal_at, 'now', now(),
    'music', e.music, 'cmd', e.cmd,
    'tree', coalesce((select jsonb_agg(xmas2026.pic(d) order by t.n)
                        from unnest(e.tree) with ordinality t(id, n) join xmas2026.drawings d on d.id = t.id and d.state = 'live'), '[]'::jsonb),
    'winner', (select xmas2026.pic(d) from xmas2026.drawings d where d.id = e.winner_id),
    'count', (select count(*) from xmas2026.drawings d where d.state = 'live'),
    'people', (select count(distinct d.person_id) from xmas2026.drawings d where d.state = 'live'))
    from xmas2026.event e where e.id = 1
$$;

/* The tree with one drawing put in at the bottom: every ornament moves up
   one place and the one pushed off the top leaves (pinned: the top stays,
   the one under it leaves). Eighteen places. */
create or replace function xmas2026.push(p_tree uuid[], p_id uuid, p_mode text)
returns uuid[]
language plpgsql immutable set search_path = xmas2026, public as $$
declare
  v_t uuid[] := array_remove(coalesce(p_tree, '{}'), p_id);
begin
  if p_mode = 'pinned' and cardinality(v_t) >= 18 then
    return v_t[1:1] || v_t[3:18] || p_id;
  end if;
  v_t := v_t || p_id;
  if cardinality(v_t) > 18 then v_t := v_t[cardinality(v_t) - 17:cardinality(v_t)]; end if;
  return v_t;
end $$;

/* The winner revealed: the tree stops, phones close, the screen counts ten
   seconds from `reveal_at`, and the top ornament is the winner. */
create or replace function xmas2026.reveal_now(e xmas2026.event)
returns void
language sql volatile set search_path = xmas2026, public as $$
  update xmas2026.event x set reveal_at = now(), winner_id = e.tree[1], updated_at = now() where x.id = 1;
$$;

/* One step of the tree, asked by the screen every few seconds: a drawing
   asked for next or never shown enters after 3 seconds, an older one (the
   longest off the tree) after 12. An automatic reveal runs at its time. */
create or replace function xmas2026.tick()
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev  xmas2026.event;
  v_d   xmas2026.drawings;
  v_new uuid[];
begin
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  if v_ev.reveal_at is not null then return jsonb_build_object('moved', false); end if;
  if v_ev.reveal_auto and v_ev.reveal_plan is not null and now() >= v_ev.reveal_plan and cardinality(v_ev.tree) > 0 then
    perform xmas2026.reveal_now(v_ev);
    perform xmas2026.ping();
    return jsonb_build_object('moved', true);
  end if;
  if v_ev.moved_at is not null and v_ev.moved_at > now() - interval '3 seconds' then return jsonb_build_object('moved', false); end if;
  select d.* into v_d from xmas2026.drawings d
   where d.state = 'live' and not (d.id = any (v_ev.tree))
   order by d.next_at is null, d.next_at, d.shown_count > 0, d.shown_at nulls first, d.live_at desc
   limit 1;
  if v_d.id is null then return jsonb_build_object('moved', false); end if;
  if v_d.next_at is null and v_d.shown_count > 0 and v_ev.moved_at is not null
     and v_ev.moved_at > now() - interval '12 seconds' then
    return jsonb_build_object('moved', false);
  end if;
  v_new := xmas2026.push(array(select x from unnest(v_ev.tree) x where exists
             (select 1 from xmas2026.drawings y where y.id = x and y.state = 'live')), v_d.id, v_ev.top_mode);
  update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_d.id;
  update xmas2026.event e set tree = v_new, moved_at = now(), updated_at = now(),
         top_since = case when v_new[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('moved', true);
end $$;

/* The host's view: the tree, the figures, and one page of 60 drawings
   (all, on the tree or hidden; newest first). Never an email. */
create or replace function xmas2026.host(p_filter text default 'all', p_page integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1;
  return xmas2026.tree() || jsonb_build_object(
    'hidden', (select count(*) from xmas2026.drawings d where d.state = 'hidden'),
    'all', (select count(*) from xmas2026.drawings d where d.state <> 'pending'),
    'on_tree', cardinality(v_ev.tree),
    'to_mail', (select count(distinct p.email) from xmas2026.people p
                 where p.email is not null and exists (select 1 from xmas2026.drawings d where d.person_id = p.id and d.state = 'live')),
    'mailed', (select count(*) from xmas2026.people p where p.mail_status = 'sent'),
    'guests', (select count(*) from xmas2026.people p where exists (select 1 from xmas2026.drawings d where d.person_id = p.id and d.state <> 'pending')),
    'can_purge', public.allowed('admin'),
    'filter', p_filter, 'page', greatest(0, coalesce(p_page, 0)),
    'drawings', coalesce((select jsonb_agg(x.j order by x.at desc) from (
        select xmas2026.pic(d) || jsonb_build_object('state', d.state, 'at', coalesce(d.live_at, d.created_at),
               'on_tree', d.id = any (v_ev.tree)) as j, coalesce(d.live_at, d.created_at) as at
          from xmas2026.drawings d
         where d.state <> 'pending'
           and (coalesce(p_filter, 'all') = 'all' or (p_filter = 'tree' and d.id = any (v_ev.tree)) or (p_filter = 'hidden' and d.state = 'hidden'))
         order by coalesce(d.live_at, d.created_at) desc
         offset greatest(0, coalesce(p_page, 0)) * 60 limit 60) x), '[]'::jsonb));
end $$;

/* The host's settings: the schedule, Pause, the top spot, the music. */
create or replace function xmas2026.save(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if p ? 'top_mode' and coalesce(p ->> 'top_mode', '') not in ('climb', 'pinned') then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'music' and jsonb_typeof(p -> 'music') <> 'object' then return jsonb_build_object('error', 'bad'); end if;
  update xmas2026.event e set
    party_at = case when p ? 'party_at' then (p ->> 'party_at')::timestamptz else e.party_at end,
    close_at = case when p ? 'close_at' then (p ->> 'close_at')::timestamptz else e.close_at end,
    reveal_plan = case when p ? 'reveal_plan' then (p ->> 'reveal_plan')::timestamptz else e.reveal_plan end,
    reveal_auto = case when p ? 'reveal_auto' then (p ->> 'reveal_auto')::boolean else e.reveal_auto end,
    paused = case when p ? 'paused' then (p ->> 'paused')::boolean else e.paused end,
    top_mode = coalesce(p ->> 'top_mode', e.top_mode),
    music = case when p ? 'music' then p -> 'music' else e.music end,
    updated_at = now()
   where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('error', 'bad');
end $$;

/* The screen's remote, from the host: play, pause, next, mute, unmute,
   louder, quieter, reload. The screen acts on a command once (its `n`). */
create or replace function xmas2026.command(p_cmd text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_cmd, '') not in ('play', 'pause', 'next', 'mute', 'unmute', 'louder', 'quieter', 'reload') then
    return jsonb_build_object('error', 'bad');
  end if;
  update xmas2026.event e set cmd = jsonb_build_object('do', p_cmd, 'n', coalesce((e.cmd ->> 'n')::bigint, 0) + 1, 'at', now()),
         updated_at = now() where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* A drawing's ⋯: Put on top, Show on the tree now, Hide, Restore. */
create or replace function xmas2026.act(p_id uuid, p_act text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
  v_d  xmas2026.drawings;
  v_t  uuid[];
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  select * into v_d from xmas2026.drawings d where d.id = p_id and d.state <> 'pending' for update;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_act = 'hide' then
    update xmas2026.drawings d set state = 'hidden', next_at = null where d.id = p_id;
    v_t := array_remove(v_ev.tree, p_id);
  elsif p_act = 'restore' then
    update xmas2026.drawings d set state = 'live', live_at = coalesce(d.live_at, now()) where d.id = p_id;
    v_t := v_ev.tree;
  elsif p_act = 'top' then
    if v_d.state <> 'live' then return jsonb_build_object('error', 'hidden'); end if;
    if v_ev.reveal_at is not null then return jsonb_build_object('error', 'revealed'); end if;
    v_t := array_remove(v_ev.tree, p_id);
    v_t := p_id || v_t[1:17];
    update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = p_id;
  elsif p_act = 'next' then
    if v_d.state <> 'live' then return jsonb_build_object('error', 'hidden'); end if;
    update xmas2026.drawings d set next_at = now() where d.id = p_id;
    v_t := array_remove(v_ev.tree, p_id);
  else
    return jsonb_build_object('error', 'bad');
  end if;
  update xmas2026.event e set tree = v_t, updated_at = now(),
         moved_at = case when p_act = 'next' then null else e.moved_at end,
         top_since = case when v_t[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* Reveal winner by hand; off reopens the tree. */
create or replace function xmas2026.reveal(p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  if p_on then
    if v_ev.reveal_at is not null then return jsonb_build_object('ok', true); end if;
    if cardinality(v_ev.tree) = 0 then return jsonb_build_object('error', 'empty'); end if;
    perform xmas2026.reveal_now(v_ev);
  else
    update xmas2026.event e set reveal_at = null, winner_id = null, reveal_auto = false, updated_at = now() where e.id = 1;
  end if;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* Remove event data, an admin's alone: every drawing, phone, name and
   email, the tries and the tree. The host page removes the files through
   the Storage API first. */
create or replace function xmas2026.purge()
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() or not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  update xmas2026.event e set tree = '{}', top_since = null, moved_at = null, reveal_at = null, winner_id = null,
         paused = true, music = '{"tracks": [], "shuffle": true}', cmd = null, updated_at = now() where e.id = 1;
  delete from xmas2026.drawings d where d.id is not null;
  delete from xmas2026.people p where p.id is not null;
  delete from xmas2026.tries t where t.at is not null;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* The thank-you send (service role): up to p_n addresses still owed a
   note, each with its name, receipt, count, the six it shows (the winning
   one first, then the latest) and whether it holds the winner. One tried
   and not sent waits two minutes, so a run always ends. */
create or replace function xmas2026.mail_batch(p_n integer)
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select p.email,
           (array_agg(p.name order by p.created_at desc))[1] as name,
           min(p.receipt) as receipt,
           (select count(*) from xmas2026.drawings d join xmas2026.people q on q.id = d.person_id
             where q.email = p.email and d.state = 'live') as count,
           (select coalesce(jsonb_agg(s.j order by s.win desc, s.at desc), '[]'::jsonb) from (
              select xmas2026.pic(d) || jsonb_build_object('at', d.live_at) as j, d.live_at as at,
                     (d.id = (select e.winner_id from xmas2026.event e where e.id = 1)) as win
                from xmas2026.drawings d join xmas2026.people q on q.id = d.person_id
               where q.email = p.email and d.state = 'live'
               order by (d.id = (select e.winner_id from xmas2026.event e where e.id = 1)) desc, d.live_at desc
               limit 6) s) as shown,
           exists (select 1 from xmas2026.drawings d join xmas2026.people q on q.id = d.person_id
                    join xmas2026.event e on e.winner_id = d.id
                   where q.email = p.email) as winner
      from xmas2026.people p
     where p.email is not null
       and (p.mail_status is null or p.mailed_at < now() - interval '2 minutes')
       and exists (select 1 from xmas2026.drawings d where d.person_id = p.id and d.state = 'live')
     group by p.email
     order by min(p.receipt)
     limit greatest(1, least(coalesce(p_n, 5), 20))) x
$$;

/* Every drawing of one guest, oldest first, for their zip (service role). */
create or replace function xmas2026.guest_drawings(p_email text)
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select coalesce(jsonb_agg(xmas2026.pic(d) || jsonb_build_object('at', d.live_at) order by d.live_at), '[]'::jsonb)
    from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id
   where p.email = lower(p_email) and d.state = 'live'
$$;

/* A thank-you answered: sent empties the address (and every phone's that
   typed it); anything else keeps it for another try. */
create or replace function xmas2026.mail_done(p_email text, p_status text)
returns void
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  update xmas2026.people p set mail_status = p_status, mailed_at = now(),
         email = case when p_status = 'sent' then null else p.email end
   where p.email = lower(p_email);
end $$;

/* Who runs what: anon the phone's and the screen's, the team the host's,
   the service role the send's; nothing else. */
revoke all on all functions in schema xmas2026 from public, anon, authenticated;
grant execute on function xmas2026.state(), xmas2026.hang(text, text, text), xmas2026.upload_ok(text),
  xmas2026.done(text, uuid, text), xmas2026.tree(), xmas2026.tick() to anon, authenticated;
grant execute on function xmas2026.host_ok(), xmas2026.host(text, integer), xmas2026.save(jsonb), xmas2026.command(text),
  xmas2026.act(uuid, text), xmas2026.reveal(boolean), xmas2026.purge() to authenticated;
grant execute on all functions in schema xmas2026 to service_role;

/* The bucket, where the project has storage: public pictures, zips, codes
   and music. Its policies are their own run (docs/rules/release.md). */
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'xmas2026: no storage schema here, so no bucket was written.';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('xmas2026', 'xmas2026', true, 31457280, array['image/png', 'image/webp', 'application/zip', 'audio/mpeg', 'audio/mp3'])
  on conflict (id) do update set public = true, file_size_limit = 31457280,
    allowed_mime_types = array['image/png', 'image/webp', 'application/zip', 'audio/mpeg', 'audio/mp3'];
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  execute 'drop policy if exists xmas2026_phone_add on storage.objects';
  execute $p$create policy xmas2026_phone_add on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'xmas2026' and xmas2026.upload_ok(name))$p$;
  execute 'drop policy if exists xmas2026_team_read on storage.objects';
  execute $p$create policy xmas2026_team_read on storage.objects for select to authenticated
    using (bucket_id = 'xmas2026' and xmas2026.host_ok())$p$;
  execute 'drop policy if exists xmas2026_team_remove on storage.objects';
  execute $p$create policy xmas2026_team_remove on storage.objects for delete to authenticated
    using (bucket_id = 'xmas2026' and (xmas2026.host_ok() and (public.allowed('admin') or name like 'm/%')))$p$;
  execute 'drop policy if exists xmas2026_music_add on storage.objects';
  execute $p$create policy xmas2026_music_add on storage.objects for insert to authenticated
    with check (bucket_id = 'xmas2026' and name like 'm/%' and xmas2026.host_ok())$p$;
end $$;

/* A thank-you is filed in Messages without its address (no ghost sends). */
do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired', 'auth_code', 'xmas_thanks'));
  end if;
end $$;

/* Messages' Email log reads a Christmas thank-you at Team View. */
create or replace function public.mail_log(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_sup  boolean;
  v_bill boolean;
  v_quo  boolean;
  v_all  boolean;
  v_cr   boolean;
  v_team boolean;
  v_con  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  v_sup := public.allowed('suppliers', 'view');
  v_bill := public.allowed('clients.billing', 'view');
  v_quo := public.allowed('clients.quotes', 'view');
  v_all := public.client_scope_free('view');
  v_cr := public.allowed('campaigns.creators', 'view');
  v_team := public.allowed('team', 'view');
  v_con := public.allowed('clients.contacts', 'view');
  return jsonb_build_object(
    'month', v_from,
    'senders', (select jsonb_object_agg(m.key, m.name || ' <' || m.address || '>') from public.mail_senders m),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select * from (
          select 'supplier'::text as source, e.id, e.purpose as kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by as sent_by_id
            from public.supplier_emails e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by
           where v_sup and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by
            from public.client_emails e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.purpose, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.client_name), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.invoices) with ordinality as a (i, o)),
                 null, null, null, e.sent_by
            from public.invoice_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where v_bill and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.attachment, e.to_name, null, null, e.sent_by
            from public.team_emails e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not e.finance or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.purpose, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by
            from public.creator_emails e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by
           where v_cr and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by
            from public.system_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.kind like 'hiring%' then public.hiring_role(e.candidate_id) is not null
                       when e.kind = 'invite_team' then v_team
                       when e.kind = 'invite_client' then v_con and e.client_id is not null and public.client_seen(e.client_id, 'view')
                       -- A code Supabase sent (EVERY SEND IN MESSAGES, 2026-12-01).
                       when e.kind = 'auth_code' then (case when e.client_id is null then v_team
                                                            else v_con and public.client_seen(e.client_id, 'view') end)
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       else false end)
          union all
          -- A feedback request emailed (FEEDBACK IN THE EMAIL LOG, 2026-12-01):
          -- every email tried, `mail_status` set; a WhatsApp copy alone holds
          -- none. Its words carry the form's link, so they are not kept; an
          -- older request's subject is its template's, filled as it was.
          select 'feedback', q.id, 'feedback', q.sent_to_email, null,
                 coalesce(q.mail_subject, (select left(regexp_replace(regexp_replace(regexp_replace(public.agency_fill(ft.subject),
                   '\{\s*contact name\s*\}', replace(coalesce(public.contact_named(k.salutation, k.name), q.sent_to_name, ''), '\', '\\'), 'gi'),
                   '\{\s*client name\s*\}', replace(coalesce(c.name, ''), '\', '\\'), 'gi'), '\{\s*link\s*\}', '', 'gi'), 200)
                   from public.feedback_email_templates ft where ft.kind = q.kind and ft.lang = 'en')),
                 null,
                 t.name, coalesce(q.mailed_at, q.created_at), q.mail_status, q.mail_error, q.mailed_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 null, coalesce(q.sent_to_name, public.contact_named(k.salutation, k.name)), null, null, q.sent_by
            from public.feedback_requests q
            left join public.clients c on c.id = q.client_id
            left join public.client_contacts k on k.id = q.contact_id
            left join public.team_members t on t.id = q.sent_by
           where q.mail_status is not null
             and coalesce(q.mailed_at, q.created_at) >= v_a and coalesce(q.mailed_at, q.created_at) < v_b
             and public.allowed('clients', 'view') and public.client_seen(q.client_id, 'view')
          union all
          select 'signing', g.id, 'signing', g.email, null, 'Your ' || public.agency('trading_name') || ' signing code for quotation ' || q.ref, null,
                 null, g.created_at,
                 case when g.used_at is not null then 'used' when g.expires_at < now() then 'expired' else 'requested' end,
                 null, g.created_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 q.ref, nullif(btrim(coalesce(g.payload->'contact'->>'salutation', '') || ' ' || coalesce(g.payload->'contact'->>'name', '')), ''),
                 null, null, null::uuid
            from public.quote_sign_codes g
            join public.quotations q on q.id = g.quotation_id
            left join public.clients c on c.id = q.client_id
           where v_quo and g.created_at >= v_a and g.created_at < v_b
             and (case when q.client_id is null then v_all else public.client_seen(q.client_id, 'view') end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb));
end $$;

revoke all on function public.mail_log(date) from public, anon;
grant execute on function public.mail_log(date) to authenticated;

select public.functions_tidy();
