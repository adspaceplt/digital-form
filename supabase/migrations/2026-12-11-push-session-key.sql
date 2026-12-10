-- ===========================================================================
-- PUSH SESSION KEY (guards train, 2026-12-11)
-- ===========================================================================
-- WHY: `push_subscriptions.session_id` (#1887) names the auth session a
-- colleague's device was turned on under, but held no foreign key, so
-- `idguard` counted it as a uuid naming nothing (DESIGN.md §7, layer 1).
--
-- WHAT IT CHANGES
--   * `push_subscriptions.session_id` references `auth.sessions (id)` on
--     delete cascade (a device's notifications cannot stand once the
--     sign-in they were turned on under ends), added `not valid` and
--     validated where every row names a session or none.
--   * An index on the column, for the cascade.
--   * `auth_sessions_push_end` stays as it is: it also ends every device of
--     a colleague once no sign-in of theirs is left.
--
-- ORDER: this file alone; no page or function changes. Safe to run twice.
-- ROLLBACK:
--   alter table public.push_subscriptions drop constraint if exists push_subscriptions_session_id_fkey;
--   drop index if exists public.push_subscriptions_session_idx;
--   comment on column public.push_subscriptions.session_id is 'external: the auth session a colleague''s device was turned on under; its end ends the device.';
-- ===========================================================================

-- PUSH SESSION KEY -----------------------------------------------------------

comment on column public.push_subscriptions.session_id is
  'the auth session a colleague''s device was turned on under; its end ends the device (on delete cascade).';
create index if not exists push_subscriptions_session_idx
  on public.push_subscriptions (session_id) where session_id is not null;
alter table public.push_subscriptions drop constraint if exists push_subscriptions_session_id_fkey;
alter table public.push_subscriptions add constraint push_subscriptions_session_id_fkey
  foreign key (session_id) references auth.sessions (id) on delete cascade not valid;

do $psk$
begin
  if not exists (select 1 from public.push_subscriptions s
                  where s.session_id is not null
                    and not exists (select 1 from auth.sessions x where x.id = s.session_id)) then
    alter table public.push_subscriptions validate constraint push_subscriptions_session_id_fkey;
  end if;
end $psk$;

-- END OF PUSH SESSION KEY ---------------------------------------------------
