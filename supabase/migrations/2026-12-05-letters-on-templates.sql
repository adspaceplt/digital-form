-- ===========================================================================
-- LETTERS ON TEMPLATES — today's client and HR letters issued from templates (2026-12-05)
-- ===========================================================================
-- WHY (the user, 5 Dec, relayed by the coordinator: "the new templates
-- upgrade the existing document types"): each client and HR letter type
-- becomes a document template on the Official letter format, its words in
-- the template store, so it gains the template's options (the client signs
-- online or on paper, the company chop, the sealed copy, the record and its
-- status track) while keeping its own reference, its colleague, sharing
-- and My records. The Supplier Service Agreement, the Employment Offer and
-- Contract keep their own drawings; no letter was ever issued in the portal
-- under a type converted here, so no issued copy changes.
-- LAYERS (DESIGN.md §7): the words are content (layer 3, the template
-- store); the template names the type it upgrades by its id (layer 1,
-- `doc_templates.type_id`); the reference stays the type's (layer 2,
-- `doc_type_serial`, one copy for both issue paths).
-- WHAT IT CHANGES
--   * `doc_templates`: `type_id` (the document type it upgrades, unique),
--     `closing_line` (Yours sincerely, as typed), series `type` (numbered
--     as its type: only with a type).
--   * `doc_issue_fields`: a field asked at issue may be a date or a
--     paragraph as well as a line or a list.
--   * `template_fields('document')`: name, first name and role, filled from
--     the colleague an HR document names; greeting (Dear {attention}, else
--     Dear Sir/Madam,); nric, the colleague's NRIC.
--   * `doc_type_serial` (new, closed): the type's reference, moved whole out
--     of `issue_document`, which now calls it.
--   * `doc_template_save` takes `p_closing`; a template upgrading a type
--     keeps series `type`, the Official letter, and HR's section for an HR
--     letter (`bad-series`, `bad-format`, `bad-use`).
--   * `doc_template_issue` takes `p_member`: an HR document names its
--     colleague (addressed by name, role and Employee ID; filed under HR
--     with its kind alone); a template upgrading a type takes the type's
--     reference and files the type; the closing line is filled; a date is
--     written 16 September 2026, a paragraph keeps its own paragraphs;
--     an HR letter's NRIC (typed at issue, else Personnel's) is required,
--     printed after the Employee ID and kept in the document alone
--     (`no-nric`, `bad-nric`).
--   * `doc_member_nric` (new): whether Personnel holds a colleague's NRIC
--     and its last four characters, never the number, for HR's issuers.
--   * `doc_templates_list` answers the type, its family and code, and the
--     closing line.
--   * `doc_type_set_active` refuses `on-template` for a type a standing
--     template upgrades.
--   * Each active client and HR letter type becomes a template (its title
--     the subject, its salutation and body the words, an empty body a
--     Letter field typed at issue, its fields asked at issue, who can use
--     it as the type said) and is set inactive; a client letter greets
--     {greeting}.
-- ORDER: this file, then the pages. An open tab from before issues a
-- client or HR letter through the old sheet until it reloads: the types
-- are inactive, so issue_document refuses `no-type` (the sheet names it);
-- its New document sends no member, refused `no-member` for an HR letter.
-- ROLLBACK (in order): the pages from before; update public.doc_types set
-- active = true where id in (select type_id from public.doc_templates where
-- type_id is not null); update public.doc_templates set removed_at = now()
-- where type_id is not null (their store words stay, as every live version
-- does); run `issue_document`, `doc_type_set_active`, `doc_issue_fields`,
-- `template_fields` and `doc_templates_list` from their last bands; drop
-- function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb,
-- text, jsonb, text, timestamptz, uuid) and public.doc_template_save(uuid,
-- text, text, text, boolean, boolean, text, text, text, text, text, text,
-- text, text, text, timestamptz, jsonb, text), then run both from DOCUMENT
-- TEMPLATE SIGNING; drop function public.doc_type_serial(text, uuid, uuid,
-- uuid, date) and public.doc_member_nric(uuid); alter table public.doc_templates drop constraint
-- doc_templates_type_series, drop column type_id, drop column closing_line
-- (after the templates' rows above are removed or their series reset).
-- Safe to run twice.
-- ===========================================================================

-- LETTERS ON TEMPLATES --------------------------------------------------------

alter table public.doc_templates add column if not exists type_id text references public.doc_types(id) on delete set null;
alter table public.doc_templates add column if not exists closing_line text not null default '';
alter table public.doc_templates drop constraint if exists doc_templates_closing_line_check;
alter table public.doc_templates add constraint doc_templates_closing_line_check check (length(closing_line) <= 200);
create unique index if not exists doc_templates_type_idx on public.doc_templates (type_id) where type_id is not null;
alter table public.doc_templates drop constraint if exists doc_templates_series_check;
alter table public.doc_templates add constraint doc_templates_series_check
  check (series in ('doc_letter', 'doc_internal', 'doc_standard', 'type'));
alter table public.doc_templates drop constraint if exists doc_templates_type_series;
alter table public.doc_templates add constraint doc_templates_type_series check ((series = 'type') = (type_id is not null));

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
    if v_type not in ('text', 'list', 'date', 'paragraph') then return jsonb_build_object('error', 'bad-field-type', 'field', v_name); end if;
    if length(v_hint) > 80 then return jsonb_build_object('error', 'too-long'); end if;
    v_seen := v_seen || v_name;
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_name, 'type', v_type, 'hint', v_hint));
  end loop;
  return v_out;
