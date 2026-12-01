-- ===========================================================================
-- CHRISTMAS 2026 (2026-12-01)
-- ===========================================================================
-- WHY: the user approved the Christmas party's drawing board (1 Dec 2026,
-- "Xmas go + music + countdown"): guests draw an ornament on their phone
-- (/christmas2026/), it hangs on a tree on the big screen
-- (/christmas2026/screen/), and the team runs the evening from
-- /christmas2026/host/. A one-off event folder, outside the portal's page
-- machinery (docs/rules/chrome.md).
--
-- WHAT IT ADDS
--   * `xmas_event` (one row): the party's date and time, Pause, the tree
--     (18 drawing ids, the first on top), how the top spot moves (climbs
--     up or pinned), when the top changed, the reveal and its winner.
--   * `xmas_people`: one row a phone (its random device key), the name and
--     email typed there. The email is read by the thank-you send alone
--     (service role) and emptied once that person's email has gone.
--   * `xmas_drawings`: one row a drawing, its picture in the public bucket
--     `xmas` at d/{id}.png. Pending until the phone has uploaded it.
--   * `xmas_tries`: who asked to hang a drawing in the last hour (the
--     caller's address), for the limit alone.
--   * Anon, through security definer functions alone (no table grants):
--     `xmas_state()`, `xmas_hang(device, name, email)` (one drawing every
--     5 seconds a phone, 30 a minute an address, closed while paused or
--     revealed), `xmas_upload_ok(path)` (the bucket's insert policy: a
--     pending drawing's own path, within 10 minutes), `xmas_done(device,
--     id)`, `xmas_tree()` (the tree: id, name, picture path, never an
--     email), `xmas_tick()` (moves the tree one step: a new drawing every
--     3 seconds, else an older one every 12) and `xmas_tracks()`.
--   * The team (any active colleague, `ops_me()`): `xmas_host()`,
--     `xmas_set(p)`, `xmas_act(id, act)`, `xmas_reveal(on)`;
--     `xmas_purge()` (Remove event data) an admin's alone; `xmas_host_ok()`
--     for the policies and the send.
--   * The service role: `xmas_mail_batch(n)` and `xmas_mail_done(email,
--     status, zip)`, read by `xmas-mail`; an email sent empties the address.
--   * Buckets `xmas` (drawings, PNG, public), `xmas-zips` (a person's zip,
--     public) and `xmas-music` (MP3, public): the team removes from all
--     three (an admin, for Remove event data), uploads music; anon inserts a drawing through `xmas_upload_ok`.
--   * Each change is sent to the screen on Realtime (topic `xmas2026`,
--     public, `realtime.send`), carrying no data: the screen reads
--     `xmas_tree()` again.
--   * `system_emails` takes the kind `xmas_thanks` and `mail_log` reads it
--     at Team View (no ghost sends): filed without the address.
--
-- ORDER: FUNCTION HYGIENE (open_to_anon names the anon functions), this
-- file, the buckets' policies (their own run), `xmas-mail`, then the
-- pages. An old tab meets nothing: the pages are new.
-- ROLLBACK: drop the functions below, `drop table public.xmas_drawings,
-- public.xmas_people, public.xmas_tries, public.xmas_event;`, the policies
-- `xmas_*` on storage.objects and the three buckets (emptied through the
-- Storage API first), then `mail_log` and the kind check from EVERY SEND
-- IN MESSAGES / FEEDBACK IN THE EMAIL LOG after
-- `delete from public.system_emails where kind = 'xmas_thanks'`.
-- Safe to run twice.
-- ===========================================================================

-- CHRISTMAS 2026 -------------------------------------------------------------

create table if not exists public.xmas_event (
  id          integer primary key default 1 check (id = 1),
  party_at    timestamptz not null default '2026-12-04 19:00:00+08',
  paused      boolean not null default false,
  top_mode    text not null default 'climb' check (top_mode in ('climb', 'pinned')),
  tree        uuid[] not null default '{}',
  top_since   timestamptz,
  moved_at    timestamptz,
  reveal_at   timestamptz,
  winner_id   uuid,
  updated_at  timestamptz not null default now()
);
alter table public.xmas_event enable row level security;
revoke all on public.xmas_event from anon, authenticated;
insert into public.xmas_event (id) values (1) on conflict (id) do nothing;

create table if not exists public.xmas_people (
  id          uuid primary key default gen_random_uuid(),
  device      text not null unique,
  name        text not null,
  email       text,
  mailed_at   timestamptz,
  mail_status text,
  created_at  timestamptz not null default now()
);
alter table public.xmas_people enable row level security;
revoke all on public.xmas_people from anon, authenticated;

create table if not exists public.xmas_drawings (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references public.xmas_people(id) on delete cascade,
  name        text not null,
  state       text not null default 'pending' check (state in ('pending', 'live', 'hidden')),
  created_at  timestamptz not null default now(),
  live_at     timestamptz,
  shown_at    timestamptz,
  shown_count integer not null default 0,
  next_at     timestamptz
);
alter table public.xmas_drawings enable row level security;
revoke all on public.xmas_drawings from anon, authenticated;
create index if not exists xmas_drawings_person on public.xmas_drawings (person_id, created_at desc);
create index if not exists xmas_drawings_state on public.xmas_drawings (state, live_at);

create table if not exists public.xmas_tries (
  ip  text not null,
  at  timestamptz not null default now()
);
alter table public.xmas_tries enable row level security;
revoke all on public.xmas_tries from anon, authenticated;
create index if not exists xmas_tries_ip on public.xmas_tries (ip, at);

/* The winner is a drawing; a drawing removed clears it. */
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'xmas_event_winner_fkey') then
    alter table public.xmas_event add constraint xmas_event_winner_fkey
      foreign key (winner_id) references public.xmas_drawings(id) on delete set null;
  end if;
end $$;

/* The screen hears of every change on a public Realtime topic, with no
   data in it. Where Realtime is not installed (a test database) it is
   a no-op. */
create or replace function public.xmas_ping()
returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    execute 'select realtime.send($1, $2, $3, false)' using jsonb_build_object('at', now()), 'tree', 'xmas2026';
  end if;
exception when others then null;
end $$;
revoke all on function public.xmas_ping() from public, anon, authenticated;

/* Any active colleague hosts the evening. */
create or replace function public.xmas_host_ok()
returns boolean
language sql stable security definer set search_path = public as $$
  select (public.ops_me()).id is not null
$$;
revoke all on function public.xmas_host_ok() from public, anon;
grant execute on function public.xmas_host_ok() to authenticated;

/* What a phone and the screen need to know: open or not, and when. */
create or replace function public.xmas_state()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('party_at', e.party_at, 'paused', e.paused, 'revealed', e.reveal_at is not null,
                            'open', not e.paused and e.reveal_at is null, 'now', now())
    from public.xmas_event e where e.id = 1
$$;
grant execute on function public.xmas_state() to anon, authenticated;

/* A phone asks to hang a drawing: its device key, the name and email typed
   there. Answers the drawing's id and the path to upload it to. */
create or replace function public.xmas_hang(p_device text, p_name text, p_email text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_dev   text := btrim(coalesce(p_device, ''));
  v_name  text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_mail  text := lower(btrim(coalesce(p_email, '')));
  v_ip    text := coalesce(public.request_ip(), '');
  v_ev    public.xmas_event;
  v_pid   uuid;
  v_last  timestamptz;
  v_id    uuid;
begin
  if v_dev !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  if v_name = '' then return jsonb_build_object('error', 'no-name'); end if;
  if length(v_name) > 40 then return jsonb_build_object('error', 'too-long'); end if;
  if length(v_mail) > 254 or v_mail !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'bad-email');
  end if;
  select * into v_ev from public.xmas_event e where e.id = 1;
  if v_ev.paused or v_ev.reveal_at is not null then return jsonb_build_object('error', 'closed'); end if;
  if (select count(*) from public.xmas_drawings) >= 3000 then return jsonb_build_object('error', 'closed'); end if;
  delete from public.xmas_tries t where t.at < now() - interval '1 hour';
  if v_ip <> '' and (select count(*) from public.xmas_tries t where t.ip = v_ip and t.at > now() - interval '1 minute') >= 30 then
    return jsonb_build_object('error', 'too-many', 'wait', 60);
  end if;
  select p.id into v_pid from public.xmas_people p where p.device = v_dev for update;
  if v_pid is not null then
    select max(d.created_at) into v_last from public.xmas_drawings d where d.person_id = v_pid;
    if v_last is not null and v_last > now() - interval '5 seconds' then
      return jsonb_build_object('error', 'too-soon', 'wait', ceil(extract(epoch from v_last + interval '5 seconds' - now())));
    end if;
    if (select count(*) from public.xmas_drawings d where d.person_id = v_pid and d.state = 'pending'
          and d.created_at > now() - interval '10 minutes') >= 3 then
      return jsonb_build_object('error', 'too-many', 'wait', 60);
    end if;
    update public.xmas_people p set name = v_name, email = v_mail where p.id = v_pid;
  else
    insert into public.xmas_people (device, name, email) values (v_dev, v_name, v_mail) returning id into v_pid;
  end if;
  if v_ip <> '' then insert into public.xmas_tries (ip) values (v_ip); end if;
  insert into public.xmas_drawings (person_id, name) values (v_pid, v_name) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'path', 'd/' || v_id || '.png');
end $$;
grant execute on function public.xmas_hang(text, text, text) to anon, authenticated;

/* The bucket's insert policy for a phone: a pending drawing's own path,
   asked for in the last 10 minutes. */
create or replace function public.xmas_upload_ok(p_path text)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_path, '') ~ '^d/[0-9a-f-]{36}\.png$'
     and exists (select 1 from public.xmas_drawings d
                  where d.id::text = substring(p_path from 3 for 36)
                    and d.state = 'pending' and d.created_at > now() - interval '10 minutes')
$$;
grant execute on function public.xmas_upload_ok(text) to anon, authenticated;

/* The phone says its upload is done: the drawing goes live, queued for the
   tree. Answers how many of this phone's are live. */
create or replace function public.xmas_done(p_device text, p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_d public.xmas_drawings;
begin
  select d.* into v_d from public.xmas_drawings d join public.xmas_people p on p.id = d.person_id
   where d.id = p_id and p.device = btrim(coalesce(p_device, '')) for update of d;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_d.state = 'pending' then
    if to_regclass('storage.objects') is not null then
      if not exists (select 1 from storage.objects o where o.bucket_id = 'xmas' and o.name = 'd/' || v_d.id || '.png') then
        return jsonb_build_object('error', 'not-uploaded');
      end if;
    end if;
    update public.xmas_drawings d set state = 'live', live_at = now() where d.id = v_d.id;
    perform public.xmas_ping();
  end if;
  return jsonb_build_object('ok', true, 'mine', (select count(*) from public.xmas_drawings d
                                                   where d.person_id = v_d.person_id and d.state = 'live'));
end $$;
grant execute on function public.xmas_done(text, uuid) to anon, authenticated;

/* What the big screen draws: the tree (the first on top), the figures and,
   once revealed, the winner. A drawing's name and picture path, never an
   email. */
create or replace function public.xmas_tree()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'party_at', e.party_at, 'paused', e.paused, 'top_since', e.top_since, 'top_mode', e.top_mode,
    'reveal_at', e.reveal_at, 'now', now(),
    'tree', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'path', 'd/' || d.id || '.png') order by t.n)
                        from unnest(e.tree) with ordinality t(id, n) join public.xmas_drawings d on d.id = t.id and d.state = 'live'), '[]'::jsonb),
    'winner', (select jsonb_build_object('id', d.id, 'name', d.name, 'path', 'd/' || d.id || '.png')
                 from public.xmas_drawings d where d.id = e.winner_id),
    'count', (select count(*) from public.xmas_drawings d where d.state = 'live'),
    'people', (select count(distinct d.person_id) from public.xmas_drawings d where d.state = 'live'))
    from public.xmas_event e where e.id = 1
$$;
grant execute on function public.xmas_tree() to anon, authenticated;

/* The tree with one drawing put in at the bottom: every ornament moves up
   one place and the one pushed off the top leaves (pinned: the top stays,
   the one under it leaves). Eighteen places. */
create or replace function public.xmas_push(p_tree uuid[], p_id uuid, p_mode text)
returns uuid[]
language plpgsql immutable set search_path = public as $$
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
revoke all on function public.xmas_push(uuid[], uuid, text) from public, anon, authenticated;

/* One step of the tree, asked by the screen every few seconds: a drawing
   asked for next or never shown enters after 3 seconds, an older one
   (the longest off the tree) after 12. Nothing moves once revealed. */
create or replace function public.xmas_tick()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ev  public.xmas_event;
  v_d   public.xmas_drawings;
  v_new uuid[];
begin
  select * into v_ev from public.xmas_event e where e.id = 1 for update;
  if v_ev.reveal_at is not null then return jsonb_build_object('moved', false); end if;
  if v_ev.moved_at is not null and v_ev.moved_at > now() - interval '3 seconds' then return jsonb_build_object('moved', false); end if;
  select d.* into v_d from public.xmas_drawings d
   where d.state = 'live' and not (d.id = any (v_ev.tree))
   order by d.next_at is null, d.next_at, d.shown_count > 0, d.shown_at nulls first, d.live_at
   limit 1;
  if v_d.id is null then
    -- Every live drawing is on the tree: it stands still.
    return jsonb_build_object('moved', false);
  end if;
  if v_d.next_at is null and v_d.shown_count > 0 and v_ev.moved_at is not null
     and v_ev.moved_at > now() - interval '12 seconds' then
    return jsonb_build_object('moved', false);
  end if;
  v_new := public.xmas_push(array(select x from unnest(v_ev.tree) x where exists
             (select 1 from public.xmas_drawings y where y.id = x and y.state = 'live')), v_d.id, v_ev.top_mode);
  update public.xmas_drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_d.id;
  update public.xmas_event e set tree = v_new, moved_at = now(), updated_at = now(),
         top_since = case when v_new[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  perform public.xmas_ping();
  return jsonb_build_object('moved', true);
end $$;
grant execute on function public.xmas_tick() to anon, authenticated;

/* The music the host uploaded, for the screen's shuffle. */
create or replace function public.xmas_tracks()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('storage.objects') is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(o.name order by o.name) from storage.objects o
                    where o.bucket_id = 'xmas-music' and o.name ~* '\.mp3$'), '[]'::jsonb);
end $$;
grant execute on function public.xmas_tracks() to anon, authenticated;

/* The host's view: the tree, the figures and every drawing (never an
   email; whether a thank-you is still owed is a count). */
create or replace function public.xmas_host()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.xmas_host_ok() then return jsonb_build_object('error', 'denied'); end if;
  return public.xmas_tree() || jsonb_build_object(
    'hidden', (select count(*) from public.xmas_drawings d where d.state = 'hidden'),
    'to_mail', (select count(distinct p.email) from public.xmas_people p
                 where p.email is not null and exists (select 1 from public.xmas_drawings d where d.person_id = p.id and d.state <> 'pending')),
    'mailed', (select count(*) from public.xmas_people p where p.mail_status = 'sent'),
    'can_purge', public.allowed('admin'),
    'drawings', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'state', d.state,
                    'at', coalesce(d.live_at, d.created_at), 'path', 'd/' || d.id || '.png',
                    'on_tree', d.id = any (e.tree)) order by coalesce(d.live_at, d.created_at) desc)
                  from public.xmas_drawings d, public.xmas_event e where e.id = 1 and d.state <> 'pending'), '[]'::jsonb));
end $$;
revoke all on function public.xmas_host() from public, anon;
grant execute on function public.xmas_host() to authenticated;

/* The host's settings: the party's date and time, Pause, the top spot. */
create or replace function public.xmas_set(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.xmas_host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if p ? 'top_mode' and coalesce(p ->> 'top_mode', '') not in ('climb', 'pinned') then return jsonb_build_object('error', 'bad'); end if;
  update public.xmas_event e set
    party_at = case when p ? 'party_at' then (p ->> 'party_at')::timestamptz else e.party_at end,
    paused = case when p ? 'paused' then (p ->> 'paused')::boolean else e.paused end,
    top_mode = coalesce(p ->> 'top_mode', e.top_mode),
    updated_at = now()
   where e.id = 1;
  perform public.xmas_ping();
  return public.xmas_host();
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('error', 'bad');
end $$;
revoke all on function public.xmas_set(jsonb) from public, anon;
grant execute on function public.xmas_set(jsonb) to authenticated;

/* A drawing's ⋯: Put on top, Show on the tree now, Hide, Restore. */
create or replace function public.xmas_act(p_id uuid, p_act text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ev public.xmas_event;
  v_d  public.xmas_drawings;
  v_t  uuid[];
begin
  if not public.xmas_host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from public.xmas_event e where e.id = 1 for update;
  select * into v_d from public.xmas_drawings d where d.id = p_id and d.state <> 'pending' for update;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_act = 'hide' then
    update public.xmas_drawings d set state = 'hidden', next_at = null where d.id = p_id;
    v_t := array_remove(v_ev.tree, p_id);
  elsif p_act = 'restore' then
    update public.xmas_drawings d set state = 'live', live_at = coalesce(d.live_at, now()) where d.id = p_id;
    v_t := v_ev.tree;
  elsif p_act = 'top' then
    if v_d.state <> 'live' then return jsonb_build_object('error', 'hidden'); end if;
    if v_ev.reveal_at is not null then return jsonb_build_object('error', 'revealed'); end if;
    v_t := array_remove(v_ev.tree, p_id);
    v_t := p_id || v_t[1:17];
    update public.xmas_drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = p_id;
  elsif p_act = 'next' then
    if v_d.state <> 'live' then return jsonb_build_object('error', 'hidden'); end if;
    update public.xmas_drawings d set next_at = now() where d.id = p_id;
    v_t := array_remove(v_ev.tree, p_id);
  else
    return jsonb_build_object('error', 'bad');
  end if;
  update public.xmas_event e set tree = v_t, updated_at = now(),
         moved_at = case when p_act = 'next' then null else e.moved_at end,
         top_since = case when v_t[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  perform public.xmas_ping();
  return public.xmas_host();
end $$;
revoke all on function public.xmas_act(uuid, text) from public, anon;
grant execute on function public.xmas_act(uuid, text) to authenticated;

/* Reveal winner: the tree stops and closes, the screen counts ten seconds
   from `reveal_at`, and the top ornament is the winner. Off undoes it. */
create or replace function public.xmas_reveal(p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ev public.xmas_event;
begin
  if not public.xmas_host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from public.xmas_event e where e.id = 1 for update;
  if p_on then
    if v_ev.reveal_at is not null then return public.xmas_host(); end if;
    if cardinality(v_ev.tree) = 0 then return jsonb_build_object('error', 'empty'); end if;
    update public.xmas_event e set reveal_at = now(), winner_id = v_ev.tree[1], updated_at = now() where e.id = 1;
  else
    update public.xmas_event e set reveal_at = null, winner_id = null, updated_at = now() where e.id = 1;
  end if;
  perform public.xmas_ping();
  return public.xmas_host();
end $$;
revoke all on function public.xmas_reveal(boolean) from public, anon;
grant execute on function public.xmas_reveal(boolean) to authenticated;

/* Remove event data: every drawing, phone, name and email, the tries and
   the tree, an admin's alone. The host page removes the files through the
   Storage API first. */
create or replace function public.xmas_purge()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.xmas_host_ok() or not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  update public.xmas_event e set tree = '{}', top_since = null, moved_at = null, reveal_at = null, winner_id = null,
         paused = true, updated_at = now() where e.id = 1;
  delete from public.xmas_drawings d where d.id is not null;
  delete from public.xmas_people p where p.id is not null;
  delete from public.xmas_tries t where t.at is not null;
  perform public.xmas_ping();
  return public.xmas_host();
end $$;
revoke all on function public.xmas_purge() from public, anon;
grant execute on function public.xmas_purge() to authenticated;

/* The thank-you send (xmas-mail, service role): up to p_n addresses still
   owed an email, each with its name, its drawings (newest first, hidden
   ones left out) and whether it holds the winner. One tried and not sent
   waits two minutes before it is tried again, so a run always ends. */
create or replace function public.xmas_mail_batch(p_n integer)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select p.email,
           (array_agg(p.name order by p.created_at desc))[1] as name,
           (select coalesce(jsonb_agg('d/' || d.id || '.png' order by d.live_at desc), '[]'::jsonb)
              from public.xmas_drawings d join public.xmas_people q on q.id = d.person_id
             where lower(q.email) = lower(p.email) and d.state = 'live') as drawings,
           exists (select 1 from public.xmas_drawings d join public.xmas_people q on q.id = d.person_id
                    join public.xmas_event e on e.winner_id = d.id
                   where lower(q.email) = lower(p.email)) as winner
      from public.xmas_people p
     where p.email is not null
       and (p.mail_status is null or p.mailed_at < now() - interval '2 minutes')
       and exists (select 1 from public.xmas_drawings d where d.person_id = p.id and d.state = 'live')
     group by p.email
     order by p.email
     limit greatest(1, least(coalesce(p_n, 5), 20))) x
$$;
revoke all on function public.xmas_mail_batch(integer) from public, anon, authenticated;
grant execute on function public.xmas_mail_batch(integer) to service_role;

/* A thank-you answered: sent empties the address (and every phone's that
   typed it); anything else keeps it for another try. */
create or replace function public.xmas_mail_done(p_email text, p_status text)
returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.xmas_people p set mail_status = p_status, mailed_at = now(),
         email = case when p_status = 'sent' then null else p.email end
   where lower(p.email) = lower(p_email);
end $$;
revoke all on function public.xmas_mail_done(text, text) from public, anon, authenticated;
grant execute on function public.xmas_mail_done(text, text) to service_role;

/* The three buckets, where the project has storage. Their policies are
   their own run (docs/rules/release.md). */
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'xmas: no storage schema here, so no bucket was written.';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('xmas', 'xmas', true, 307200, array['image/png'])
  on conflict (id) do update set public = true, file_size_limit = 307200, allowed_mime_types = array['image/png'];
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('xmas-zips', 'xmas-zips', true, 26214400, array['application/zip'])
  on conflict (id) do update set public = true, file_size_limit = 26214400, allowed_mime_types = array['application/zip'];
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('xmas-music', 'xmas-music', true, 31457280, array['audio/mpeg', 'audio/mp3'])
  on conflict (id) do update set public = true, file_size_limit = 31457280, allowed_mime_types = array['audio/mpeg', 'audio/mp3'];
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  execute 'drop policy if exists xmas_phone_add on storage.objects';
  execute $p$create policy xmas_phone_add on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'xmas' and public.xmas_upload_ok(name))$p$;
  execute 'drop policy if exists xmas_team_read on storage.objects';
  execute $p$create policy xmas_team_read on storage.objects for select to authenticated
    using (bucket_id in ('xmas', 'xmas-zips', 'xmas-music') and public.xmas_host_ok())$p$;
  execute 'drop policy if exists xmas_team_remove on storage.objects';
  execute $p$create policy xmas_team_remove on storage.objects for delete to authenticated
    using (bucket_id in ('xmas', 'xmas-zips', 'xmas-music') and public.xmas_host_ok() and public.allowed('admin'))$p$;
  execute 'drop policy if exists xmas_music_add on storage.objects';
  execute $p$create policy xmas_music_add on storage.objects for insert to authenticated
    with check (bucket_id = 'xmas-music' and public.xmas_host_ok())$p$;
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
                       -- A Christmas thank-you (CHRISTMAS 2026, filed without its address).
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
