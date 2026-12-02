-- ===========================================================================
-- PASSKEYS ON TEAM, AND THE REMINDER AFTER SIGN-IN (2026-12-02)
-- ===========================================================================
-- WHY (the user, 2 Dec: "ok build"): an admin could not see who still signs
-- in by email alone, and the offer to add a passkey came once per browser,
-- so a colleague who pressed Not now on one device was never asked again.
--
-- WHAT IT ADDS
--   * `team_passkeys()`: each colleague's passkey count (`member_id`,
--     `passkeys`), read from `auth.webauthn_credentials` by `user_id =
--     team_members.auth_user_id`. Counts alone, never a credential's data.
--     Team at View or above; anyone else is refused `denied`. Where the
--     auth table is absent (passkeys not switched on) every count is 0.
--   * `passkey_reminders` (an account's "Don't ask again": `auth_user_id`,
--     `off_at`): RLS on, no policy, no grant; written and read by the two
--     functions below alone.
--   * `passkey_reminder()`: whether to remind the caller ({ ask }): false
--     for a system (shared) account, a login the team does not hold, one
--     that said Don't ask again, or one holding a passkey.
--   * `passkey_reminder_off()`: the caller's Don't ask again, kept for the
--     account on every device.
--
-- ORDER: this file, then the pages. A new page before this file: the
-- Passkeys column reads Not available and no reminder is shown (a missing
-- function is answered as none). An old open tab after it: unchanged (it
-- asks none of the three).
--
-- Safe to run twice.
-- ROLLBACK:
--   drop function if exists public.passkey_reminder_off();
--   drop function if exists public.passkey_reminder();
--   drop function if exists public.team_passkeys();
--   drop table if exists public.passkey_reminders;
-- ===========================================================================

create table if not exists public.passkey_reminders (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  off_at       timestamptz not null default now()
);
alter table public.passkey_reminders enable row level security;
revoke all on table public.passkey_reminders from public, anon, authenticated;

/* A count a colleague, from the auth server's own table, read by
   `user_id`; never a credential's id, name, key or dates. */
create or replace function public.team_passkeys()
returns table (member_id uuid, passkeys integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.allowed('team', 'view') then
    raise exception 'denied' using hint = 'Team at View or above.';
  end if;
  if to_regclass('auth.webauthn_credentials') is null then
    return query select t.id, 0 from public.team_members t;
    return;
  end if;
  return query execute
    'select t.id, coalesce((select count(*)::integer from auth.webauthn_credentials w
                             where w.user_id = t.auth_user_id), 0)
       from public.team_members t';
end $$;
revoke all on function public.team_passkeys() from public, anon, authenticated;
grant execute on function public.team_passkeys() to authenticated;

/* Whether the signed-in colleague is reminded to add a passkey. */
create or replace function public.passkey_reminder()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members;
  v_n integer := 0;
begin
  if auth.uid() is null then return jsonb_build_object('ask', false); end if;
  select * into me from public.team_members t
   where t.auth_user_id = auth.uid() and t.active and t.removed_at is null;
  if me.id is null or me.system then return jsonb_build_object('ask', false); end if;
  if exists (select 1 from public.passkey_reminders r where r.auth_user_id = auth.uid()) then
    return jsonb_build_object('ask', false);
  end if;
  if to_regclass('auth.webauthn_credentials') is not null then
    execute 'select count(*)::integer from auth.webauthn_credentials w where w.user_id = $1'
      into v_n using auth.uid();
  end if;
  return jsonb_build_object('ask', v_n = 0);
end $$;
revoke all on function public.passkey_reminder() from public, anon, authenticated;
grant execute on function public.passkey_reminder() to authenticated;

/* Don't ask again: kept for the account, so it holds on every device. */
create or replace function public.passkey_reminder_off()
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.team_members t where t.auth_user_id = auth.uid()) then
    return jsonb_build_object('error', 'denied');
  end if;
  insert into public.passkey_reminders (auth_user_id) values (auth.uid())
  on conflict (auth_user_id) do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.passkey_reminder_off() from public, anon, authenticated;
grant execute on function public.passkey_reminder_off() to authenticated;

select public.functions_tidy();
