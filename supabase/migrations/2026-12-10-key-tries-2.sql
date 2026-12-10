-- KEY TRIES 2 (2026-12-10): every way in with a link key counts the keys
-- that match nothing, as the other links do
--
-- WHY (follow-up to the whole-portal security audit of 10 Dec; QR
-- approved): seven reads that take a link key answered without counting a
-- key that matched nothing.
--
-- WHAT IT GUARANTEES (each through `key_try`, the one count, KEY TRIES):
--   * A quotation's sealed copy read by its link (`quote_seal_key`, scope
--     `quote`) and a signing link's sealed copy (`doc_sign_seal_key`) are
--     answered only once the caller's try is counted; sign-download passes
--     the caller's own address beside the relay secret.
--   * A signing link's page and its steps (`doc_sign_read`, and
--     `doc_sign_open`, the one lookup `doc_sign_code` and `doc_sign_finish`
--     ask) count under scope `sign-link`.
--   * A link from before the short keys (`link_moved`) counts under its
--     link's own scope (`review`, `selection`); a short key, which was never
--     moved, is answered nothing without a count.
--   * A client's device turned on for a selection link (`push_subscribe`,
--     client) counts under `selection`, as a creator's code already did.
--   * A namecard (`namecard_get`) counts under `namecard`: only a key that
--     matches nothing counts, so a card opened by any number of people on
--     one network is never held.
--   * A Document ID asked by a link's key (`doc_code_of_key`) counts under
--     its link's scope (`quote`, `careers`, `script`), whether or not the
--     document holds a code yet.
--   * Each answers `locked` with its minutes while the caller is held
--     (`link_moved` and `doc_code_of_key`, which answer one value, answer
--     nothing); every refusal each had before stands.
--   * Each is volatile, so its count is written.
--
-- LAYERS (DESIGN.md §7): no new table, column, value or word.
--
-- ORDER: the pages (the signing page and the namecard say a lock in their
-- own words), then sign-download (it passes the caller's address; the old
-- functions ignore it), then this file. An old open signing page or
-- namecard meets `locked` as its link not found until it reloads. Nothing
-- is half written. Safe to run twice.
--
-- ROLLBACK: restate the eight functions below from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql).
-- No row or setting is added.

