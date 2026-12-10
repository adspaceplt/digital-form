-- ACCESS AND SIGN-IN HOLDS (2026-12-10): what a colleague holds ends with
-- the record that gave it, and a colleague's own exceptions are an admin's
--
-- WHY (whole-portal security audit of 10 Dec, medium; QR approved fixing them):
--   * Duties handed over raised the receiver's levels for as long as the
--     hand-over stood; a hand-over removed with its colleague left them raised.
--   * A colleague at Team Manage could write exceptions directly, beside the
--     admin's own exception setter.
--   * The overseas hold read the country of the request the database met,
--     which on an edge function's call is the function's own.
--   * Signing a colleague out ended their sessions alone.
--   * ops_log, an internal writer, was granted where the schema defines it.
--
-- WHAT:
--   * access_handovers_gone: a hand-over still running that is deleted, by
--     any path (a colleague deleted permanently, either side), composes its
--     receiver's access again at once. Nothing a hand-over gave outlives it.
--   * team_admin_guard: exceptions (`access_plus`) change only through an
--     admin; a placement into a role (team_member_place) may keep or drop a
--     colleague's exceptions, never add or raise one, and never on the
--     caller's own record.
--   * request_country(): the caller's country an edge function relays beside
--     the relay secret (`x-adspace-country`, request_relayed) comes first;
--     every other call reads Cloudflare's header as before.
--   * team_session_end, team_sessions_end_all: the colleague's passkeys (and
--     any other second factor Supabase Auth holds) go with their sessions,
--     so the email is the only way back in; the Activity line says so.
--   * ops_log is closed to public, anon and authenticated where it stands.
--
-- ORDER: pages first (the sign-out questions name the passkeys), then this
-- file, then the edge functions that relay the caller's country (any order
-- among them). An open tab meets nothing new: its calls answer as before;
-- a function deployed before this file relays a header nothing reads yet.
-- Safe to run twice.
--
-- ROLLBACK:
--   drop trigger if exists access_handovers_gone on public.access_handovers;
--   drop function if exists public.access_handovers_gone();
--   restate team_admin_guard, request_country, team_session_end and
--   team_sessions_end_all from their definitions before this file
--   (git show 7c8605a:supabase/schema.sql); ops_log stays closed.

create or replace function public.request_country()
returns text
language plpgsql stable set search_path = public as $$
declare
  h json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
begin
  /* The relayed country is asked only beside the relay header, so a
     browser's call reads Cloudflare's header and nothing more. */
  return upper(left(coalesce(
           case when nullif(h ->> 'x-adspace-relay', '') is not null then public.request_relayed('country') end,
           nullif(btrim(h ->> 'cf-ipcountry'), ''), ''), 2));
end $$;
revoke all on function public.request_country() from public, anon, authenticated;

create or replace function public.team_admin_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  who      text := lower(coalesce(auth.jwt() ->> 'email', ''));
  was      boolean;
  will     boolean;
  v_new    jsonb;
  v_old    jsonb;
begin
  if who = '' or pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op <> 'INSERT' then was := coalesce(old.is_admin, false) or old.role = 'admin'; end if;
  if tg_op <> 'DELETE' then
    will := new.role = 'admin'
         or exists (select 1 from public.team_roles r where r.slug = new.role and r.is_admin);
  end if;
  /* Making or removing an admin is the super admin's alone; its own row
     is `team_members_system_guard`'s. */
  if not public.team_super_ok() and not (tg_op <> 'INSERT' and coalesce(old.system, false)) then
    if tg_op = 'DELETE' and was then
      raise exception 'super-only' using errcode = '42501', hint = 'Only the super admin removes an admin.';
    end if;
    if tg_op <> 'DELETE' and will and not coalesce(was, false) then
      raise exception 'super-only' using errcode = '42501', hint = 'Only the super admin makes a colleague admin.';
    end if;
    if tg_op = 'UPDATE' and was and (
         new.role is distinct from old.role
      or new.is_admin is distinct from old.is_admin
      or new.active is distinct from old.active
      or new.removed_at is distinct from old.removed_at) then
      raise exception 'super-only' using errcode = '42501', hint = 'Only the super admin changes an admin.';
    end if;
  end if;
  if public.allowed('admin') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if was then
      raise exception 'admin-only' using errcode = '42501', hint = 'Only an admin removes an admin.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.role is distinct from old.role and old.auth_user_id = auth.uid() then
    raise exception 'admin-only' using errcode = '42501', hint = 'Only an admin changes your own group.';
  end if;
  /* A colleague's exceptions are an admin's (team_member_exception_set): a
     placement into a role keeps or drops them, never adds or raises one,
     and never on the caller's own record. Read through to_jsonb, so a
     database without the column stands. */
  v_new := coalesce(to_jsonb(new) -> 'access_plus', '{}'::jsonb);
  v_old := case when tg_op = 'UPDATE' then coalesce(to_jsonb(old) -> 'access_plus', '{}'::jsonb) else '{}'::jsonb end;
  if v_new is distinct from v_old
     and (tg_op = 'INSERT' or old.auth_user_id = auth.uid() or not (v_new <@ v_old)) then
    raise exception 'admin-only' using errcode = '42501', hint = 'Only an admin changes a colleague''s exceptions.';
  end if;
  if will and not coalesce(was, false) then
    raise exception 'admin-only' using errcode = '42501', hint = 'Only an admin makes a colleague admin.';
  end if;
  if tg_op = 'UPDATE' and was and (
       new.role is distinct from old.role
    or new.is_admin is distinct from old.is_admin
    or new.access is distinct from old.access
    or new.access_until is distinct from old.access_until
    or new.access_until_time is distinct from old.access_until_time
    or new.active is distinct from old.active
    or new.removed_at is distinct from old.removed_at
    or lower(new.email) is distinct from lower(old.email)) then
    raise exception 'admin-only' using errcode = '42501', hint = 'Only an admin changes an admin.';
  end if;
  return new;
