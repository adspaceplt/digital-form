-- 2026-12-02 · Christmas board: guests draw until zero.
--
-- The user, 2 Dec: the reveal closed the tree at the start of its ten
-- seconds, so the last drawing was already on top before the countdown.
-- Now the tree stays open through the countdown and closes at zero (or
-- once a winner stands); the beat still brings the queue in, and at zero
-- the drawing on top wins. A phone's state carries the moment of zero
-- (`zero_at`: a reveal running, or a scheduled automatic one) and the
-- winner, and phones waiting on Realtime hear the reveal and the winner.
--
-- Safe to run twice (create or replace). Rollback: run the earlier
-- definitions of closed_why(), state(), reveal() (2026-12-01-xmas2026.sql,
-- round3) and beat() (2026-12-02-xmas2026-newest-top.sql).

create or replace function xmas2026.closed_why(e xmas2026.event)
returns text
language sql stable set search_path = xmas2026, public as $$
  select case when e.winner_id is not null or (e.reveal_at is not null and now() >= e.reveal_at + interval '10 seconds') then 'revealed'
              when e.close_at is not null and now() >= e.close_at then 'closed'
              when e.intake = 'paused' then 'paused'
              when now() < e.party_at then 'not-yet'
              when (select count(*) from xmas2026.drawings d where not d.is_test
                      and (d.state <> 'pending' or d.created_at > now() - interval '10 minutes')) >= e.cap then 'full'
         end
$$;

create or replace function xmas2026.state()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object('party_at', e.party_at, 'close_at', e.close_at, 'why', xmas2026.closed_why(e),
                            'open', xmas2026.closed_why(e) is null, 'now', now(),
                            'wait', xmas2026.wait_now(e),
                            'zero_at', case when e.reveal_at is not null then e.reveal_at + interval '10 seconds'
                                            when e.reveal_auto and e.reveal_plan > now() then e.reveal_plan + interval '10 seconds' end,
                            'winner', (select jsonb_build_object('name', d.name, 'no', d.no, 'thumb', 't/' || d.id || '.png')
                                         from xmas2026.drawings d where d.id = e.winner_id))
    from xmas2026.event e where e.id = 1
$$;

create or replace function xmas2026.beat()
returns boolean
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_ev    xmas2026.event;
  v_t     uuid[];
  v_in    uuid;
  v_top   uuid;
  v_i     integer;
  v_j     integer;
  v_n     integer;
  v_q     integer;
  v_fresh boolean;
  v_pin   boolean;
