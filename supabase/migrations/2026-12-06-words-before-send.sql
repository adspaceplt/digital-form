-- ===========================================================================
-- PREVIEW BEFORE SEND: THE WORDS (2026-12-06)
-- ===========================================================================
-- WHY: QR, 2026-12-06: every email a person sends by hand from a template
-- shows the email exactly as it will go before Send, and every WhatsApp
-- message copied by hand shows its words before Copy. Several senders' begin
-- functions fill the words in the same step that files the email (or makes a
-- feedback request), so a preview needs the words without the filing.
-- LAYERS (DESIGN.md §7): content (layer 3): each email's words are filled in
-- one place, which the begin functions file and the send sheets' preview
-- reads; nothing new is stored.
-- WHAT IT CHANGES
--   * email_words: a hand-sent email's subject and message filled as
--     client_email_begin, supplier_email_begin and email_new_begin file
--     them (each now calls it).
--   * email_new_fields (internal) and email_new_prepare: a New email's
--     fields and its words before Send, the begin's own checks, nothing filed.
--   * feedback_mail_words: a feedback request's email or WhatsApp words;
--     feedback_mail_begin and feedback_wa_copy call it.
--   * quote_details_words: Ask for details' email or WhatsApp words;
--     quote_details_mail_begin and quotation_details_ask call it.
--   * doc_sign_words (internal) and doc_sign_preview: Send for signature
--     and Email signed copy before the press; doc_sign_mail calls it.
--   What a recipient receives does not change: each begin files the same
--   words it filed before, from the same template and values.
-- SAFE TO RUN TWICE: create or replace only.
-- ORDER: this migration, then the edge functions (supplier-mail, doc-sign,
-- hiring-mail, pay-create), then the pages. An open tab meanwhile sends as
-- before; a preview asked before its function is deployed reads "The
-- preview could not be generated."
-- ROLLBACK: run client_email_begin and supplier_email_begin from
-- 2026-12-05 schema history (git show 915d54e:supabase/schema.sql), likewise
-- email_new_begin, feedback_mail_begin, feedback_wa_copy,
-- quote_details_mail_begin, quotation_details_ask and doc_sign_mail, then
--   drop function if exists public.email_new_prepare(text, uuid, uuid, text, text, text);
--   drop function if exists public.email_new_fields(uuid, uuid, text);
--   drop function if exists public.email_words(text, text, jsonb);
--   drop function if exists public.feedback_mail_words(uuid, text, text, uuid, text);
--   drop function if exists public.quote_details_words(uuid, text[], text, timestamptz, text);
--   drop function if exists public.doc_sign_preview(uuid, text, text);
--   drop function if exists public.doc_sign_words(uuid, text, text, text);
-- ===========================================================================

/* A hand-sent email's words filled as its sender files them
   (PREVIEW BEFORE SEND, 2026-12-06): the subject on one line, the message
   without carriage returns, every field from the record's values and the
   agency's. `client_email_begin`, `supplier_email_begin` and
   `email_new_begin` file these words, and the send sheets' preview
   (`supplier-mail` `preview`) draws them, so the two cannot differ. Reads
   nothing but what it is given. */
create or replace function public.email_words(p_subject text, p_body text, p_values jsonb)
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when (public.ops_me()).id is null then jsonb_build_object('error', 'denied') else jsonb_build_object(
    'subject', btrim(regexp_replace(public.supplier_email_fill(p_subject, p_values), '\s+', ' ', 'g')),
    'body', btrim(replace(public.supplier_email_fill(p_body, p_values), E'\r', ''))) end $$;
revoke all on function public.email_words(text, text, jsonb) from public, anon;
grant execute on function public.email_words(text, text, jsonb) to authenticated;

/* A New email's fields (PREVIEW BEFORE SEND, 2026-12-06): the contact's
   name as the recipient is held, the client's or the supplier's, the
   registered name at Clients: Billing View alone, the colleague who sends.
   `email_new_begin` and `email_new_prepare` alike. */
