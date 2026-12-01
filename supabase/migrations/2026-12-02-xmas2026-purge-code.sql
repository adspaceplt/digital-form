-- ===========================================================================
-- XMAS2026 DELETE EVENT DATA ASKS FOR THE MASTER CODE (2026-12-02)
-- ===========================================================================
-- WHY: the user, 1 Dec: "before deleting, it has to enter the code" (the
-- portal's master code, Personnel's and Performance's).
--
-- WHAT IT CHANGES, in the schema `xmas2026`:
--   * `purge_unlock(p_code)`: the event admin's; checks the master code
--     (`app_secrets` `perf_code`, five tries then 15 minutes locked, the
--     same count as Personnel's) and answers a pass for 15 minutes
--     (`perf_unlocks`), or `no-code`, `wrong-code` with `left`, `locked`.
--   * `purge()` goes; `purge(p_token)` takes the pass once, else answers
--     `code-needed` and deletes nothing.
--
-- ORDER: the host page first (a new page meets no `purge_unlock` and deletes
-- nothing), then this file. An old host tab left open after this file
-- would empty the files and then meet no `purge()`: reload the host page.
-- Safe to run twice.
-- ROLLBACK: run `xmas2026.purge()` as R4 (the drawing numbers) left it
-- (it also empties `seen`) and its grant again, then
--   drop function if exists xmas2026.purge(text), xmas2026.purge_unlock(text);
-- and reload the host page from the commit before this one.
-- ===========================================================================

/* Delete event data asks for the portal's master code (the user,
   2026-12-01): `purge_unlock(p_code)` checks it as Personnel does (five
   tries, then 15 minutes locked, one count per colleague) and answers a
   pass for 15 minutes; the host page empties the files, then `purge(p_token)`
   takes the pass, once, before a row goes. */
create or replace function xmas2026.purge_unlock(p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public, extensions as $$
declare
  m public.team_members; h text; a public.perf_attempts; tok text; f integer;
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  m := public.ops_me();
  select value into h from public.app_secrets where key = 'perf_code';
  if coalesce(h, '') = '' then return jsonb_build_object('error', 'no-code'); end if;
  insert into public.perf_attempts (team_member_id, failures) values (m.id, 0)
  on conflict (team_member_id) do nothing;
  select * into a from public.perf_attempts where team_member_id = m.id for update;
  if a.locked_until > now() then return jsonb_build_object('error', 'locked', 'until', a.locked_until); end if;
  if crypt(coalesce(p_code, ''), h) <> h then
    f := case when a.locked_until is not null then 1 else coalesce(a.failures, 0) + 1 end;
    update public.perf_attempts set failures = f, locked_until = case when f >= 5 then now() + interval '15 minutes' end
     where team_member_id = m.id;
    if f >= 5 then return jsonb_build_object('error', 'locked', 'until', now() + interval '15 minutes'); end if;
    return jsonb_build_object('error', 'wrong-code', 'left', 5 - f);
  end if;
  update public.perf_attempts set failures = 0, locked_until = null where team_member_id = m.id;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.perf_unlocks (token_hash, team_member_id, expires_at)
  values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), m.id, now() + interval '15 minutes');
  return jsonb_build_object('token', tok);
end $$;

/* Delete event data, the event admin's, with the master code's pass:
   every drawing, phone, name and email, the draws, the tries and the
   tree. The host page removes the files through the Storage API first. */
drop function if exists xmas2026.purge();
create or replace function xmas2026.purge(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare n integer;
begin
  if not xmas2026.host_ok() or not public.allowed('admin') then return jsonb_build_object('error', 'denied'); end if;
  delete from public.perf_unlocks u
   where u.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and u.team_member_id = (public.ops_me()).id and u.expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('error', 'code-needed'); end if;
  update xmas2026.event e set tree = '{}', top_since = null, moved_at = null, reveal_at = null, winner_id = null,
         beat_at = null, top_at = null, pinned_id = null, pinned_until = null,
         intake = 'paused', test_mode = false, last_arrival = null, music = '{"tracks": [], "shuffle": true}', cmd = null, updated_at = now() where e.id = 1;
  delete from xmas2026.top_log l where l.id is not null;
  delete from xmas2026.drawings d where d.id is not null;
  delete from xmas2026.people p where p.id is not null;
  delete from xmas2026.tries t where t.at is not null;
  delete from xmas2026.seen s where s.device is not null;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function xmas2026.purge_unlock(text), xmas2026.purge(text) from public, anon;
grant execute on function xmas2026.purge_unlock(text), xmas2026.purge(text) to authenticated;

select public.functions_tidy();
