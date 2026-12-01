-- ===========================================================================
-- XMAS2026 PACING (2026-12-02): the load test's five findings
-- ===========================================================================
-- WHY: the load test (session LT, `load/xmas2026` in digital-form-tests)
-- found, through the coordinator:
--   1. the cap passed (9,950 seeded, 10,001 finished): `done()` now holds
--      the event row while it counts, so phones finishing at the cap go
--      one at a time;
--   2. a queue never drained (20 phones at once: p50 37 s, p95 64 s, up to
--      24 waiting): the wait is ceil(phones × beat × 1.3), 90 s at most,
--      and while more than 3 wait each beat brings 2 arrivals, the second
--      into the place shown next longest;
--   3. a fresh crowd all got 10 s, since the wait counted phones that had
--      sent: it counts phones seen (a hang, a done, or `state(p_device)`)
--      in the last 5 minutes, kept in `seen` (one row a phone, written at
--      most once a minute), since a phone that has not sent has no
--      `people` row;
--   4. the first drawing waited up to a minute for the clock: `done()`
--      beats at once where the last beat is older than the beat, and
--      `run()` keeps going while intake is open after the party starts;
--   5. a new phone's first sends together failed on the device's unique
--      key: `hang()` inserts `on conflict (device) do nothing` and reads
--      the row back.
-- And the user's two decisions of 2 Dec (through the coordinator):
--   * strictly first come, first served: the queue is every drawing not yet
--     shown in the order `done()` accepted it (`live_at`, read under the
--     event's lock, then `id`); a drawing the host asks to show again comes
--     after them; Put on top touches the top alone;
--   * `drawings.no`, the night's running number (#0001), given by `done()`
--     under the lock, gap-free, in queue order; a test drawing takes none;
--     every payload carries it (`pic()`: tree, news, host, mine, the
--     receipt's batch) and `done()` answers it.
--
-- ORDER: this file, then the phone page passing its key to `state`
-- (`state(p_device)`; until then a phone counts once it hangs or sends,
-- and `state()` answers as before).
-- ROLLBACK: 2026-12-01-xmas2026-round3.sql's `wait_now`, `hang`, `done`,
-- `beat`, `run`, `incoming` and `purge` and 2026-12-01-xmas2026.sql's
-- `pic` again, then
-- `alter table xmas2026.drawings drop column if exists no;`
-- `drop function if exists xmas2026.state(text), xmas2026.seen_now(text);`
-- `drop table if exists xmas2026.seen;`
-- Safe to run twice.
-- ===========================================================================

/* The night's running number, shown as #0001 (2026-12-02). */
alter table xmas2026.drawings add column if not exists no integer unique;

/* One drawing as a page draws it: its running number, its name and two
   pictures, never an email. */
create or replace function xmas2026.pic(d xmas2026.drawings)
returns jsonb
language sql immutable set search_path = xmas2026, public as $$
  select jsonb_build_object('id', d.id, 'no', d.no, 'name', d.name, 'full', 'd/' || d.id || '.png', 'thumb', 't/' || d.id || '.png')
$$;

/* The next drawing for a place: first come, first served (every drawing
   not yet shown, in the order done() accepted it), then one the host asked
   to show again, else a random drawing not on the tree. */
create or replace function xmas2026.incoming(p_tree uuid[])
returns uuid
language sql volatile security definer set search_path = xmas2026, public as $$
  select coalesce(
    (select d.id from xmas2026.drawings d
      where d.state = 'live' and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1))
        and (d.shown_count = 0 or d.next_at is not null)
        and not (d.id = any (array_remove(p_tree, null)))
      order by d.shown_count > 0, case when d.shown_count > 0 then d.next_at end, d.live_at, d.id
      limit 1),
    (select d.id from xmas2026.drawings d
      where d.state = 'live' and (not d.is_test or (select e.test_mode from xmas2026.event e where e.id = 1))
        and not (d.id = any (array_remove(p_tree, null)))
      order by random()
      limit 1))
$$;