create or replace function public.email_new_fields(p_client uuid, p_supplier uuid, p_who text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c  public.clients;
  su public.suppliers;
begin
  select * into c from public.clients x where x.id = p_client;
  select * into su from public.suppliers x where x.id = p_supplier;
  return jsonb_build_object(
    'contact name', p_who, 'client name', coalesce(c.name, ''),
    'company name', coalesce(case when public.allowed('clients.billing', 'view') then nullif(c.legal_name, '') end, c.name, su.name, ''),
    'supplier name', coalesce(su.name, ''), 'sender name', (public.ops_me()).name);
end $$;
revoke all on function public.email_new_fields(uuid, uuid, text) from public, anon, authenticated;

/* A New email as it will go, before Send (PREVIEW BEFORE SEND,
   2026-12-06): the same recipient checks and fields as `email_new_begin`,
   nothing filed, no key spent. */
create or replace function public.email_new_prepare(p_audience text, p_client uuid, p_supplier uuid, p_to text,
  p_subject text, p_body text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  opts  jsonb := '[]'::jsonb;
  pick  jsonb;
  c     public.clients;
  su    public.suppliers;
  v_to  text;
  v_who text;
  w     jsonb;
begin
  if me.id is null or not public.allowed('whatsapp', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_audience is null or p_audience not in ('client', 'supplier', 'other') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_audience = 'client' then
    if not public.allowed('clients.contacts', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into c from public.clients x where x.id = p_client;
    if c.id is null or not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_client_options(c.id);
  elsif p_audience = 'supplier' then
    if not public.allowed('suppliers', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into su from public.suppliers x where x.id = p_supplier;
    if su.id is null then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_supplier_options(su.id);
  end if;
  if p_audience = 'other' then
    v_to := lower(btrim(coalesce(p_to, '')));
    v_who := 'Sir or Madam';
  else
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(coalesce(p_to, ''))) limit 1;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
  end if;
  w := public.email_words(p_subject, p_body, public.email_new_fields(c.id, su.id, v_who));
  return w || jsonb_build_object('ok', true, 'to', v_to, 'to_name', case when v_who <> 'Sir or Madam' then v_who end);
end $$;
revoke all on function public.email_new_prepare(text, uuid, uuid, text, text, text) from public, anon;
grant execute on function public.email_new_prepare(text, uuid, uuid, text, text, text) to authenticated;

/* A feedback request's words (PREVIEW BEFORE SEND, 2026-12-06): the email's
   subject, message and button, or the WhatsApp copy's message with the
   link, filled for the contact (the request's, else the primary contact
   the request would take) and the request's key (none yet: the link
   without it). `feedback_mail_begin` and `feedback_wa_copy` file these
   words; the request sheet shows them before Send or Copy. Nothing is
   filed. */
create or replace function public.feedback_mail_words(p_client uuid, p_kind text, p_channel text, p_contact uuid, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_t   public.feedback_email_templates;
  v_zh  boolean;
  v_url text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('quick', 'review') or p_channel is null or p_channel not in ('email', 'whatsapp') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if p_contact is not null then
    select * into v_ct from public.client_contacts k where k.id = p_contact and k.client_id = p_client;
  else
    select * into v_ct from public.client_contacts k
     where k.client_id = p_client and k.is_primary and k.archived_at is null
       and (p_channel = 'whatsapp' or nullif(btrim(coalesce(k.email, '')), '') is not null)
     limit 1;
  end if;
  if v_ct.id is null then
    return jsonb_build_object('error', case when p_channel = 'whatsapp' then 'no-primary' else 'no-contact' end);
  end if;
  -- Every email in English, whatever the contact's language (the user,
  -- 2026-11-28); a WhatsApp copy in the contact's own.
  v_zh := p_channel = 'whatsapp' and coalesce(v_ct.lang, 'en') = 'zh';
  select * into v_t from public.feedback_email_templates x
   where x.kind = p_kind and x.lang = case when v_zh then 'zh' else 'en' end;
  v_url := 'https://' || public.agency('portal_domain') || '/feedback/?k=' || coalesce(p_key, '');
  v_s := public.agency_fill(v_t.subject);
  v_b := public.agency_fill(v_t.body);
  v_btn := public.agency_fill(v_t.button);
  foreach v_k in array array['contact name', 'client name', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(v_ct.salutation, v_ct.name)
      when 'client name' then v_cl.name else v_url end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    -- The email's button is the link's words here; a message already
    -- holding the link keeps it where it was written.
    if position(v_url in v_b) = 0 then
      v_b := btrim(v_b) || E'\n\n' || btrim(v_btn) || case when v_zh then '：' else ': ' end || v_url;
    end if;
    return jsonb_build_object('ok', true, 'text', v_b, 'lang', case when v_zh then 'zh' else 'en' end,
      'to_name', v_ct.name);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'lang', 'en',
    'to_name', v_ct.name, 'to_email', nullif(lower(btrim(coalesce(v_ct.email, ''))), ''));
end $$;
revoke all on function public.feedback_mail_words(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.feedback_mail_words(uuid, text, text, uuid, text) to authenticated;

/* The details a website request lacks, as the email or the WhatsApp copy
   words them (PREVIEW BEFORE SEND, 2026-12-06): the fields ticked and the
   note, the reply-by day (the one asked, else the one asking now would
   set), the prospect's own link. `quote_details_mail_begin` and
   `quotation_details_ask` file these words; Ask for details shows them
   before Send email or Copy. Nothing is filed. */
create or replace function public.quote_details_words(p_id uuid, p_fields text[], p_note text, p_due timestamptz, p_channel text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_f   text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due timestamptz := coalesce(p_due, public.ops_add_business_days(now(),
    coalesce(public.app_setting('quote_details_days', (now() at time zone public.agency_tz())::date), 3)::int));
  v_zh  boolean;
  v_t   public.quote_email_templates;
  v_link text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_channel is null or p_channel not in ('email', 'whatsapp') then return jsonb_build_object('error', 'bad-request'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(coalesce(p_fields, '{}')));
  -- Every email in English (the user, 2026-11-28); a WhatsApp copy in the
  -- prospect's own language.
  v_zh := p_channel = 'whatsapp' and coalesce(q.contact->>'lang', 'en') = 'zh';
  select * into v_t from public.quote_email_templates x where x.kind = 'details' and x.lang = case when v_zh then 'zh' else 'en' end;
  if v_t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_link := 'https://' || public.agency('portal_domain') || '/quote/?q=' || q.access_key;
  v_s := public.agency_fill(v_t.subject); v_b := public.agency_fill(v_t.body); v_btn := public.agency_fill(v_t.button);
  if p_channel = 'whatsapp' then v_b := coalesce(v_b, ''); end if;
  foreach v_k in array array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(q.contact->>'salutation', q.contact->>'name')
      when 'brand' then coalesce(q.contact->>'brand', q.brand) when 'reference' then q.ref
      when 'details' then public.quote_details_lines(v_f, v_note, v_zh)
      when 'reply by' then public.quote_day_word((v_due at time zone public.agency_tz())::date, v_zh)
      else v_link end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    return jsonb_build_object('ok', true, 'text', v_b || E'\n\n' || v_link, 'key', q.access_key);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'key', q.access_key,
    'to_email', lower(btrim(coalesce(q.contact->>'email', ''))),
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'));
end $$;
revoke all on function public.quote_details_words(uuid, text[], text, timestamptz, text) from public, anon;
grant execute on function public.quote_details_words(uuid, text[], text, timestamptz, text) to authenticated;

/* A document's signing email in its words (PREVIEW BEFORE SEND,
   2026-12-06): the request to sign or the signed copy, filled for the
   address it goes to and the signing link's key (none yet: the link
   without it). `doc_sign_mail` sends these words and `doc_sign_preview`
   shows them; the checks are each caller's. */
create or replace function public.doc_sign_words(p_doc uuid, p_kind text, p_to text, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d  public.documents;
  g  public.document_signing;
  t  public.docsign_email_templates;
  v  jsonb;
  f  text;
  r  text[] := '{}';
  sd jsonb;
begin
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = p_doc;
  select * into t from public.docsign_email_templates x where x.kind = p_kind and x.lang = 'en';
  if d.id is null or t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  sd := coalesce(g.signed, '{}'::jsonb);
  v := public.agency_fields() || jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(nullif(d.recipient ->> 'attn', ''), d.recipient ->> 'name', ''),
    'company', coalesce(d.body -> 'template' ->> 'company', d.recipient ->> 'name', ''),
    'document', d.kind, 'reference', d.serial,
    'issued by', coalesce(d.signatory ->> 'name', d.issued_by, ''),
    'signed by', sd -> 'signer' ->> 'name',
    'signed on', case when g.signed_at is not null then public.register_day((g.signed_at at time zone public.agency_tz())::date) end,
    'document id', case when d.doc_code is not null then left(d.doc_code, 4) || '-' || substr(d.doc_code, 5) end,
    'link', 'https://' || public.agency('portal_domain') || '/sign/?k=' || coalesce(p_key, '')));
  foreach f in array array[t.subject, t.body, t.button] loop
    r := r || ((public.template_fill(f, v)) ->> 'text');
  end loop;
  return jsonb_build_object('ok', true, 'subject', r[1], 'body', r[2], 'button', r[3], 'url', v ->> 'link',
    'to', p_to, 'to_name', v ->> 'name', 'client', d.client_id, 'ref', d.serial);
end $$;
revoke all on function public.doc_sign_words(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.doc_sign_mail(p_doc uuid, p_kind text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d  public.documents;
  g  public.document_signing;
begin
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = p_doc;
  if d.id is null or g.document_id is null or g.sign_key is null or g.sent_to is null
     or not exists (select 1 from public.docsign_email_templates x where x.kind = p_kind and x.lang = 'en') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if p_kind = 'request' and (g.signed_at is not null or d.voided_at is not null) then return jsonb_build_object('error', 'signed'); end if;
  if p_kind = 'copy' and g.seal_key is null then return jsonb_build_object('error', 'not-sealed'); end if;
  return public.doc_sign_words(p_doc, p_kind, g.sent_to, g.sign_key);
end $$;
revoke all on function public.doc_sign_mail(uuid, text) from public, anon, authenticated;
grant execute on function public.doc_sign_mail(uuid, text) to service_role;

/* Send for signature and Email signed copy, as they will go, before the
   press (PREVIEW BEFORE SEND, 2026-12-06): `doc_sign_send`'s checks for a
   request (the address typed, else the recipient's; the link's key where
   it would be kept), `doc_sign_copy_ok`'s for the copy; nothing filed, no
   key made. */
create or replace function public.doc_sign_preview(p_doc uuid, p_kind text, p_email text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
  ok jsonb;
  v_email text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_kind = 'copy' then
    ok := public.doc_sign_copy_ok(p_doc);
    if ok ? 'error' then return ok; end if;
    return public.doc_sign_mail(p_doc, 'copy');
  end if;
  if p_kind is distinct from 'request' then return jsonb_build_object('error', 'bad-request'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if d.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if not coalesce((d.body -> 'template' ->> 'client_signs')::boolean, false) then return jsonb_build_object('error', 'not-signed-kind'); end if;
  select * into g from public.document_signing x where x.document_id = d.id;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  v_email := lower(btrim(coalesce(nullif(btrim(p_email), ''), d.recipient ->> 'email', '')));
  if length(v_email) > 254 or v_email !~ '^[^@\s<>"'']+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then return jsonb_build_object('error', 'bad-email'); end if;
  return public.doc_sign_words(p_doc, 'request', v_email,
    case when g.sign_key is not null and g.sent_to = v_email then g.sign_key end);
end $$;
revoke all on function public.doc_sign_preview(uuid, text, text) from public, anon;
grant execute on function public.doc_sign_preview(uuid, text, text) to authenticated;

create or replace function public.client_email_begin(p_kind text, p_ref uuid, p_contact uuid,
  p_cc boolean, p_subject text, p_body text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  p   jsonb;
  v_s text;
  v_b text;
  w   jsonb;
  v_id uuid;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('client-email:' || coalesce(p_kind, '') || ':' || coalesce(p_ref::text, '')));
  p := public.client_email_prepare(p_kind, p_ref, p_contact);
  if p ? 'error' then return p; end if;
  if exists (select 1 from public.client_emails x where x.kind = p_kind and x.ref_id = p_ref
              and x.status = 'sending' and x.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  if jsonb_typeof(p->'recent') = 'object' and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent', p->'recent');
  end if;
  w := public.email_words(p_subject, p_body, p->'values');
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  insert into public.client_emails (client_id, kind, ref_id, reference, contact_id, to_email, cc_email, reply_to, subject, body, sent_by)
  values ((p->>'client_id')::uuid, p_kind, p_ref, p->'document'->>'serial', (p->'to'->>'id')::uuid, p->'to'->>'email',
          case when coalesce(p_cc, false) then p->>'cc' end, p->>'reply_to', v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', p->'to', 'cc', case when coalesce(p_cc, false) then p->'cc' end,
    'reply_to', p->'reply_to', 'subject', v_s, 'body', v_b, 'document', p->'document');
end $$;
revoke all on function public.client_email_begin(text, uuid, uuid, boolean, text, text, boolean) from public, anon;
grant execute on function public.client_email_begin(text, uuid, uuid, boolean, text, text, boolean) to authenticated;

create or replace function public.supplier_email_begin(p_supplier uuid, p_purpose text, p_document uuid,
  p_cc boolean, p_subject text, p_body text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  p   jsonb;
  v_s text;
  v_b text;
  w   jsonb;
  v_id uuid;
begin
  -- One send at a time for a supplier, a purpose and a document, and none
  -- while one is still going out (RETENTION AND JOBS HELD), as
  -- client_email_begin does.
  perform pg_advisory_xact_lock(hashtext('supplier-email:' || coalesce(p_supplier::text, '') || ':' ||
    coalesce(p_purpose, '') || ':' || coalesce(p_document::text, '')));
  p := public.supplier_email_prepare(p_supplier, p_purpose, p_document);
  if p ? 'error' then return p; end if;
  if exists (select 1 from public.supplier_emails x where x.supplier_id = p_supplier and x.purpose = p_purpose
              and x.document_id is not distinct from case when p_purpose = 'document' then p_document end
              and x.status = 'sending' and x.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  if (p->'recent') is not null and jsonb_typeof(p->'recent') = 'object' and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent', p->'recent');
  end if;
  w := public.email_words(p_subject, p_body, p->'values');
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  insert into public.supplier_emails (supplier_id, document_id, purpose, to_email, cc_email, subject, body, sent_by)
  values (p_supplier, case when p_purpose = 'document' then p_document end, p_purpose, p->'to'->>'email',
          case when coalesce(p_cc, false) then p->>'cc' end, v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', p->'to', 'cc', case when coalesce(p_cc, false) then p->'cc' end,
    'subject', v_s, 'body', v_b, 'values', p->'values', 'document', p->'document', 'key', p->'key');
end $$;
revoke all on function public.supplier_email_begin(uuid, text, uuid, boolean, text, text, boolean) from public, anon;
grant execute on function public.supplier_email_begin(uuid, text, uuid, boolean, text, text, boolean) to authenticated;

create or replace function public.email_new_begin(p_audience text, p_client uuid, p_supplier uuid, p_template uuid,
  p_to text, p_ccs text[], p_subject text, p_body text, p_attachment text, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  opts  jsonb := '[]'::jsonb;
  pick  jsonb;
  c     public.clients;
  su    public.suppliers;
  v_to  text;
  v_who text;
  v_cc  text;
  v_k   int;
  v_m   int;
  v_d   int;
  v_x   int;
  v_bad int;
  v_s   text;
  v_b   text;
  w     jsonb;
  v_att text := nullif(btrim(regexp_replace(coalesce(p_attachment, ''), '[\\/:*?"<>|[:cntrl:]]+', ' ', 'g')), '');
  v_rep text;
  v_id  uuid;
  v_fin boolean := false;
begin
  if me.id is null or not public.allowed('whatsapp', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_audience is null or p_audience not in ('client', 'supplier', 'other') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_idem is null or p_idem !~ '^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtextextended('team-email:' || me.id::text, 0));
  -- The same key again is the same email: its status goes back, so one
  -- never confirmed is not said to have gone (audit 2026-11-04).
  if exists (select 1 from public.team_emails x where x.sent_by = me.id and x.idem = p_idem) then
    return jsonb_build_object('error', 'again',
      'status', (select x.status from public.team_emails x where x.sent_by = me.id and x.idem = p_idem limit 1));
  end if;
  if (select count(*) from public.team_emails x where x.sent_by = me.id and x.created_at > now() - interval '24 hours') >= 100 then
    return jsonb_build_object('error', 'too-many');
  end if;
  if p_audience = 'client' then
    if not public.allowed('clients.contacts', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into c from public.clients x where x.id = p_client;
    if c.id is null or not public.client_seen(c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_client_options(c.id);
  elsif p_audience = 'supplier' then
    if not public.allowed('suppliers', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into su from public.suppliers x where x.id = p_supplier;
    if su.id is null then return jsonb_build_object('error', 'not-found'); end if;
    opts := public.email_supplier_options(su.id);
  end if;
  if p_audience = 'other' then
    v_to := lower(btrim(coalesce(p_to, '')));
    if v_to !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or length(v_to) > 254 then return jsonb_build_object('error', 'bad-email'); end if;
    v_who := 'Sir or Madam';
  else
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(coalesce(p_to, ''))) limit 1;
    if pick is null then return jsonb_build_object('error', 'bad-recipient'); end if;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
    v_fin := coalesce((pick->>'finance')::boolean, false);
  end if;
  if p_ccs is not null then
    select count(*), count(o.e), count(distinct lower(o.e)), count(*) filter (where lower(o.e) = lower(v_to)),
           count(*) filter (where o.e is not null and (o.e !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or length(o.e) > 254)), string_agg(o.e, ', ' order by o.i)
      into v_k, v_m, v_d, v_x, v_bad, v_cc
      from (select a.i, case when p_audience = 'other' then lower(btrim(a.v))
                        else (select x->>'email' from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(a.v)) limit 1) end as e
              from unnest(p_ccs) with ordinality as a (v, i)
             where nullif(btrim(coalesce(a.v, '')), '') is not null) o;
    if v_k > 5 or v_m <> v_k or v_d <> v_m or v_x > 0 or v_bad > 0 then return jsonb_build_object('error', 'bad-copy'); end if;
    -- A copy to the finance email is Billing's to read too (audit 2026-11-04, 1).
    v_fin := v_fin or exists (select 1 from unnest(p_ccs) a (v) join jsonb_array_elements(opts) x on lower(x->>'email') = lower(btrim(a.v))
                               where coalesce((x->>'finance')::boolean, false));
  end if;
  if p_template is not null and not exists (select 1 from public.email_templates x where x.id = p_template) then
    return jsonb_build_object('error', 'bad-template');
  end if;
  w := public.email_words(p_subject, p_body, public.email_new_fields(c.id, su.id, v_who));
  v_s := w->>'subject';
  v_b := w->>'body';
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_att is not null and (length(v_att) > 200 or v_att !~* '\.(pdf|png|jpe?g|webp|docx?|xlsx?|pptx?|csv)$') then
    return jsonb_build_object('error', 'bad-file');
  end if;
  v_rep := case when coalesce(btrim(me.email), '') ~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then btrim(me.email) end;
  insert into public.team_emails (audience, client_id, supplier_id, template_id, to_email, to_name, cc_email, reply_to, subject, body,
                                  attachment, idem, sent_by, finance)
  values (p_audience, c.id, su.id, p_template, v_to, case when v_who <> 'Sir or Madam' then v_who end, nullif(v_cc, ''), v_rep,
          v_s, v_b, v_att, p_idem, me.id, v_fin)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'reply_to', v_rep,
    'subject', v_s, 'body', v_b, 'audience', p_audience);
end $$;
revoke all on function public.email_new_begin(text, uuid, uuid, uuid, text, text[], text, text, text, text) from public, anon;
grant execute on function public.email_new_begin(text, uuid, uuid, uuid, text, text[], text, text, text, text) to authenticated;

create or replace function public.feedback_mail_begin(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if coalesce(public.app_setting('client_email_on', (now() at time zone public.agency_tz())::date), 0) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind in ('quick', 'review')
     and (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again);
  if r ? 'error' then return r; end if;
  select * into v_cl from public.clients c where c.id = p_client;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  w := public.feedback_mail_words(p_client, p_kind, 'email', v_ct.id, r->>'key');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject';
  v_b := w->>'body';
  v_btn := w->>'button';
  -- The subject as sent, for the Email log (FEEDBACK IN THE EMAIL LOG).
  update public.feedback_requests q set mail_status = 'sending', mail_subject = v_s where q.id = (r->>'id')::uuid;
  return r || jsonb_build_object('subject', v_s, 'body', v_b, 'button', v_btn, 'lang', 'en');
end $$;
revoke all on function public.feedback_mail_begin(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_mail_begin(uuid, text, boolean) to authenticated;

create or replace function public.feedback_wa_copy(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_ct  public.client_contacts;
  w     jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  if p_kind in ('quick', 'review')
     and (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again, 'whatsapp');
  if r ? 'error' then return r; end if;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  w := public.feedback_mail_words(p_client, p_kind, 'whatsapp', v_ct.id, r->>'key');
  if w ? 'error' then return w; end if;
  return r || jsonb_build_object('text', w->>'text', 'lang', w->>'lang');
end $$;
revoke all on function public.feedback_wa_copy(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_wa_copy(uuid, text, boolean) to authenticated;

create or replace function public.quote_details_mail_begin(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_ds  text;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
  v_to  text;
  v_ct  uuid;
  v_id  uuid;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if coalesce(public.app_setting('client_email_on', (now() at time zone public.agency_tz())::date), 0) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  v_ds := public.quote_details_state(q);
  if v_ds not in ('asked', 'late') or q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  v_to := lower(btrim(coalesce(q.contact->>'email', '')));
  if not (v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then return jsonb_build_object('error', 'no-email'); end if;
  w := public.quote_details_words(q.id, array(select jsonb_array_elements_text(q.details_ask->'fields')),
    q.details_ask->>'note', q.details_due, 'email');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject'; v_b := w->>'body'; v_btn := w->>'button';
  select k.id into v_ct from public.client_contacts k
   where k.client_id = q.client_id and k.archived_at is null and lower(btrim(coalesce(k.email, ''))) = v_to
   order by k.is_primary desc, k.created_at limit 1;
  insert into public.client_emails (client_id, kind, ref_id, reference, contact_id, to_email, reply_to, subject, body, sent_by)
  values (q.client_id, 'details', q.id, q.ref, v_ct, v_to, public.mail_sender('clients')->>'reply_to', v_s, v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to_email', v_to,
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'),
    'subject', v_s, 'body', v_b, 'button', v_btn, 'key', q.access_key);
end $$;
revoke all on function public.quote_details_mail_begin(uuid) from public, anon;
grant execute on function public.quote_details_mail_begin(uuid) to authenticated;

create or replace function public.quotation_details_ask(p_id uuid, p_fields text[], p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  q      public.quotations;
  v_f    text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due  timestamptz;
  w      jsonb;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.source <> 'website' or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  select coalesce(array_agg(distinct x), '{}') into v_f from unnest(coalesce(p_fields, '{}')) x;
  if exists (select 1 from unnest(v_f) x where x not in ('registration', 'industry', 'online', 'commence')) then
    return jsonb_build_object('error', 'bad-fields');
  end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(v_f));
  if v_note is not null and (length(v_note) > 500 or v_note ~* public.quote_link_like()) then return jsonb_build_object('error', 'bad-note'); end if;
  if cardinality(v_f) = 0 and v_note is null then return jsonb_build_object('error', 'bad-fields'); end if;
  v_due := public.ops_add_business_days(now(),
    coalesce(public.app_setting('quote_details_days', (now() at time zone public.agency_tz())::date), 3)::int);
  update public.quotations x
     set details_ask = jsonb_build_object('fields', to_jsonb(v_f), 'note', v_note),
         details_asked_at = now(), details_asked_by = me.name, details_due = v_due, details_at = null, details = null
   where x.id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand, q.ref || ' · Details asked: ' ||
          replace(substr(public.quote_details_lines(v_f, v_note, false), 3), E'\n• ', ', ') ||
          ' · Reply by ' || public.register_day((v_due at time zone public.agency_tz())::date));
  -- The same words as the email, for WhatsApp by hand.
  w := public.quote_details_words(q.id, v_f, v_note, v_due, 'whatsapp');
  return jsonb_build_object('ok', true, 'due', v_due, 'key', q.access_key, 'text', w->>'text');
end $$;
revoke all on function public.quotation_details_ask(uuid, text[], text) from public, anon;
grant execute on function public.quotation_details_ask(uuid, text[], text) to authenticated;

select public.functions_tidy();
