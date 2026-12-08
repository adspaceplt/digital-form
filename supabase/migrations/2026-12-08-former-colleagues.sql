-- ===========================================================================
-- FORMER COLLEAGUES (2026-12-08)
-- ===========================================================================
-- WHY (QR, 8 Dec 2026: one record a person, never a second record): a
-- colleague who left was either Inactive (no different from a colleague
-- whose sign-in is only switched off) or Removed, and a past employee could
-- not be added at all, so an HR letter (a service or release letter) for
-- somebody who left before the portal had nobody to name. A colleague's
-- status is now one of Active, No access (still employed, sign-in off) and
-- Former, which carries the day they left.
-- LAYERS (DESIGN.md §7): identity (the status lives once, on the
-- colleague's own row: `team_members.left_on`, read with `active`; no flag
-- is copied anywhere else) and agency (a former colleague's namecard names
-- the agency and its contact from the profile, `agency()`).
-- WHAT IT CHANGES
--   * `team_members.left_on` (date): set, the colleague is Former and left
--     that day; empty, Active while `active`, else No access. Checked
--     `team_members_former_off` (a Former colleague is never active).
--     Granted to `authenticated` with the list's other columns.
--   * Backfilled from what stands: every removed colleague, and every
--     colleague set inactive whose access did not simply run out, takes
--     the Malaysian day of `removed_at`, else `inactive_at`, else their
--     last change. A colleague whose access date passed stays No access
--     (their date brings them back). `inactive_at`, `removed_at` and
--     `expired_at` are kept as they are.
--   * Trigger `team_members_former` (before insert or update): a removal
--     stamps the day it was made where no day is set; a system account is
--     never Former (`system-account`); a leaving day is never after today
--     (`future-date`); a Former colleague is never made active (`former`);
--     with a sign-in, `left_on` changes on an update only through the two
--     functions below (`former`). An insert may carry it: Team › Add member
--     adds a past employee as Former, with no invitation and no login.
--   * `team_member_set_former(p_member, p_left)`: Team Full Access, never
--     one's own row, a system account or the last admin; sets them Former
--     on the day given (today when none), or moves the day of one already
--     Former; filed `team.changed`. Their work is handed over first by the
--     page (`team_hand_over`), as Set inactive did.
--   * `team_member_reinstate(p_member)`: the way back. Clears the leaving
--     day (and a removal), and brings them back Active where they hold a
--     sign-in email and their access date has not passed, else No access;
--     refuses `not-former`, `erased` (their personal details were deleted),
--     `taken` (with the field another colleague now holds); filed
--     `team.changed`.
--   * `team_access_guard`: a removal may be cleared by Reinstate alone
--     (`adspace.reinstate`); an access date moved never brings a Former
--     colleague back.
--   * `namecard_get`: a Former colleague's key answers `former`, their name
--     and the agency's name, email, phone and website from the profile, and
--     nothing else of theirs (no position, mobile, email or short link);
--     an erased or system row still answers `not-found`.
--   * `link_resolve`: a Former colleague's card short link still opens
--     their card (now the notice), so a printed card is never a dead link.
-- ORDER: this file, then the pages. An open tab from before reads the
-- colleagues it read; Set inactive on it still writes `active` alone (No
-- access). Safe to run twice. Holds no drop or delete.
-- ROLLBACK: run `team_access_guard` (A REMOVAL STANDS), `namecard_get`
-- (NO SYSTEM ACCOUNT CHOSEN) and `link_resolve` (NAMECARD SHORT LINKS) from
-- their last migrations; then
--   drop trigger team_members_former on public.team_members;
--   drop function public.team_members_former();
--   drop function public.team_member_set_former(uuid, date);
--   drop function public.team_member_reinstate(uuid);
--   alter table public.team_members drop constraint team_members_former_off;
--   alter table public.team_members drop column left_on;
-- (the column holds the leaving days the backfill derived and any typed
-- since; `inactive_at` and `removed_at` still hold the first.)
-- ===========================================================================

-- FORMER COLLEAGUES ------------------------------------------------------------

alter table public.team_members add column if not exists left_on date;
grant select (left_on) on public.team_members to authenticated;

update public.team_members t
   set left_on = (coalesce(t.removed_at, t.inactive_at, t.updated_at, t.created_at) at time zone public.agency_tz())::date
 where t.left_on is null and not t.active and not coalesce(t.system, false)
   and (t.removed_at is not null or t.expired_at is null);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_members_former_off') then
    alter table public.team_members add constraint team_members_former_off check (left_on is null or not active);
  end if;
end $$;

