-- ===========================================================================
-- ONLINE SIGNING, THREE FIXES (2026-12-06)
-- ===========================================================================
-- WHY (the audit of the live online signing, approved by the user on 6 Dec;
-- 2026-12-05-document-template-signing.sql):
--   1. A document sent to the wrong address and sent again to the right one
--      kept its link: the first recipient could still read it, sign it and
--      later download the sealed copy.
--   2. The sealed copy was served through the signing link after the
--      document was voided.
--   3. A typed code was checked against the newest unused code alone, so a
--      code from an earlier request, still live, was refused as wrong.
--
-- WHAT IT CHANGES
--   * `doc_sign_send`: sent to an address other than the one the link went
--     to, the link takes a new key and every unused code is spent; sent
--     again to the same address, the link stays as it is.
--   * `doc_sign_seal_key`: a voided document's sealed copy is not kept for
--     the link (`not-kept`, sign-download's 404).
--   * `doc_sign_finish`: the code is checked against every unused code still
--     live for the document; the one it matches is the signature recorded
--     (its signer, signature and device). A wrong try is counted on the
--     newest, which alone locks.
--
-- ORDER: this file alone. No page or function changes: sign-download already
-- answers `not-kept` as none, and the signing page already reads a link that
-- is no longer one as not found.
--
-- AN OLD OPEN TAB: a colleague's Copy link shows the key it last read; after
-- a send to a new address, Copy link reads the new one on the next load.
--
-- ROLLBACK: restate the three functions from
-- 2026-12-05-document-template-signing.sql. Keys already replaced stay
-- replaced (the old link was the fault), and spent codes stay spent.
-- ===========================================================================

-- ONLINE SIGNING FIXES ---------------------------------------------------------

/* Send for signature (the doc-sign function, as the colleague who
   pressed): the link's key made once, the address it goes to, the step
   and the Activity record; answers what the email names. Sent to another
   address, the link takes a new key and every unused code is spent, so the
   first address reads, signs and downloads nothing more. */
create or replace function public.doc_sign_send(p_doc uuid, p_email text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
  v_email text;
  v_key text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if d.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if not coalesce((d.body -> 'template' ->> 'client_signs')::boolean, false) then return jsonb_build_object('error', 'not-signed-kind'); end if;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  v_email := lower(btrim(coalesce(nullif(btrim(p_email), ''), d.recipient ->> 'email', '')));
  if length(v_email) > 254 or v_email !~ '^[^@\s<>"'']+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if g.sign_key is null or g.sent_to is distinct from v_email then
    v_key := left(encode(gen_random_bytes(9), 'hex'), 12);
    update public.document_sign_codes s set used_at = now() where s.document_id = d.id and s.used_at is null;
  else
    v_key := g.sign_key;
  end if;
  update public.document_signing x set sign_key = v_key, sent_at = now(), sent_to = v_email, sent_by = me.name, sent_by_id = me.id,
         updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step, email) values ('document', d.id, 'sent', v_email);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.sent', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · sent for signature to ' || v_email);
  return jsonb_build_object('ok', true, 'id', d.id, 'email', v_email);
end $$;
revoke all on function public.doc_sign_send(uuid, text) from public, anon;
grant execute on function public.doc_sign_send(uuid, text) to authenticated;

/* Signed with the code (anon): checked against every unused code still
   live for the document, the one it matches being the signature kept,
   with the time, address, country and device, the step and the Activity
   record. A wrong try is counted on the newest code, which alone locks. */
create or replace function public.doc_sign_finish(p_key text, p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.doc_sign_open(p_key);
  g   public.document_signing;
  d   public.documents;
  n   public.document_sign_codes;
  s   public.document_sign_codes;
  h   json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_at timestamptz := now();
  v_c text := regexp_replace(coalesce(p_code, ''), '\s+', '', 'g');
begin
  if o ? 'error' then return o; end if;
  select * into g from public.document_signing x where x.document_id = (o ->> 'id')::uuid for update;
  o := public.doc_sign_open(p_key);
  if o ? 'error' then return o; end if;
  select * into d from public.documents x where x.id = g.document_id;
  select * into n from public.document_sign_codes x where x.document_id = d.id and x.used_at is null
   order by x.created_at desc limit 1 for update;
  if n.id is null then return jsonb_build_object('error', 'no-code'); end if;
  if n.expires_at <= now() then return jsonb_build_object('error', 'code-expired'); end if;
  if n.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  if v_c ~ '^[0-9]{6}$' then
    select * into s from public.document_sign_codes x
     where x.document_id = d.id and x.used_at is null and x.expires_at > now() and crypt(v_c, x.code_hash) = x.code_hash
     order by x.created_at desc limit 1 for update;
  end if;
  if s.id is null then
    update public.document_sign_codes x set tries = x.tries + 1 where x.id = n.id;
    return jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - n.tries));
  end if;
  update public.document_sign_codes x set used_at = v_at where x.id = s.id;
  update public.document_signing x
     set signed_at = v_at, updated_at = now(),
         signed = jsonb_build_object('via', 'online', 'signer', s.payload -> 'signer', 'signature', s.payload -> 'signature',
           'record', jsonb_build_object('at', v_at, 'email', s.email, 'ip', nullif(public.request_ip(), ''),
             'country', nullif(public.request_country(), ''), 'agent', left(coalesce(h ->> 'user-agent', ''), 300),
             'device', s.payload ->> 'device'))
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step, email, ip, country, device)
  values ('document', d.id, 'signed', s.email, nullif(public.request_ip(), ''), nullif(public.request_country(), ''), s.payload ->> 'device');
  insert into public.activity_log (actor, action, subject, detail)
  values ('Signing page', 'document.signed', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · signed online by ' || (s.payload -> 'signer' ->> 'name'));
  return jsonb_build_object('ok', true, 'at', v_at);
end $$;
revoke all on function public.doc_sign_finish(text, text) from public;
grant execute on function public.doc_sign_finish(text, text) to anon, authenticated;

/* The sealed copy for the signing link (sign-download, the service role's),
   never once the document is voided. */
create or replace function public.doc_sign_seal_key(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g public.document_signing;
  d public.documents;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  if g.document_id is null or g.seal_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  select * into d from public.documents x where x.id = g.document_id;
  if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', g.seal_key, 'client', 'documents/' || g.document_id::text);
end $$;
revoke all on function public.doc_sign_seal_key(text) from public, anon, authenticated;
grant execute on function public.doc_sign_seal_key(text) to service_role;

-- END OF ONLINE SIGNING FIXES --------------------------------------------------

select public.functions_tidy();
