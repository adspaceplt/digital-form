-- ===========================================================================
-- DOCUMENT TEMPLATE SIGNING — templates that are signed, chopped and sealed (2026-12-05)
-- ===========================================================================
-- WHY (the user approved mockup v2 on draft PR #1691, 5 Dec): a template
-- states how its documents are signed and kept, and a document issued from
-- it carries a status track (Draft, Issued, Awaiting signature, Signed,
-- Sealed), signed on paper with its scan or (release B) online, and kept
-- as a sealed copy with the shared Record of this Document.
-- LAYERS (DESIGN.md §7): the signing options are content (layer 3, on
-- `doc_templates`); the company chop is agency (layer 2, `agency_profile`
-- `chop_url`); `document_signing` hangs off `documents` by its id (layer 1);
-- a document's snapshot keeps the options as issued (layer 4).
-- WHAT IT CHANGES
--   * `doc_templates`: recipient (an Official letter's recipient block),
--     client_signs, sign_how (online or paper), client_chop, company_chop,
--     sealed, signer_id (a fixed signer, else chosen at issue) and
--     issue_fields (a list or a line asked at issue), each refused where it
--     cannot apply (an internal form is never signed or sealed, a client's
--     chop comes only with a signature on paper, on the scan).
--   * `doc_template_save` takes `p_signing` (a page from before sends none
--     and keeps the template's), checks the words against the document's
--     fields and the template's own, refuses `no-chop` where the agency
--     profile holds no company chop, `bad-signer`, `bad-field-name`,
--     `field-taken`, `field-twice`, `too-many-fields`.
--   * `doc_template_issue` takes `p_fields`, `p_email` and `p_drafted_at`:
--     the fields asked at issue filled (a list as words), the recipient's
--     email kept, the template's options held in the snapshot, the
--     template's own signer used, its status track started.
--   * `document_signing` (RLS on, no policy, no grant) and `doc_record`,
--     `doc_sign_paper`, `doc_sign_revert` (Undo before sealing),
--     `doc_file_may` (sign-upload, as the caller), `doc_seal_intent` (the
--     service role's), `doc_seal` and `doc_file_key` (sign-download).
--   * `agency_profile_set` takes `chop_url` (Company chop).
--   * `activity_section` files `document.sealed` and `document.sent` under
--     Documents.
--   * `verify_find` answers a sealed document's steps and its file check;
--     `verify_file` checks a sealed document's file.
--   * Online signing (the client's /sign/ page, approved by the user on
--     5 Dec): `doc_sign_send` (the doc-sign function as the colleague) makes
--     the link's key and files the send; `doc_sign_read` and
--     `doc_sign_finish` (anon, joining `open_to_anon`), `doc_sign_code`,
--     `doc_sign_mail` and `doc_sign_seal_key` (the service role's);
--     `document_sign_codes` (RLS on, no policy, no grant). A signature
--     online is the signature alone, with no chop.
--   * `docsign_email_templates`: the request to sign and the signed copy,
--     edited in Settings › Templates › Emails (`docsign_email_templates_get`,
--     `docsign_email_template_save`, fields `template_fields('docsign')`),
--     filed in Messages' Email log (`system_emails` kinds `doc_sign_request`,
--     `doc_sign_copy`; `mail_log`).
--   * `page_keys` and `page_name` take `sign` (Document signing): Page
--     availability covers the signing page.
-- ORDER: 2026-10-07-function-hygiene.sql again (`doc_sign_read` and
-- `doc_sign_finish` join `open_to_anon`), this file, then `sign-upload`,
-- `sign-download` and `doc-sign`, then the pages.
-- An open tab from before saves and issues as before (the new arguments
-- default), and reads no record.
-- ROLLBACK (in order): the pages from before; `sign-upload` and
-- `sign-download` from before; run `agency_profile_set`,
-- `activity_section`, `verify_file` and `verify_find` from their last
-- bands; drop function public.doc_template_issue(uuid, uuid, jsonb, text,
-- date, jsonb, text, jsonb, text, timestamptz) and public.doc_template_save
-- (… timestamptz, jsonb), then run both from DOCUMENT TEMPLATES; drop
-- function public.doc_file_key(uuid, text), public.doc_seal(uuid, text,
-- text), public.doc_seal_intent(uuid, text, text), public.doc_sign_revert
-- (uuid), public.doc_sign_paper(uuid, jsonb), public.doc_file_may(uuid,
-- text), public.doc_record(uuid), public.doc_list_words(jsonb, text),
-- public.doc_template_check(text, text[]), public.doc_issue_fields(jsonb);
-- drop table public.document_signing; alter table public.doc_templates
-- drop constraint doc_templates_signing_check, drop column recipient,
-- client_signs, sign_how, client_chop, company_chop, sealed, signer_id,
-- issue_fields; drop the online signing functions named above, then table
-- public.document_sign_codes and public.docsign_email_templates; run
-- `template_fields`, `template_fields_all`, `mail_log`, `page_keys` and
-- `page_name` from their last bands. The profile's `chop_url` row may stay. Safe to run twice.
-- ===========================================================================

-- DOCUMENT TEMPLATE SIGNING -------------------------------------------------

/* How a template is signed, chopped and kept: each a switch the admin sets
   in step 3 of the template, hidden where it cannot apply. `signed` stays
   the agency's own signature block. */
alter table public.doc_templates add column if not exists recipient    boolean not null default true;
alter table public.doc_templates add column if not exists client_signs boolean not null default false;
alter table public.doc_templates add column if not exists sign_how     text not null default 'online';
alter table public.doc_templates add column if not exists client_chop  boolean not null default false;
alter table public.doc_templates add column if not exists company_chop boolean not null default false;
alter table public.doc_templates add column if not exists sealed       boolean not null default false;
alter table public.doc_templates add column if not exists signer_id    uuid references public.team_members(id) on delete set null;
alter table public.doc_templates add column if not exists issue_fields jsonb not null default '[]'::jsonb;
alter table public.doc_templates drop constraint if exists doc_templates_signing_check;
alter table public.doc_templates add constraint doc_templates_signing_check check (
  sign_how in ('online', 'paper') and jsonb_typeof(issue_fields) = 'array'
  and ((client_signs and sign_how = 'paper') or not client_chop) and not (internal and (client_signs or sealed))) not valid;

/* The agency's company chop, an image on the web, set in Settings ›
   Agency profile. Never published with the pages' build: read by a
   colleague's page and by the documents that print it. */
insert into public.agency_profile (key, value) values ('chop_url', '') on conflict (key) do nothing;

/* A document's signing, one row a document from a template: the times its
   status track reads (drafted, issued, signed, sealed), the signature
   (online or on paper, with the scan's private key), and the sealed copy.
   Read and written through the functions below alone. */
create table if not exists public.document_signing (
  document_id   uuid primary key references public.documents(id) on delete cascade,
  drafted_at    timestamptz,
  issued_at     timestamptz not null default now(),
  sign_key      text unique check (sign_key is null or sign_key ~ '^[a-z0-9]{12}$'),
  sent_at       timestamptz,
  sent_to       text,
  sent_by       text,
  sent_by_id    uuid references public.team_members(id) on delete set null,
  signed_at     timestamptz,
  signed        jsonb,
  scan_key      text check (scan_key is null or scan_key ~ '^private/documents/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$'),
  seal_intent   jsonb,
  seal_key      text check (seal_key is null or seal_key ~ '^private/documents/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'),
  seal_sha      text check (seal_sha is null or seal_sha ~ '^[0-9a-f]{64}$'),
  file_sha      text check (file_sha is null or file_sha ~ '^[0-9a-f]{64}$'),
  sealed_at     timestamptz,
  sealed_by     text,
  sealed_by_id  uuid references public.team_members(id) on delete set null,
  updated_at    timestamptz not null default now()
);
alter table public.document_signing enable row level security;
revoke all on table public.document_signing from public, anon, authenticated;

/* The fields a template asks for at issue (a list or a line of text),
   named in lower case, never one the document fills itself. */
create or replace function public.doc_issue_fields(p_fields jsonb)
returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_f jsonb;
  v_name text;
  v_type text;
  v_hint text;
  v_seen text[] := '{}';
begin
  if p_fields is null then return v_out; end if;
  if jsonb_typeof(p_fields) <> 'array' then return jsonb_build_object('error', 'bad-fields'); end if;
  if jsonb_array_length(p_fields) > 10 then return jsonb_build_object('error', 'too-many-fields'); end if;
  for v_f in select e from jsonb_array_elements(p_fields) e loop
    v_name := lower(btrim(regexp_replace(coalesce(v_f ->> 'name', ''), '\s+', ' ', 'g')));
    v_type := coalesce(v_f ->> 'type', 'text');
    v_hint := btrim(regexp_replace(coalesce(v_f ->> 'hint', ''), '\s+', ' ', 'g'));
    if v_name !~ '^[a-z][a-z0-9 ]{1,39}$' then return jsonb_build_object('error', 'bad-field-name', 'field', v_name); end if;
    if v_name = any (public.template_fields('document')) then return jsonb_build_object('error', 'field-taken', 'field', v_name); end if;
    if v_name = any (v_seen) then return jsonb_build_object('error', 'field-twice', 'field', v_name); end if;
    if v_type not in ('text', 'list') then return jsonb_build_object('error', 'bad-field-type', 'field', v_name); end if;
    if length(v_hint) > 80 then return jsonb_build_object('error', 'too-long'); end if;
    v_seen := v_seen || v_name;
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_name, 'type', v_type, 'hint', v_hint));
  end loop;
  return v_out;
end $$;
revoke all on function public.doc_issue_fields(jsonb) from public, anon, authenticated;

/* A template's words checked against the document's fields and its own. */
create or replace function public.doc_template_check(p_text text, p_own text[])
returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('error', 'unknown-field', 'field', '{' || m[1] || '}',
           'fields', to_jsonb(public.template_fields('document') || coalesce(p_own, '{}'::text[])))
    from regexp_matches(coalesce(p_text, ''), '\{\s*([^{}]*?)\s*\}', 'g') as m
   where lower(regexp_replace(m[1], '\s+', ' ', 'g')) <> all (public.template_fields('document') || coalesce(p_own, '{}'::text[]))
   limit 1 $$;
revoke all on function public.doc_template_check(text, text[]) from public, anon, authenticated;

/* A list typed at issue, read as words: "a, b and c" (中文 "a、b和c"). */
create or replace function public.doc_list_words(p_items jsonb, p_lang text)
returns text
language sql immutable set search_path = public as $$
  with i as (
    select btrim(regexp_replace(e, '\s+', ' ', 'g')) as v, o
      from jsonb_array_elements_text(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) with ordinality as x (e, o)
     where btrim(e) <> ''),
  n as (select count(*) as c from i)
  select case when (select c from n) = 0 then ''
              when (select c from n) = 1 then (select v from i)
              else (select string_agg(v, case when p_lang = 'zh' then '、' else ', ' end order by o) from i where o < (select max(o) from i))
                   || case when p_lang = 'zh' then '和' else ' and ' end || (select v from i order by o desc limit 1) end $$;
revoke all on function public.doc_list_words(jsonb, text) from public, anon, authenticated;

/* Every standing template with its words in force today (the latest
   version where none is yet), for Settings and for Documents › New
   document; with how it is signed and whether the agency profile holds
   its company chop. */
create or replace function public.doc_templates_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_admin boolean := public.ops_granted('team.settings', 'manage');
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'manage', v_admin,
    'fields', to_jsonb(public.template_fields('document')),
    'chop', coalesce(public.agency('chop_url'), '') <> '',
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'language', t.language, 'format', t.format, 'internal', t.internal,
      'signed', t.signed, 'series', t.series, 'to_line', t.to_line, 'attention_line', t.attention_line,
      'address_line', t.address_line, 'date_line', t.date_line, 'last_used_at', t.last_used_at,
      'recipient', t.recipient, 'client_signs', t.client_signs, 'sign_how', t.sign_how, 'client_chop', t.client_chop,
      'company_chop', t.company_chop, 'sealed', t.sealed, 'signer_id', t.signer_id, 'issue_fields', t.issue_fields,
      'use_section', t.use_section, 'use_level', t.use_level, 'may_use', public.allowed(t.use_section, t.use_level),
      'updated_at', t.updated_at, 'version', w.version, 'effective_from', w.effective_from,
      'subject', w.subject, 'body', w.body) order by lower(t.name))
      from public.doc_templates t
      cross join lateral (
        select x.version, x.effective_from, x.subject, x.body from public.templates x
         where x.key = t.tpl_key and x.language = t.language and x.status = 'live'
         order by (x.effective_from <= v_today) desc, case when x.effective_from <= v_today then x.effective_from end desc nulls last,
                  case when x.effective_from <= v_today then x.version end desc nulls last, x.effective_from, x.version
         limit 1) w
      where t.removed_at is null and (v_admin or public.allowed(t.use_section, t.use_level))), '[]'::jsonb),
    /* The built-in documents beside them: each document type offered (a
       Quotation Cover never: it opens every quotation), the Letter of
       Offer and the employment letters, each with who can use it. */
    'builtins', coalesce((select jsonb_agg(b order by b ->> 'order', b ->> 'name') from (
      select jsonb_build_object('kind', 'type', 'key', d.id, 'name', d.name, 'family', d.family, 'signed', d.signed,
               'use_section', public.doc_type_use(d.family, d.use_section), 'use_level', d.use_level,
               'may_use', public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work'),
               'last_used_at', (select max(x.created_at) from public.documents x where x.type_id = d.id),
               'order', '1-' || lpad(d.position::text, 4, '0')) as b
        from public.doc_types d
       where d.active and d.family <> 'quote_cover'
         and (v_admin or (public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work')))
      union all
      select jsonb_build_object('kind', 'builtin', 'key', k.key, 'use_section', k.use_section, 'use_level', k.use_level,
               'may_use', public.allowed(k.use_section, k.use_level),
               'last_used_at', case k.key when 'offer' then (select max(c.created_at) from public.client_documents c where c.kind = 'offer')
                 else (select max(h.made_at) from public.hiring_docs h where h.kind = substr(k.key, 4)) end,
               'order', '2-' || k.key) as b
        from public.doc_builtins k
       where v_admin) z), '[]'::jsonb));
end $$;
revoke all on function public.doc_templates_list() from public, anon;
grant execute on function public.doc_templates_list() to authenticated;

/* A template made or changed. Its layout and signing change in place;
   changed words are a new version in the store, live from today, the
   earlier kept for the documents issued under it. Every line is checked
   against the document's fields and the template's own before anything is
   written. `p_signing` (step 3 and the fields asked at issue) left out
   keeps what the template holds. */
drop function if exists public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz);
create or replace function public.doc_template_save(p_id uuid, p_name text, p_language text, p_format text,
  p_internal boolean, p_signed boolean, p_series text, p_to text, p_attention text, p_address text,
  p_date_line text, p_subject text, p_body text, p_use_section text, p_use_level text, p_expected timestamptz default null,
  p_signing jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_s text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_to text := btrim(coalesce(p_to, ''));
  v_at text := btrim(coalesce(p_attention, ''));
  v_ad text := btrim(replace(coalesce(p_address, ''), E'\r', ''));
  v_dl text := btrim(coalesce(p_date_line, ''));
  v_int boolean := coalesce(p_internal, false) and p_format = 'standard';
  v_row public.doc_templates;
  v_cur public.templates;
  v_chk jsonb;
  v_ver int;
  v_key text;
  v_sg jsonb := case when jsonb_typeof(p_signing) = 'object' then p_signing end;
  v_old public.doc_templates;
  v_rcpt boolean;
  v_cs boolean;
  v_how text;
  v_cc boolean;
  v_chop boolean;
  v_seal boolean;
  v_signer uuid;
  v_fields jsonb;
  v_own text[];
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_use_section is null or p_use_section not in ('register.documents', 'clients.documents', 'register.hr')
     or p_use_level is null or p_use_level not in ('work', 'manage') then return jsonb_build_object('error', 'bad-use'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_language is null or p_language not in ('en', 'zh') then return jsonb_build_object('error', 'bad-lang'); end if;
  if p_format is null or p_format not in ('letter', 'standard') then return jsonb_build_object('error', 'bad-format'); end if;
  if p_series is null or p_series not in ('doc_letter', 'doc_internal', 'doc_standard') then return jsonb_build_object('error', 'bad-series'); end if;
  if length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 20000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_to) > 200 or length(v_at) > 200 or length(v_ad) > 400 or length(v_dl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
  if p_id is not null then
    select * into v_old from public.doc_templates t where t.id = p_id;
  end if;
  /* Step 3 and the fields asked at issue: what the page sent, else what
     the template holds (a page from before sends none). An option that
     cannot apply is off: nothing signs an internal form, a chop of the
     client's needs the client's signature. */
  v_rcpt := coalesce((v_sg ->> 'recipient')::boolean, v_old.recipient, true);
  v_cs := coalesce((v_sg ->> 'client_signs')::boolean, v_old.client_signs, false) and not v_int;
  v_how := coalesce(v_sg ->> 'sign_how', v_old.sign_how, 'online');
  /* A client's chop comes only on paper, on the scan: online signing is
     the signature alone (the user, 5 Dec). */
  v_cc := coalesce((v_sg ->> 'client_chop')::boolean, v_old.client_chop, false) and v_cs and v_how = 'paper';
  v_chop := coalesce((v_sg ->> 'company_chop')::boolean, v_old.company_chop, false);
  v_seal := coalesce((v_sg ->> 'sealed')::boolean, v_old.sealed, false) and not v_int;
  v_signer := case when v_sg is not null and v_sg ? 'signer_id' then nullif(v_sg ->> 'signer_id', '')::uuid else v_old.signer_id end;
  v_fields := public.doc_issue_fields(case when v_sg is not null and v_sg ? 'fields' then v_sg -> 'fields' else coalesce(v_old.issue_fields, '[]'::jsonb) end);
  if jsonb_typeof(v_fields) = 'object' then return v_fields; end if;
  if v_how not in ('online', 'paper') then return jsonb_build_object('error', 'bad-how'); end if;
  if v_chop and coalesce(public.agency('chop_url'), '') = '' then return jsonb_build_object('error', 'no-chop'); end if;
  if v_signer is not null and not exists (select 1 from public.team_members m where m.id = v_signer and m.active) then
    return jsonb_build_object('error', 'bad-signer');
  end if;
  select coalesce(array_agg(f ->> 'name'), '{}'::text[]) into v_own from jsonb_array_elements(v_fields) f;
  v_chk := public.doc_template_check(concat_ws(E'\n', v_to, v_at, v_ad, v_dl, v_s, v_b), v_own);
  if v_chk is not null then return v_chk; end if;
  if exists (select 1 from public.doc_templates t where lower(btrim(t.name)) = lower(v_name) and t.removed_at is null
              and t.id is distinct from p_id) then
    return jsonb_build_object('error', 'taken');
  end if;

  if p_id is null then
    v_key := 'document.' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    insert into public.doc_templates (name, language, format, internal, signed, series, to_line, attention_line,
      address_line, date_line, use_section, use_level, tpl_key, created_by_id, recipient, client_signs, sign_how,
      client_chop, company_chop, sealed, signer_id, issue_fields)
    values (v_name, p_language, p_format, v_int, coalesce(p_signed, false), p_series, v_to, v_at, v_ad, v_dl,
      p_use_section, p_use_level, v_key, me.id, v_rcpt, v_cs, v_how, v_cc, v_chop, v_seal, v_signer, v_fields)
    returning * into v_row;
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
      created_by_id, published_by_id, published_at)
    values (v_key, 'document', p_language, 1, v_s, v_b, 'live', v_today, me.id, me.id, now());
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'document.template', 'Document templates', v_name || ' · created');
    return jsonb_build_object('ok', true, 'id', v_row.id, 'version', 1, 'updated_at', v_row.updated_at);
  end if;

  select * into v_row from public.doc_templates t where t.id = p_id for update;
  if v_row.id is null or v_row.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and v_row.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'updated_at', v_row.updated_at);
  end if;
  perform pg_advisory_xact_lock(hashtext('templates:' || v_row.tpl_key));
  select * into v_cur from public.templates x
   where x.key = v_row.tpl_key and x.language = p_language and x.status = 'live'
   order by x.effective_from desc, x.version desc limit 1;
  v_ver := coalesce(v_cur.version, 0);
  if v_cur.id is null or v_cur.subject is distinct from v_s or v_cur.body is distinct from v_b then
    select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x
     where x.key = v_row.tpl_key and x.language = p_language;
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
      created_by_id, published_by_id, published_at)
    values (v_row.tpl_key, 'document', p_language, v_ver, v_s, v_b, 'live',
      greatest(v_today, coalesce(v_cur.effective_from, v_today)), me.id, me.id, now());
  end if;
  update public.doc_templates t set name = v_name, language = p_language, format = p_format, internal = v_int,
    signed = coalesce(p_signed, false), series = p_series, to_line = v_to, attention_line = v_at,
    address_line = v_ad, date_line = v_dl, use_section = p_use_section, use_level = p_use_level,
    recipient = v_rcpt, client_signs = v_cs, sign_how = v_how, client_chop = v_cc, company_chop = v_chop,
    sealed = v_seal, signer_id = v_signer, issue_fields = v_fields, updated_at = now()
   where t.id = v_row.id
  returning * into v_row;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.template', 'Document templates', v_name || ' · Version ' || v_ver);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'version', v_ver, 'updated_at', v_row.updated_at);