/* The phones seen in the last few minutes (a hang, a done, or a look at
   the state with the phone's key), one row a phone, its time moved at most
   once a minute; the wait reads it. */
create table if not exists xmas2026.seen (
  device text primary key,
  at     timestamptz not null default now()
);
create index if not exists seen_at on xmas2026.seen (at);
alter table xmas2026.seen enable row level security;
revoke all on xmas2026.seen from public, anon, authenticated;

/* A phone was seen now (at most one write a minute a phone). */
create or replace function xmas2026.seen_now(p_device text)
returns void
language sql volatile security definer set search_path = xmas2026, public as $$
  insert into xmas2026.seen as s (device) values (p_device)
  on conflict (device) do update set at = now() where s.at < now() - interval '1 minute'
$$;

/* The state as a phone asks it, with its key: the phone counts as seen. */
create or replace function xmas2026.state(p_device text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if btrim(coalesce(p_device, '')) ~ '^[A-Za-z0-9_-]{16,64}$' then
    perform xmas2026.seen_now(btrim(p_device));
  end if;
  return xmas2026.state();
end $$;

/* A phone's wait: the host's minimum (doubled when Slow) or the phones
   seen in the last 5 minutes times the beat with 30% slack, whichever is
   longer, 90 seconds at most. */
create or replace function xmas2026.wait_now(e xmas2026.event)
returns integer
language sql stable security definer set search_path = xmas2026, public as $$
  select least(90, greatest(e.wait_secs * case when e.intake = 'slow' then 2 else 1 end,
                            ceil(e.beat_secs * 1.3 * (select count(*) from xmas2026.seen s
                                                       where s.at > now() - interval '5 minutes'))))::integer
$$;

/* A phone asks to hang a drawing (2026-12-02: it is seen; a new phone's
   first sends together read one row). */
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
  v_new  boolean := false;
begin
  if v_dev !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  if v_name = '' then return jsonb_build_object('error', 'no-name'); end if;
  if length(v_name) > 40 then return jsonb_build_object('error', 'too-long'); end if;
  if length(v_mail) > 254 or v_mail !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'bad-email');
  end if;
  perform xmas2026.seen_now(v_dev);
  select * into v_ev from xmas2026.event e where e.id = 1;
  v_wait := xmas2026.wait_now(v_ev);
  v_why := xmas2026.closed_why(v_ev);
  delete from xmas2026.tries t where t.at < now() - interval '1 hour';
  delete from xmas2026.seen s where s.at < now() - interval '1 hour';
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
  if v_pid is null then
    /* A new phone's first sends can meet: one adds the phone, the others
       wait for it, read its row and meet its wait. */
    insert into xmas2026.people (device, name, email) values (v_dev, v_name, v_mail)
      on conflict (device) do nothing returning id into v_pid;
    if v_pid is null then
      select p.id into v_pid from xmas2026.people p where p.device = v_dev for update;
    else
      v_new := true;
    end if;
  end if;
  if not v_new then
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
  end if;
  insert into xmas2026.tries (ip) values (v_ip);
  insert into xmas2026.drawings (person_id, name, is_test) values (v_pid, v_name, v_ev.test_mode) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'wait', v_wait);
end $$;

/* The phone says its upload is done (2026-12-02: the cap counted under
   the event's lock; a quiet clock beats at once). */