end $$;
revoke all on function public.doc_issue_fields(jsonb) from public, anon, authenticated;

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
      'signer name', 'signer title', 'name', 'first name', 'role', 'greeting', 'nric'] || public.agency_field_names()
    when 'docsign' then array['name', 'company', 'document', 'reference', 'issued by', 'signed by', 'signed on', 'document id', 'link']
      || public.agency_field_names()
    when 'asset-terms' then array['agency', 'agency legal name']
    when 'pos' then array['name', 'client name', 'amount', 'reference', 'invoice no', 'expires', 'paid on', 'method', 'link']
      || public.agency_field_names()
    when 'team' then array['first name', 'name', 'count', 'date', 'list', 'item', 'since'] || public.agency_field_names()
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

/* A document type's own reference for its day (LETTERS ON TEMPLATES,
   2026-12-05; moved whole from issue_document): a client letter
   ACL/{Client ID}/{YYMMDD}{NN}, a supplier letter ASL/{Supplier ID}/{YYMMDD}{NN},
   a Supplier Service Agreement AD/SCA/{Supplier ID}/{YYMM}{NN}, an HR letter
   ADHR/{Employee ID}/{code}{YYMM} (-2, -3 where the base is spent), each
   under an advisory lock so two issues never take one number. Called by
   issue_document and by doc_template_issue for a template that upgrades a
   type. */
create or replace function public.doc_type_serial(p_type text, p_client uuid, p_member uuid, p_supplier uuid, p_day date)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  t       public.doc_types;
  cl      public.clients;
  mb      public.team_members;
  sp      public.suppliers;
  v_day   date := coalesce(p_day, (timezone(public.agency_tz(), now()))::date);
  v_base  text;
  v_serial text;
  v_n     int;
begin
  select * into t from public.doc_types d where d.id = p_type;
  if t.id is null then return jsonb_build_object('error', 'no-type'); end if;
  if t.family = 'client' then
    select * into cl from public.clients c where c.id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
    if coalesce(btrim(cl.client_code), '') = '' then return jsonb_build_object('error', 'no-client-code'); end if;
    v_base := 'ACL/' || upper(btrim(cl.client_code));
  elsif t.family = 'supplier' then
    select * into sp from public.suppliers s where s.id = p_supplier;
    if sp.id is null then return jsonb_build_object('error', 'no-supplier'); end if;
    v_base := case when t.id = 'supplier_sca' then 'AD/SCA/' else 'ASL/' end || upper(btrim(sp.code));
  elsif t.family = 'hr' then
    select * into mb from public.team_members m where m.id = p_member;
    if mb.id is null then return jsonb_build_object('error', 'no-member'); end if;
    if coalesce(btrim(mb.staff_code), '') = '' then return jsonb_build_object('error', 'no-staff-code'); end if;
    v_base := 'ADHR/' || upper(mb.staff_code) || '/' || coalesce(t.code, 'GL') || to_char(v_day, 'YYMM');
    -- Two issues for one colleague, kind and month wait for each other
    -- here, as a letter's do, so the second never takes the first's number
    -- (review 2026-11-24).
    perform pg_advisory_xact_lock(hashtext('adhr:' || v_base));
    v_serial := v_base; v_n := 1;
    while public.serial_taken(v_serial) loop
      v_n := v_n + 1; v_serial := v_base || '-' || v_n;
    end loop;
    return jsonb_build_object('serial', v_serial);
  else
    return jsonb_build_object('error', 'not-issuable');
  end if;
  /* A Supplier Service Agreement is numbered by its month
     (AD/SCA/{Supplier ID}/{YYMM}{NN}, 2026-10-18); every other letter by
     its day. */
  v_base := v_base || '/' || to_char(v_day, case when t.id = 'supplier_sca' then 'YYMM' else 'YYMMDD' end);
  -- Two issuers on one client (or supplier) and day wait for each other
  -- here, so the second never reads the first one's number as free.
  perform pg_advisory_xact_lock(hashtext('acl:' || v_base));
  v_n := 1;
  loop
    v_serial := v_base || case when v_n < 10 then '0' else '' end || v_n;
    exit when not public.serial_taken(v_serial);
    v_n := v_n + 1;
    if v_n > 999 then return jsonb_build_object('error', 'no-serial'); end if;
  end loop;
  return jsonb_build_object('serial', v_serial);