end $$;
revoke all on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb) from public, anon;
grant execute on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb) to authenticated;

/* A document from a template: numbered in its series on its day, filled
   from the version in force that day (the first version where the day is
   before it), filed in the Documents register under the client picked, or
   under Other with none. Every field the words hold is required, the
   fields asked at issue among them (`p_fields`: a list as its items, a
   line as its words). How it is signed, chopped and kept is the
   template's at issue, held in the document's snapshot; its status track
   starts here (`document_signing`). A fixed signer is the template's. */
drop function if exists public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text);
create or replace function public.doc_template_issue(p_template uuid, p_client uuid, p_values jsonb,
  p_subject text, p_issued_at date, p_signatory jsonb, p_idem text,
  p_fields jsonb default null, p_email text default null, p_drafted_at timestamptz default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  t      public.doc_templates;
  w      public.templates;
  cl     public.clients;
  sg     public.team_members;
  v_old  public.documents;
  v_day  date := coalesce(p_issued_at, (now() at time zone public.agency_tz())::date);
  v_fam  text;
  v_ref  text;
  v_vals jsonb;
  v_sub  text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_f    jsonb;
  v_miss text;
  v_out  jsonb := '{}'::jsonb;
  v_part text;
  v_id   uuid;
  v_signer text := btrim(coalesce(p_signatory ->> 'name', ''));
  v_desig text := btrim(coalesce(p_signatory ->> 'designation', ''));
  v_sid  uuid;
  v_own  jsonb := '{}'::jsonb;
  v_x    jsonb;
  v_v    jsonb;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_chop text := '';
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.doc_templates x where x.id = p_template;
  if t.id is null or t.removed_at is not null then return jsonb_build_object('error', 'no-template'); end if;
  /* Who can use it is the template's; it is filed where that access
     reads it: an HR template under HR, a Clients one under its client. */
  if not public.allowed(t.use_section, t.use_level) then return jsonb_build_object('error', 'denied'); end if;
  if t.use_section = 'clients.documents' and p_client is null then return jsonb_build_object('error', 'no-client'); end if;
  v_fam := case when t.use_section = 'register.hr' then 'hr' when p_client is null then 'other' else 'client' end;
  if not public.register_may(v_fam, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not public.doc_day_ok(v_day) then return jsonb_build_object('error', 'bad-date'); end if;
  if length(v_sub) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if p_client is not null then
    select * into cl from public.clients c where c.id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
  end if;
  if v_email <> '' and (length(v_email) > 254 or v_email !~ '^[^@\s<>"'']+@[a-z0-9-]+(\.[a-z0-9-]+)+$') then
    return jsonb_build_object('error', 'bad-email');
  end if;
  /* The template's own signer where it names one; else the one chosen. */
  if t.signed and t.signer_id is not null then
    select * into sg from public.team_members m where m.id = t.signer_id;
    if sg.id is null or not sg.active then return jsonb_build_object('error', 'no-signatory'); end if;
    v_signer := sg.name; v_desig := coalesce(sg.designation, ''); v_sid := sg.id;
  elsif v_signer <> '' then
    select m.id into v_sid from public.team_members m where m.active and m.name = v_signer order by m.created_at limit 1;
  end if;
  if v_signer <> '' and not public.issuer_name_ok(v_signer) then return jsonb_build_object('error', 'issuer-name', 'name', v_signer); end if;
  if t.signed and v_signer = '' then return jsonb_build_object('error', 'no-signatory'); end if;
  if t.company_chop then
    v_chop := coalesce(public.agency('chop_url'), '');
    if v_chop = '' then return jsonb_build_object('error', 'no-chop'); end if;
  end if;

  if coalesce(btrim(p_idem), '') <> '' then
    select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
    if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial); end if;
  end if;

  select * into w from public.templates x
   where x.key = t.tpl_key and x.language = t.language and x.status = 'live'
   order by (x.effective_from <= v_day) desc, case when x.effective_from <= v_day then x.effective_from end desc nulls last,
            case when x.effective_from <= v_day then x.version end desc nulls last, x.effective_from, x.version
   limit 1;
  if w.id is null then return jsonb_build_object('error', 'no-template'); end if;

  /* The fields asked at issue: each its own words, a list read as words. */
  for v_x in select e from jsonb_array_elements(t.issue_fields) e loop
    v_v := case when jsonb_typeof(p_fields) = 'object' then p_fields -> (v_x ->> 'name') end;
    if v_x ->> 'type' = 'list' then
      if v_v is not null and jsonb_typeof(v_v) <> 'array' then return jsonb_build_object('error', 'bad-fields'); end if;
      if v_v is not null and (jsonb_array_length(v_v) > 20
         or exists (select 1 from jsonb_array_elements_text(v_v) i where length(btrim(i)) > 80)) then
        return jsonb_build_object('error', 'too-long');
      end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', public.doc_list_words(coalesce(v_v, '[]'::jsonb), t.language));
    else
      if v_v is not null and jsonb_typeof(v_v) <> 'string' then return jsonb_build_object('error', 'bad-fields'); end if;
      if length(btrim(coalesce(v_v #>> '{}', ''))) > 400 then return jsonb_build_object('error', 'too-long'); end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', btrim(regexp_replace(coalesce(v_v #>> '{}', ''), '\s+', ' ', 'g')));
    end if;
  end loop;

  v_ref := public.doc_series_ref(t.series, v_day);
  if v_ref is null then return jsonb_build_object('error', 'no-serial'); end if;
  -- The page's values for the recipient, the signer and the date; the
  -- reference, the subject and the agency's fields are the database's.
  v_vals := public.agency_fields()
    || coalesce((select jsonb_object_agg(public.template_norm(k), left(btrim(v), 400))
                   from jsonb_each_text(case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end) e(k, v)
                  where public.template_norm(k) in ('date', 'recipient name', 'attention', 'company', 'address')), '{}'::jsonb)
    || v_own
    || jsonb_build_object('reference', v_ref, 'subject', v_sub, 'signer name', v_signer, 'signer title', v_desig);
  foreach v_part in array array['to', 'attn', 'address', 'date', 'title', 'body'] loop
    v_f := public.template_fill(case
      when v_part in ('to', 'attn', 'address') and t.format = 'letter' and not t.recipient then ''
      when v_part = 'to' then t.to_line when v_part = 'attn' then t.attention_line
      when v_part = 'address' then t.address_line when v_part = 'date' then t.date_line when v_part = 'title' then w.subject else w.body end, v_vals);
    v_miss := v_f -> 'missing' ->> 0;
    if v_miss is not null then return jsonb_build_object('error', 'missing-field', 'field', v_miss); end if;
    v_out := v_out || jsonb_build_object(v_part, v_f ->> 'text');
  end loop;

  insert into public.documents
    (type_id, family, kind, serial, client_id, issued_at, title, salutation, closing, recipient, body, languages,
     signatory, signed, source, issued_by, idem_key, template_id, template_version)
  values
    (null, v_fam, t.name, v_ref, p_client, v_day, v_out ->> 'title', '', '',
     jsonb_build_object('name', v_out ->> 'to', 'attn', v_out ->> 'attn', 'address', v_out ->> 'address', 'date', v_out ->> 'date')
       || case when v_email <> '' then jsonb_build_object('email', v_email) else '{}'::jsonb end,
     jsonb_build_object(t.language, v_out ->> 'body', 'template',
       jsonb_build_object('format', t.format, 'internal', t.internal, 'subject', v_sub, 'recipient', t.recipient,
         'client_signs', t.client_signs, 'sign_how', t.sign_how, 'client_chop', t.client_chop,
         'company_chop', t.company_chop, 'chop_url', nullif(v_chop, ''), 'sealed', t.sealed,
         'company', case when p_client is not null then coalesce(nullif(cl.legal_name, ''), cl.name) else nullif(v_out ->> 'to', '') end,
         'fields', v_own)),
     array[t.language],
     case when v_signer <> '' then jsonb_build_object('name', v_signer, 'designation', v_desig)
       || case when v_sid is not null then jsonb_build_object('id', v_sid) else '{}'::jsonb end end,
     t.signed, 'portal', me.name, nullif(btrim(p_idem), ''), t.id, w.version)
  returning id into v_id;
  insert into public.document_signing (document_id, drafted_at, issued_at)
  values (v_id, case when p_drafted_at between now() - interval '1 day' and now() then p_drafted_at else now() end, now());
  update public.doc_templates x set last_used_at = now() where x.id = t.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.issued', coalesce(cl.name, 'Documents'), v_ref || ' · ' || t.name);
  return jsonb_build_object('ok', true, 'id', v_id, 'serial', v_ref);
exception
  when unique_violation then
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial); end if;
    end if;
    return jsonb_build_object('error', 'serial-taken');
end $$;
revoke all on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz) from public, anon;
grant execute on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz) to authenticated;

/* A document from a template, as the colleague reads it: how it is signed
   and kept, and its status track (Draft, Issued, Awaiting signature,
   Signed, Sealed), each step's time. A step that cannot apply is left
   out: a document the client does not sign has no signature to wait for,
   one with no sealed copy is never sealed. */
create or replace function public.doc_record(p_doc uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
  g public.document_signing;
  o jsonb;
  v_steps jsonb;
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if d.template_id is null then return jsonb_build_object('error', 'not-template'); end if;
  select * into g from public.document_signing x where x.document_id = d.id;
  o := coalesce(d.body -> 'template', '{}'::jsonb);
  select coalesce(jsonb_agg(jsonb_build_object('step', s.step, 'at', s.at, 'email', s.email, 'country', s.country, 'device', s.device)
           order by s.at), '[]'::jsonb) into v_steps
    from public.signing_steps s where s.doc_kind = 'document' and s.doc_id = d.id;
  return jsonb_build_object('ok', true, 'id', d.id, 'serial', d.serial, 'kind', d.kind, 'title', d.title,
    'family', d.family, 'client_id', d.client_id,
    'client', (select c.name from public.clients c where c.id = d.client_id),
    'company', o ->> 'company', 'recipient', d.recipient, 'signatory', d.signatory, 'issued_by', d.issued_by,
    'voided', d.voided_at is not null, 'code', d.doc_code,
    'client_signs', coalesce((o ->> 'client_signs')::boolean, false), 'sign_how', coalesce(o ->> 'sign_how', 'online'),
    'client_chop', coalesce((o ->> 'client_chop')::boolean, false), 'company_chop', coalesce((o ->> 'company_chop')::boolean, false),
    'sealed_copy', coalesce((o ->> 'sealed')::boolean, false),
    'drafted_at', coalesce(g.drafted_at, d.created_at), 'issued_at', coalesce(g.issued_at, d.created_at),
    'sent_at', g.sent_at, 'sent_to', g.sent_to, 'sent_by', g.sent_by,
    'signed_at', g.signed_at, 'signed', g.signed, 'scan', g.scan_key is not null,
    'sealed_at', g.sealed_at, 'sealed_by', g.sealed_by, 'sealed', g.seal_key is not null, 'seal_sha', g.seal_sha,
    'steps', v_steps,
    'checks', public.verify_checks_of('document', d.id),
    'may_work', public.register_may(d.family, 'work'));
end $$;
revoke all on function public.doc_record(uuid) from public, anon;
grant execute on function public.doc_record(uuid) to authenticated;

/* Which document a file is for, asked by sign-upload as the caller: a
   scan of the copy signed on paper while the signature is awaited, a
   sealed copy once it can be sealed. */
create or replace function public.doc_file_may(p_doc uuid, p_kind text)
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
  g public.document_signing;
  o jsonb;
begin
  if not public.is_team() then return null; end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or d.voided_at is not null or d.template_id is null or not public.register_may(d.family, 'work') then return null; end if;
  select * into g from public.document_signing x where x.document_id = d.id;
  if g.document_id is null or g.seal_key is not null then return null; end if;
  o := coalesce(d.body -> 'template', '{}'::jsonb);
  if p_kind = 'scan' and coalesce((o ->> 'client_signs')::boolean, false) and g.signed_at is null then return d.id; end if;
  if p_kind = 'seal' and coalesce((o ->> 'sealed')::boolean, false)
     and (g.signed_at is not null or not coalesce((o ->> 'client_signs')::boolean, false)) then return d.id; end if;
  return null;
end $$;
revoke all on function public.doc_file_may(uuid, text) from public, anon;
grant execute on function public.doc_file_may(uuid, text) to authenticated;

/* Signed on paper: the scan kept private under the document's folder, who
   signed it and on which day (from its issue to today), and whether the
   client's chop is on the scan. Before it is sealed, Undo clears it
   (`doc_sign_revert`); the scan is kept. */
create or replace function public.doc_sign_paper(p_doc uuid, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
  pl jsonb := case when jsonb_typeof(p_payload) = 'object' then p_payload else '{}'::jsonb end;
  v_key  text := btrim(coalesce(pl ->> 'scan_key', ''));
  v_name text := btrim(regexp_replace(coalesce(pl ->> 'name', ''), '\s+', ' ', 'g'));
  v_role text := btrim(regexp_replace(coalesce(pl ->> 'designation', ''), '\s+', ' ', 'g'));
  v_on   date;
  v_today date := (now() at time zone public.agency_tz())::date;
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
  if v_key !~ ('^private/documents/' || d.id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$') then return jsonb_build_object('error', 'no-scan'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if length(v_role) > 80 then return jsonb_build_object('error', 'too-long'); end if;
  if coalesce(pl ->> 'signed_on', '') !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(pl ->> 'signed_on', 'date') then
    return jsonb_build_object('error', 'bad-date');
  end if;
  v_on := (pl ->> 'signed_on')::date;
  if v_on < d.issued_at or v_on > v_today then return jsonb_build_object('error', 'bad-date', 'from', d.issued_at); end if;
  update public.document_signing x
     set signed_at = now(), scan_key = v_key, updated_at = now(),
         signed = jsonb_build_object('via', 'paper', 'signer', jsonb_build_object('name', v_name, 'designation', v_role),
           'on', v_on, 'chop', coalesce((pl ->> 'chop')::boolean, false), 'by', me.name, 'by_id', me.id)
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'paper');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.signed', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · signed on paper by ' || v_name);
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_sign_paper(uuid, jsonb) from public, anon;
grant execute on function public.doc_sign_paper(uuid, jsonb) to authenticated;

/* Undo of Mark as signed on paper, before the sealed copy is made. */
create or replace function public.doc_sign_revert(p_doc uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.document_id is null or g.signed_at is null then return jsonb_build_object('error', 'not-signed'); end if;
  if g.seal_key is not null then return jsonb_build_object('error', 'sealed'); end if;
  if coalesce(g.signed ->> 'via', '') <> 'paper' then return jsonb_build_object('error', 'online'); end if;
  update public.document_signing x set signed_at = null, signed = null, scan_key = null, updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'unsigned');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.unsigned', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · marked not signed');
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_sign_revert(uuid) from public, anon;
grant execute on function public.doc_sign_revert(uuid) to authenticated;

/* The sealed copy's upload, recorded by sign-upload (the service role's)
   with the SHA-256 S3 is told to hold it to. */
create or replace function public.doc_seal_intent(p_doc uuid, p_key text, p_sha text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if coalesce(p_key, '') !~ ('^private/documents/' || p_doc::text || '/[0-9a-f-]{36}\.pdf$')
     or coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad-key'); end if;
  update public.document_signing x set seal_intent = jsonb_build_object('key', p_key, 'sha', p_sha, 'at', now()), updated_at = now()
   where x.document_id = p_doc and x.seal_key is null;
  if not found then return jsonb_build_object('error', 'kept'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.doc_seal_intent(uuid, text, text) from public, anon, authenticated;
grant execute on function public.doc_seal_intent(uuid, text, text) to service_role;

/* The sealed copy kept, once: the key and the whole file's SHA-256 as
   sign-upload recorded them, and the signed pages' hash the Record page
   prints. Never replaced. */
create or replace function public.doc_seal(p_doc uuid, p_key text, p_sha text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if public.doc_file_may(p_doc, 'seal') is null then
    select * into g from public.document_signing x where x.document_id = p_doc;
    if g.seal_key is not null then return jsonb_build_object('ok', true, 'kept', true); end if;
    return jsonb_build_object('error', 'not-ready');
  end if;
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.seal_key is not null then return jsonb_build_object('ok', true, 'kept', true); end if;
  if g.seal_intent is null or g.seal_intent ->> 'key' is distinct from p_key then return jsonb_build_object('error', 'bad-key'); end if;
  if coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad-sha'); end if;
  update public.document_signing x
     set seal_key = p_key, file_sha = g.seal_intent ->> 'sha', seal_sha = p_sha, sealed_at = now(),
         sealed_by = me.name, sealed_by_id = me.id, updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'sealed');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.sealed', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · sealed');
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_seal(uuid, text, text) from public, anon;
grant execute on function public.doc_seal(uuid, text, text) to authenticated;

/* A kept file's key, as the caller reads the document (sign-download): its
   sealed copy, or the scan of the copy signed on paper. */
create or replace function public.doc_file_key(p_doc uuid, p_kind text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
  g public.document_signing;
  v_key text;
begin
  if not public.is_team() then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.document_id = d.id;
  v_key := case p_kind when 'seal' then g.seal_key when 'scan' then g.scan_key end;
  if v_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', v_key, 'client', 'documents/' || d.id::text);
end $$;
revoke all on function public.doc_file_key(uuid, text) from public, anon;
grant execute on function public.doc_file_key(uuid, text) to authenticated;

-- ONLINE SIGNING -------------------------------------------------------------

/* A signing code: six digits kept hashed, 15 minutes, five tries, five a
   document an hour and ten an address an hour, as a quotation's. */
create table if not exists public.document_sign_codes (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  code_hash   text not null,
  email       text not null,
  payload     jsonb not null,
  tries       int not null default 0,
  used_at     timestamptz,
  caller_ip   text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists document_sign_codes_doc_idx on public.document_sign_codes (document_id, created_at desc);
alter table public.document_sign_codes enable row level security;
revoke all on table public.document_sign_codes from public, anon, authenticated;

/* The two emails' words: the request to sign and the signed copy, edited
   in Settings › Templates › Emails (Client email templates, Signing). */
create table if not exists public.docsign_email_templates (
  kind        text not null check (kind in ('request', 'copy')),
  lang        text not null check (lang in ('en')),
  subject     text not null,
  body        text not null,
  button      text not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.team_members(id) on delete set null,
  primary key (kind, lang)
);
alter table public.docsign_email_templates enable row level security;
revoke all on table public.docsign_email_templates from public, anon, authenticated;
insert into public.docsign_email_templates (kind, lang, subject, body, button)
select x.kind, x.lang, x.subject, x.body, x.button from (values
  ('request', 'en', 'Please sign: {document} ({reference})',
   E'Dear {name},\n\n{issued by} of {agency} has issued the {document} ({reference}) for {company} to sign.\n\n'
     || E'You will confirm your signature with a code sent to this email address.',
   'Read and sign'),
  ('copy', 'en', 'Signed copy: {document} ({reference})',
   E'Dear {name},\n\nThe {document} ({reference}), signed by {signed by} on {signed on}, is confirmed and sealed. '
     || E'Keep this copy for your records.\n\nIts Document ID is {document id}.',
   'Download signed copy')
) as x (kind, lang, subject, body, button)
where not exists (select 1 from public.docsign_email_templates);

create or replace function public.docsign_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', t.kind, 'lang', t.lang, 'subject', t.subject, 'body', t.body, 'button', t.button,
      'updated_at', t.updated_at, 'updated_by', m.name)
      order by array_position(array['request', 'copy'], t.kind))
      from public.docsign_email_templates t left join public.team_members m on m.id = t.updated_by), '[]'::jsonb)) end
