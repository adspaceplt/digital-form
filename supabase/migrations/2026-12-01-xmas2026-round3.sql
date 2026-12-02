-- ===========================================================================
-- XMAS2026 ROUND 3 (2026-12-01): a fair random tree on a beat the database keeps
-- ===========================================================================
-- WHY: the user's decisions of 1 Dec (xmas26/ROUND3.md, through the
-- coordinator): the tree changes on a fixed beat, every ornament is shown
-- about as long as the next, the top is a random draw that gives every
-- guest the same chance however many they drew, the winner is one more
-- draw at the end of the countdown, nobody can put a drawing on top, and a
-- phone's wait grows with the number of phones. Supabase's log allowance is
-- half spent, so the TV makes no call a beat: the database keeps the beat
-- and tells the TV by Realtime.
--
-- WHAT IT CHANGES, all in the schema `xmas2026`:
--   * `event`: `beat_secs` (2 to 6, default 3), `top_secs` (3 to 15,
--     default 6), `beat_at` and `top_at` (the last of each); `top_mode`
--     goes (the top is drawn, never pinned).
--   * `top_log`: every draw for the top and the winner's draw (when, which
--     guest as a hash, the phone, the drawing), read by the host.
--   * `tree` keeps 18 places by position (empty is null): place 1 is the
--     top; places 2 to 18 each hold one ornament until it is the one shown
--     longest, which the next arrival replaces in its place.
--   * `beat()` (no grant): each beat one arrival, first in first out, or a
--     random drawing not on the tree, replaces the ornament shown longest;
--     every `top_secs` `draw('top')` picks a random guest, then a random
--     drawing of theirs, for the top; ten seconds after a reveal starts,
--     `draw('win')` picks the winner. Each change is sent on Realtime.
--   * `run()` (a procedure, no grant): one a minute by pg_cron
--     (`xmas2026-beat`), it calls `beat()` four times a second for 58
--     seconds, committing each, while a drawing is on show and no winner is
--     drawn. The teardown unschedules it.
--   * `tick()` (the TV's look every 15 s or more) runs a beat only where
--     the job has stopped, and answers `tree()`.
--   * `wait_now(e)`: a phone's wait, the host's minimum (doubled when
--     Slow) or the active phones (a drawing sent in the last 5 minutes)
--     times the beat, whichever is longer, 90 seconds at most.
--   * Put on top stays, the event admin's override (`pin(id, secs)`): it
--     pins a drawing to the top for one turn (the top's pace), 30 s, 1 min
--     or until released (`pinned_id`, `pinned_until`), holding the random
--     draw; when the time is up the next top is the usual draw. A pin and a
--     release are logged with who did it and the pin's length. A drawing
--     pinned at zero is the winner.
--   * While Test mode is on, test drawings take part like real ones (out
--     of the figures, the cap, the emails); off, they leave the tree.
--   * The cap counts drawings still being sent; `closed_why()` answers
--     'full' at the cap, and `done()` checks it again.
--   * Drawings keep the bucket `xmas2026`, PNG alone, 300 KB at most;
--     music moves to its own bucket `xmas2026-music` (MP3, 30 MB).
--   * `save()` also tells waiting phones (topic `xmas2026-intake`).
--   * `done()` no longer moves the tree; `reveal()` starts the countdown
--     and the draw at zero names the winner; `host()` reads the beat, the
--     top's pace, active phones, the wait, the queue, the pin and the last
--     draws; `push()` goes.
--
-- ORDER: this file, then the pages (an old TV tab meets null places in the
-- tree until it reloads; the host's Reload screen does that). An old host
-- tab's Put on top is refused ('bad').
-- ROLLBACK: 2026-12-01-xmas2026.sql's functions again (its band from
-- `create or replace function xmas2026.ping` to its grants), then
-- `select cron.unschedule('xmas2026-beat')`; the new columns and table are
-- left, unread.
-- Safe to run twice.
-- ===========================================================================

alter table xmas2026.event add column if not exists beat_secs integer not null default 3 check (beat_secs between 2 and 6);
alter table xmas2026.event add column if not exists top_secs integer not null default 6 check (top_secs between 3 and 15);
alter table xmas2026.event add column if not exists beat_at timestamptz;
alter table xmas2026.event add column if not exists top_at timestamptz;
alter table xmas2026.event drop column if exists top_mode;
alter table xmas2026.event add column if not exists pinned_id uuid references xmas2026.drawings(id) on delete set null;
alter table xmas2026.event add column if not exists pinned_until timestamptz;
create index if not exists drawings_made on xmas2026.drawings (created_at);

create table if not exists xmas2026.top_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  kind        text not null default 'top' check (kind in ('top', 'win', 'pin', 'release')),
  guest       text not null,
  person_id   uuid references xmas2026.people(id) on delete cascade,
  drawing_id  uuid references xmas2026.drawings(id) on delete cascade,
  by_member   uuid references public.team_members(id) on delete set null,
  secs        integer
);
create index if not exists top_log_at on xmas2026.top_log (at desc);
alter table xmas2026.top_log enable row level security;
revoke all on xmas2026.top_log from public, anon, authenticated;
revoke all on sequence xmas2026.top_log_id_seq from public, anon, authenticated;

drop function if exists xmas2026.push(uuid[], uuid, text);

/* Whether a phone may hang a drawing now, and why not: 'full' once the
   drawings shown and being sent reach the cap. */
create or replace function xmas2026.closed_why(e xmas2026.event)
returns text
language sql stable set search_path = xmas2026, public as $$
  select case when e.reveal_at is not null then 'revealed'
              when e.close_at is not null and now() >= e.close_at then 'closed'
              when e.intake = 'paused' then 'paused'
              when now() < e.party_at then 'not-yet'
              when (select count(*) from xmas2026.drawings d where not d.is_test
                      and (d.state <> 'pending' or d.created_at > now() - interval '10 minutes')) >= e.cap then 'full'
         end
$$;

/* A phone's wait: the host's minimum (doubled when Slow) or the phones
   active in the last 5 minutes times the beat, whichever is longer, 90
   seconds at most. */
create or replace function xmas2026.wait_now(e xmas2026.event)
returns integer
language sql stable security definer set search_path = xmas2026, public as $$
  select least(90, greatest(e.wait_secs * case when e.intake = 'slow' then 2 else 1 end,
                            e.beat_secs * (select count(distinct d.person_id) from xmas2026.drawings d
                                            where d.created_at > now() - interval '5 minutes')))::integer
$$;

/* What a phone needs to know: open or not, and when it opens. */
create or replace function xmas2026.state()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object('party_at', e.party_at, 'close_at', e.close_at, 'why', xmas2026.closed_why(e),
                            'open', xmas2026.closed_why(e) is null, 'now', now(),
                            'wait', xmas2026.wait_now(e))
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
  v_wait integer;
begin
  if v_dev !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  if v_name = '' then return jsonb_build_object('error', 'no-name'); end if;
  if length(v_name) > 40 then return jsonb_build_object('error', 'too-long'); end if;
  if length(v_mail) > 254 or v_mail !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'bad-email');
  end if;
  select * into v_ev from xmas2026.event e where e.id = 1;
  v_wait := xmas2026.wait_now(v_ev);
  v_why := xmas2026.closed_why(v_ev);
  delete from xmas2026.tries t where t.at < now() - interval '1 hour';
  if v_why is not null then
    insert into xmas2026.tries (ip, kind) values (v_ip, 'closed');
    return jsonb_build_object('error', 'closed', 'why', v_why, 'party_at', v_ev.party_at);
  end if;
  /* One phone waits between drawings; one address (a venue's Wi-Fi is
     one) is a safety net only. */
  if v_ip <> '' and (select count(*) from xmas2026.tries t where t.ip = v_ip and t.at > now() - interval '1 minute') >= 400 then
    insert into xmas2026.tries (ip, kind) values (v_ip, 'too-many');
    return jsonb_build_object('error', 'too-many', 'wait', 60);
  end if;
  select p.id into v_pid from xmas2026.people p where p.device = v_dev for update;
  if v_pid is not null then
    select max(d.created_at) into v_last from xmas2026.drawings d where d.person_id = v_pid;
    if v_last is not null and v_last > now() - make_interval(secs => v_wait) then
      insert into xmas2026.tries (ip, kind) values (v_ip, 'too-soon');
      return jsonb_build_object('error', 'too-soon', 'wait', ceil(extract(epoch from v_last + make_interval(secs => v_wait) - now())));
    end if;
    if (select count(*) from xmas2026.drawings d where d.person_id = v_pid and d.state = 'pending'
          and d.created_at > now() - interval '10 minutes') >= 3 then
      insert into xmas2026.tries (ip, kind) values (v_ip, 'too-many');
      return jsonb_build_object('error', 'too-many', 'wait', 60);
    end if;
    update xmas2026.people p set name = v_name, email = v_mail where p.id = v_pid;
  else
    insert into xmas2026.people (device, name, email) values (v_dev, v_name, v_mail) returning id into v_pid;
  end if;
  insert into xmas2026.tries (ip) values (v_ip);
  insert into xmas2026.drawings (person_id, name, is_test) values (v_pid, v_name, v_ev.test_mode) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'wait', v_wait);
