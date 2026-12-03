-- 2026-12-03 · Christmas board: a guest prints their receipt.
--
-- The user, 3 Dec: an 80 mm thermal printer stands at the host laptop
-- (USB). A guest taps Print my receipt on their own phone; the request
-- joins a queue, and the host laptop, with Print receipts on this device
-- switched on, prints each in turn. No guest connects to the printer.
--
--   prints               one row a request: queued, printing, printed or
--                        skipped. Removed with the guest (on delete cascade),
--                        so Delete event data and the teardown take it.
--   event.printer_seen   the printing laptop's last look; a printer is
--                        "ready" while it looked in the last 30 seconds.
--   print_state(device)  the phone: is a printer ready, and this guest's
--                        latest request (its state and place in the queue).
--   print_ask(device)    the phone: queue a receipt. Refused with no
--                        printer ready, no drawing on show, one already
--                        waiting, or three asked already.
--   print_next(claim)    the host: the queue and the last prints; with
--                        claim, marks this device the printer and takes
--                        the oldest waiting request (one left printing for
--                        a minute is taken again) with the receipt's data.
--   print_done(id, st)   the host: printed, skipped, or queued again.
--
-- A guest is every phone that typed the same address (else the one phone),
-- as the thank-you email groups them: its name the latest, its receipt the
-- lowest number. Safe to run twice. Rollback:
--   drop function if exists xmas2026.print_state(text), xmas2026.print_ask(text),
--     xmas2026.print_next(boolean), xmas2026.print_done(bigint, text), xmas2026.print_guest(uuid);
--   drop table if exists xmas2026.prints;
--   alter table xmas2026.event drop column if exists printer_seen;

alter table xmas2026.event add column if not exists printer_seen timestamptz;

create table if not exists xmas2026.prints (
  id          bigserial primary key,
  person_id   uuid not null references xmas2026.people(id) on delete cascade,
  state       text not null default 'queued' check (state in ('queued', 'printing', 'printed', 'skipped')),
  asked_at    timestamptz not null default now(),
  taken_at    timestamptz,
  done_at     timestamptz
);
create index if not exists prints_state on xmas2026.prints (state, asked_at);
create index if not exists prints_person on xmas2026.prints (person_id);
revoke all on xmas2026.prints from public, anon, authenticated;
revoke all on sequence xmas2026.prints_id_seq from public, anon, authenticated;

/* A guest's phones: the one phone, and every other that typed its address. */
create or replace function xmas2026.print_people(p_id uuid)
returns setof uuid
language sql stable security definer set search_path = xmas2026, public as $$
  select q.id from xmas2026.people p join xmas2026.people q
    on q.id = p.id or (p.email is not null and q.email = p.email)
   where p.id = p_id
$$;

/* What a receipt prints: the guest's name, receipt, count, whether they hold
   the winner, and their drawings in the night's order (up to 40). */
create or replace function xmas2026.print_guest(p_id uuid)
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select jsonb_build_object(
    'name', (select (array_agg(p.name order by p.created_at desc))[1] from xmas2026.people p where p.id in (select xmas2026.print_people(p_id))),
    'receipt', (select min(p.receipt) from xmas2026.people p where p.id in (select xmas2026.print_people(p_id))),
    'count', (select count(*) from xmas2026.drawings d where d.person_id in (select xmas2026.print_people(p_id)) and d.state = 'live' and not d.is_test),
    'winner', exists (select 1 from xmas2026.drawings d join xmas2026.event e on e.winner_id = d.id
                       where d.person_id in (select xmas2026.print_people(p_id))),
    'drawings', coalesce((select jsonb_agg(x.j order by x.at) from (
        select xmas2026.pic(d) || jsonb_build_object('at', d.live_at, 'win', d.id = (select e.winner_id from xmas2026.event e where e.id = 1)) as j,
               d.live_at as at
          from xmas2026.drawings d
         where d.person_id in (select xmas2026.print_people(p_id)) and d.state = 'live' and not d.is_test
         order by d.live_at limit 40) x), '[]'::jsonb))
$$;

/* The phone: a printer ready, and this guest's latest request. */
create or replace function xmas2026.print_state(p_device text)
returns jsonb
language plpgsql stable security definer set search_path = xmas2026, public as $$
declare
  v_pid uuid;
  v_pr  xmas2026.prints;