$$;
revoke all on function public.docsign_email_templates_get() from public, anon;
grant execute on function public.docsign_email_templates_get() to authenticated;

create or replace function public.docsign_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  t     public.docsign_email_templates;
  v_s   text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b   text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_btn text := btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g'));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.docsign_email_templates x where x.kind = p_kind and x.lang = 'en' for update;
  if t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'docsign');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.button is distinct from v_btn then moved := moved || ('Button: ' || t.button || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.docsign_email_templates x set subject = v_s, body = v_b, button = v_btn, updated_at = now(), updated_by = me.id
   where x.kind = t.kind and x.lang = t.lang;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case t.kind when 'request' then 'Request to sign' else 'Signed copy' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.docsign_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.docsign_email_template_save(text, text, text, text) to authenticated;

/* An address shown on the signing page: its first letter and its domain. */
create or replace function public.doc_sign_masked(p_email text)
returns text language sql immutable set search_path = public as $$
  select case when position('@' in coalesce(p_email, '')) > 1
    then left(p_email, 1) || '•••@' || split_part(p_email, '@', 2) else '' end $$;
revoke all on function public.doc_sign_masked(text) from public, anon, authenticated;

/* The document a signing link opens, while it may be signed: issued from a
   template the client signs, not void, not yet signed. */
create or replace function public.doc_sign_open(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g public.document_signing;
  d public.documents;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into d from public.documents x where x.id = g.document_id;
  if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'void'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed', 'id', d.id); end if;
  return jsonb_build_object('ok', true, 'id', d.id);
end $$;
revoke all on function public.doc_sign_open(text) from public, anon, authenticated;

/* Send for signature (the doc-sign function, as the colleague who
   pressed): the link's key made once, the address it goes to, the step
   and the Activity record; answers what the email names. */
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
  v_key := coalesce(g.sign_key, left(encode(gen_random_bytes(9), 'hex'), 12));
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

/* An email's words, filled (the service role's): the request to sign
   while it may be signed, the signed copy once sealed. */
create or replace function public.doc_sign_mail(p_doc uuid, p_kind text)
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
  if d.id is null or g.document_id is null or t.kind is null or g.sign_key is null or g.sent_to is null then
    return jsonb_build_object('error', 'not-found');
  end if;
  if p_kind = 'request' and (g.signed_at is not null or d.voided_at is not null) then return jsonb_build_object('error', 'signed'); end if;
  if p_kind = 'copy' and g.seal_key is null then return jsonb_build_object('error', 'not-sealed'); end if;
  sd := coalesce(g.signed, '{}'::jsonb);
  v := public.agency_fields() || jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(nullif(d.recipient ->> 'attn', ''), d.recipient ->> 'name', ''),
    'company', coalesce(d.body -> 'template' ->> 'company', d.recipient ->> 'name', ''),
    'document', d.kind, 'reference', d.serial,
    'issued by', coalesce(d.signatory ->> 'name', d.issued_by, ''),
    'signed by', sd -> 'signer' ->> 'name',
    'signed on', case when g.signed_at is not null then public.register_day((g.signed_at at time zone public.agency_tz())::date) end,
    'document id', case when d.doc_code is not null then left(d.doc_code, 4) || '-' || substr(d.doc_code, 5) end,
    'link', 'https://' || public.agency('portal_domain') || '/sign/?k=' || g.sign_key));
  foreach f in array array[t.subject, t.body, t.button] loop
    r := r || ((public.template_fill(f, v)) ->> 'text');
  end loop;
  return jsonb_build_object('ok', true, 'subject', r[1], 'body', r[2], 'button', r[3], 'url', v ->> 'link',
    'to', g.sent_to, 'to_name', v ->> 'name', 'client', d.client_id, 'ref', d.serial);