end $$;

/* The phone says its upload is done: the drawing goes live and joins the
   queue for the tree (the beat brings it on), unless the cap was reached
   meanwhile. A test drawing takes part only while Test mode is on.
   Answers how many of this phone's are live. */
create or replace function xmas2026.done(p_device text, p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_d   xmas2026.drawings;
  v_cap integer;
begin
  select d.* into v_d from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id
   where d.id = p_id and p.device = btrim(coalesce(p_device, '')) for update of d;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_d.state = 'pending' then
    if to_regclass('storage.objects') is not null then
      if (select count(*) from storage.objects o where o.bucket_id = 'xmas2026'
            and o.name in ('d/' || v_d.id || '.png', 't/' || v_d.id || '.png')) < 2 then
        return jsonb_build_object('error', 'not-uploaded');
      end if;
    end if;
    /* The cap again, at the last moment: phones that asked together stop at it. */
    select e.cap into v_cap from xmas2026.event e where e.id = 1;
    if not v_d.is_test and (select count(*) from xmas2026.drawings d where d.state <> 'pending' and not d.is_test) >= v_cap then
      return jsonb_build_object('error', 'closed', 'why', 'full');
    end if;
    update xmas2026.drawings d set state = 'live', live_at = now() where d.id = v_d.id;
  end if;
  return jsonb_build_object('ok', true, 'mine', (select count(*) from xmas2026.drawings d
                                                   where d.person_id = v_d.person_id and d.state = 'live'));
end $$;

/* The tree as pictures by place: 18, the first the top, an empty place
   null; a test drawing only while Test mode is on. */
create or replace function xmas2026.tree_pics()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select coalesce((select jsonb_agg(case when d.id is null then null else xmas2026.pic(d) end order by t.n)
                     from xmas2026.event e
                     cross join generate_series(1, 18) t(n)
                     left join xmas2026.drawings d on d.id = e.tree[t.n] and d.state = 'live' and (not d.is_test or e.test_mode)
                    where e.id = 1), '[]'::jsonb)
$$;

/* What the TV hears on each change: the tree, the figures, the reveal and
   its winner. */
create or replace function xmas2026.news()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object(
    'tree', xmas2026.tree_pics(), 'top_since', e.top_since, 'reveal_at', e.reveal_at, 'now', now(),
    'winner', (select xmas2026.pic(d) from xmas2026.drawings d where d.id = e.winner_id),
    'count', (select count(*) from xmas2026.drawings d where d.state = 'live' and not d.is_test),
    'people', (select count(distinct d.person_id) from xmas2026.drawings d where d.state = 'live' and not d.is_test))
    from xmas2026.event e where e.id = 1
$$;

/* What the big screen draws: the schedule, the tree, the figures, the
   beat, the music, the last remote command and, once revealed, the
   winner. */
create or replace function xmas2026.tree()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select xmas2026.news() || jsonb_build_object(
    'party_at', e.party_at, 'close_at', e.close_at, 'reveal_plan', e.reveal_plan, 'reveal_auto', e.reveal_auto,
    'intake', e.intake, 'beat_secs', e.beat_secs, 'top_secs', e.top_secs, 'music', e.music, 'cmd', e.cmd)
    from xmas2026.event e where e.id = 1
$$;

/* A random draw: first a guest (one email, or one phone without one) among
   those with a drawing on show (a test one only in Test mode), each the
   same chance however many they drew; then one of that guest's drawings.
   Logged for the host, the guest as a hash. */
create or replace function xmas2026.draw(p_kind text)
returns uuid
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_g   text;
  v_id  uuid;
  v_pid uuid;
begin
  select g.k into v_g from (
    select distinct coalesce(p.email, p.id::text) as k
      from xmas2026.people p
     where exists (select 1 from xmas2026.drawings d where d.person_id = p.id and d.state = 'live'
                     and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1)))) g
   order by random() limit 1;
  if v_g is null then return null; end if;
  select d.id, d.person_id into v_id, v_pid
    from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id
   where coalesce(p.email, p.id::text) = v_g and d.state = 'live'
     and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1))
   order by random() limit 1;
  insert into xmas2026.top_log (kind, guest, person_id, drawing_id) values (p_kind, md5(v_g), v_pid, v_id);
  return v_id;