create or replace function public.team_members_former()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was   date;
begin
  if tg_op = 'UPDATE' then v_was := old.left_on; end if;
  if new.removed_at is not null and new.left_on is null then
    new.left_on := (new.removed_at at time zone public.agency_tz())::date;
  end if;
  if new.left_on is not distinct from v_was then
    if new.left_on is not null and new.active then
      raise exception 'former' using hint = 'Reinstate a former colleague first.';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and coalesce(auth.jwt() ->> 'email', '') <> ''
     and coalesce(current_setting('adspace.former', true), '') <> 'on'
     and not (new.removed_at is not null and old.removed_at is null) then
    raise exception 'former' using hint = 'Set as Former or Reinstate from the colleague''s menu.';
  end if;
  if new.left_on is not null then
    if coalesce(new.system, false) then
      raise exception 'system-account' using hint = 'A system account is never a former colleague.';
    end if;
    if new.left_on > v_today then
      raise exception 'future-date' using hint = 'A leaving date is today or earlier.';
    end if;
    if new.active then
      raise exception 'former' using hint = 'Reinstate a former colleague first.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.team_members_former() from public, anon, authenticated;
create or replace trigger team_members_former before insert or update on public.team_members
  for each row execute function public.team_members_former();

create or replace function public.team_member_set_former(p_member uuid, p_left date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_m    public.team_members;
  v_left date := coalesce(p_left, (now() at time zone public.agency_tz())::date);
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_m from public.team_members x where x.id = p_member for update;
  if v_m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_m.id = me.id then return jsonb_build_object('error', 'own'); end if;
  if coalesce(v_m.system, false) then return jsonb_build_object('error', 'system-account'); end if;
  if v_left > (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'future-date'); end if;
  if v_m.left_on is not distinct from v_left then return jsonb_build_object('ok', true, 'left_on', v_left); end if;
  if (coalesce(v_m.is_admin, false) or v_m.role = 'admin') and v_m.active
     and not exists (select 1 from public.team_members x where x.id <> v_m.id and x.active
                       and (coalesce(x.is_admin, false) or x.role = 'admin')) then
    return jsonb_build_object('error', 'last-admin');
  end if;
  perform set_config('adspace.former', 'on', true);
  begin
    update public.team_members x set active = false, left_on = v_left where x.id = p_member;
  exception when others then
    perform set_config('adspace.former', 'off', true);
    return jsonb_build_object('error', case when sqlerrm in ('super-only', 'admin-only', 'removed', 'former') then sqlerrm else 'denied' end);
  end;
  perform set_config('adspace.former', 'off', true);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', v_m.name,
          case when v_m.left_on is null then 'Set as Former · left ' || public.register_day(v_left)
               else 'Leaving date: ' || public.register_day(v_m.left_on) || ' → ' || public.register_day(v_left) end);
  return jsonb_build_object('ok', true, 'left_on', v_left);
end $$;
revoke all on function public.team_member_set_former(uuid, date) from public, anon;
grant execute on function public.team_member_set_former(uuid, date) to authenticated;

