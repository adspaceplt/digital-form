-- Search Bukku contacts (2026-12-10; QR: Send to Bukku on a colleague's
-- Onboarding could not find their Bukku contact, named otherwise in Bukku,
-- and the sheet offered no way to look for it; docs/rules/bukku.md).
--
--   * `bukku_contacts_held(p_kind, p_id, p_contacts)`: which of the Bukku
--     contacts listed another portal record already holds, each with whose
--     (the name only to one who sees every client), so the Send to Bukku /
--     Link to Bukku sheet draws them as taken. Read only; `bukku-sync`
--     `find` asks it as the caller.
--
-- Safe to run twice. Rollback:
--   drop function if exists public.bukku_contacts_held(text, uuid, bigint[]);

/* Which of these Bukku contacts another portal record already holds
   (2026-12-10, Search Bukku contacts): each with whose, named only to one
   who sees every client; a contact this record may share (its supplier,
   its client, its main entity) is not held. The send sheet draws them as
   taken, never pickable, as `bukku_contact_check` refuses them. */
create or replace function public.bukku_contacts_held(p_kind text, p_id uuid, p_contacts bigint[])
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_names boolean;
begin
  if not public.bukku_may(p_kind, p_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_names := public.client_scope_free('view');
  return jsonb_build_object('ok', true, 'held', coalesce((
    select jsonb_agg(jsonb_build_object('contact', x.cid,
             'by', case when v_names then (
               select public.bukku_record_name(l.kind, l.record_id) from public.bukku_links l
                where l.contact_id = x.cid and not (l.kind = p_kind and l.record_id = p_id)
                order by l.kind, l.record_id limit 1) end) order by x.cid)
      from (select distinct c.cid from unnest((coalesce(p_contacts, '{}'::bigint[]))[1:50]) as c(cid)) x
     where x.cid is not null and public.bukku_contact_taken(p_kind, p_id, x.cid)), '[]'::jsonb));
end $$;
revoke all on function public.bukku_contacts_held(text, uuid, bigint[]) from public, anon;
grant execute on function public.bukku_contacts_held(text, uuid, bigint[]) to authenticated;
