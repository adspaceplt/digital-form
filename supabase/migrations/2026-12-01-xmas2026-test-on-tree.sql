-- ===========================================================================
-- XMAS2026 TEST DRAWINGS ON THE TREE (2026-12-01, hotfix)
-- ===========================================================================
-- WHY: the user's test drawing did not appear on the TV: Test mode kept
-- test drawings off the tree. A person testing needs to see them (the
-- user, through the coordinator, 1 Dec).
-- WHAT IT CHANGES: while Test mode is on, a test drawing enters the tree
-- and rotates like a real one (`done`, `tick`, `tree_pics`); it stays out
-- of the totals, the cap, the emails and the winner once Test mode is off;
-- turning Test mode off takes test drawings off the tree at once (`save`).
-- ORDER: this file, then the pages (an old tab reads the same shapes).
-- ROLLBACK: the four functions from 2026-12-01-xmas2026.sql again.
-- Safe to run twice.
-- ===========================================================================

create or replace function xmas2026.done(p_device text, p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_d   xmas2026.drawings;
  v_ev  xmas2026.event;
  v_new uuid[];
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
    update xmas2026.drawings d set state = 'live', live_at = now() where d.id = v_d.id;
    select * into v_ev from xmas2026.event e where e.id = 1 for update;
    if not v_d.is_test or v_ev.test_mode then
      if v_ev.reveal_at is null then
        v_new := xmas2026.push(array(select x from unnest(v_ev.tree) x where exists
                   (select 1 from xmas2026.drawings y where y.id = x and y.state = 'live')), v_d.id, v_ev.top_mode);
        update xmas2026.drawings d set shown_at = now(), shown_count = 1 where d.id = v_d.id;
        update xmas2026.event e set tree = v_new, last_arrival = now(), updated_at = now(),
               top_since = case when v_new[1] is distinct from v_ev.tree[1] then now() else e.top_since end
         where e.id = 1;
        perform xmas2026.ping(jsonb_build_object('arrive', v_d.id, 'tree', xmas2026.tree_pics()));
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'mine', (select count(*) from xmas2026.drawings d
                                                   where d.person_id = v_d.person_id and d.state = 'live'));
end $$;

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
   where d.state = 'live' and (not d.is_test or v_ev.test_mode) and not (d.id = any (v_ev.tree))
   order by d.next_at is null, d.next_at, d.shown_count > 0, d.shown_at nulls first, d.live_at desc
   limit 1;
  if v_d.id is null then return jsonb_build_object('moved', false); end if;
  if v_d.next_at is null and ((v_ev.moved_at is not null and v_ev.moved_at > now() - interval '12 seconds')
       or (v_ev.last_arrival is not null and v_ev.last_arrival > now() - interval '20 seconds')) then
    return jsonb_build_object('moved', false);
  end if;
  v_new := xmas2026.push(array(select x from unnest(v_ev.tree) x where exists
             (select 1 from xmas2026.drawings y where y.id = x and y.state = 'live')), v_d.id, v_ev.top_mode);
  update xmas2026.drawings d set shown_at = now(), shown_count = d.shown_count + 1, next_at = null where d.id = v_d.id;
  update xmas2026.event e set tree = v_new, moved_at = now(), updated_at = now(),
         top_since = case when v_new[1] is distinct from v_ev.tree[1] then now() else e.top_since end
   where e.id = 1;
  perform xmas2026.ping(jsonb_build_object('tree', xmas2026.tree_pics()));
  return jsonb_build_object('moved', true);
end $$;

create or replace function xmas2026.tree_pics()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select coalesce((select jsonb_agg(xmas2026.pic(d) order by t.n)
                     from xmas2026.event e, unnest(e.tree) with ordinality t(id, n) join xmas2026.drawings d on d.id = t.id and d.state = 'live'
                    where e.id = 1 and (not d.is_test or e.test_mode)), '[]'::jsonb)
$$;

create or replace function xmas2026.save(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if p ? 'top_mode' and coalesce(p ->> 'top_mode', '') not in ('climb', 'pinned') then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'music' and jsonb_typeof(p -> 'music') <> 'object' then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'intake' and coalesce(p ->> 'intake', '') not in ('open', 'slow', 'paused') then return jsonb_build_object('error', 'bad'); end if;
  if p ? 'wait_secs' and coalesce((p ->> 'wait_secs')::integer, 0) not between 10 and 60 then return jsonb_build_object('error', 'bad'); end if;
  update xmas2026.event e set
    party_at = case when p ? 'party_at' then (p ->> 'party_at')::timestamptz else e.party_at end,
    close_at = case when p ? 'close_at' then (p ->> 'close_at')::timestamptz else e.close_at end,
    reveal_plan = case when p ? 'reveal_plan' then (p ->> 'reveal_plan')::timestamptz else e.reveal_plan end,
    reveal_auto = case when p ? 'reveal_auto' then (p ->> 'reveal_auto')::boolean else e.reveal_auto end,
    intake = coalesce(p ->> 'intake', e.intake),
    wait_secs = coalesce((p ->> 'wait_secs')::integer, e.wait_secs),
    cap = coalesce((p ->> 'cap')::integer, e.cap),
    test_mode = coalesce((p ->> 'test_mode')::boolean, e.test_mode),
    links_until = case when p ? 'links_until' then (p ->> 'links_until')::timestamptz else e.links_until end,
    top_mode = coalesce(p ->> 'top_mode', e.top_mode),
    music = case when p ? 'music' then p -> 'music' else e.music end,
    updated_at = now()
   where e.id = 1;
  /* Test mode off: test drawings leave the tree at once. */
  update xmas2026.event e set tree = array(select x from unnest(e.tree) with ordinality t(x, n)
                                             where not exists (select 1 from xmas2026.drawings y where y.id = t.x and y.is_test) order by t.n)
   where e.id = 1 and not e.test_mode;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation then
  return jsonb_build_object('error', 'bad');
end $$;

select public.functions_tidy();