end $$;
revoke all on function public.doc_type_serial(text, uuid, uuid, uuid, date) from public, anon, authenticated;

create or replace function public.issue_document(
  p_type      text,
  p_client    uuid,
  p_member    uuid,
  p_serial    text,
  p_issued_at date,
  p_title     text,
  p_recipient jsonb,
  p_body      jsonb,
  p_signatory jsonb,
  p_languages text[],
  p_idem      text,
  p_salutation text default null,
  p_signed    boolean default null,
  p_supplier  uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  who     text := lower(auth.jwt() ->> 'email');
  t       public.doc_types%rowtype;
  cl      public.clients%rowtype;
  mb      public.team_members%rowtype;
  sp      public.suppliers%rowtype;
  me      public.team_members%rowtype;
  v_old   public.documents%rowtype;
  v_serial text;
  v_ser   jsonb;
  v_id    uuid;
  v_langs text[];
  v_signed boolean;
begin
  select * into t from public.doc_types where id = p_type and active;
  -- A letter's own date, backdated where chosen (2026-11-12): never before
  -- 14 Aug 2023 or after today; its reference follows it.
  if p_issued_at is not null and not public.doc_day_ok(p_issued_at) then return jsonb_build_object('error', 'bad-date'); end if;
  if t.id is null then return jsonb_build_object('error', 'no-type'); end if;
  -- A Quotation Cover opens every quotation's PDF; it is never issued on
  -- its own (QUOTATION COVER NOT ISSUED ALONE, 2026-11-25).
  if t.family = 'quote_cover' then return jsonb_build_object('error', 'not-issuable'); end if;
  if not public.register_may(t.family, 'work') then return jsonb_build_object('error', 'not-allowed'); end if;
  -- Who can use the type is an admin's choice (DOCUMENT TEMPLATES,
  -- 2026-12-02), preselected from its family.
  if not public.allowed(public.doc_type_use(t.family, t.use_section), coalesce(t.use_level, 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;

  if coalesce(btrim(p_idem), '') <> '' then
    select * into v_old from public.documents where idem_key = btrim(p_idem) limit 1;
    if v_old.id is not null then
      return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial);
    end if;
  end if;

  if t.family in ('quote_cover', 'client') then
    if p_client is null then return jsonb_build_object('error', 'no-client'); end if;
    select * into cl from public.clients where id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
  end if;
  if t.family = 'hr' then
    if p_member is null then return jsonb_build_object('error', 'no-member'); end if;
    select * into mb from public.team_members where id = p_member;
    if mb.id is null then return jsonb_build_object('error', 'no-member'); end if;
    if coalesce(btrim(mb.staff_code), '') = '' then return jsonb_build_object('error', 'no-staff-code'); end if;
  end if;
  if t.family = 'supplier' then
    if p_supplier is null then return jsonb_build_object('error', 'no-supplier'); end if;
    select * into sp from public.suppliers where id = p_supplier;
    if sp.id is null then return jsonb_build_object('error', 'no-supplier'); end if;
    /* The agreement carries its schedules (2026-10-18): who the supplier is,
       when it starts, the fee and at least one account. */
    if t.id = 'supplier_sca' and not public.sca_complete(p_body) then
      return jsonb_build_object('error', 'agreement-incomplete');
    end if;
  end if;

  -- Whether the letter leaves space to be signed is the sheet's tick
  -- (2026-10-01), else the type's own setting. A signed letter is signed by
  -- a person, never by a permission; an unsigned one may still name who
  -- issued it, held to the same test.
  v_signed := coalesce(p_signed, t.signed);
  if coalesce(btrim(p_signatory ->> 'name'), '') <> '' and not public.issuer_name_ok(p_signatory ->> 'name') then
    return jsonb_build_object('error', 'issuer-name', 'name', p_signatory ->> 'name');
  end if;
  if v_signed then
    if coalesce(btrim(p_signatory ->> 'name'), '') = '' then return jsonb_build_object('error', 'no-signatory'); end if;
    if not public.issuer_name_ok(p_signatory ->> 'name') then
      return jsonb_build_object('error', 'issuer-name', 'name', p_signatory ->> 'name');
    end if;
  end if;

  v_serial := nullif(btrim(coalesce(p_serial, '')), '');
  if v_serial is null then
    if t.family = 'quote_cover' then return jsonb_build_object('error', 'serial-required'); end if;
    /* The type's own reference (ACL, ADHR, AD/SCA, ASL), one copy with a
       letter issued from its template (LETTERS ON TEMPLATES, 2026-12-05). */
    v_ser := public.doc_type_serial(t.id, p_client, p_member, p_supplier,
                                    coalesce(p_issued_at, (timezone(public.agency_tz(), now()))::date));
    if v_ser ? 'error' then return v_ser; end if;
    v_serial := v_ser ->> 'serial';
  else
    if v_serial !~ '^[A-Za-z0-9/._-]{3,40}$' then return jsonb_build_object('error', 'serial-shape'); end if;
    if public.serial_taken(v_serial) then return jsonb_build_object('error', 'serial-taken'); end if;
  end if;

  v_langs := coalesce(p_languages, '{en}');
  if array_length(v_langs, 1) is null then v_langs := '{en}'; end if;

  select * into me from public.team_members where auth_user_id = auth.uid() and active limit 1;

  insert into public.documents
    (type_id, family, kind, serial, client_id, member_id, supplier_id, issued_at, title, salutation, closing,
     recipient, body, languages, signatory, signed, source, issued_by, idem_key)
  values
    (t.id, t.family, t.name, v_serial,
     case when t.family in ('hr', 'supplier') then null else p_client end,
     case when t.family = 'hr' then p_member else null end,
     case when t.family = 'supplier' then p_supplier else null end,
     coalesce(p_issued_at, (timezone(public.agency_tz(), now()))::date),
     coalesce(nullif(btrim(p_title), ''), t.title),
     coalesce(nullif(btrim(p_salutation), ''), t.salutation), t.closing,
     coalesce(p_recipient, '{}'::jsonb), coalesce(p_body, '{}'::jsonb), v_langs,
     case when coalesce(btrim(p_signatory ->> 'name'), '') <> '' then p_signatory else null end, v_signed, 'portal',
     coalesce(me.name, who), nullif(btrim(p_idem), ''))
  returning id into v_id;

  -- The record is told an HR letter was issued and nothing about whom: the
  -- Activity record is read by more people than HR is.
  if t.family = 'hr' then
    insert into public.activity_log (actor, action, subject, detail)
    values (who, 'document.issued', 'HR', t.name);
  else
    insert into public.activity_log (actor, action, subject, detail)
    values (who, 'document.issued', case when t.family = 'supplier' then sp.name else cl.name end, v_serial || ' · ' || t.name);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'serial', v_serial);
