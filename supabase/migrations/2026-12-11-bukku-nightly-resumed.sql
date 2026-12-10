-- BUKKU NIGHTLY RESUMED — a night's retry carries on where the last run stopped (2026-12-11)
--
-- WHY (coordinator, 11 Dec 03:45 MYT): the nightly read and its four
-- retries each ended "Partly read; Bukku asked the portal to slow down",
-- and each read the same 91 bills and 39 invoices: every retry began again
-- at the creators' bills, the months' invoices and the history's lists,
-- met Bukku's limit at the same point and never reached the settling
-- reads or the held links. Retries could not complete.
-- LAYERS (DESIGN.md §7): business chain (the Bukku read's own progress),
-- written and read by `bukku-sync` alone; no page reads it.
-- WHAT IT CHANGES
--   * `bukku_nights`: one row a night (the agency's date), `steps` what
--     each step of tonight's read has finished and where it stopped (the
--     creators and months done, each history kind's queue and cursor, the
--     links done), `pace` the call rate Bukku was last measured to allow.
--     RLS on, no policy, no grant: the service role's alone. Rows older
--     than 14 days are cleared at each save.
--   * `bukku_night_read(p_now)`: tonight's steps (`{}` before the first
--     run) and the latest pace measured on any night.
--   * `bukku_night_save(p_steps, p_pace, p_now)`: tonight's steps written
--     whole; the pace kept where none is sent.
-- ORDER: this file, then `bukku-sync`. An old `bukku-sync` never calls
--   these: nothing changes until it deploys. A `bukku-sync` deployed first
--   is refused both calls and reads every run from the start, as today.
-- SAFE TO RUN TWICE: create table if not exists; create or replace.
-- ROLLBACK: deploy the earlier `bukku-sync` (fe4f0a2); then
--   drop function if exists public.bukku_night_save(jsonb, jsonb, timestamptz);
--   drop function if exists public.bukku_night_read(timestamptz);
--   drop table if exists public.bukku_nights;

create table if not exists public.bukku_nights (
  night date primary key,
  steps jsonb not null default '{}'::jsonb,
  pace jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bukku_nights enable row level security;
revoke all on table public.bukku_nights from public, anon, authenticated;
comment on table public.bukku_nights is 'The nightly Bukku read''s progress, one row a night (the agency''s date), so a retry carries on where the last run stopped; bukku-sync''s alone (BUKKU NIGHTLY RESUMED).';

/* Tonight's progress (`{}` before the night's first run) and the latest
   rate Bukku was measured to allow, on any night. */
create or replace function public.bukku_night_read(p_now timestamptz default now())
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'night', (p_now at time zone public.agency_tz())::date,
    'steps', coalesce((select n.steps from public.bukku_nights n
                        where n.night = (p_now at time zone public.agency_tz())::date), '{}'::jsonb),
    'pace', (select n.pace from public.bukku_nights n where n.pace is not null order by n.night desc limit 1));
$$;
revoke all on function public.bukku_night_read(timestamptz) from public, anon, authenticated;
grant execute on function public.bukku_night_read(timestamptz) to service_role;

/* Tonight's progress written whole; the pace kept where none is sent. */
create or replace function public.bukku_night_save(p_steps jsonb, p_pace jsonb default null, p_now timestamptz default now())
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_night date := (p_now at time zone public.agency_tz())::date;
begin
  if p_steps is null or jsonb_typeof(p_steps) <> 'object' then
    raise exception 'bukku_night_save: steps must be an object';
  end if;
  insert into public.bukku_nights as n (night, steps, pace, updated_at)
  values (v_night, p_steps, p_pace, now())
  on conflict (night) do update set steps = excluded.steps, pace = coalesce(excluded.pace, n.pace), updated_at = now();
  delete from public.bukku_nights n where n.night < v_night - 14;
end $$;
revoke all on function public.bukku_night_save(jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.bukku_night_save(jsonb, jsonb, timestamptz) to service_role;

-- END OF BUKKU NIGHTLY RESUMED ------------------------------------------------
select public.functions_tidy();