end $$;

/* The next drawing for a place: the first in the queue (asked for next,
   then the longest waiting), else a random drawing not on the tree. */
create or replace function xmas2026.incoming(p_tree uuid[])
returns uuid
language sql volatile security definer set search_path = xmas2026, public as $$
  select coalesce(
    (select d.id from xmas2026.drawings d
      where d.state = 'live' and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1))
        and (d.shown_count = 0 or d.next_at is not null)
        and not (d.id = any (array_remove(p_tree, null)))
      order by d.next_at nulls last, d.live_at
      limit 1),
    (select d.id from xmas2026.drawings d
      where d.state = 'live' and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1))
        and not (d.id = any (array_remove(p_tree, null)))
      order by random()
      limit 1))
$$;

/* The winner's countdown: ten seconds from `reveal_at`, then `beat()`
   draws the winner. The tree stops and phones close. */
create or replace function xmas2026.reveal_now(e xmas2026.event)
returns void
language sql volatile set search_path = xmas2026, public as $$
  update xmas2026.event x set reveal_at = now(), winner_id = null, updated_at = now() where x.id = 1;
$$;

/* One beat, run by `run()` four times a second (or by `tick()` where the
   job has stopped); each part acts only once its time is due. The tree:
   one arrival, or a random drawing not on the tree, replaces the ornament
   shown longest in its place. The top: a random draw every `top_secs`
   unless the event admin pinned one; the one chosen leaves its place,
   which the next drawing takes, and the old top leaves the tree. The
   reveal: an automatic one starts at its time, and ten seconds after a
   reveal starts the winner is the pinned drawing or one more draw. Each
   change is sent to the TV. Answers whether anything changed. */