create or replace function public.team_member_reinstate(p_member uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_m   public.team_members;
  v_on  boolean;
  v_ends timestamptz;
begin
  if me.id is null or not public.allowed('team', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_m from public.team_members x where x.id = p_member for update;
  if v_m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(v_m.system, false) then return jsonb_build_object('error', 'system-account'); end if;
  if v_m.left_on is null then return jsonb_build_object('error', 'not-former'); end if;
  if v_m.erased_at is not null then return jsonb_build_object('error', 'erased'); end if;
  if v_m.removed_at is not null then
    if exists (select 1 from public.team_members x where x.id <> v_m.id and x.removed_at is null
                 and lower(x.name) = lower(v_m.name)) then
      return jsonb_build_object('error', 'taken', 'field', 'name');
    end if;
    if v_m.email is not null and exists (select 1 from public.team_members x where x.id <> v_m.id and x.removed_at is null
                 and lower(x.email) = lower(v_m.email)) then
      return jsonb_build_object('error', 'taken', 'field', 'email');
    end if;
    if coalesce(v_m.staff_code, '') <> '' and exists (select 1 from public.team_members x where x.id <> v_m.id
                 and x.removed_at is null and x.staff_code = v_m.staff_code) then
      return jsonb_build_object('error', 'taken', 'field', 'staff_code');
    end if;
  end if;
  v_ends := public.team_access_ends(v_m.access_until, v_m.access_until_time);
  v_on := v_m.email is not null and (v_ends is null or v_ends > now());
  perform set_config('adspace.former', 'on', true);
  perform set_config('adspace.reinstate', 'on', true);
  begin
    update public.team_members x
       set left_on = null, removed_at = null, active = v_on
     where x.id = p_member;
  exception when others then
    perform set_config('adspace.former', 'off', true);
    perform set_config('adspace.reinstate', 'off', true);
    return jsonb_build_object('error', case when sqlerrm in ('super-only', 'admin-only', 'removed', 'former') then sqlerrm else 'denied' end);
  end;
  perform set_config('adspace.former', 'off', true);
  perform set_config('adspace.reinstate', 'off', true);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', v_m.name,
          'Reinstated · ' || case when v_on then 'Active' else 'No access' end);
  return jsonb_build_object('ok', true, 'active', v_on);
end $$;
revoke all on function public.team_member_reinstate(uuid) from public, anon;
grant execute on function public.team_member_reinstate(uuid) to authenticated;

create or replace function public.team_access_guard()
returns trigger language plpgsql as $$
declare
  who text := lower(coalesce(auth.jwt() ->> 'email', ''));
  ends timestamptz := public.team_access_ends(new.access_until, new.access_until_time);
  moved boolean := new.access_until is distinct from old.access_until
                   or new.access_until_time is distinct from old.access_until_time;
  back boolean := coalesce(current_setting('adspace.reinstate', true), '') = 'on';
begin
  /* A removal and an erasure are kept once made (2026-10-18): with a
     sign-in neither is taken back or moved, but a removal by Reinstate
     (`team_member_reinstate`, 2026-12-08); the removal function only ever
     sets them from empty. */
  if who <> '' and ((old.removed_at is not null and new.removed_at is distinct from old.removed_at and not back)
                 or (old.erased_at is not null and new.erased_at is distinct from old.erased_at)) then
    raise exception 'removed' using hint = 'A removed colleague comes back by Reinstate.';
  end if;
  if moved and who <> '' and old.auth_user_id = auth.uid() then
    raise exception 'own-expiry' using hint = 'Another admin sets your access date.';
  end if;
  if new.active and not old.active and new.removed_at is not null then
    raise exception 'removed' using hint = 'A removed colleague comes back by Reinstate.';
  end if;
  if new.active and not old.active then
    if ends is not null and ends <= now() then
      raise exception 'expired-date' using hint = 'Move the access date first.';
    end if;
    new.expired_at := null;
  elsif old.expired_at is not null and moved and new.removed_at is null and new.left_on is null
        and (ends is null or ends > now()) then
    new.active := true;
    new.expired_at := null;
  end if;
  return new;
end $$;
create or replace trigger team_access_guard before update on public.team_members
  for each row execute function public.team_access_guard();

create or replace function public.namecard_get(p_key text)
returns jsonb language sql security definer stable set search_path = public as $$
  select coalesce((
    select case when t.active and t.card_on and t.removed_at is null then
             jsonb_build_object(
               'name', t.name,
               'designation', t.designation,
               'mobile', case when t.card_mobile then nullif(btrim(coalesce(t.mobile, '')), '') end,
               'email', lower(t.email),
               'slug', t.card_slug)
           /* A former colleague's card names them and the agency alone
              (2026-12-08): nothing else of theirs. */
           when t.left_on is not null and t.erased_at is null then
             jsonb_build_object(
               'former', true,
               'name', t.name,
               'agency', jsonb_build_object(
                 'name', public.agency('trading_name'),
                 'email', public.agency('email'),
                 'phone', public.agency('phone'),
                 'website', public.agency('website'))) end
      from public.team_members t
     where t.card_key = lower(btrim(coalesce(p_key, ''))) and not coalesce(t.system, false)
       and ((t.active and t.card_on and t.removed_at is null) or (t.left_on is not null and t.erased_at is null))
     limit 1), jsonb_build_object('error', 'not-found'))
$$;
grant execute on function public.namecard_get(text) to anon, authenticated;

create or replace function public.link_resolve(p_slug text, p_qr text default null)
returns table (url text, state text)
language plpgsql security definer stable set search_path = public as $$
declare
  v_slug   text := lower(btrim(coalesce(p_slug, '')));
  v_code   text := lower(btrim(coalesce(p_qr, '')));
  v_target text;
  v_live   boolean;
begin
  if v_slug = '' then
    return query select null::text, 'missing'::text;
    return;
  end if;

  select l.target_url, l.active into v_target, v_live
    from public.links l
   where l.slug = v_slug;

  if v_target is null then
    -- A colleague's namecard, while they are active and the card is on, or
    -- once they are Former (the card then says they have left).
    select 'https://' || public.agency('portal_domain') || '/card/?k=' || t.card_key into v_target
      from public.team_members t
     where t.card_slug = v_slug and t.card_key is not null and not coalesce(t.system, false)
       and ((t.active and t.card_on) or (t.left_on is not null and t.erased_at is null));
    if v_target is null then
      return query select null::text, 'missing'::text;
      return;
    end if;
    return query select v_target, 'ok'::text;
    return;
  end if;
  if not v_live then
    return query select null::text, 'paused'::text;
    return;
  end if;

  -- A scan carries its code; a typed link does not, and is never turned away
  -- by one. A code that belongs to another slug is as revoked as a dead one.
  if v_code <> '' and not exists (
       select 1 from public.link_qrs q
        where q.code = v_code and q.slug = v_slug and q.active) then
    return query select null::text, 'revoked'::text;
    return;
  end if;

  return query select v_target, 'ok'::text;
end $$;
revoke all on function public.link_resolve(text, text) from public;
grant execute on function public.link_resolve(text, text) to anon, authenticated;

-- END OF FORMER COLLEAGUES -------------------------------------------------------
select public.functions_tidy();