create or replace function xmas2026.done(p_device text, p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_d   xmas2026.drawings;
  v_ev  xmas2026.event;
begin
  select d.* into v_d from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id
   where d.id = p_id and p.device = btrim(coalesce(p_device, '')) for update of d;
  if v_d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  perform xmas2026.seen_now(btrim(p_device));
  if v_d.state = 'pending' then
    if to_regclass('storage.objects') is not null then
      if (select count(*) from storage.objects o where o.bucket_id = 'xmas2026'
            and o.name in ('d/' || v_d.id || '.png', 't/' || v_d.id || '.png')) < 2 then
        return jsonb_build_object('error', 'not-uploaded');
      end if;
    end if;
    /* The cap again, at the last moment, one phone at a time: the event
       row is held while the drawings are counted, so phones finishing
       together stop at it. */
    select * into v_ev from xmas2026.event e where e.id = 1 for update;
    if not v_d.is_test and (select count(*) from xmas2026.drawings d where d.state <> 'pending' and not d.is_test) >= v_ev.cap then
      return jsonb_build_object('error', 'closed', 'why', 'full');
    end if;
    /* First come, first served: the time it was accepted, read under the
       lock (never the transaction's start), and the night's running
       number, gap-free; a test drawing takes none. */
    update xmas2026.drawings d set state = 'live', live_at = clock_timestamp(),
           no = case when v_d.is_test then null
                     else coalesce((select max(x.no) from xmas2026.drawings x), 0) + 1 end
     where d.id = v_d.id;
    /* A clock gone quiet beats at once, so the first drawing of a quiet
       spell goes up without waiting for the next run. */
    if v_ev.beat_at is null or v_ev.beat_at < now() - make_interval(secs => v_ev.beat_secs) then
      perform xmas2026.beat();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'no', (select d.no from xmas2026.drawings d where d.id = v_d.id),
                            'mine', (select count(*) from xmas2026.drawings d
                                      where d.person_id = v_d.person_id and d.state = 'live'));
end $$;

/* One beat (2026-12-02: while more than 3 wait, two arrivals). */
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
  v_k   integer;
  v_q   integer;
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
    v_q := (select count(*) from xmas2026.drawings d
             where d.state = 'live' and (not d.is_test or v_ev.test_mode)
               and (d.shown_count = 0 or d.next_at is not null)
               and not (d.id = any (array_remove(v_t, null))));
    v_in := xmas2026.incoming(v_t);
    if v_in is not null then
      select i into v_i from generate_series(2, 18) i where v_t[i] is null order by random() limit 1;
      if v_i is null then
        select i into v_i from generate_series(2, 18) i join xmas2026.drawings d on d.id = v_t[i]
         order by d.shown_at nulls first, random() limit 1;
      end if;
      v_t[v_i] := v_in;
      update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_in;
      /* While more than 3 wait, a second arrival takes the place shown
         next longest, so a queue drains. */
      if v_q > 3 then
        v_in := xmas2026.incoming(v_t);
        select i into v_k from generate_series(2, 18) i where v_t[i] is null order by random() limit 1;
        if v_k is null then
          select i into v_k from generate_series(2, 18) i join xmas2026.drawings d on d.id = v_t[i]
           where i <> v_i order by d.shown_at nulls first, random() limit 1;
        end if;
        if v_in is not null and v_k is not null then
          v_t[v_k] := v_in;
          update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_in;
        end if;
      end if;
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
   is on show or intake is open after the party starts, and no winner is
   drawn. No SET clause, so it may commit. */
create or replace procedure xmas2026.run(p_secs integer default 58)
language plpgsql as $$
declare
  v_end timestamptz := clock_timestamp() + make_interval(secs => least(greatest(coalesce(p_secs, 58), 1), 58));
begin
  loop
    exit when clock_timestamp() >= v_end;
    exit when exists (select 1 from xmas2026.event e where e.id = 1 and e.winner_id is not null)
           or (not exists (select 1 from xmas2026.drawings d, xmas2026.event e
                            where e.id = 1 and d.state = 'live' and (not d.is_test or e.test_mode))
               and not exists (select 1 from xmas2026.event e
                                where e.id = 1 and now() >= e.party_at and xmas2026.closed_why(e) is null));
    perform xmas2026.beat();
    commit;
    perform pg_sleep(0.25);
  end loop;
end $$;

/* Delete event data (2026-12-02: the phones seen too). */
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
  delete from xmas2026.seen s where s.device is not null;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function xmas2026.seen_now(text), xmas2026.state(text) from public, anon, authenticated;
grant execute on function xmas2026.state(text) to anon, authenticated, service_role;
grant execute on function xmas2026.seen_now(text) to service_role;

select public.functions_tidy();