create or replace function xmas2026.beat()
returns boolean
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev  xmas2026.event;
  v_t   uuid[];
  v_in  uuid;
  v_top uuid;
  v_i   integer;
  v_j   integer;
begin
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  if v_ev.reveal_at is not null then
    if v_ev.winner_id is null and now() >= v_ev.reveal_at + interval '10 seconds' then
      /* A drawing pinned to the top wins; else one more random draw. */
      if v_ev.pinned_id is not null and (v_ev.pinned_until is null or v_ev.pinned_until > v_ev.reveal_at + interval '10 seconds')
         and exists (select 1 from xmas2026.drawings d where d.id = v_ev.pinned_id and d.state = 'live') then
        v_top := v_ev.pinned_id;
        insert into xmas2026.top_log (kind, guest, person_id, drawing_id)
          select 'win', md5(coalesce(p.email, p.id::text)), p.id, d.id
            from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id where d.id = v_top;
      else
        v_top := xmas2026.draw('win');
      end if;
      if v_top is null then return false; end if;
      update xmas2026.event e set winner_id = v_top, updated_at = now() where e.id = 1;
      perform xmas2026.ping(xmas2026.news());
      return true;
    end if;
    return false;
  end if;
  if v_ev.reveal_auto and v_ev.reveal_plan is not null and now() >= v_ev.reveal_plan
     and exists (select 1 from xmas2026.drawings d where d.state = 'live' and (not d.is_test or v_ev.test_mode)) then
    perform xmas2026.reveal_now(v_ev);
    perform xmas2026.ping();
    return true;
  end if;
  /* Every place holds a drawing still on show, or nothing. */
  v_t := array(select case when exists (select 1 from xmas2026.drawings y where y.id = v_ev.tree[i] and y.state = 'live'
                                          and (not y.is_test or v_ev.test_mode))
                           then v_ev.tree[i] end
                 from generate_series(1, 18) i order by i);
  if now() >= coalesce(v_ev.beat_at, '-infinity') + make_interval(secs => v_ev.beat_secs - 0.2) then
    v_in := xmas2026.incoming(v_t);
    if v_in is not null then
      select i into v_i from generate_series(2, 18) i where v_t[i] is null order by random() limit 1;
      if v_i is null then
        select i into v_i from generate_series(2, 18) i join xmas2026.drawings d on d.id = v_t[i]
         order by d.shown_at nulls first, random() limit 1;
      end if;
      v_t[v_i] := v_in;
      update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_in;
    end if;
    v_ev.beat_at := now();
  end if;
  /* A pin whose time is up ends by itself: the next top is the usual draw,
     at once, as any turn. */
  if v_ev.pinned_id is not null and v_ev.pinned_until is not null and now() >= v_ev.pinned_until then
    v_ev.pinned_id := null; v_ev.pinned_until := null; v_ev.top_at := null;
  end if;
  /* A pinned drawing holds the top and the draw waits. */
  if v_ev.pinned_id is not null and exists (select 1 from xmas2026.drawings y where y.id = v_ev.pinned_id and y.state = 'live'
                                              and (not y.is_test or v_ev.test_mode)) then
    if v_t[1] is distinct from v_ev.pinned_id then
      v_j := array_position(v_t, v_ev.pinned_id, 2);
      if v_j is not null then v_t[v_j] := null; end if;
      v_t[1] := v_ev.pinned_id;
    end if;
  elsif now() >= coalesce(v_ev.top_at, '-infinity') + make_interval(secs => v_ev.top_secs - 0.2) then
    v_top := xmas2026.draw('top');
    if v_top is not null and v_top is distinct from v_t[1] then
      v_j := array_position(v_t, v_top, 2);
      v_t[1] := v_top;
      if v_j is not null then
        v_t[v_j] := null;
        v_in := xmas2026.incoming(v_t);
        v_t[v_j] := v_in;
        if v_in is not null then
          update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_in;
        end if;
      end if;
      update xmas2026.drawings d set shown_count = d.shown_count + 1, next_at = null where d.id = v_top and d.shown_count = 0;
    end if;
    v_ev.top_at := now();
  end if;
  update xmas2026.event e set tree = v_t, beat_at = v_ev.beat_at, top_at = v_ev.top_at,
         pinned_id = v_ev.pinned_id, pinned_until = v_ev.pinned_until,
         top_since = case when v_t[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  if v_t is distinct from v_ev.tree then
    perform xmas2026.ping(xmas2026.news());
    return true;
  end if;
  return false;
end $$;

/* The beat's clock, run once a minute by pg_cron: four looks a second for
   58 seconds, each committed so the TV hears it at once, while a drawing
   is on show and no winner is drawn. No SET clause, so it may commit. */
create or replace procedure xmas2026.run(p_secs integer default 58)
language plpgsql as $$
declare
  v_end timestamptz := clock_timestamp() + make_interval(secs => least(greatest(coalesce(p_secs, 58), 1), 58));
begin
  loop
    exit when clock_timestamp() >= v_end;
    exit when not exists (select 1 from xmas2026.drawings d, xmas2026.event e
                           where e.id = 1 and d.state = 'live' and (not d.is_test or e.test_mode))
           or exists (select 1 from xmas2026.event e where e.id = 1 and e.winner_id is not null);
    perform xmas2026.beat();
    commit;
    perform pg_sleep(0.25);
  end loop;
end $$;

/* The TV's look every 15 seconds or more: a beat only where the clock has
   stopped (no beat for twice the beat and 2 seconds, or a winner owed),
   then the board. */
create or replace function xmas2026.tick()
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
begin
  select * into v_ev from xmas2026.event e where e.id = 1;
  if (v_ev.reveal_at is null and (v_ev.beat_at is null or v_ev.beat_at < now() - make_interval(secs => v_ev.beat_secs * 2 + 2)))
     or (v_ev.reveal_at is not null and v_ev.winner_id is null and now() >= v_ev.reveal_at + interval '10 seconds') then
    perform xmas2026.beat();
  end if;
  return xmas2026.tree();
end $$;

/* The host's view: the tree, the figures, the pace (the beat, the top's
   pace, the phones active in the last 5 minutes, the wait they are given,
   the queue, the median seconds from send to the tree), the pin, the last
   draws and pins (with who pinned, never a guest's email),
   the load (drawings in the last minute, refusals and failed uploads in
   the last 5 minutes), the guests (no email) and one page of 60 drawings
   (all, on the tree or hidden; newest first). Test drawings are counted
   apart. */
create or replace function xmas2026.host(p_filter text default 'all', p_page integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
  v_on uuid[];
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1;
  v_on := array_remove(v_ev.tree, null);
  return xmas2026.tree() || jsonb_build_object(
    'wait_secs', v_ev.wait_secs, 'cap', v_ev.cap, 'test_mode', v_ev.test_mode, 'links_until', v_ev.links_until,
    'hidden', (select count(*) from xmas2026.drawings d where d.state = 'hidden' and not d.is_test),
    'all', (select count(*) from xmas2026.drawings d where d.state <> 'pending' and not d.is_test),
    'tests', (select count(*) from xmas2026.drawings d where d.is_test),
    'on_tree', cardinality(v_on),
    'load', jsonb_build_object(
      'last_minute', (select count(*) from xmas2026.drawings d where d.live_at > now() - interval '1 minute' and not d.is_test),
      'active', (select count(distinct d.person_id) from xmas2026.drawings d where d.created_at > now() - interval '5 minutes'),
      'wait', xmas2026.wait_now(v_ev),
      'queue', (select count(*) from xmas2026.drawings d where d.state = 'live' and not d.is_test and d.shown_count = 0),
      'median_secs', (select round(percentile_cont(0.5) within group (order by extract(epoch from d.shown_at - d.created_at))::numeric, 1)
                        from xmas2026.drawings d where d.shown_at > now() - interval '5 minutes' and d.shown_count = 1),
      'refused', (select count(*) from xmas2026.tries t where t.kind <> 'ok' and t.at > now() - interval '5 minutes'),
      'failed', (select count(*) from xmas2026.drawings d where d.state = 'pending' and d.created_at between now() - interval '5 minutes' and now() - interval '1 minute')),
    'pinned', (select xmas2026.pic(d) || jsonb_build_object('until', v_ev.pinned_until) from xmas2026.drawings d where d.id = v_ev.pinned_id),
    'draws', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'kind', l.kind, 'name', d.name, 'thumb', 't/' || d.id || '.png',
                                                           'by', t.name, 'secs', l.secs) order by l.at desc, l.id desc)
                         from (select * from xmas2026.top_log order by at desc, id desc limit 8) l
                         join xmas2026.drawings d on d.id = l.drawing_id
                         left join public.team_members t on t.id = l.by_member), '[]'::jsonb),
    'to_mail', (select count(distinct p.email) from xmas2026.people p
                 where p.email is not null and exists (select 1 from xmas2026.drawings d where d.person_id = p.id and d.state = 'live' and not d.is_test)),
    'mailed', (select count(*) from xmas2026.people p where p.mail_status = 'sent'),
    'guests', coalesce((select jsonb_agg(g order by g ->> 'name') from (
        select jsonb_build_object('name', (array_agg(p.name order by p.created_at desc))[1], 'receipt', min(p.receipt),
               'count', count(d.id), 'downloads', max(p.downloads), 'mailed', bool_or(p.mail_status = 'sent')) as g
          from xmas2026.people p join xmas2026.drawings d on d.person_id = p.id and d.state = 'live' and not d.is_test
         group by coalesce(p.key_hash, p.id::text)) x), '[]'::jsonb),
    'can_purge', true,
    'filter', p_filter, 'page', greatest(0, coalesce(p_page, 0)),
    'drawings', coalesce((select jsonb_agg(x.j order by x.at desc) from (
        select xmas2026.pic(d) || jsonb_build_object('state', d.state, 'at', coalesce(d.live_at, d.created_at),
               'on_tree', d.id = any (v_on)) as j, coalesce(d.live_at, d.created_at) as at
          from xmas2026.drawings d
         where d.state <> 'pending' and not d.is_test
           and (coalesce(p_filter, 'all') = 'all' or (p_filter = 'tree' and d.id = any (v_on)) or (p_filter = 'hidden' and d.state = 'hidden'))
         order by coalesce(d.live_at, d.created_at) desc
         offset greatest(0, coalesce(p_page, 0)) * 60 limit 60) x), '[]'::jsonb));