end $$;
revoke all on function public.doc_sign_mail(uuid, text) from public, anon, authenticated;
grant execute on function public.doc_sign_mail(uuid, text) to service_role;

/* Whether the colleague may email the signed copy (the doc-sign function,
   as the caller): sealed, signed online, sent to an address. */
create or replace function public.doc_sign_copy_ok(p_doc uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
  g public.document_signing;
begin
  if (public.ops_me()).id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into g from public.document_signing x where x.document_id = d.id;
  if g.seal_key is null or g.sent_to is null then return jsonb_build_object('error', 'not-sealed'); end if;
  return jsonb_build_object('ok', true, 'id', d.id);
end $$;
revoke all on function public.doc_sign_copy_ok(uuid) from public, anon;
grant execute on function public.doc_sign_copy_ok(uuid) to authenticated;

/* The signing page's one read (anon): the document as issued, to be drawn
   by the PDF's own pen, and where it stands. The first opening in an hour
   from an address is a step of its record. */
create or replace function public.doc_sign_read(p_key text, p_device text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g  public.document_signing;
  d  public.documents;
  v_ip text := nullif(public.request_ip(), '');
  v_state text;
  o jsonb;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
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

/* A code to sign (the doc-sign function, the service role's alone): the
   signer, their designation and signature checked as a quotation's, the
   agreement ticked; the code goes to the address the link was sent to. */
create or replace function public.doc_sign_code(p_key text, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.doc_sign_open(p_key);
  g   public.document_signing;
  d   public.documents;
  pl  jsonb := coalesce(p_payload, '{}'::jsonb);
  c3  jsonb;
  v_code text;
  v_id uuid;
  v_ip text := nullif(public.request_ip(), '');
  v_dev text := public.seal_device(pl ->> 'device');
begin
  if o ? 'error' then return o; end if;
  select * into g from public.document_signing x where x.document_id = (o ->> 'id')::uuid for update;
  o := public.doc_sign_open(p_key);
  if o ? 'error' then return o; end if;
  select * into d from public.documents x where x.id = g.document_id;
  c3 := public.quote_sign_signer(pl -> 'signer', pl -> 'signature'); if c3 ? 'error' then return c3; end if;
  if coalesce(pl ->> 'agree', '') <> 'true' then return jsonb_build_object('error', 'bad-agree'); end if;
  if (select count(*) from public.document_sign_codes s where s.document_id = d.id and s.created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'too-many');
  end if;
  update public.document_sign_codes s set caller_ip = null where s.caller_ip is not null and s.created_at < now() - interval '1 hour';
  if v_ip is not null and (select count(*) from public.document_sign_codes s
       where s.caller_ip = v_ip and s.created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too-many');
  end if;
  v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.document_sign_codes (document_id, code_hash, email, payload, expires_at, caller_ip)
  values (d.id, crypt(v_code, gen_salt('bf', 6)), g.sent_to,
          jsonb_build_object('signer', c3 -> 'signer', 'signature', c3 -> 'signature', 'device', v_dev),
          now() + interval '15 minutes', v_ip)
  returning id into v_id;
  insert into public.signing_steps (doc_kind, doc_id, step, email, ip, device) values ('document', d.id, 'code', g.sent_to, v_ip, v_dev);
  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code, 'email', g.sent_to, 'ref', d.serial,
    'name', c3 -> 'signer' ->> 'name', 'shown', public.doc_sign_masked(g.sent_to));
end $$;
revoke all on function public.doc_sign_code(text, jsonb) from public, anon, authenticated;
grant execute on function public.doc_sign_code(text, jsonb) to service_role;

/* Signed with the code (anon): the signature kept with the time, address,
   country and device, the step and the Activity record. */
create or replace function public.doc_sign_finish(p_key text, p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.doc_sign_open(p_key);
  g   public.document_signing;
  d   public.documents;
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
  select * into s from public.document_sign_codes x where x.document_id = d.id and x.used_at is null
   order by x.created_at desc limit 1 for update;
  if s.id is null then return jsonb_build_object('error', 'no-code'); end if;
  if s.expires_at <= now() then return jsonb_build_object('error', 'code-expired'); end if;
  if s.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  if v_c !~ '^[0-9]{6}$' or crypt(v_c, s.code_hash) <> s.code_hash then
    update public.document_sign_codes x set tries = x.tries + 1 where x.id = s.id;
    return jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - s.tries));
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

/* The sealed copy for the signing link (sign-download, the service role's). */
create or replace function public.doc_sign_seal_key(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g public.document_signing;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{12}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into g from public.document_signing x where x.sign_key = p_key;
  if g.document_id is null or g.seal_key is null then return jsonb_build_object('error', 'not-kept'); end if;
  return jsonb_build_object('key', g.seal_key, 'client', 'documents/' || g.document_id::text);
end $$;
revoke all on function public.doc_sign_seal_key(text) from public, anon, authenticated;
grant execute on function public.doc_sign_seal_key(text) to service_role;

/* The two emails are filed in Messages' Email log (no ghost sends). */
do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired', 'auth_code', 'xmas_thanks',
                      'pos_link', 'pos_receipt', 'doc_sign_request', 'doc_sign_copy'));
  end if;
end $$;

create or replace function public.agency_profile_set(p_values jsonb, p_expected jsonb default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_edit text[] := array['trading_name', 'legal_name', 'reg_no', 'tax_no', 'address', 'phone', 'website',
    'facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'wordmark_url', 'monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url',
    'font_text', 'font_bold', 'font_medium', 'font_mark', 'country', 'time_zone', 'currency', 'currency_sign',
    'locale', 'tax_label', 'mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
    'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url', 'chop_url'];
  v_lock text[] := array['portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'cdn_base',
    'verify_url', 'service_terms_url', 'privacy_url'];
  v_system text[] := array['deploy_key_expires'];
  v_label jsonb := jsonb_build_object('trading_name', 'Trading name', 'legal_name', 'Legal name',
    'reg_no', 'Business Registration Number (BRN)', 'tax_no', 'Tax Registration Number', 'address', 'Address', 'phone', 'Phone',
    'website', 'Website', 'facebook_url', 'Facebook', 'instagram_url', 'Instagram', 'linkedin_url', 'LinkedIn', 'map_url', 'Map link', 'wordmark_url', 'Wordmark',
    'monogram_url', 'Monogram', 'favicon_url', 'Browser tab icon', 'touch_icon_url', 'Home screen icon',
    'icon_url', 'Install icon', 'font_text', 'Text font', 'font_bold', 'Heading font', 'font_medium', 'Medium font',
    'font_mark', 'Agency name font', 'country', 'Country', 'time_zone', 'Time zone', 'currency', 'Currency',
    'currency_sign', 'Currency sign', 'locale', 'Number format', 'tax_label', 'Tax name',
    'portal_domain', 'Portal address', 'link_domain', 'Short links', 'short_domain', 'File access domain',
    'sender_domain', 'Sending domain', 'cdn_base', 'Files', 'verify_url', 'Verify address',
    'service_terms_url', 'Service Terms address', 'privacy_url', 'Privacy Policy address',
    'mail_wordmark_url', 'Email wordmark', 'mail_wordmark_light_url', 'Email wordicon, dark mode',
    'facebook_icon_url', 'Facebook icon', 'facebook_icon_light_url', 'Facebook icon, dark mode',
    'instagram_icon_url', 'Instagram icon', 'instagram_icon_light_url', 'Instagram icon, dark mode',
    'linkedin_icon_url', 'LinkedIn icon', 'linkedin_icon_light_url', 'LinkedIn icon, dark mode',
    'deploy_key_expires', 'Deploy key expires on', 'chop_url', 'Company chop');
  v_k text;
  v_v text;
  v_old text;
  v_ok boolean;
  v_new jsonb := '{}'::jsonb;
  v_said text[] := '{}';
  v_prof jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  perform pg_advisory_xact_lock(hashtext('agency_profile'));
  -- Every value checked before any is written.
  for v_k, v_v in select e.key, btrim(replace(coalesce(e.value, ''), E'\r', '')) from jsonb_each_text(p_values) e loop
    if not (v_k = any(v_edit) or v_k = any(v_lock) or v_k = any(v_system)) then
      return jsonb_build_object('error', 'bad-key', 'key', v_k);
    end if;
    -- The web addresses and the deploy key's day: the System account's alone.
    if (v_k = any(v_lock) or v_k = any(v_system)) and not coalesce(me.system, false) then
      return jsonb_build_object('error', 'system-only', 'key', v_k);
    end if;
    if v_k = 'phone' then v_v := regexp_replace(v_v, '[^0-9]', '', 'g'); end if;
    if v_k in ('website', 'portal_domain', 'link_domain', 'short_domain', 'sender_domain', 'verify_url', 'service_terms_url', 'privacy_url') then
      v_v := lower(regexp_replace(v_v, '^https?://', '', 'i'));
      v_v := regexp_replace(v_v, '/+$', '');
    end if;
    v_ok := case
      when v_k in ('trading_name', 'legal_name') then length(v_v) between 1 and 120
      when v_k in ('reg_no', 'tax_no') then length(v_v) <= 40
      when v_k = 'address' then length(v_v) between 1 and 400
      when v_k = 'phone' then v_v ~ '^[0-9]{8,15}$'
      when v_k in ('portal_domain', 'link_domain', 'short_domain', 'sender_domain') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
      when v_k in ('website', 'verify_url', 'service_terms_url', 'privacy_url') then v_v ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[^\s"''<>`\\]*)?$'
      when v_k in ('facebook_url', 'instagram_url', 'linkedin_url', 'map_url', 'cdn_base', 'wordmark_url') then v_v ~ '^https://[^\s"''<>`\\]+$'
      -- An email's pictures: an address on the web alone, a mail app
      -- loading no other (2026-11-29).
      when v_k in ('mail_wordmark_url', 'mail_wordmark_light_url', 'facebook_icon_url', 'facebook_icon_light_url',
        'instagram_icon_url', 'instagram_icon_light_url', 'linkedin_icon_url', 'linkedin_icon_light_url')
        then v_v ~ '^https://[^\s"''<>`\\]+\.png$'
      -- The company chop: a picture on the web or the site, or none.
      when v_k = 'chop_url' then v_v = '' or v_v ~ '^(https://|/)[^\s"''<>`\\]+$'
      when v_k in ('monogram_url', 'favicon_url', 'touch_icon_url', 'icon_url', 'font_text', 'font_bold', 'font_medium', 'font_mark')
        then v_v ~ '^(https://|/)[^\s"''<>`\\]+$'
      when v_k = 'country' then v_v ~ '^[A-Z]{2}$'
      when v_k = 'currency' then v_v ~ '^[A-Z]{3}$'
      when v_k = 'currency_sign' then length(v_v) between 1 and 6
      when v_k = 'locale' then v_v ~ '^[a-z]{2}-[A-Z]{2}$'
      when v_k = 'tax_label' then length(v_v) between 1 and 12
      when v_k = 'deploy_key_expires' then v_v = '' or (v_v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and pg_input_is_valid(v_v, 'date'))
      when v_k = 'time_zone' then exists (select 1 from pg_timezone_names z where z.name = v_v)
      else false end;
    if not v_ok then return jsonb_build_object('error', 'bad-value', 'key', v_k); end if;
    v_new := v_new || jsonb_build_object(v_k, v_v);
  end loop;
  -- A value changed since the page read it refuses the save whole.
  if p_expected is not null and jsonb_typeof(p_expected) = 'object' then
    for v_k, v_v in select e.key, e.value from jsonb_each_text(p_expected) e loop
      -- A key never saved reads as empty on the page: absent and empty agree.
      select a.value into v_old from public.agency_profile a where a.key = v_k;
      if coalesce(v_old, '') is distinct from coalesce(v_v, '') then
        return jsonb_build_object('error', 'stale', 'profile', public.agency_profile_read());
      end if;
    end loop;
  end if;
  for v_k, v_v in select e.key, e.value from jsonb_each_text(v_new) e loop
    select a.value into v_old from public.agency_profile a where a.key = v_k;
    if coalesce(v_old, '') = v_v then continue; end if;
    insert into public.agency_profile (key, value) values (v_k, v_v)
      on conflict (key) do update set value = excluded.value;
    v_said := v_said || ((v_label ->> v_k) || ': ' || coalesce(nullif(replace(v_old, E'\n', ', '), ''), 'Not set')
      || ' → ' || coalesce(nullif(replace(v_v, E'\n', ', '), ''), 'Not set'));
    if v_k = 'sender_domain' then
      update public.mail_senders s set address = split_part(s.address, '@', 1) || '@' || v_v
       where split_part(s.address, '@', 2) is distinct from v_v;
    end if;
  end loop;
  if array_length(v_said, 1) is not null then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Agency profile', array_to_string(v_said, ' · '));
  end if;
  v_prof := public.agency_profile_read();
  return jsonb_build_object('ok', true, 'changed', coalesce(array_length(v_said, 1), 0), 'profile', v_prof);
end $$;

create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'document.sealed', 'document.sent', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.deleted', 'post.edited', 'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

create or replace function public.verify_file(p_serial text, p_sha text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s text := upper(btrim(coalesce(p_serial, '')));
  h text := lower(btrim(coalesce(p_sha, '')));
  v_sha text;
  v_wait integer := public.verify_count();
begin
  if v_wait > 0 then return jsonb_build_object('locked', true, 'minutes', v_wait); end if;
  if length(s) < 3 or length(s) > 40 or h !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  select x.seal_sha into v_sha from public.quotations x
   where (upper(x.ref) = s or replace(upper(x.ref), '/', '-') = replace(s, '/', '-'))
     and x.seal_key is not null
   order by (upper(x.ref) = s) desc, x.issued_at desc limit 1;
  if v_sha is null then
    select x.seal_sha into v_sha from public.hiring_docs x
     where (upper(x.serial) = s or replace(upper(x.serial), '/', '-') = replace(s, '/', '-'))
       and x.seal_sha is not null
     order by (upper(x.serial) = s) desc, (x.state <> 'void') desc, x.sealed_at desc limit 1;
  end if;
  /* A document from a template, its sealed copy (DOCUMENT TEMPLATE
     SIGNING, 2026-12-05). */
  if v_sha is null then
    select g.file_sha into v_sha from public.documents x join public.document_signing g on g.document_id = x.id
     where upper(replace(x.serial, '/', '-')) = replace(s, '/', '-') and g.file_sha is not null
     order by (upper(x.serial) = s) desc, (x.voided_at is null) desc, g.sealed_at desc limit 1;
  end if;
  if v_sha is null then return jsonb_build_object('none', true); end if;
  return jsonb_build_object('match', v_sha = h);
end $$;
revoke all on function public.verify_file(text, text) from public;
grant execute on function public.verify_file(text, text) to anon, authenticated;

create or replace function public.verify_find(p_serial text)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  s text := upper(btrim(coalesce(p_serial, '')));
  sd text;
  d public.documents%rowtype;
  l public.client_documents%rowtype;
  q public.quotations%rowtype;
  h public.hiring_docs%rowtype;
  rv public.perf_reviews%rowtype;
  dl public.perf_deleted%rowtype;
  rp public.sm_report_versions%rowtype;
  vs public.video_scripts%rowtype;
  v_code text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_state text;
  v_rep date;
  v_ref text;
begin
  if length(s) < 3 or length(s) > 40 then return null; end if;
  sd := replace(s, '/', '-');
  select * into d from public.documents x
   where upper(replace(x.serial, '/', '-')) = sd
   order by (upper(x.serial) = s) desc, (x.voided_at is null) desc, x.created_at desc limit 1;
  if d.id is not null then
    return jsonb_build_object('src', 'document', 'id', d.id, 'serial', d.serial,
      'kind', case when d.family = 'hr' then 'HR Letter' else d.kind end,
      'issued', d.issued_at, 'code', d.doc_code,
      'sealed', exists (select 1 from public.document_signing g where g.document_id = d.id and g.file_sha is not null),
      'names', public.verify_names(array[d.recipient ->> 'name',
        (select c.legal_name from public.clients c where c.id = d.client_id),
        (select m.name from public.team_members m where m.id = d.member_id),
        (select coalesce(nullif(to_jsonb(u) ->> 'legal_name', ''), to_jsonb(u) ->> 'name') from public.suppliers u where u.id = d.supplier_id)]),
      'state', case when d.voided_at is null then 'valid' else 'voided' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', d.issued_at),
        jsonb_build_object('step', 'sent', 'day', (select (g.sent_at at time zone public.agency_tz())::date from public.document_signing g where g.document_id = d.id)),
        jsonb_build_object('step', 'signed', 'day', (select coalesce((g.signed ->> 'on')::date, (g.signed_at at time zone public.agency_tz())::date)
          from public.document_signing g where g.document_id = d.id and g.signed_at is not null)),
        jsonb_build_object('step', 'sealed', 'day', (select (g.sealed_at at time zone public.agency_tz())::date from public.document_signing g where g.document_id = d.id)),
        jsonb_build_object('step', 'voided', 'day', (d.voided_at at time zone public.agency_tz())::date))));
  end if;
  select * into l from public.client_documents x
   where upper(replace(x.number, '/', '-')) = sd
   order by (upper(x.number) = s) desc limit 1;
  if l.id is not null then
    select x.issued_at into v_rep
      from public.client_documents x where x.id = l.superseded_by;
    return jsonb_build_object('src', 'letter', 'id', l.id, 'serial', l.number, 'kind', 'Letter of Offer',
      'issued', l.issued_at, 'code', l.doc_code, 'sealed', false,
      'names', public.verify_names(array[coalesce(nullif(l.bill_to ->> 'legal_name', ''), l.bill_to ->> 'name'), l.bill_to ->> 'contact',
        (select c.legal_name from public.clients c where c.id = l.client_id)]),
      'state', case when l.voided_at is not null then 'voided'
                    when l.superseded_by is not null then 'replaced'
                    else 'valid' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', l.issued_at),
        jsonb_build_object('step', 'signed', 'day', (l.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (l.verified_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'replaced', 'day', v_rep),
        jsonb_build_object('step', 'voided', 'day', (l.voided_at at time zone public.agency_tz())::date))));
  end if;
  select * into q from public.quotations x
   where (upper(replace(x.ref, '/', '-')) = sd)
     and public.quotation_issued(x)
   order by (upper(x.ref) = s) desc, x.issued_at desc limit 1;
  if q.id is not null then
    select (min(r.issued_at) at time zone public.agency_tz())::date into v_rep
      from public.quotations r where r.replaces = q.id and r.removed_at is null;
    v_state := case when q.withdrawn_at is not null then 'withdrawn'
                    when q.status = 'not_proceeding' or q.removed_at is not null then 'voided'
                    when v_rep is not null then 'replaced'
                    when q.signed_at is null and q.valid_until is not null and q.valid_until < v_today then 'expired'
                    else 'valid' end;
    return jsonb_build_object('src', 'quotation', 'id', q.id, 'serial', q.ref, 'kind', 'Quotation',
      'issued', (q.issued_at at time zone public.agency_tz())::date, 'code', q.doc_code, 'sealed', q.seal_key is not null,
      'names', public.verify_names(array[q.contact ->> 'name', to_jsonb(q) #>> '{bill_to,legal_name}',
        (select c.legal_name from public.clients c where c.id = q.client_id)]),
      'state', v_state,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (q.issued_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sent', 'day', (q.sent_out_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'signed', 'day', (q.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (q.reviewed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sealed', 'day', (q.sealed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'declined', 'day', (q.declined_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'withdrawn', 'day', q.withdrawn_on),
        jsonb_build_object('step', 'voided', 'day', (q.removed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'replaced', 'day', v_rep),
        jsonb_build_object('step', 'expired', 'day', case when v_state = 'expired' then q.valid_until + 1 end))));
  end if;
  /* An offer or a contract once sent: the version standing first (a
     replacement keeps the reference, the one it replaced void). */
  select * into h from public.hiring_docs x
   where (upper(replace(x.serial, '/', '-')) = sd)
     and x.sent_at is not null and x.state <> 'draft'
   order by (upper(x.serial) = s) desc, (x.state <> 'void') desc, x.sent_at desc limit 1;
  if h.id is not null then
    v_state := case when h.state = 'void' then 'voided'
                    when h.state = 'withdrawn' then 'withdrawn'
                    when h.state = 'declined' then 'declined'
                    when h.state = 'sent' and h.reply_by is not null and h.reply_by < now() then 'expired'
                    else 'valid' end;
    return jsonb_build_object('src', 'hiring', 'id', h.id, 'serial', h.serial, 'kind', 'HR Letter',
      'issued', (h.sent_at at time zone public.agency_tz())::date, 'code', h.doc_code, 'sealed', h.seal_sha is not null,
      'names', public.verify_names(array[(select k.name from public.hiring_candidates k where k.id = h.candidate_id)]),
      'state', v_state,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (h.sent_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'signed', 'day', (h.signed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'confirmed', 'day', (h.confirmed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'sealed', 'day', (h.sealed_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'declined', 'day', case when h.state = 'declined' then (coalesce(h.answered_at, h.updated_at) at time zone public.agency_tz())::date end),
        jsonb_build_object('step', 'withdrawn', 'day', case when h.state = 'withdrawn' then (h.updated_at at time zone public.agency_tz())::date end),
        jsonb_build_object('step', 'voided', 'day', (h.voided_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'expired', 'day', case when v_state = 'expired' then (h.reply_by at time zone public.agency_tz())::date end))));
  end if;
  select * into rv from public.perf_reviews pr
   where (upper(replace(pr.serial, '/', '-')) = sd)
     and exists (select 1 from public.perf_events pe where pe.review_id = pr.id and pe.kind = 'printed')
   limit 1;
  if rv.id is not null then
    return jsonb_build_object('src', 'perf', 'id', rv.id, 'serial', rv.serial, 'kind', 'HR Letter',
      'issued', (rv.released_at at time zone public.agency_tz())::date, 'code', rv.doc_code, 'sealed', false,
      'names', public.verify_names(array[(select m.name from public.team_members m where m.id = rv.team_member_id)]),
      'state', case when rv.status = 'draft' then 'replaced' else 'valid' end,
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (rv.released_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'acknowledged', 'day', (rv.acknowledged_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'finalised', 'day', (rv.finalised_at at time zone public.agency_tz())::date))));
  end if;
  select * into dl from public.perf_deleted pd
   where pd.printed and (upper(replace(pd.serial, '/', '-')) = sd)
   order by pd.deleted_at desc limit 1;
  if dl.id is not null then
    return jsonb_build_object('src', 'perf_deleted', 'id', dl.id, 'serial', dl.serial, 'kind', 'HR Letter',
      'issued', (dl.released_at at time zone public.agency_tz())::date, 'code', null, 'sealed', false, 'state', 'voided',
      'names', public.verify_names(array[(select m.name from public.team_members m where m.id = dl.team_member_id)]),
      'steps', public.verify_steps(jsonb_build_array(
        jsonb_build_object('step', 'issued', 'day', (dl.released_at at time zone public.agency_tz())::date),
        jsonb_build_object('step', 'voided', 'day', (dl.deleted_at at time zone public.agency_tz())::date))));
  end if;
  /* A report as published and a video script as shared hold no reference
     of their own: the Document ID their foot prints is what /verify/ is
     asked (DOCUMENT ID ON EVERY FOOT, 2026-11-24). */
  v_code := regexp_replace(s, '[^0-9A-Z]', '', 'g');
  if v_code ~ '^[2-9A-Z]{8}$' then
    select * into rp from public.sm_report_versions x where x.doc_code = v_code limit 1;
    if rp.id is not null then
      select (min(n.published_at) at time zone public.agency_tz())::date into v_rep
        from public.sm_report_versions n where n.report_id = rp.report_id and n.version_no > rp.version_no;
      return jsonb_build_object('src', 'report', 'id', rp.id, 'serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true,
        'kind', case when coalesce(rp.snapshot #>> '{report,kind}', (select r.kind from public.sm_reports r where r.id = rp.report_id)) = 'ads'
                     then 'Social Media Advertising Report' else 'Social Media Accounts Report' end,
        'issued', (rp.published_at at time zone public.agency_tz())::date, 'code', rp.doc_code, 'sealed', false,
        'state', case when rp.withdrawn_at is not null then 'withdrawn' when v_rep is not null then 'replaced' else 'valid' end,
        'steps', public.verify_steps(jsonb_build_array(
          jsonb_build_object('step', 'issued', 'day', (rp.published_at at time zone public.agency_tz())::date),
          jsonb_build_object('step', 'replaced', 'day', v_rep),
          jsonb_build_object('step', 'withdrawn', 'day', (rp.withdrawn_at at time zone public.agency_tz())::date))));
    end if;
    /* A quotation by the Document ID its foot prints (QUOTATIONS ISSUED
       WHEN CREATED, 2026-11-26): its reference is what is typed, the code
       found here stands for it, as a report's does. */
    select x.ref into v_ref from public.quotations x where x.doc_code = v_code and public.quotation_issued(x) limit 1;
    if v_ref is not null then
      return public.verify_find(v_ref) || jsonb_build_object('serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true);
    end if;
    select * into vs from public.video_scripts x where x.doc_code = v_code and x.shared_at is not null limit 1;
    if vs.id is not null then
      return jsonb_build_object('src', 'script', 'id', vs.id, 'serial', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'by_code', true,
        'kind', 'Video Script',
        'issued', (vs.shared_at at time zone public.agency_tz())::date, 'code', vs.doc_code, 'sealed', false,
        'state', case when vs.status = 'shared' then 'valid' else 'withdrawn' end,
        'steps', public.verify_steps(jsonb_build_array(
          jsonb_build_object('step', 'issued', 'day', (vs.shared_at at time zone public.agency_tz())::date),
          jsonb_build_object('step', 'withdrawn', 'day', case when vs.status <> 'shared' then (vs.updated_at at time zone public.agency_tz())::date end))));
    end if;
  end if;
  return null;
end $$;
revoke all on function public.verify_find(text) from public, anon, authenticated;

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name'] || public.agency_field_names()
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name'] || public.agency_field_names()
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name'] || public.agency_field_names()
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices'] || public.agency_field_names()
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes'] || public.agency_field_names()
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link'] || public.agency_field_names()
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose'] || public.agency_field_names()
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'document reference', 'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button'] || public.agency_field_names()
    when 'feedback' then array['contact name', 'client name', 'link'] || public.agency_field_names()
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] || public.agency_field_names()
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days', 'leave notice days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid'] || public.agency_field_names()
    when 'document' then array['date', 'recipient name', 'attention', 'company', 'address', 'subject', 'reference',
      'signer name', 'signer title'] || public.agency_field_names()
    when 'docsign' then array['name', 'company', 'document', 'reference', 'issued by', 'signed by', 'signed on', 'document id', 'link']
      || public.agency_field_names()
    when 'pos' then array['name', 'client name', 'amount', 'reference', 'invoice no', 'expires', 'paid on', 'method', 'link']
      || public.agency_field_names()
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

create or replace function public.template_fields_all() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object(
    'supplier', to_jsonb(public.template_fields('supplier')),
    'client', to_jsonb(public.template_fields('client')),
    'free', to_jsonb(public.template_fields('free')),
    'invoice', to_jsonb(public.template_fields('invoice')),
    'creator-details', to_jsonb(public.template_fields('creator-details')),
    'creator-booking', to_jsonb(public.template_fields('creator-booking')),
    'meeting', to_jsonb(public.template_fields('meeting')),
    'code', to_jsonb(public.template_fields('code')),
    'candidate', to_jsonb(public.template_fields('candidate')),
    'feedback', to_jsonb(public.template_fields('feedback')),
    'quote', to_jsonb(public.template_fields('quote')),
    'hr-document', to_jsonb(public.template_fields('hr-document')),
    'consent', to_jsonb(public.template_fields('consent')),
    'guide', to_jsonb(public.template_fields('guide')),
    'performance', to_jsonb(public.template_fields('performance')),
    'ad-report', to_jsonb(public.template_fields('ad-report')),
    'letter', to_jsonb(public.template_fields('letter')),
    'quotation-terms', to_jsonb(public.template_fields('quotation-terms')),
    'ai-prompt', to_jsonb(public.template_fields('ai-prompt')),
    'pos', to_jsonb(public.template_fields('pos')),
    'docsign', to_jsonb(public.template_fields('docsign'))) end $$;
grant execute on function public.template_fields_all() to authenticated;

create or replace function public.mail_log(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_sup  boolean;
  v_bill boolean;
  v_quo  boolean;
  v_all  boolean;
  v_cr   boolean;
  v_team boolean;
  v_con  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  v_sup := public.allowed('suppliers', 'view');
  v_bill := public.allowed('clients.billing', 'view');
  v_quo := public.allowed('clients.quotes', 'view');
  v_all := public.client_scope_free('view');
  v_cr := public.allowed('campaigns.creators', 'view');
  v_team := public.allowed('team', 'view');
  v_con := public.allowed('clients.contacts', 'view');
  return jsonb_build_object(
    'month', v_from,
    'senders', (select jsonb_object_agg(m.key, m.name || ' <' || m.address || '>') from public.mail_senders m),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select * from (
          select 'supplier'::text as source, e.id, e.purpose as kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by as sent_by_id
            from public.supplier_emails e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by
           where v_sup and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by
            from public.client_emails e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.purpose, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.client_name), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.invoices) with ordinality as a (i, o)),
                 null, null, null, e.sent_by
            from public.invoice_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where v_bill and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.attachment, e.to_name, null, null, e.sent_by
            from public.team_emails e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not e.finance or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.purpose, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by
            from public.creator_emails e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by
           where v_cr and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by
            from public.system_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.kind like 'hiring%' then public.hiring_role(e.candidate_id) is not null
                       when e.kind = 'invite_team' then v_team
                       when e.kind = 'invite_client' then v_con and e.client_id is not null and public.client_seen(e.client_id, 'view')
                       -- A code Supabase sent (EVERY SEND IN MESSAGES, 2026-12-01).
                       when e.kind = 'auth_code' then (case when e.client_id is null then v_team
                                                            else v_con and public.client_seen(e.client_id, 'view') end)
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       -- A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04).
                       when e.kind in ('pos_link', 'pos_receipt') then public.allowed('clients.billing', 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       -- A document's request to sign and its signed copy (DOCUMENT
                       -- TEMPLATE SIGNING, 2026-12-05): at Documents, a client's in scope.
                       when e.kind in ('doc_sign_request', 'doc_sign_copy') then public.register_may(case when e.client_id is null then 'other' else 'client' end, 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       else false end)
          union all
          -- A feedback request emailed (FEEDBACK IN THE EMAIL LOG, 2026-12-01):
          -- every email tried, `mail_status` set; a WhatsApp copy alone holds
          -- none. Its words carry the form's link, so they are not kept; an
          -- older request's subject is its template's, filled as it was.
          select 'feedback', q.id, 'feedback', q.sent_to_email, null,
                 coalesce(q.mail_subject, (select left(regexp_replace(regexp_replace(regexp_replace(public.agency_fill(ft.subject),
                   '\{\s*contact name\s*\}', replace(coalesce(public.contact_named(k.salutation, k.name), q.sent_to_name, ''), '\', '\\'), 'gi'),
                   '\{\s*client name\s*\}', replace(coalesce(c.name, ''), '\', '\\'), 'gi'), '\{\s*link\s*\}', '', 'gi'), 200)
                   from public.feedback_email_templates ft where ft.kind = q.kind and ft.lang = 'en')),
                 null,
                 t.name, coalesce(q.mailed_at, q.created_at), q.mail_status, q.mail_error, q.mailed_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 null, coalesce(q.sent_to_name, public.contact_named(k.salutation, k.name)), null, null, q.sent_by
            from public.feedback_requests q
            left join public.clients c on c.id = q.client_id
            left join public.client_contacts k on k.id = q.contact_id
            left join public.team_members t on t.id = q.sent_by
           where q.mail_status is not null
             and coalesce(q.mailed_at, q.created_at) >= v_a and coalesce(q.mailed_at, q.created_at) < v_b
             and public.allowed('clients', 'view') and public.client_seen(q.client_id, 'view')
          union all
          select 'signing', g.id, 'signing', g.email, null, 'Your ' || public.agency('trading_name') || ' signing code for quotation ' || q.ref, null,
                 null, g.created_at,
                 case when g.used_at is not null then 'used' when g.expires_at < now() then 'expired' else 'requested' end,
                 null, g.created_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 q.ref, nullif(btrim(coalesce(g.payload->'contact'->>'salutation', '') || ' ' || coalesce(g.payload->'contact'->>'name', '')), ''),
                 null, null, null::uuid
            from public.quote_sign_codes g
            join public.quotations q on q.id = g.quotation_id
            left join public.clients c on c.id = q.client_id
           where v_quo and g.created_at >= v_a and g.created_at < v_b
             and (case when q.client_id is null then v_all else public.client_seen(q.client_id, 'view') end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb));
end $$;


/* The signing page joins Page availability (DOCUMENT TEMPLATE SIGNING). */
create or replace function public.page_keys()
returns text[]
language sql immutable set search_path = public as $$
  select array['admin', 'client', 'review', 'script', 'details', 'creators', 'creator', 'quote', 'supplier', 'verify',
               'careers', 'feedback', 'home', 'notfound', 'card', 'pos', 'sign']
$$;
revoke all on function public.page_keys() from public, anon, authenticated;

create or replace function public.page_name(p text)
returns text
language sql immutable set search_path = public as $$
  select case p when 'admin' then 'Console' when 'client' then 'Client portal' when 'review' then 'Content Review'
    when 'script' then 'Video Scripts' when 'details' then 'Details form' when 'creators' then 'Creator selection'
    when 'creator' then 'Creator page' when 'quote' then 'Quotation portal' when 'supplier' then 'Supplier form'
    when 'verify' then 'Verify a document' when 'careers' then 'Candidate page' when 'feedback' then 'Feedback form'
    when 'home' then 'Front page' when 'notfound' then 'Page not found' when 'card' then 'Namecards'
    when 'pos' then 'Payments' when 'sign' then 'Document signing' end
$$;
revoke all on function public.page_name(text) from public, anon, authenticated;

-- END OF DOCUMENT TEMPLATE SIGNING --------------------------------------------

select public.functions_tidy();
