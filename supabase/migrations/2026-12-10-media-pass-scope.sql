-- ===========================================================================
-- MEDIA PASS: A COLLEAGUE'S PASS FOLLOWS THEIR CLIENT SCOPE (2026-12-10)
-- ===========================================================================
-- WHY (QR, 10 Dec 2026; security lows I, L6): a colleague's media pass
-- opened every client's files under content/, whatever their client scope
-- or section access, while an upload was already held to both. QR's
-- reading: the pass follows each colleague's existing client scope.
-- Colleagues at every client keep the whole of content/; a colleague held
-- to their own clients opens those clients' folders alone.
--
-- WHAT CHANGED
--   * `media_pass_folders(p_want text[])`, asked by `media-pass` as the
--     caller, answers the folders a colleague's pass covers:
--       - not on the team (`is_team()`): `{ error: 'not-team' }`;
--       - an admin, or a colleague at every client (`client_scope` 'all')
--         holding View in a section that shows client files (clients,
--         review, campaigns, reports, scripts, ops): `{ all: true }`, the
--         whole of content/ as before;
--       - otherwise `{ all: false, folders: [...] }`: the agency's own
--         folder (`content/agency/`, the company chop every document
--         prints), then, where a content section is held, each client the
--         colleague's scope reaches (`client_scope_ok`, the one rule every
--         policy asks), newest first, and those clients' bookings that hold
--         drafts (`content/creator/{option}/`), forty folders at most. A
--         folder the page names in `p_want` (a file that would not open)
--         comes first when the same rule reaches it, so a colleague with
--         more than forty folders still opens any file they may see.
--
-- ORDER: this file first, then `media-pass`, then the pages. Until the
-- function is deployed nothing asks this; a function deployed before this
-- file refuses a scoped colleague's pass rather than widening it.
--
-- Safe to run twice. Rollback:
--   drop function if exists public.media_pass_folders(text[]);
--   (and redeploy the `media-pass` before this release)
-- ===========================================================================

create or replace function public.media_pass_folders(p_want text[] default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t public.team_members;
  v_cap constant int := 40;
  v_out text[] := array['content/agency/'];
  v_seen boolean := false;
  v_s text;
  v_w text;
  v_id uuid;
  v_kind text;
begin
  if not public.is_team() then return jsonb_build_object('error', 'not-team'); end if;
  select * into t from public.team_members x where x.auth_user_id = auth.uid() and x.active limit 1;
  foreach v_s in array array['clients', 'review', 'campaigns', 'reports', 'scripts', 'ops'] loop
    if public.allowed(v_s, 'view') then v_seen := true; exit; end if;
  end loop;
  if t.is_admin or t.role = 'admin' or (v_seen and coalesce(t.client_scope, 'all') = 'all') then
    return jsonb_build_object('all', true);
  end if;
  if not v_seen then return jsonb_build_object('all', false, 'folders', to_jsonb(v_out)); end if;
  /* A folder the page asked for, where the rule reaches it. */
  foreach v_w in array coalesce(p_want, array[]::text[]) loop
    exit when cardinality(v_out) >= v_cap;
    v_kind := case when v_w ~ '^content/creator/[0-9a-f-]{36}/$' then 'option'
                   when v_w ~ '^content/[0-9a-f-]{36}/$' then 'client' end;
    continue when v_kind is null or v_w = any(v_out);
    begin
      v_id := substring(v_w from '([0-9a-f-]{36})/$')::uuid;
    exception when others then continue;
    end;
    if v_kind = 'client' and exists (select 1 from public.clients c where c.id = v_id)
       and public.client_scope_ok('client', v_id, 'view') then
      v_out := v_out || v_w;
    elsif v_kind = 'option' and public.client_scope_ok('option', v_id, 'view')
       and exists (select 1 from public.campaign_options o where o.id = v_id) then
      v_out := v_out || v_w;
    end if;
  end loop;
  /* The clients the scope reaches, newest first. */
  v_out := v_out || coalesce((
    select array_agg(f order by u desc) from (
      select 'content/' || c.id || '/' as f, coalesce(c.updated_at, c.created_at) as u
        from public.clients c
       where public.client_scope_ok('client', c.id, 'view')
       order by 2 desc nulls last limit v_cap) x
    where not f = any(v_out)), array[]::text[]);
  v_out := v_out[1:v_cap];
  /* Their bookings that hold drafts, newest first, in what room is left. */
  if cardinality(v_out) < v_cap then
    v_out := v_out || coalesce((
      select array_agg(f order by a desc) from (
        select 'content/creator/' || o.id || '/' as f, o.added_at as a
          from public.campaign_options o join public.campaigns m on m.id = o.campaign_id
         where o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
           and ('content/' || m.client_id || '/') = any(v_out)
         order by 2 desc nulls last limit v_cap) x
      where not f = any(v_out)), array[]::text[]);
  end if;
  return jsonb_build_object('all', false, 'folders', to_jsonb(v_out[1:v_cap]));
end $$;
revoke all on function public.media_pass_folders(text[]) from public, anon;
grant execute on function public.media_pass_folders(text[]) to authenticated;

select public.functions_tidy();
