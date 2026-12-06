-- ===========================================================================
-- SCAN PERMISSION — taking shared equipment out and back at /scan/ is a
-- permission a group holds (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, relayed by the coordinator): /scan/ answered any active
-- colleague. Who may take shared equipment out and back is now set in Team
-- access, a group at a time, as every other permission is.
-- LAYERS (DESIGN.md §7): identity (the caller by `auth.uid()` through
-- `ops_granted`); no new table, value or word.
-- WHAT IT CHANGES
--   * `team.scan`, a granted part (`access_keys`, tier granted): an admin's
--     by itself, a group's once set, Edit alone offered (Team access ›
--     Admin tools › Team: Scan shared equipment).
--   * Every group standing when the part is first added holds it at Edit,
--     so nobody who scans today loses it: the key's row and the groups'
--     levels are written together, once, while the key is new (a re-run
--     finds the key and seeds nothing, so a group an admin turned off
--     stays off). `team_role_sync` carries each group's level onto its
--     colleagues.
--   * `scan_me()` asks `ops_granted('team.scan', 'work')` beside what it
--     asked (an active colleague, no shared account), so `scan_read`,
--     `scan_take`, `scan_return` and `scan_undo` refuse `denied` without it,
--     and /scan/ draws its lock cover.
-- ORDER: this file, then the pages. An open console tab from before draws
-- no Scan glyph and no Scan row in Team access; /scan/ reads `denied` as it
-- always has, for a colleague without the part.
-- ROLLBACK: run `scan_me` from RELEASE 1B (2026-12-05-assets-loans.sql);
-- update public.team_roles set access = access - 'team.scan' where access ? 'team.scan';
-- delete from public.access_keys where key = 'team.scan';
-- Safe to run twice.
-- ===========================================================================

-- SCAN PERMISSION ---------------------------------------------------------------

do $$
begin
  if not exists (select 1 from public.access_keys where key = 'team.scan') then
    insert into public.access_keys (key, tier, label) values ('team.scan', 'granted', 'team.scan');
    update public.team_roles set access = coalesce(access, '{}'::jsonb) || '{"team.scan": "work"}'::jsonb
     where not coalesce(is_admin, false) and slug <> 'admin';
  end if;
end $$;

/* The colleague scanning: an active colleague holding Scan shared
   equipment, never a shared account. */
create or replace function public.scan_me()
returns public.team_members language sql stable security definer set search_path = public as $$
  select t.* from public.team_members t
   where t.id = (public.ops_me()).id and not coalesce(t.system, false) and t.removed_at is null
     and public.ops_granted('team.scan', 'work')
$$;
revoke all on function public.scan_me() from public, anon, authenticated;

-- END OF SCAN PERMISSION ---------------------------------------------------------