exception
  when unique_violation then
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.documents where idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then
        return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial);
      end if;
    end if;
    return jsonb_build_object('error', 'serial-taken');
end $$;
grant execute on function public.issue_document(text, uuid, uuid, text, date, text, jsonb, jsonb, jsonb, text[], text, text, boolean, uuid) to authenticated;

create or replace function public.doc_type_set_active(p_id text, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me    public.team_members;
  v_t   public.doc_types%rowtype;
  v_on  boolean := coalesce(p_on, false);
begin
  if not public.ops_granted('register.types', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_t from public.doc_types d where d.id = p_id;
  if v_t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_t.active = v_on then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  /* A type a template upgrades is issued from its template (LETTERS ON
     TEMPLATES, 2026-12-05): never offered twice. */
  if v_on and exists (select 1 from public.doc_templates x where x.type_id = v_t.id and x.removed_at is null) then
    return jsonb_build_object('error', 'on-template');
  end if;
  if v_on and v_t.family = 'hr' and exists (select 1 from public.doc_types d
       where d.family = 'hr' and d.active and d.id <> v_t.id and upper(coalesce(d.code, '')) = upper(coalesce(v_t.code, ''))) then
    return jsonb_build_object('error', 'code-taken');
  end if;
  me := public.ops_me();
  update public.doc_types d set active = v_on where d.id = v_t.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, lower(auth.jwt() ->> 'email')), 'team.changed', 'Document types',
          v_t.name || ' · ' || case when v_on then 'Inactive → Active' else 'Active → Inactive' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.doc_type_set_active(text, boolean) from public, anon;
grant execute on function public.doc_type_set_active(text, boolean) to authenticated;

drop function if exists public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb);
create or replace function public.doc_template_save(p_id uuid, p_name text, p_language text, p_format text,
  p_internal boolean, p_signed boolean, p_series text, p_to text, p_attention text, p_address text,
  p_date_line text, p_subject text, p_body text, p_use_section text, p_use_level text, p_expected timestamptz default null,
  p_signing jsonb default null, p_closing text default null)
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
  v_cl text;
  v_fam text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_use_section is null or p_use_section not in ('register.documents', 'clients.documents', 'register.hr')
     or p_use_level is null or p_use_level not in ('work', 'manage') then return jsonb_build_object('error', 'bad-use'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_language is null or p_language not in ('en', 'zh') then return jsonb_build_object('error', 'bad-lang'); end if;
  if p_format is null or p_format not in ('letter', 'standard') then return jsonb_build_object('error', 'bad-format'); end if;
  if length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 20000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_to) > 200 or length(v_at) > 200 or length(v_ad) > 400 or length(v_dl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
  if p_id is not null then
    select * into v_old from public.doc_templates t where t.id = p_id;
  end if;
  /* A template that upgrades a document type (LETTERS ON TEMPLATES,
     2026-12-05) keeps its type's reference and stays an Official letter;
     an HR letter stays HR's, a client letter never HR's. Any other takes
     one of the three series. */
  if v_old.type_id is not null then
    select d.family into v_fam from public.doc_types d where d.id = v_old.type_id;
    if p_series is distinct from 'type' then return jsonb_build_object('error', 'bad-series'); end if;
    if p_format is distinct from 'letter' then return jsonb_build_object('error', 'bad-format'); end if;
    if (v_fam = 'hr') <> (p_use_section = 'register.hr') then return jsonb_build_object('error', 'bad-use'); end if;
  elsif p_series is null or p_series not in ('doc_letter', 'doc_internal', 'doc_standard') then
    return jsonb_build_object('error', 'bad-series');
  end if;
  v_cl := btrim(coalesce(p_closing, v_old.closing_line, ''));
  if length(v_cl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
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
  v_chk := public.doc_template_check(concat_ws(E'\n', v_to, v_at, v_ad, v_dl, v_s, v_b, v_cl), v_own);
  if v_chk is not null then return v_chk; end if;
  if exists (select 1 from public.doc_templates t where lower(btrim(t.name)) = lower(v_name) and t.removed_at is null
              and t.id is distinct from p_id) then
    return jsonb_build_object('error', 'taken');
  end if;

  if p_id is null then
    v_key := 'document.' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    insert into public.doc_templates (name, language, format, internal, signed, series, to_line, attention_line,
      address_line, date_line, use_section, use_level, tpl_key, created_by_id, recipient, client_signs, sign_how,
      client_chop, company_chop, sealed, signer_id, issue_fields, closing_line)
    values (v_name, p_language, p_format, v_int, coalesce(p_signed, false), p_series, v_to, v_at, v_ad, v_dl,
      p_use_section, p_use_level, v_key, me.id, v_rcpt, v_cs, v_how, v_cc, v_chop, v_seal, v_signer, v_fields, v_cl)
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
    sealed = v_seal, signer_id = v_signer, issue_fields = v_fields, closing_line = v_cl, updated_at = now()
   where t.id = v_row.id
  returning * into v_row;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.template', 'Document templates', v_name || ' · Version ' || v_ver);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'version', v_ver, 'updated_at', v_row.updated_at);
end $$;
revoke all on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb, text) from public, anon;
grant execute on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb, text) to authenticated;

