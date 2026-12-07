-- HIRING SOURCE NAMES (2026-12-07): a candidate's history names its source as
-- Settings' list reads it
--
-- WHY (QR, after #1805): `hiring_add` filed "Graphic Designer · Jobstreet" and
-- `hiring_save` "Source: jobstreet → linkedin", the key a record holds, not
-- the name the list gives it ("JobStreet", "LinkedIn", or a name a colleague
-- typed in Settings).
--
--   * `source_name(p_area, p_key)`: the list's name, or the key in words
--     where the list holds it no longer; null for no source.
--   * `hiring_save` and `hiring_add` file the source by its name.
--
-- ORDER: this file alone (no page reads the lines' words). Safe to run twice.
--
-- ROLLBACK: restore `hiring_save` and `hiring_add` from schema.sql as it stood
-- before this file (2026-12-07-sources.sql's commit), then
--   drop function if exists public.source_name(text, text);
-- Lines already filed keep the words they were filed with.

/* A source's name as its area's list reads it (Settings, #1805), for the
   lines a record's history files; a key the list no longer holds reads as
   the key in words. */
create or replace function public.source_name(p_area text, p_key text)
returns text language sql stable security definer set search_path = public as $$
  select case when nullif(p_key, '') is null then null
              else coalesce((select s.name from public.sources s where s.area = p_area and s.key = p_key),
                            initcap(replace(p_key, '_', ' '))) end;
$$;
revoke all on function public.source_name(text, text) from public, anon, authenticated;

create or replace function public.hiring_save(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v jsonb;
  v_path text;
  v_said text[] := '{}';
  k text;
  w text[] := array['name', 'Name', 'email', 'Email', 'phone', 'Phone', 'position', 'Position', 'source', 'Source',
                    'cv_url', 'CV link', 'note', 'Note'];
  i int;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and c.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'updated_at', c.updated_at);
  end if;
  v := public.hiring_values(coalesce(p_values, '{}'::jsonb) - 'cv_path' - 'cv_name');
  if v ? 'error' then return v; end if;
  if p_values ? 'cv_path' then
    v_path := nullif(btrim(coalesce(p_values->>'cv_path', '')), '');
    if v_path is not null and (v_path not like c.id::text || '/%' or v_path ~ '\.\.' or char_length(v_path) > 300) then
      return jsonb_build_object('error', 'bad-cv');
    end if;
    if v_path is distinct from c.cv_path then v_said := v_said || case when v_path is null then 'CV file removed' else 'CV file added' end; end if;
  end if;
  if v ? 'email' and lower(v->>'email') is distinct from lower(c.email) and exists (
       select 1 from public.hiring_candidates x where lower(x.email) = v->>'email' and x.id <> c.id
          and x.removed_at is null and x.stage not in ('hired', 'closed')) then
    return jsonb_build_object('error', 'taken');
  end if;
  for i in 1 .. array_length(w, 1) by 2 loop
    k := w[i];
    if v ? k and (v->>k) is distinct from (to_jsonb(c)->>k) then
      v_said := v_said || (w[i + 1] || case when k in ('note', 'cv_url', 'email', 'phone') then ' changed'
                  when k = 'source' then ': ' || coalesce(public.source_name('hiring', c.source), 'not set') || ' → ' ||
                    coalesce(public.source_name('hiring', v->>'source'), 'not set')
                  else ': ' || coalesce(to_jsonb(c)->>k, 'not set') || ' → ' || coalesce(v->>k, 'not set') end);
    end if;
  end loop;
  if array_length(v_said, 1) is null then return jsonb_build_object('ok', true, 'same', true, 'updated_at', c.updated_at); end if;
  update public.hiring_candidates x set
    name = coalesce(v->>'name', x.name), email = coalesce(v->>'email', x.email),
    phone = case when v ? 'phone' then v->>'phone' else x.phone end,
    position = coalesce(v->>'position', x.position), source = coalesce(v->>'source', x.source),
    cv_url = case when v ? 'cv_url' then v->>'cv_url' else x.cv_url end,
    cv_path = case when p_values ? 'cv_path' then v_path else x.cv_path end,
    cv_name = case when p_values ? 'cv_path' then case when v_path is null then null
                else left(coalesce(nullif(btrim(p_values->>'cv_name'), ''), 'CV'), 200) end else x.cv_name end,
    note = case when v ? 'note' then v->>'note' else x.note end,
    updated_at = now()
   where x.id = p_id returning * into c;
  perform public.hiring_log(p_id, 'candidate.edited', array_to_string(v_said, ' · '));
  return jsonb_build_object('ok', true, 'updated_at', c.updated_at);
end $$;
grant execute on function public.hiring_save(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.hiring_add(p_values jsonb, p_idem text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v jsonb;
  c public.hiring_candidates;
  v_dup public.hiring_candidates;
  v_owner uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_idem, '') !~ '^[A-Za-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtext('hiring_add:' || p_idem));
  select * into c from public.hiring_candidates where idem = p_idem;
  if c.id is not null then return jsonb_build_object('ok', true, 'id', c.id, 'again', true); end if;
  /* The Owner: the colleague adding it unless the sheet names another, or
     none (HR may leave it; 2026-11-29, the user: the portal suggests, the
     person decides). */
  if p_values ? 'owner' then
    if nullif(p_values->>'owner', '') is not null then
      begin v_owner := (p_values->>'owner')::uuid; exception when others then return jsonb_build_object('error', 'bad-colleague'); end;
      if not exists (select 1 from public.team_members t where t.id = v_owner and t.active and t.removed_at is null and not t.system) then
        return jsonb_build_object('error', 'bad-colleague');
      end if;
    end if;
  else
    v_owner := me.id;
  end if;
  v := public.hiring_values((p_values - 'owner') || jsonb_build_object(
    'name', coalesce(p_values->>'name', ''), 'email', coalesce(p_values->>'email', ''),
    'position', coalesce(p_values->>'position', ''), 'source', coalesce(p_values->>'source', '')));
  if v ? 'error' then return v; end if;
  select * into v_dup from public.hiring_candidates
   where lower(email) = v->>'email' and removed_at is null and stage not in ('hired', 'closed') limit 1;
  if v_dup.id is not null then
    return jsonb_build_object('error', 'taken', 'id', v_dup.id, 'name', v_dup.name);
  end if;
  insert into public.hiring_candidates (name, email, phone, position, source, cv_url, note, link_key, idem, created_by)
  values (v->>'name', v->>'email', v->>'phone', v->>'position', v->>'source', v->>'cv_url', v->>'note',
          public.new_link_key(), p_idem, me.id)
  returning * into c;
  if v_owner is not null then
    insert into public.hiring_people (candidate_id, team_member_id, role, added_by) values (c.id, v_owner, 'owner', me.id);
    if v_owner <> me.id then
      insert into public.ops_notifications (team_member_id, kind, title, body, link)
      values (v_owner, 'hiring.added', 'You were added to a candidate', c.position || ' · Owner · added by ' || me.name,
              'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id);
    end if;
  end if;
  perform public.hiring_log(c.id, 'candidate.added', c.position || ' · ' || public.source_name('hiring', c.source) || coalesce(' · ' || c.request_ref, ''));
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;
grant execute on function public.hiring_add(jsonb, text) to authenticated;