end $$;

/* The host's settings: the schedule, the intake (open, slow, paused), the
   phone's minimum wait (10 to 60 seconds), the beat (2 to 6), the top's
   pace (3 to 15), the cap, test mode, the download links' end, the music.
   Waiting phones are told on `xmas2026-intake`. */
create or replace function xmas2026.save(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if p ? 'music' and jsonb_typeof(p -> 'music') <> 'object' then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'intake' and coalesce(p ->> 'intake', '') not in ('open', 'slow', 'paused') then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'wait_secs' and coalesce((p ->> 'wait_secs')::integer, 0) not between 10 and 60 then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'beat_secs' and coalesce((p ->> 'beat_secs')::integer, 0) not between 2 and 6 then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'top_secs' and coalesce((p ->> 'top_secs')::integer, 0) not between 3 and 15 then return jsonb_build_object('error', 'bad'); end if;
  update xmas2026.event e set
    party_at = case when p ? 'party_at' then (p ->> 'party_at')::timestamptz else e.party_at end,
    close_at = case when p ? 'close_at' then (p ->> 'close_at')::timestamptz else e.close_at end,
    reveal_plan = case when p ? 'reveal_plan' then (p ->> 'reveal_plan')::timestamptz else e.reveal_plan end,
    reveal_auto = case when p ? 'reveal_auto' then (p ->> 'reveal_auto')::boolean else e.reveal_auto end,
    intake = coalesce(p ->> 'intake', e.intake),
    wait_secs = coalesce((p ->> 'wait_secs')::integer, e.wait_secs),
    beat_secs = coalesce((p ->> 'beat_secs')::integer, e.beat_secs),
    top_secs = coalesce((p ->> 'top_secs')::integer, e.top_secs),
    cap = coalesce((p ->> 'cap')::integer, e.cap),
    test_mode = coalesce((p ->> 'test_mode')::boolean, e.test_mode),
    links_until = case when p ? 'links_until' then (p ->> 'links_until')::timestamptz else e.links_until end,
    music = case when p ? 'music' then p -> 'music' else e.music end,
    updated_at = now()
   where e.id = 1;
  /* Test mode off: test drawings leave the tree (and the pin) at once. */
  update xmas2026.event e set
    tree = array(select case when exists (select 1 from xmas2026.drawings y where y.id = e.tree[i] and y.is_test) then null else e.tree[i] end
                   from generate_series(1, greatest(cardinality(e.tree), 1)) i order by i),
    pinned_id = case when exists (select 1 from xmas2026.drawings y where y.id = e.pinned_id and y.is_test) then null else e.pinned_id end
   where e.id = 1 and not e.test_mode;
  perform xmas2026.ping();
  /* Phones waiting for the tree hear an opening at once. */
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, false)' using xmas2026.state(), 'intake', 'xmas2026-intake';
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation then
  return jsonb_build_object('error', 'bad');