begin
  if btrim(coalesce(p_device, '')) !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  select p.id into v_pid from xmas2026.people p where p.device = btrim(p_device);
  if v_pid is not null then
    select * into v_pr from xmas2026.prints r where r.person_id in (select xmas2026.print_people(v_pid))
     order by r.asked_at desc limit 1;
  end if;
  return jsonb_build_object(
    'printer', coalesce((select e.printer_seen > now() - interval '30 seconds' from xmas2026.event e where e.id = 1), false),
    'drawn', v_pid is not null and exists (select 1 from xmas2026.drawings d where d.person_id in (select xmas2026.print_people(v_pid))
                                            and d.state = 'live' and not d.is_test),
    'print', case when v_pr.id is null then null else jsonb_build_object('state', v_pr.state,
      'place', case when v_pr.state in ('queued', 'printing') then
        (select count(*) from xmas2026.prints r where r.state in ('queued', 'printing') and r.asked_at <= v_pr.asked_at) end) end);
end $$;

/* The phone: queue this guest's receipt. */
create or replace function xmas2026.print_ask(p_device text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_pid uuid;
  v_st  jsonb;
begin
  if btrim(coalesce(p_device, '')) !~ '^[A-Za-z0-9_-]{16,64}$' then return jsonb_build_object('error', 'bad-device'); end if;
  select p.id into v_pid from xmas2026.people p where p.device = btrim(p_device) for update;
  v_st := xmas2026.print_state(p_device);
  if v_pid is null or not (v_st ->> 'drawn')::boolean then return jsonb_build_object('error', 'no-drawings'); end if;
  if v_st -> 'print' ->> 'state' in ('queued', 'printing') then return v_st || jsonb_build_object('ok', true); end if;
  if not (v_st ->> 'printer')::boolean then return jsonb_build_object('error', 'no-printer'); end if;
  if (select count(*) from xmas2026.prints r where r.person_id in (select xmas2026.print_people(v_pid)) and r.state <> 'skipped') >= 3 then
    return jsonb_build_object('error', 'limit');
  end if;
  insert into xmas2026.prints (person_id) values (v_pid);
  return xmas2026.print_state(p_device) || jsonb_build_object('ok', true);
end $$;

/* The host: the queue, and with claim the next receipt to print. */
create or replace function xmas2026.print_next(p_claim boolean)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_job xmas2026.prints;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_claim, false) then
    update xmas2026.event e set printer_seen = now() where e.id = 1;
    update xmas2026.prints r set state = 'printing', taken_at = now()
     where r.id = (select q.id from xmas2026.prints q
                    where q.state = 'queued' or (q.state = 'printing' and q.taken_at < now() - interval '1 minute')
                    order by q.asked_at limit 1 for update skip locked)
    returning * into v_job;
  end if;
  return jsonb_build_object(
    'printer', coalesce((select e.printer_seen > now() - interval '30 seconds' from xmas2026.event e where e.id = 1), false),
    'waiting', (select count(*) from xmas2026.prints r where r.state in ('queued', 'printing')),
    'job', case when v_job.id is null then null else jsonb_build_object('id', v_job.id) || xmas2026.print_guest(v_job.person_id) end,
    'list', coalesce((select jsonb_agg(x.j order by x.at desc) from (
        select jsonb_build_object('id', r.id, 'state', r.state, 'at', r.asked_at,
               'name', (select p.name from xmas2026.people p where p.id = r.person_id),
               'receipt', (select min(p.receipt) from xmas2026.people p where p.id in (select xmas2026.print_people(r.person_id)))) as j,
               r.asked_at as at
          from xmas2026.prints r order by r.asked_at desc limit 12) x), '[]'::jsonb));
end $$;

/* The host: a receipt printed, skipped, or queued again. */
create or replace function xmas2026.print_done(p_id bigint, p_state text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_state, '') not in ('printed', 'skipped', 'queued') then return jsonb_build_object('error', 'bad'); end if;
  update xmas2026.prints r set state = p_state, done_at = case when p_state = 'queued' then null else now() end,
         asked_at = case when p_state = 'queued' then now() else r.asked_at end
   where r.id = p_id;
  return jsonb_build_object('ok', found);
end $$;

revoke all on function xmas2026.print_people(uuid), xmas2026.print_guest(uuid), xmas2026.print_state(text), xmas2026.print_ask(text),
  xmas2026.print_next(boolean), xmas2026.print_done(bigint, text) from public, anon, authenticated;
grant execute on function xmas2026.print_state(text), xmas2026.print_ask(text) to anon, authenticated, service_role;
grant execute on function xmas2026.print_next(boolean), xmas2026.print_done(bigint, text) to authenticated, service_role;
grant execute on function xmas2026.print_people(uuid), xmas2026.print_guest(uuid) to service_role;