begin
  select * into v_ev from xmas2026.event e where e.id = 1 for update;
  if v_ev.reveal_at is not null then
    if v_ev.winner_id is not null then return false; end if;
    if now() >= v_ev.reveal_at + interval '10 seconds' then
      /* A drawing pinned to the top wins; else the drawing on top; on an
         empty tree, one draw. */
      if v_ev.pinned_id is not null and (v_ev.pinned_until is null or v_ev.pinned_until > v_ev.reveal_at + interval '10 seconds')
         and exists (select 1 from xmas2026.drawings d where d.id = v_ev.pinned_id and d.state = 'live') then
        v_top := v_ev.pinned_id;
      elsif exists (select 1 from xmas2026.drawings d where d.id = v_ev.tree[1] and d.state = 'live'
                      and (not d.is_test or v_ev.test_mode)) then
        v_top := v_ev.tree[1];
      end if;
      if v_top is not null then
        insert into xmas2026.top_log (kind, guest, person_id, drawing_id)
          select 'win', md5(coalesce(p.email, p.id::text)), p.id, d.id
            from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id where d.id = v_top;
      else
        v_top := xmas2026.draw('win');
      end if;
      if v_top is null then return false; end if;
      update xmas2026.event e set winner_id = v_top, updated_at = now() where e.id = 1;
      perform xmas2026.ping(xmas2026.news());
      /* Phones waiting hear the winner at once. */
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, false)' using xmas2026.state(), 'intake', 'xmas2026-intake';
    exception when others then null;
    end;
  end if;
      return true;
    end if;
  elsif v_ev.reveal_auto and v_ev.reveal_plan is not null and now() >= v_ev.reveal_plan
     and exists (select 1 from xmas2026.drawings d where d.state = 'live' and (not d.is_test or v_ev.test_mode)) then
    perform xmas2026.reveal_now(v_ev);
    perform xmas2026.ping();
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, false)' using xmas2026.state(), 'intake', 'xmas2026-intake';
    exception when others then null;
    end;
  end if;
    return true;
  end if;
  /* Every place holds a drawing still on show, or nothing. */
  v_t := array(select case when exists (select 1 from xmas2026.drawings y where y.id = v_ev.tree[i] and y.state = 'live'
                                          and (not y.is_test or v_ev.test_mode))
                           then v_ev.tree[i] end
                 from generate_series(1, 18) i order by i);
  /* A pin whose time is up ends by itself: the top stays until the next
     arrival takes it. */
  if v_ev.pinned_id is not null and v_ev.pinned_until is not null and now() >= v_ev.pinned_until then
    v_ev.pinned_id := null; v_ev.pinned_until := null;
  end if;
  v_pin := v_ev.pinned_id is not null and exists (select 1 from xmas2026.drawings y where y.id = v_ev.pinned_id
                                                    and y.state = 'live' and (not y.is_test or v_ev.test_mode));
  /* A pinned drawing holds the top; the top it replaced takes its place. */
  if v_pin and v_t[1] is distinct from v_ev.pinned_id then
    v_j := array_position(v_t, v_ev.pinned_id, 2);
    if v_j is null then
      select i into v_j from generate_series(2, 18) i where v_t[i] is null order by random() limit 1;
    end if;
    if v_j is not null then v_t[v_j] := v_t[1]; end if;
    v_t[1] := v_ev.pinned_id;
  end if;
  if now() >= coalesce(v_ev.beat_at, '-infinity') + make_interval(secs => v_ev.beat_secs - 0.2) then
    v_q := (select count(*) from xmas2026.drawings d
             where d.state = 'live' and (not d.is_test or v_ev.test_mode)
               and (d.shown_count = 0 or d.next_at is not null)
               and not (d.id = any (array_remove(v_t, null))));
    for v_n in 1 .. case when v_q > 3 then 2 else 1 end loop
      v_in := xmas2026.incoming(v_t);
      exit when v_in is null;
      select d.shown_count = 0 or d.next_at is not null into v_fresh from xmas2026.drawings d where d.id = v_in;
      /* Only a new drawing (or one asked for next) comes on: a quiet tree
         stands still. */
      exit when not v_fresh;
      /* The place a drawing moves into: an empty one, else the one shown
         longest (never one filled this beat). */
      select i into v_i from generate_series(2, 18) i where v_t[i] is null order by random() limit 1;
      if v_i is null then
        select i into v_i from generate_series(2, 18) i join xmas2026.drawings d on d.id = v_t[i]
         order by d.shown_at nulls first, random() limit 1;
      end if;
      if v_fresh and not v_pin then
        if v_t[1] is not null and v_i is not null then
          v_t[v_i] := v_t[1];
          update xmas2026.drawings d set shown_at = now() where d.id = v_t[1];
        end if;
        v_t[1] := v_in;
        insert into xmas2026.top_log (kind, guest, person_id, drawing_id)
          select 'top', md5(coalesce(p.email, p.id::text)), p.id, d.id
            from xmas2026.drawings d join xmas2026.people p on p.id = d.person_id where d.id = v_in;
      elsif v_i is not null then
        v_t[v_i] := v_in;
      else
        exit;
      end if;
      update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_in;
    end loop;
    v_ev.beat_at := now();
  end if;
  update xmas2026.event e set tree = v_t, beat_at = v_ev.beat_at,
         pinned_id = v_ev.pinned_id, pinned_until = v_ev.pinned_until,
         top_since = case when v_t[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  if v_t is distinct from v_ev.tree then
    perform xmas2026.ping(xmas2026.news());
    return true;
  end if;
  return false;
end $$;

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
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, false)' using xmas2026.state(), 'intake', 'xmas2026-intake';
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true);
end $$;
