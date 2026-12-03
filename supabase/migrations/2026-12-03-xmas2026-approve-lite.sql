-- 2026-12-03 · Christmas board: approve before showing, the TV's low-power
-- look, and a guest's own news.
--
-- The user, 3 Dec ("go all"):
--   event.approve      Approve before showing: a drawing finished while it
--                      is on waits hidden and held (drawings.held) for the
--                      host; approve(id, true) puts it live (the beat then
--                      brings it on top), approve(id, false) keeps it
--                      hidden. A test drawing never waits. The trigger
--                      hold_new does it, so done() keeps its one path and
--                      only says `held`.
--   event.lite         the TV's low-power look (no glass, no swing, less
--                      snow), switched from the host console.
--   look_set(p)        the host sets either (host_ok); the TV hears.
--   held_list()        the host's queue to approve.
--   tree()             carries `lite` and `approve`.
--   state(device)      adds the guest's own news: `mine_top` (their drawing
--                      is on top), `mine_won`, `mine_held`; never another
--                      guest's.
-- Safe to run twice. Rollback:
--   drop trigger if exists hold_new on xmas2026.drawings;
--   drop function if exists xmas2026.hold_new(), xmas2026.look_set(jsonb),
--     xmas2026.held_list(), xmas2026.approve(uuid, boolean);
--   update xmas2026.drawings set state = 'live', held = false where held;
--   alter table xmas2026.drawings drop column if exists held;
--   alter table xmas2026.event drop column if exists approve, drop column if exists lite;
--   then tree() and done() as in 2026-12-03-xmas2026-before-open.sql and
--   2026-12-01-xmas2026.sql, state(text) as in 2026-12-01-xmas2026.sql.

alter table xmas2026.event add column if not exists approve boolean not null default false;
alter table xmas2026.event add column if not exists lite boolean not null default false;
alter table xmas2026.drawings add column if not exists held boolean not null default false;

create or replace function xmas2026.tree()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select xmas2026.news() || jsonb_build_object(
    'party_at', e.party_at, 'close_at', e.close_at, 'reveal_plan', e.reveal_plan, 'reveal_auto', e.reveal_auto,
    'intake', e.intake, 'beat_secs', e.beat_secs, 'top_secs', e.top_secs, 'music', e.music, 'cmd', e.cmd,
    'pre', e.pre_words, 'lite', e.lite, 'approve', e.approve)
    from xmas2026.event e where e.id = 1
$$;

create or replace function xmas2026.state(p_device text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_pid uuid;
  v_ev  xmas2026.event;
begin
  if btrim(coalesce(p_device, '')) ~ '^[A-Za-z0-9_-]{16,64}$' then
    perform xmas2026.seen_now(btrim(p_device));
    select p.id into v_pid from xmas2026.people p where p.device = btrim(p_device);
  end if;
  if v_pid is null then return xmas2026.state(); end if;
  select * into v_ev from xmas2026.event e where e.id = 1;
  /* This guest's own news: their drawing on top, the winner theirs, and
     how many wait for the host's approval. */
  return xmas2026.state() || jsonb_build_object(
    'mine_top', exists (select 1 from xmas2026.drawings d where d.id = v_ev.tree[1] and d.person_id in (select xmas2026.print_people(v_pid))),
    'mine_won', v_ev.winner_id is not null and exists (select 1 from xmas2026.drawings d where d.id = v_ev.winner_id and d.person_id in (select xmas2026.print_people(v_pid))),
    'mine_held', (select count(*) from xmas2026.drawings d where d.person_id in (select xmas2026.print_people(v_pid)) and d.state = 'hidden' and d.held));
end $$;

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
                            'held', (select d.held from xmas2026.drawings d where d.id = v_d.id),
                            'mine', (select count(*) from xmas2026.drawings d
                                      where d.person_id = v_d.person_id and d.state = 'live'));
end $$;

/* Approve before showing: a guest's drawing finished while it is on
   waits, hidden and held, for the host. */
create or replace function xmas2026.hold_new()
returns trigger
language plpgsql set search_path = xmas2026, public as $$
begin
  if old.state = 'pending' and new.state = 'live' and not new.is_test
     and coalesce((select e.approve from xmas2026.event e where e.id = 1), false) then
    new.state := 'hidden';
    new.held := true;
  end if;
  return new;
end $$;
drop trigger if exists hold_new on xmas2026.drawings;
create trigger hold_new before update of state on xmas2026.drawings
  for each row execute function xmas2026.hold_new();

/* The host's switches: Approve before showing, and the TV's low-power look. */
create or replace function xmas2026.look_set(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if (p ? 'approve' and jsonb_typeof(p -> 'approve') <> 'boolean') or (p ? 'lite' and jsonb_typeof(p -> 'lite') <> 'boolean') then
    return jsonb_build_object('error', 'bad');
  end if;
  update xmas2026.event e set approve = coalesce((p ->> 'approve')::boolean, e.approve),
         lite = coalesce((p ->> 'lite')::boolean, e.lite), updated_at = now() where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

/* The drawings waiting for the host's approval, oldest first. */
create or replace function xmas2026.held_list()
returns jsonb
language plpgsql stable security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('held', coalesce((select jsonb_agg(xmas2026.pic(d) || jsonb_build_object('at', d.live_at) order by d.live_at)
                                                from xmas2026.drawings d where d.state = 'hidden' and d.held), '[]'::jsonb));
end $$;

/* The host approves a waiting drawing (it goes live; the beat brings it on
   top) or keeps it off the tree. */
create or replace function xmas2026.approve(p_id uuid, p_ok boolean)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  update xmas2026.drawings d set state = case when p_ok then 'live' else 'hidden' end, held = false
   where d.id = p_id and d.state = 'hidden' and d.held;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function xmas2026.hold_new(), xmas2026.look_set(jsonb), xmas2026.held_list(), xmas2026.approve(uuid, boolean) from public, anon, authenticated;
grant execute on function xmas2026.look_set(jsonb), xmas2026.held_list(), xmas2026.approve(uuid, boolean) to authenticated, service_role;
revoke all on function xmas2026.state(text) from public, anon, authenticated;
grant execute on function xmas2026.state(text) to anon, authenticated, service_role;