end $$;
revoke all on function public.team_admin_guard() from public, anon, authenticated;

/* A hand-over still running that goes, by any path, takes what it gave
   with it: its receiver composes again. */
create or replace function public.access_handovers_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.team_members x set access_plus = x.access_plus where x.id = old.to_id;
  return null;
end $$;
revoke all on function public.access_handovers_gone() from public, anon, authenticated;
drop trigger if exists access_handovers_gone on public.access_handovers;
create trigger access_handovers_gone after delete on public.access_handovers
  for each row when (old.ended_at is null) execute function public.access_handovers_gone();

create or replace function public.team_session_end(p_id uuid, p_session uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  m      public.team_members;
  v_dev  text;
  v_pk   integer := 0;
begin
  if me.id is null or not public.ops_granted('team.sessions', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members t where t.id = p_id and t.erased_at is null;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(m.system, false) and m.id <> me.id then return jsonb_build_object('error', 'system-account'); end if;
  -- An admin's devices are an admin's to sign out (MINOR ABUSE PATHS HELD).
  if m.is_admin and not me.is_admin then return jsonb_build_object('error', 'admin-only'); end if;
  if p_session::text = coalesce(auth.jwt() ->> 'session_id', '') then return jsonb_build_object('error', 'own-session'); end if;
  select public.session_device(s.user_agent) into v_dev
    from auth.sessions s
   where s.id = p_session and s.user_id = m.auth_user_id;
  if v_dev is null then return jsonb_build_object('error', 'not-found'); end if;
  delete from auth.sessions s where s.id = p_session;
  v_pk := public.team_second_factors_end(m.auth_user_id);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Signed-in devices',
          m.name || ' was signed out on ' || v_dev || ' (' || left(p_session::text, 6) || ')'
          || case when v_pk > 0 then ', and their passkeys were removed.' else '.' end);
  return jsonb_build_object('ok', true, 'passkeys', v_pk);
end $$;
revoke all on function public.team_session_end(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_session_end(uuid, uuid) to authenticated;

create or replace function public.team_sessions_end_all(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me   public.team_members := public.ops_me();
  m    public.team_members;
  v_n  integer := 0;
  v_pk integer := 0;
begin
  if me.id is null or not public.ops_granted('team.sessions', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.team_members t where t.id = p_id and t.erased_at is null;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if m.id = me.id or m.auth_user_id = me.auth_user_id then return jsonb_build_object('error', 'own-account'); end if;
  if coalesce(m.system, false) then return jsonb_build_object('error', 'system-account'); end if;
  if m.is_admin and not me.is_admin then return jsonb_build_object('error', 'admin-only'); end if;
  delete from auth.sessions s
   where s.user_id = m.auth_user_id;
  get diagnostics v_n = row_count;
  v_pk := public.team_second_factors_end(m.auth_user_id);
  if v_n = 0 and v_pk = 0 then return jsonb_build_object('error', 'none'); end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Signed-in devices',
          m.name || ' was signed out on ' || v_n || case when v_n = 1 then ' device' else ' devices' end
          || case when v_pk > 0 then ', and their passkeys were removed.' else '.' end);
  return jsonb_build_object('ok', true, 'ended', v_n, 'passkeys', v_pk);
end $$;
revoke all on function public.team_sessions_end_all(uuid) from public, anon, authenticated;
grant execute on function public.team_sessions_end_all(uuid) to authenticated;

/* A login's passkeys and any other second factor Supabase Auth holds, ended
   with its sessions; asked by name, so a database without Auth's tables
   stands. Answers how many passkeys went. */
create or replace function public.team_second_factors_end(p_user uuid)
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v_n integer := 0;
begin
  if p_user is null then return 0; end if;
  if to_regclass('auth.webauthn_credentials') is not null then
    execute 'delete from auth.webauthn_credentials w where w.user_id = $1' using p_user;
    get diagnostics v_n = row_count;
  end if;
  if to_regclass('auth.mfa_factors') is not null then
    execute 'delete from auth.mfa_factors f where f.user_id = $1' using p_user;
  end if;
  return v_n;
end $$;
revoke all on function public.team_second_factors_end(uuid) from public, anon, authenticated;

revoke all on function public.ops_log(uuid, text, jsonb, jsonb, jsonb) from public, anon, authenticated;

select public.functions_tidy();