end $$;

/* Put on top, the event admin's: the drawing holds the top for p_secs
   seconds (one turn is the top's pace; null until released) and the random
   draw waits; logged with who pinned it and for how long. */
create or replace function xmas2026.pin(p_id uuid, p_secs integer)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
  v_d  xmas2026.drawings;
  v_t  uuid[];
  v_j  integer;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if p_secs is not null and p_secs not between 3 and 600 then return jsonb_build_object('error', 'bad'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  select * into v_d from xmas2026.drawings d where d.id = p_id and d.state <> 'pending' for update;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_d.state <> 'live' or (v_d.is_test and not v_ev.test_mode) then return jsonb_build_object('error', 'hidden'); end if;
  if v_ev.reveal_at is not null then return jsonb_build_object('error', 'revealed'); end if;
  v_t := v_ev.tree;
  v_j := array_position(v_t, p_id, 2);
  if v_j is not null then v_t[v_j] := null; end if;
  v_t[1] := p_id;
  update xmas2026.event e set pinned_id = p_id, tree = v_t, updated_at = now(),
         pinned_until = case when p_secs is null then null else now() + make_interval(secs => p_secs) end,
         top_since = case when v_ev.tree[1] is distinct from p_id then now() else e.top_since end
   where e.id = 1;
  insert into xmas2026.top_log (kind, guest, person_id, drawing_id, by_member, secs)
    select 'pin', md5(coalesce(p.email, p.id::text)), p.id, p_id, (public.ops_me()).id, p_secs from xmas2026.people p where p.id = v_d.person_id;
  perform xmas2026.ping(xmas2026.news());
  return jsonb_build_object('ok', true);
end $$;

/* A drawing's ⋯: Put on top (one turn; `pin()` for a longer pin),
   Release (the draw resumes), Show on the tree next, Hide, Restore. A
   release is logged with who did it. */
create or replace function xmas2026.act(p_id uuid, p_act text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev xmas2026.event;
  v_d  xmas2026.drawings;
  v_t  uuid[];
  v_j  integer;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_act, '') not in ('top', 'release', 'hide', 'restore', 'next') then return jsonb_build_object('error', 'bad'); end if;
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  select * into v_d from xmas2026.drawings d where d.id = p_id and d.state <> 'pending' for update;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_act = 'top' then
    return xmas2026.pin(p_id, v_ev.top_secs);
  elsif p_act = 'release' then
    if v_ev.pinned_id is distinct from p_id then return jsonb_build_object('ok', true); end if;
    update xmas2026.event e set pinned_id = null, pinned_until = null, top_at = null, updated_at = now() where e.id = 1;
    insert into xmas2026.top_log (kind, guest, person_id, drawing_id, by_member)
      select 'release', md5(coalesce(p.email, p.id::text)), p.id, p_id, (public.ops_me()).id from xmas2026.people p where p.id = v_d.person_id;
  elsif p_act = 'hide' then
    update xmas2026.drawings d set state = 'hidden', next_at = null where d.id = p_id;
    update xmas2026.event e set pinned_id = case when e.pinned_id = p_id then null else e.pinned_id end,
           pinned_until = case when e.pinned_id = p_id then null else e.pinned_until end where e.id = 1;
    if p_id = any (array_remove(v_ev.tree, null)) then
      update xmas2026.event e set tree = array_replace(e.tree, p_id, null), updated_at = now(),
             top_since = case when e.tree[1] = p_id then null else e.top_since end
       where e.id = 1;
      perform xmas2026.ping(xmas2026.news());
    end if;
  elsif p_act = 'restore' then
    update xmas2026.drawings d set state = 'live', live_at = coalesce(d.live_at, now()) where d.id = p_id;
  else
    if v_d.state <> 'live' then return jsonb_build_object('error', 'hidden'); end if;
    update xmas2026.drawings d set next_at = now() where d.id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

/* Reveal winner by hand (the countdown starts; the draw at zero names the
   winner); off reopens the tree. */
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
    if not exists (select 1 from xmas2026.drawings d where d.state = 'live' and (not d.is_test or v_ev.test_mode)) then
      return jsonb_build_object('error', 'empty');
    end if;
    perform xmas2026.reveal_now(v_ev);
  else
    update xmas2026.event e set reveal_at = null, winner_id = null, reveal_auto = false, updated_at = now() where e.id = 1;
  end if;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* Delete event data, the event admin's: every drawing, phone, name and
   email, the draws, the tries and the tree. The host page removes the
   files through the Storage API first. */
create or replace function xmas2026.purge()
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() or not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  update xmas2026.event e set tree = '{}', top_since = null, moved_at = null, reveal_at = null, winner_id = null,
         beat_at = null, top_at = null, pinned_id = null, pinned_until = null,
         intake = 'paused', test_mode = false, last_arrival = null, music = '{"tracks": [], "shuffle": true}', cmd = null, updated_at = now() where e.id = 1;
  delete from xmas2026.top_log l where l.id is not null;
  delete from xmas2026.drawings d where d.id is not null;
  delete from xmas2026.people p where p.id is not null;
  delete from xmas2026.tries t where t.at is not null;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* Put on top is the event admin's (the function checks). */
revoke all on function xmas2026.pin(uuid, integer) from public, anon;
grant execute on function xmas2026.pin(uuid, integer) to authenticated, service_role;

/* The beat, the draw and the clock are the database's alone. */
revoke all on function xmas2026.wait_now(xmas2026.event), xmas2026.news(), xmas2026.draw(text), xmas2026.incoming(uuid[]),
  xmas2026.beat() from public, anon, authenticated;
revoke all on procedure xmas2026.run(integer) from public, anon, authenticated;
grant execute on function xmas2026.wait_now(xmas2026.event), xmas2026.news(), xmas2026.draw(text), xmas2026.incoming(uuid[]),
  xmas2026.beat() to service_role;

/* The clock: one run a minute where pg_cron is installed (a run loops for
   58 seconds); the teardown unschedules it. */
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('xmas2026-beat', '* * * * *', 'call xmas2026.run()');
  end if;
end $$;

/* Drawings keep the bucket `xmas2026`: PNG alone, 300 KB at most. Music
   has its own, `xmas2026-music` (MP3, 30 MB). */
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then return; end if;
  update storage.buckets set file_size_limit = 307200, allowed_mime_types = array['image/png'] where id = 'xmas2026';
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('xmas2026-music', 'xmas2026-music', true, 31457280, array['audio/mpeg', 'audio/mp3'])
  on conflict (id) do update set public = true, file_size_limit = 31457280, allowed_mime_types = array['audio/mpeg', 'audio/mp3'];
end $$;

/* The event admin adds, reads and removes music in its own bucket. */
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  execute 'drop policy if exists xmas2026_music_add on storage.objects';
  execute $p$create policy xmas2026_music_add on storage.objects for insert to authenticated
    with check (bucket_id = 'xmas2026-music' and name like 'm/%' and xmas2026.host_ok())$p$;
  execute 'drop policy if exists xmas2026_team_read on storage.objects';
  execute $p$create policy xmas2026_team_read on storage.objects for select to authenticated
    using (bucket_id in ('xmas2026', 'xmas2026-music') and xmas2026.host_ok())$p$;
  execute 'drop policy if exists xmas2026_team_remove on storage.objects';
  execute $p$create policy xmas2026_team_remove on storage.objects for delete to authenticated
    using (bucket_id in ('xmas2026', 'xmas2026-music') and xmas2026.host_ok())$p$;
end $$;

select public.functions_tidy();
