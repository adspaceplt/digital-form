-- ===========================================================================
-- LAST SIGN-IN — the account's sign-in before this one (2026-11-29)
-- ===========================================================================
-- WHY: the user, 2026-11-29 ("1&2, no need history"): the console's
-- account menu and the client portal's Portal access say when this account
-- last signed in, how and on what, so a person can spot a sign-in that was
-- not theirs. Only the latest sign-in is kept: no history, no address, no
-- place (PDPA 2010).
-- WHAT IT CHANGES
--   * `signin_last`: one row a login (`user_id`, foreign key to auth.users,
--     on delete cascade: removed with the login), the newest sign-in (its
--     session, time, method, browser and system) and the one before it.
--     RLS on, no policy, no grant: read and written by the two functions.
--   * `signin_note(p_method, p_device)`: the caller's sign-in, by
--     `auth.uid()`, written by the page right after a sign-in succeeds
--     (`passkey`, `code`, `link`; `bad-method` else). The row standing is
--     moved to the previous columns before the new one is saved; a second
--     note from the same session writes nothing.
--   * `signin_previous()`: the latest sign-in other than this session's
--     (the newest where it is another session's, else the one before it):
--     `{at, method, device}`, or `{}` where there is none.
-- ORDER: this file, then the pages (an old tab never calls either; a page
--   before this file meets PGRST202, which it ignores and draws no line).
-- ROLLBACK: `drop function public.signin_previous(); drop function
--   public.signin_note(text, text); drop table public.signin_last;`.
--   Safe to run twice.
-- ===========================================================================

-- LAST SIGN-IN ---------------------------------------------------------------

create table if not exists public.signin_last (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  session_id  text,
  at          timestamptz not null default now(),
  method      text not null check (method in ('passkey', 'code', 'link')),
  device      text check (char_length(device) <= 60),
  prev_at     timestamptz,
  prev_method text check (prev_method in ('passkey', 'code', 'link')),
  prev_device text check (char_length(prev_device) <= 60)
);
alter table public.signin_last enable row level security;
revoke all on table public.signin_last from public, anon, authenticated;

create or replace function public.signin_note(p_method text, p_device text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_sid text := nullif(auth.jwt() ->> 'session_id', '');
  v_dev text := nullif(btrim(left(regexp_replace(coalesce(p_device, ''), '[^A-Za-z0-9 .]', '', 'g'), 60)), '');
begin
  if v_uid is null then return jsonb_build_object('error', 'denied'); end if;
  if p_method is null or p_method not in ('passkey', 'code', 'link') then
    return jsonb_build_object('error', 'bad-method');
  end if;
  insert into public.signin_last as s (user_id, session_id, at, method, device)
  values (v_uid, v_sid, now(), p_method, v_dev)
  on conflict (user_id) do update
     set prev_at = s.at, prev_method = s.method, prev_device = s.device,
         session_id = excluded.session_id, at = excluded.at,
         method = excluded.method, device = excluded.device
   where excluded.session_id is null or s.session_id is distinct from excluded.session_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.signin_note(text, text) from public, anon;
grant execute on function public.signin_note(text, text) to authenticated;

create or replace function public.signin_previous()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_sid text := nullif(auth.jwt() ->> 'session_id', '');
  r public.signin_last;
begin
  if v_uid is null then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.signin_last x where x.user_id = v_uid;
  if r.user_id is null then return '{}'::jsonb; end if;
  if v_sid is null or r.session_id is distinct from v_sid then
    return jsonb_build_object('at', r.at, 'method', r.method, 'device', r.device);
  end if;
  if r.prev_at is null then return '{}'::jsonb; end if;
  return jsonb_build_object('at', r.prev_at, 'method', r.prev_method, 'device', r.prev_device);
end $$;
revoke all on function public.signin_previous() from public, anon;
grant execute on function public.signin_previous() to authenticated;

-- END OF LAST SIGN-IN --------------------------------------------------------

select public.functions_tidy();