drop function if exists public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz);
create or replace function public.doc_template_issue(p_template uuid, p_client uuid, p_values jsonb,
  p_subject text, p_issued_at date, p_signatory jsonb, p_idem text,
  p_fields jsonb default null, p_email text default null, p_drafted_at timestamptz default null,
  p_member uuid default null)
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
  ty     public.doc_types;
  mb     public.team_members;
  v_ser  jsonb;
  v_rc   jsonb;
  v_nric text := '';
  v_att  text := '';
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.doc_templates x where x.id = p_template;
  if t.id is null or t.removed_at is not null then return jsonb_build_object('error', 'no-template'); end if;
  /* Who can use it is the template's; it is filed where that access
     reads it: an HR template under HR, a Clients one under its client. */
  if not public.allowed(t.use_section, t.use_level) then return jsonb_build_object('error', 'denied'); end if;
  if t.use_section = 'clients.documents' and p_client is null then return jsonb_build_object('error', 'no-client'); end if;
  /* A template that upgrades a document type (LETTERS ON TEMPLATES,
     2026-12-05) is that type's letter: a client letter names its client, an
     HR letter its colleague, each numbered as the type always was. Any HR
     document may name the colleague it is for. */
  if t.type_id is not null then
    select * into ty from public.doc_types x where x.id = t.type_id;
    if ty.id is null then return jsonb_build_object('error', 'no-type'); end if;
    if ty.family = 'client' and p_client is null then return jsonb_build_object('error', 'no-client'); end if;
    if ty.family = 'hr' and p_member is null then return jsonb_build_object('error', 'no-member'); end if;
  end if;
  v_fam := case when t.use_section = 'register.hr' then 'hr' when p_client is null then 'other' else 'client' end;
  if p_member is not null and v_fam = 'hr' then
    select * into mb from public.team_members m where m.id = p_member;
    if mb.id is null then return jsonb_build_object('error', 'no-member'); end if;
  end if;
  /* An HR letter carries its colleague's NRIC after the Employee ID: typed
     at issue, else Personnel's; kept in the document alone. 12 digits are
     written 900101-01-1234; a passport number stands as typed. */
  if ty.family = 'hr' then
    v_nric := upper(regexp_replace(coalesce(case when jsonb_typeof(p_values) = 'object' then p_values ->> 'nric' end, ''), '\s', '', 'g'));
    if v_nric = '' then
      select upper(regexp_replace(coalesce(r.data ->> 'nric', ''), '\s', '', 'g')) into v_nric
        from public.personnel_records r where r.team_member_id = mb.id;
      v_nric := coalesce(v_nric, '');
    end if;
    if v_nric = '' then return jsonb_build_object('error', 'no-nric'); end if;
    if v_nric ~ '^\d{6}-?\d{2}-?\d{4}$' then
      v_nric := regexp_replace(v_nric, '^(\d{6})-?(\d{2})-?(\d{4})$', '\1-\2-\3');
    elsif v_nric !~ '^[A-Z][A-Z0-9]{5,14}$' then
      return jsonb_build_object('error', 'bad-nric');
    end if;
  end if;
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
    elsif v_x ->> 'type' = 'date' then
      /* A date picked at issue, written as the letter writes a date. */
      if v_v is not null and (jsonb_typeof(v_v) <> 'string' or (btrim(v_v #>> '{}') <> '' and btrim(v_v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$')) then
        return jsonb_build_object('error', 'bad-fields');
      end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', case when coalesce(btrim(v_v #>> '{}'), '') = '' then ''
        when t.language = 'zh' then to_char((v_v #>> '{}')::date, 'YYYY"年"FMMM"月"FMDD"日"')
        else to_char((v_v #>> '{}')::date, 'FMDD FMMonth YYYY') end);
    elsif v_x ->> 'type' = 'paragraph' then
      /* A passage typed at issue: its own paragraphs kept. */
      if v_v is not null and jsonb_typeof(v_v) <> 'string' then return jsonb_build_object('error', 'bad-fields'); end if;
      if length(btrim(coalesce(v_v #>> '{}', ''))) > 6000 then return jsonb_build_object('error', 'too-long'); end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name',
        btrim(regexp_replace(replace(coalesce(v_v #>> '{}', ''), E'\r', ''), E'\n{3,}', E'\n\n', 'g')));
    else
      if v_v is not null and jsonb_typeof(v_v) <> 'string' then return jsonb_build_object('error', 'bad-fields'); end if;
      if length(btrim(coalesce(v_v #>> '{}', ''))) > 400 then return jsonb_build_object('error', 'too-long'); end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', btrim(regexp_replace(coalesce(v_v #>> '{}', ''), '\s+', ' ', 'g')));
    end if;
  end loop;

  if t.type_id is not null then
    v_ser := public.doc_type_serial(ty.id, p_client, mb.id, null, v_day);
    if v_ser ? 'error' then return v_ser; end if;
    v_ref := v_ser ->> 'serial';
  else
    v_ref := public.doc_series_ref(t.series, v_day);
  end if;
  if v_ref is null then return jsonb_build_object('error', 'no-serial'); end if;
  -- The page's values for the recipient, the signer and the date; the
  -- reference, the subject and the agency's fields are the database's.
  v_vals := public.agency_fields()
    || coalesce((select jsonb_object_agg(public.template_norm(k), left(btrim(v), 400))
                   from jsonb_each_text(case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end) e(k, v)
                  where public.template_norm(k) in ('date', 'recipient name', 'attention', 'company', 'address')), '{}'::jsonb)
    || case when mb.id is not null then jsonb_build_object('name', mb.name, 'first name', split_part(btrim(mb.name), ' ', 1),
         'role', coalesce(mb.designation, '')) else '{}'::jsonb end
    || case when v_nric <> '' then jsonb_build_object('nric', v_nric) else '{}'::jsonb end
    || v_own
    || jsonb_build_object('reference', v_ref, 'subject', v_sub, 'signer name', v_signer, 'signer title', v_desig);
  /* Dear Ms Aina Rahman, where the letter names whom it is for; else Dear
     Sir/Madam, as a business letter writes it. */
  v_att := coalesce(v_vals ->> 'attention', '');
  v_vals := v_vals || jsonb_build_object('greeting', case
    when t.language = 'zh' then case when v_att <> '' then '尊敬的' || v_att || '：' else '尊敬的先生/女士：' end
    else case when v_att <> '' then 'Dear ' || v_att || ',' else 'Dear Sir/Madam,' end end);
  foreach v_part in array array['to', 'attn', 'address', 'date', 'title', 'body', 'closing'] loop
    v_f := public.template_fill(case
      when v_part in ('to', 'attn', 'address') and t.format = 'letter' and not t.recipient then ''
      -- A letter to no one by name leaves its Attn line out (Dear Sir/Madam,).
      when v_part = 'attn' and v_att = '' and btrim(t.attention_line) = '{attention}' then ''
      when v_part = 'to' then t.to_line when v_part = 'attn' then t.attention_line
      when v_part = 'address' then t.address_line when v_part = 'date' then t.date_line when v_part = 'title' then w.subject
      when v_part = 'closing' then t.closing_line else w.body end, v_vals);
    v_miss := v_f -> 'missing' ->> 0;
    if v_miss is not null then return jsonb_build_object('error', 'missing-field', 'field', v_miss); end if;
    v_out := v_out || jsonb_build_object(v_part, v_f ->> 'text');
  end loop;

  /* An HR letter to a colleague is addressed as every HR letter is: the
     name, the role and the Employee ID. */
  v_rc := case when mb.id is not null then jsonb_build_object('name', mb.name, 'role', coalesce(mb.designation, ''),
            'staff_code', coalesce(mb.staff_code, ''), 'date', v_out ->> 'date')
            || case when v_nric <> '' then jsonb_build_object('ic', v_nric) else '{}'::jsonb end
          else jsonb_build_object('name', v_out ->> 'to', 'attn', v_out ->> 'attn', 'address', v_out ->> 'address', 'date', v_out ->> 'date') end;
  insert into public.documents
    (type_id, family, kind, serial, client_id, member_id, issued_at, title, salutation, closing, recipient, body, languages,
     signatory, signed, source, issued_by, idem_key, template_id, template_version)
  values
    (ty.id, v_fam, t.name, v_ref, case when ty.family = 'hr' then null else p_client end, mb.id, v_day, v_out ->> 'title', '',
     coalesce(v_out ->> 'closing', ''),
     v_rc || case when v_email <> '' then jsonb_build_object('email', v_email) else '{}'::jsonb end,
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
  /* An HR document is filed under HR with its kind alone, as every HR
     letter is: the Activity record is read by more people than HR is. */
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.issued', case when v_fam = 'hr' then 'HR' else coalesce(cl.name, 'Documents') end,
          case when v_fam = 'hr' then t.name else v_ref || ' · ' || t.name end);
  return jsonb_build_object('ok', true, 'id', v_id, 'serial', v_ref);
exception
  when unique_violation then
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial); end if;
    end if;
    return jsonb_build_object('error', 'serial-taken');
end $$;
revoke all on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid) from public, anon;
grant execute on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid) to authenticated;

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
      'type_id', t.type_id, 'family', y.family, 'type_code', y.code, 'closing_line', t.closing_line,
      'updated_at', t.updated_at, 'version', w.version, 'effective_from', w.effective_from,
      'subject', w.subject, 'body', w.body) order by lower(t.name))
      from public.doc_templates t
      left join public.doc_types y on y.id = t.type_id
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

/* Each active client and HR letter type becomes its template, once: its
   title the subject (an empty one the subject typed at issue), its
   salutation and body the words a blank line apart (an empty body a Letter
   paragraph typed at issue), its closing the closing line, its fields
   asked at issue in the order the words hold them (a name holding "date"
   a date, as the Issue sheet read it), who can use it as the type said.
   The type is then set inactive: it is issued from its template. A type
   whose words cannot become a template is left as it is. */
do $$
declare
  d       public.doc_types;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_words text;
  v_sub   text;
  v_body  text;
  v_names text[];
  v_f     text;
  v_type  text;
  v_list  jsonb;
  v_fields jsonb;
  v_key   text;
  v_id    uuid;
begin
  for d in select * from public.doc_types x
            where x.family in ('client', 'hr') and x.active
              and not exists (select 1 from public.doc_templates t where t.type_id = x.id)
            order by x.family, x.position loop
    v_sub := coalesce(nullif(btrim(d.title), ''), '{subject}');
    /* A client letter greets its contact by name where it names one. */
    v_body := concat_ws(E'\n\n', case when d.family = 'client' then '{greeting}' else nullif(btrim(d.salutation), '') end,
                        coalesce(nullif(btrim(replace(coalesce(d.body_en, ''), E'\r', '')), ''), '{letter}'));
    v_words := concat_ws(E'\n', v_sub, v_body, d.closing);
    select coalesce(array_agg(n order by o), '{}'::text[]) into v_names from (
      select lower(regexp_replace(btrim(m[1]), '\s+', ' ', 'g')) as n, min(o) as o
        from regexp_matches(v_words, '\{([^{}]+)\}', 'g') with ordinality as r (m, o)
       group by 1) z
     where n <> all (public.template_fields('document'));
    v_list := '[]'::jsonb;
    foreach v_f in array v_names loop
      v_type := coalesce(nullif(lower(coalesce(d.fields, '{}'::jsonb) ->> v_f), ''),
                         case when v_f = 'letter' then 'paragraph' when v_f ~ 'date' then 'date' else 'text' end);
      v_list := v_list || jsonb_build_array(jsonb_build_object('name', v_f,
        'type', case when v_type in ('text', 'date', 'paragraph') then v_type else 'text' end, 'hint', ''));
    end loop;
    v_fields := public.doc_issue_fields(v_list);
    if jsonb_typeof(v_fields) = 'object' then
      raise notice 'doc type % left as it is: %', d.id, v_fields;
      continue;
    end if;
    v_key := 'document.type.' || d.id;
    insert into public.doc_templates (name, language, format, internal, signed, series, to_line, attention_line,
      address_line, date_line, closing_line, use_section, use_level, tpl_key, recipient, issue_fields, type_id)
    values (d.name, 'en', 'letter', false, d.signed, 'type',
      case when d.family = 'hr' then '' else '{recipient name}' end,
      case when d.family = 'hr' then '' else '{attention}' end,
      case when d.family = 'hr' then '' else '{address}' end,
      '', left(btrim(coalesce(d.closing, '')), 200),
      case when public.doc_type_use(d.family, d.use_section) in ('register.documents', 'clients.documents', 'register.hr')
           then public.doc_type_use(d.family, d.use_section)
           else case when d.family = 'hr' then 'register.hr' else 'clients.documents' end end,
      coalesce(d.use_level, 'work'), v_key, true, v_fields, d.id)
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      raise notice 'doc type % left as it is: a template holds its name', d.id;
      continue;
    end if;
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
    values (v_key, 'document', 'en', 1, v_sub, v_body, 'live', v_today, now())
    on conflict (key, language, version) do nothing;
    update public.doc_types x set active = false where x.id = d.id;
  end loop;
end $$;

/* Whether Personnel holds a colleague's NRIC, for the HR letter's Issue
   sheet: its last four characters alone, never the number (Personnel
   reveals it only through `personnel_revealed`). */
create or replace function public.doc_member_nric(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if (public.ops_me()).id is null or not public.register_may('hr', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select btrim(coalesce(r.data ->> 'nric', '')) into v from public.personnel_records r where r.team_member_id = p_member;
  return jsonb_build_object('ok', true, 'held', coalesce(v, '') <> '',
    'ends', case when char_length(coalesce(v, '')) > 4 then right(v, 4) else '' end);
end $$;
revoke all on function public.doc_member_nric(uuid) from public, anon;
grant execute on function public.doc_member_nric(uuid) to authenticated;

-- END OF LETTERS ON TEMPLATES ------------------------------------------------

select public.functions_tidy();