create or replace function public.quote_seal_key(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  w public.quotations;
  q public.quotations;
  v_lock integer;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  -- Nothing is answered before the try is counted (KEY TRIES 2, 2026-12-10).
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if q.id is null or q.reviewed_at is null or q.seal_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', q.seal_key, 'client', q.client_id);
end $$;
revoke all on function public.quote_seal_key(text) from public, anon, authenticated;
grant execute on function public.quote_seal_key(text) to service_role;

create or replace function public.doc_sign_seal_key(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g public.document_signing;
  d public.documents;
  v_lock integer;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  -- Nothing is answered before the try is counted (KEY TRIES 2, 2026-12-10).
  v_lock := public.key_try('sign-link', g.document_id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if g.document_id is null or g.seal_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  select * into d from public.documents x where x.id = g.document_id;
  if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', g.seal_key, 'client', 'documents/' || g.document_id::text);
end $$;
revoke all on function public.doc_sign_seal_key(text) from public, anon, authenticated;
grant execute on function public.doc_sign_seal_key(text) to service_role;

create or replace function public.doc_sign_open(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g public.document_signing;
  d public.documents;
  v_lock integer;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  -- Nothing is answered before the try is counted (KEY TRIES 2, 2026-12-10).
  v_lock := public.key_try('sign-link', g.document_id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into d from public.documents x where x.id = g.document_id;
  if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'void'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed', 'id', d.id); end if;
  return jsonb_build_object('ok', true, 'id', d.id);
end $$;
revoke all on function public.doc_sign_open(text) from public, anon, authenticated;

create or replace function public.doc_sign_read(p_key text, p_device text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g  public.document_signing;
  d  public.documents;
  v_ip text := nullif(public.request_ip(), '');
  v_state text;
  v_lock integer;
  o jsonb;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  -- Nothing is answered before the try is counted (KEY TRIES 2, 2026-12-10).
  v_lock := public.key_try('sign-link', g.document_id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into d from public.documents x where x.id = g.document_id;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_state := case when d.voided_at is not null then 'void' when g.seal_key is not null then 'sealed'
                  when g.signed_at is not null then 'signed' else 'open' end;
  if v_state = 'open' and not public.is_team() and (select count(*) from public.signing_steps s where s.doc_kind = 'document' and s.doc_id = d.id) < 100
     and not exists (select 1 from public.signing_steps s where s.doc_kind = 'document' and s.doc_id = d.id and s.step = 'opened'
                      and s.at > now() - interval '1 hour' and s.ip is not distinct from v_ip) then
    insert into public.signing_steps (doc_kind, doc_id, step, ip, country, device)
    values ('document', d.id, 'opened', v_ip, nullif(public.request_country(), ''), public.seal_device(p_device));
  end if;
  if v_state = 'void' then return jsonb_build_object('ok', true, 'state', 'void', 'serial', d.serial); end if;
  o := coalesce(d.body -> 'template', '{}'::jsonb);
  return jsonb_build_object('ok', true, 'state', v_state, 'email', public.doc_sign_masked(g.sent_to),
    'doc', jsonb_build_object('id', d.id, 'serial', d.serial, 'kind', d.kind, 'family', 'other', 'issued_at', d.issued_at,
      'title', d.title, 'salutation', d.salutation, 'closing', d.closing, 'recipient', d.recipient - 'email',
      'body', d.body, 'languages', d.languages, 'signatory', d.signatory, 'signed', d.signed, 'doc_code', d.doc_code),
    'company', o ->> 'company',
    'signed', case when g.signed_at is not null then jsonb_build_object('name', g.signed -> 'signer' ->> 'name',
      'designation', g.signed -> 'signer' ->> 'designation', 'at', g.signed_at,
      'signature', case when g.signed ->> 'via' = 'online' then g.signed -> 'signature' end) end,
    'sealed_at', g.sealed_at);
end $$;
revoke all on function public.doc_sign_read(text, text) from public;
grant execute on function public.doc_sign_read(text, text) to anon, authenticated;

create or replace function public.link_moved(p_kind text, p_token text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v text;
begin
  -- Only a key longer than today's was ever moved (SHORT LINKS FOR CLIENTS).
  if p_kind not in ('review', 'selection') or length(coalesce(p_token, '')) <= 8 then return null; end if;
  if p_kind = 'review' then
    select c.access_token into v from public.clients c where c.moved_token = p_token and c.active limit 1;
  else
    select k.access_token into v from public.campaigns k where k.moved_token = p_token limit 1;
  end if;
  -- Nothing is answered before the try is counted (KEY TRIES 2, 2026-12-10).
  if public.key_try(p_kind, v is not null) > 0 then return null; end if;
  return v;
end $$;
revoke all on function public.link_moved(text, text) from public;
grant execute on function public.link_moved(text, text) to anon, authenticated;

create or replace function public.push_subscribe(
  p_audience text, p_ref text, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'en')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_target uuid;
  v_lang   text := case when p_lang = 'zh' then 'zh' else 'en' end;
  v_lock   integer;
  v_sess   uuid;
begin
  if not public.push_endpoint_ok(p_endpoint)
     or coalesce(length(p_p256dh), 0) not between 80 and 100
     or coalesce(length(p_auth), 0) not between 16 and 32 then
    return jsonb_build_object('error', 'bad-subscription');
  end if;
  if p_audience not in ('team', 'client', 'creator') then
    return jsonb_build_object('error', 'bad-audience');
  end if;
  if p_audience = 'creator' then
    select t.o_creator, t.o_locked into v_target, v_lock from public.creator_code_try(p_ref) t;
    if v_lock is not null then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  end if;
  v_target := public.push_target(p_audience, p_ref);
  -- A selection link's key is counted as the link's own reads count it
  -- (KEY TRIES 2, 2026-12-10).
  if p_audience = 'client' then
    v_lock := public.key_try('selection', v_target is not null);
    if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  end if;
  if p_audience = 'team' then
    begin
      v_sess := nullif(auth.jwt() ->> 'session_id', '')::uuid;
    exception when others then v_sess := null;
    end;
  end if;
  if v_target is null then
    return jsonb_build_object('error', case when p_audience = 'team' then 'not-team' else 'not-found' end);
  end if;

  if not exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint and s.target = v_target) then
    perform pg_advisory_xact_lock(hashtext('push_subscribe:' || v_target::text));
    if (select count(*) from public.push_subscriptions s
         where s.target = v_target and s.created_at > now() - interval '1 hour') >= 5
       or (select count(*) from public.push_subscriptions s where s.target = v_target) >= 20 then
      return jsonb_build_object('error', 'too-many');
    end if;
  end if;

  if p_audience in ('team', 'creator') then
    delete from public.push_subscriptions s
     where s.endpoint = p_endpoint and s.audience = p_audience and s.target <> v_target;
  end if;
  /* A colleague's device is held to the sign-in it was turned on under:
     that session ended, its notifications end (auth_sessions_push_end). */
  insert into public.push_subscriptions
    (endpoint, p256dh, auth, audience, team_member_id, campaign_id, creator_id, lang, session_id)
  values (p_endpoint, p_p256dh, p_auth, p_audience,
          case when p_audience = 'team' then v_target end,
          case when p_audience = 'client' then v_target end,
          case when p_audience = 'creator' then v_target end, v_lang,
          case when p_audience = 'team' then v_sess end)
  on conflict (endpoint, target) do update
     set lang = excluded.lang, seen_at = now(),
         session_id = coalesce(excluded.session_id, public.push_subscriptions.session_id);
  -- Only this target's row: another link's never takes these keys (audit 2026-11-29, 10).
  update public.push_subscriptions s set p256dh = p_p256dh, auth = p_auth
   where s.endpoint = p_endpoint and s.target = v_target and (s.p256dh <> p_p256dh or s.auth <> p_auth);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.push_subscribe(text, text, text, text, text, text) from public;
grant execute on function public.push_subscribe(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.namecard_get(p_key text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v jsonb;
  v_lock integer;
begin
  select case when t.active and t.card_on and t.removed_at is null then
             jsonb_build_object(
               'name', t.name,
               'designation', t.designation,
               'mobile', case when t.card_mobile then nullif(btrim(coalesce(t.mobile, '')), '') end,
               'email', lower(t.email),
               'slug', t.card_slug)
           /* A former colleague's card names them and the agency alone
              (2026-12-08): nothing else of theirs. */
           when t.left_on is not null and t.erased_at is null then
             jsonb_build_object(
               'former', true,
               'name', t.name,
               'agency', jsonb_build_object(
                 'name', public.agency('trading_name'),
                 'email', public.agency('email'),
                 'phone', public.agency('phone'),
                 'website', public.agency('website'))) end
    into v
    from public.team_members t
   where t.card_key = lower(btrim(coalesce(p_key, ''))) and not coalesce(t.system, false)
     and ((t.active and t.card_on and t.removed_at is null) or (t.left_on is not null and t.erased_at is null))
   limit 1;
  -- Only a key that opens no card counts (KEY TRIES 2, 2026-12-10): a card
  -- opened by any number of people is never held.
  v_lock := public.key_try('namecard', v is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  return coalesce(v, jsonb_build_object('error', 'not-found'));
end $$;
grant execute on function public.namecard_get(text) to anon, authenticated;

create or replace function public.doc_code_of_key(p_kind text, p_id uuid, p_key text)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v text;
  v_hit boolean := false;
  k text := btrim(coalesce(p_key, ''));
begin
  if p_id is null then return null; end if;
  if k = '' or public.is_team() then return public.doc_code_of(p_kind, p_id); end if;
  if p_kind = 'quotation' then
    select true, x.doc_code into v_hit, v from public.quotations x
     where x.id = p_id and x.access_key = k and x.removed_at is null;
  elsif p_kind = 'hiring' then
    select true, x.doc_code into v_hit, v from public.hiring_docs x join public.hiring_candidates c on c.id = x.candidate_id
     where x.id = p_id and c.link_key = lower(k) and x.sent_at is not null and x.state <> 'draft';
  elsif p_kind = 'script' then
    select true, x.doc_code into v_hit, v from public.video_scripts x join public.clients c on c.id = x.client_id
     where x.id = p_id and c.script_key = k and x.status = 'shared' and public.portal_client_open(c.id);
  else
    return null;
  end if;
  -- Nothing is answered before the try is counted under the link's own
  -- scope (KEY TRIES 2, 2026-12-10).
  if public.key_try(case p_kind when 'quotation' then 'quote' when 'hiring' then 'careers' else 'script' end,
                    coalesce(v_hit, false)) > 0 then
    return null;
  end if;
  if v is null then return null; end if;
  return substr(v, 1, 4) || '-' || substr(v, 5, 4);
end $$;
revoke all on function public.doc_code_of_key(text, uuid, text) from public;
grant execute on function public.doc_code_of_key(text, uuid, text) to anon, authenticated;

-- END OF KEY TRIES 2 ---------------------------------------------------------
select public.functions_tidy();
