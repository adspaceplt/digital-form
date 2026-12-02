-- ===========================================================================
-- DOCUMENT TEMPLATES (2026-12-02)
-- ===========================================================================
-- WHY: the user approved the mockup on 2 Dec ("Approve … doc template"):
-- each company builds its own documents on three preset formats (Official
-- letter, Standard, Standard for internal use), kept in Settings ›
-- Templates › Documents, and issues them from Documents › New document,
-- numbered from a series in Settings › Numbering. No new PDF engine: an
-- Official letter draws on ACL_SIGN or ACL_NOSIGN by its signature block,
-- Standard on AL, Standard for internal use on ALP.
-- LAYERS (DESIGN.md §7): `doc_templates` is content (layer 3), its words a
-- version a day in the template store (`templates`, kind `document`); the
-- series are agency numbering (layer 2, `id_formats`); `documents.template_id`
-- links what was issued to the template it came from (layer 1 and 4).
-- WHAT IT CHANGES
--   * `id_formats` gains three series: `doc_letter` (LTR), `doc_internal`
--     (INT) and `doc_standard` (DOC), each ADP/{prefix}{YYMM}-{n}, the
--     count starting again each month; `id_format_set` and
--     `id_formats_list` take them (Document numbers).
--   * `template_fields('document')`: date, recipient name, attention,
--     company, address, subject, reference, signer name, signer title, and
--     the agency's fields.
--   * `doc_templates`: a template's name, language, format, signature
--     block, series and recipient lines; its subject and body are the
--     store's rows under its `tpl_key`, a new version live from the day of
--     each change. Read by `doc_templates_list`, written by
--     `doc_template_save` and `doc_template_remove` (soft, with Undo) at
--     Documents: Document types (`register.types`).
--   * `doc_template_issue`: a document issued from a template into the
--     Documents register (`documents`, `template_id`), numbered from its
--     series, its words filled from the version in force on its date.
--   * `activity_section` files `document.template` under Documents.
-- Safe to run twice.
-- ROLLBACK (in order): drop function public.doc_template_issue(uuid, uuid,
-- jsonb, text, date, jsonb, text); drop function public.doc_template_remove(uuid,
-- boolean); drop function public.doc_template_save(uuid, text, text, text,
-- boolean, boolean, text, text, text, text, text, text, text, timestamptz);
-- drop function public.doc_templates_list(); drop function
-- public.doc_series_ref(text, date); drop function public.doc_series_next(text);
-- alter table public.documents drop column template_id, drop column
-- template_version; drop table public.doc_templates; delete from
-- public.id_formats where kind like 'doc\_%'; restore `id_formats_kind_check`
-- without the three kinds; run `id_format_set`, `id_formats_list`,
-- `template_fields` and `activity_section` from their last bands again. The
-- store's `document.*` rows are kept by templates_guard (take them out with
-- the trigger disabled for that statement).
-- ===========================================================================

-- DOCUMENT TEMPLATES ---------------------------------------------------------

/* Three series beside the others in Settings › Numbering. */
alter table public.id_formats drop constraint if exists id_formats_kind_check;
alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
  'doc_letter', 'doc_internal', 'doc_standard'));
insert into public.id_formats (kind, prefix, width, next_no) values
  ('doc_letter', 'LTR', 4, 1), ('doc_internal', 'INT', 4, 1), ('doc_standard', 'DOC', 4, 1)
on conflict (kind) do nothing;

/* A template: what it is and how it is laid out. Its words are the
   store's, under `tpl_key`. */
create table if not exists public.doc_templates (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(btrim(name)) between 2 and 80),
  language       text not null default 'en' check (language in ('en', 'zh')),
  format         text not null check (format in ('letter', 'standard')),
  internal       boolean not null default false,
  signed         boolean not null default true,
  series         text not null check (series in ('doc_letter', 'doc_internal', 'doc_standard')),
  to_line        text not null default '' check (length(to_line) <= 200),
  attention_line text not null default '' check (length(attention_line) <= 200),
  address_line   text not null default '' check (length(address_line) <= 400),
  date_line      text not null default '' check (length(date_line) <= 200),
  tpl_key        text not null unique,
  last_used_at   timestamptz,
  created_by_id  uuid references public.team_members(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  removed_at     timestamptz,
  removed_by_id  uuid references public.team_members(id) on delete set null,
  constraint doc_templates_internal_standard check (not internal or format = 'standard')
);
create unique index if not exists doc_templates_name_idx on public.doc_templates (lower(btrim(name))) where removed_at is null;
alter table public.doc_templates enable row level security;
revoke all on public.doc_templates from anon;
grant select on public.doc_templates to authenticated;
drop policy if exists doc_templates_read on public.doc_templates;
create policy doc_templates_read on public.doc_templates for select to authenticated
  using (public.ops_granted('register.types', 'manage') or public.allowed('register.documents', 'work')
      or public.allowed('clients.documents', 'work'));

/* What was issued names the template and version it came from. */
alter table public.documents add column if not exists template_id uuid references public.doc_templates(id) on delete set null;
alter table public.documents add column if not exists template_version int;
create index if not exists documents_template_idx on public.documents (template_id);

/* The month's next number in a series, as Settings shows it. */
create or replace function public.doc_series_next(p_kind text)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(max(substring(d.serial from length(h.head) + 1)::bigint), 0) + 1
    from (select 'ADP/' || f.prefix || to_char(now() at time zone public.agency_tz(), 'YYMM') || '-' as head
            from public.id_formats f where f.kind = p_kind) h
    left join public.documents d on upper(d.serial) like h.head || '%'
     and substring(d.serial from length(h.head) + 1) ~ '^[0-9]{1,9}$' $$;
revoke all on function public.doc_series_next(text) from public, anon, authenticated;

/* A document's reference in its series, for its day: ADP/{prefix}{YYMM}-
   and the month's next number at the series' width, under a lock on the
   month so two issues never take one number. */
create or replace function public.doc_series_ref(p_kind text, p_day date)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  f public.id_formats;
  v_head text;
  v_n bigint;
  v_ref text;
begin
  select * into f from public.id_formats x where x.kind = p_kind;
  if f.kind is null or f.prefix is null then return null; end if;
  v_head := 'ADP/' || f.prefix || to_char(p_day, 'YYMM') || '-';
  perform pg_advisory_xact_lock(hashtext('docseries:' || v_head));
  select coalesce(max(substring(d.serial from length(v_head) + 1)::bigint), 0) + 1 into v_n
    from public.documents d
   where upper(d.serial) like v_head || '%' and substring(d.serial from length(v_head) + 1) ~ '^[0-9]{1,9}$';
  loop
    v_ref := v_head || lpad(v_n::text, greatest(coalesce(f.width, 4), length(v_n::text)), '0');
    exit when not public.serial_taken(v_ref);
    v_n := v_n + 1;
  end loop;
  return v_ref;
end $$;
revoke all on function public.doc_series_ref(text, date) from public, anon, authenticated;

create or replace function public.id_format_set(p_kind text, p_prefix text, p_width int, p_next bigint, p_pattern text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  f   public.id_formats;
  v_p text := upper(btrim(coalesce(p_prefix, '')));
  v_t text := btrim(coalesce(p_pattern, ''));
  v_top bigint;
  v_moved text[] := '{}';
  v_word text;
  v_monthly boolean := p_kind in ('trip', 'request', 'revision', 'doc_letter', 'doc_internal', 'doc_standard');
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.id_formats where kind = p_kind for update;
  if f.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_word := case p_kind when 'creator' then 'Creator ID' when 'campaign' then 'Campaign ID' when 'trip' then 'Outstation trip number'
    when 'request' then 'Request number' when 'revision' then 'Quotation revision' when 'doc_letter' then 'Letters'
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' else 'Job reference' end;
  if p_kind = 'job' then
    if length(v_t) > 40 or position('{creator}' in v_t) = 0 or position('{campaign}' in v_t) = 0 then
      return jsonb_build_object('error', 'bad-pattern');
    end if;
    if v_t is distinct from f.pattern then
      update public.id_formats set pattern = v_t, updated_at = now(), updated_by = me.id where kind = p_kind;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'team.changed', 'Creator and campaign IDs', v_word || ': ' || f.pattern || ' → ' || v_t);
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if v_p !~ '^[A-Z]{1,6}$' then return jsonb_build_object('error', 'bad-prefix'); end if;
  if p_width is null or p_width < (case when p_kind = 'revision' then 1 when p_kind in ('request', 'doc_letter', 'doc_internal', 'doc_standard') then 3 else 2 end)
     or p_width > (case p_kind when 'revision' then 3 else 6 end) then return jsonb_build_object('error', 'bad-width'); end if;
  if p_next is null or p_next < 1 then return jsonb_build_object('error', 'bad-next'); end if;
  -- A creator's payment details reference: its Creator ID and a run of n.
  if p_kind = 'creator' and v_t <> '' and (length(v_t) > 40 or position('{creator}' in v_t) = 0 or v_t !~ '\{n{1,6}\}') then
    return jsonb_build_object('error', 'bad-request-pattern');
  end if;
  -- The next number stays above every number in use under that prefix; a
  -- trip's and a document series' number counts afresh each month, and a
  -- request's letters are drawn at random, so none of them keeps a next
  -- number.
  if v_monthly then
    v_top := null;
  elsif p_kind = 'creator' then
    select max(substring(c.creator_code from length(v_p) + 1)::bigint) into v_top
      from public.creators c where c.creator_code ~ ('^' || v_p || '[0-9]+$');
  else
    select max(substring(m.campaign_code from length(v_p) + 1)::bigint) into v_top
      from public.campaigns m where m.campaign_code ~ ('^' || v_p || '[0-9]+$');
  end if;
  if v_top is not null and p_next <= v_top then
    return jsonb_build_object('error', 'bad-next', 'top', v_top);
  end if;
  v_moved := array_remove(array[
    case when v_p <> f.prefix then 'prefix ' || f.prefix || ' → ' || v_p end,
    case when p_width <> f.width then 'digits ' || f.width || ' → ' || p_width end,
    case when not v_monthly and p_next <> f.next_no then 'next ' || f.next_no || ' → ' || p_next end,
    case when p_kind = 'creator' and v_t <> '' and v_t is distinct from f.pattern
         then 'payment details reference ' || coalesce(f.pattern, 'not set') || ' → ' || v_t end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.id_formats set prefix = v_p, width = p_width, next_no = case when v_monthly then f.next_no else p_next end,
    pattern = case when p_kind = 'creator' and v_t <> '' then v_t else pattern end,
    updated_at = now(), updated_by = me.id
   where kind = p_kind;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', case when p_kind = 'trip' then 'Outstation trip numbers' when p_kind in ('request', 'revision') then 'Request and quotation numbers'
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.id_format_set(text, text, int, bigint, text) from public, anon;
grant execute on function public.id_format_set(text, text, int, bigint, text) to authenticated;

create or replace function public.id_formats_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then coalesce(jsonb_agg(jsonb_build_object(
           'kind', f.kind, 'prefix', f.prefix, 'width', f.width,
           'next', case when f.kind = 'trip'
                        then coalesce((select m.last from public.outstation_ref_months m
                                        where m.month = to_char(now() at time zone public.agency_tz(), 'YYYYMM')), 0) + 1
                        when f.kind in ('doc_letter', 'doc_internal', 'doc_standard') then public.doc_series_next(f.kind)
                        else f.next_no end,
           'pattern', f.pattern)
           order by array_position(array['creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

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
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

/* Every standing template with its words in force today (the latest
   version where none is yet), for Settings and for Documents › New
   document. */
create or replace function public.doc_templates_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if not (public.ops_granted('register.types', 'manage') or public.allowed('register.documents', 'work')
          or public.allowed('clients.documents', 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'manage', public.ops_granted('register.types', 'manage'),
    'fields', to_jsonb(public.template_fields('document')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'language', t.language, 'format', t.format, 'internal', t.internal,
      'signed', t.signed, 'series', t.series, 'to_line', t.to_line, 'attention_line', t.attention_line,
      'address_line', t.address_line, 'date_line', t.date_line, 'last_used_at', t.last_used_at,
      'updated_at', t.updated_at, 'version', w.version, 'effective_from', w.effective_from,
      'subject', w.subject, 'body', w.body) order by lower(t.name))
      from public.doc_templates t
      cross join lateral (
        select x.version, x.effective_from, x.subject, x.body from public.templates x
         where x.key = t.tpl_key and x.language = t.language and x.status = 'live'
         order by (x.effective_from <= v_today) desc, case when x.effective_from <= v_today then x.effective_from end desc nulls last,
                  case when x.effective_from <= v_today then x.version end desc nulls last, x.effective_from, x.version
         limit 1) w
      where t.removed_at is null), '[]'::jsonb));
end $$;
revoke all on function public.doc_templates_list() from public, anon;
grant execute on function public.doc_templates_list() to authenticated;

/* A template made or changed. Its layout changes in place; changed words
   are a new version in the store, live from today, the earlier kept for
   the documents issued under it. Every line is checked against the
   document's fields before anything is written. */
create or replace function public.doc_template_save(p_id uuid, p_name text, p_language text, p_format text,
  p_internal boolean, p_signed boolean, p_series text, p_to text, p_attention text, p_address text,
  p_date_line text, p_subject text, p_body text, p_expected timestamptz default null)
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
  v_id uuid;
  v_key text;
begin
  if me.id is null or not public.ops_granted('register.types', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_language is null or p_language not in ('en', 'zh') then return jsonb_build_object('error', 'bad-lang'); end if;
  if p_format is null or p_format not in ('letter', 'standard') then return jsonb_build_object('error', 'bad-format'); end if;
  if p_series is null or p_series not in ('doc_letter', 'doc_internal', 'doc_standard') then return jsonb_build_object('error', 'bad-series'); end if;
  if length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 20000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_to) > 200 or length(v_at) > 200 or length(v_ad) > 400 or length(v_dl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
  v_chk := public.template_check(concat_ws(E'\n', v_to, v_at, v_ad, v_dl, v_s, v_b), 'document');
  if v_chk is not null then return v_chk; end if;
  if exists (select 1 from public.doc_templates t where lower(btrim(t.name)) = lower(v_name) and t.removed_at is null
              and t.id is distinct from p_id) then
    return jsonb_build_object('error', 'taken');
  end if;

  if p_id is null then
    v_key := 'document.' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    insert into public.doc_templates (name, language, format, internal, signed, series, to_line, attention_line,
      address_line, date_line, tpl_key, created_by_id)
    values (v_name, p_language, p_format, v_int, coalesce(p_signed, false), p_series, v_to, v_at, v_ad, v_dl, v_key, me.id)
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
    address_line = v_ad, date_line = v_dl, updated_at = now()
   where t.id = v_row.id
  returning * into v_row;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.template', 'Document templates', v_name || ' · Version ' || v_ver);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'version', v_ver, 'updated_at', v_row.updated_at);
end $$;
revoke all on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, timestamptz) to authenticated;

/* Remove (soft) and its Undo. A removed template is offered nowhere; the
   documents issued under it keep it. */
create or replace function public.doc_template_remove(p_id uuid, p_removed boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_row public.doc_templates;
begin
  if me.id is null or not public.ops_granted('register.types', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_row from public.doc_templates t where t.id = p_id for update;
  if v_row.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_removed is not true and v_row.removed_at is not null
     and exists (select 1 from public.doc_templates t where lower(btrim(t.name)) = lower(btrim(v_row.name))
                  and t.removed_at is null and t.id <> v_row.id) then
    return jsonb_build_object('error', 'taken');
  end if;
  if (p_removed is true) = (v_row.removed_at is not null) then return jsonb_build_object('ok', true, 'id', v_row.id); end if;
  update public.doc_templates t
     set removed_at = case when p_removed is true then now() end,
         removed_by_id = case when p_removed is true then me.id end,
         updated_at = now()
   where t.id = v_row.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.template', 'Document templates',
    v_row.name || case when p_removed is true then ' · removed' else ' · restored' end);
  return jsonb_build_object('ok', true, 'id', v_row.id);
end $$;
revoke all on function public.doc_template_remove(uuid, boolean) from public, anon;
grant execute on function public.doc_template_remove(uuid, boolean) to authenticated;

/* A document from a template: numbered in its series on its day, filled
   from the version in force that day (the first version where the day is
   before it), filed in the Documents register under the client picked, or
   under Other with none. Every field the words hold is required. */
create or replace function public.doc_template_issue(p_template uuid, p_client uuid, p_values jsonb,
  p_subject text, p_issued_at date, p_signatory jsonb, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  t      public.doc_templates;
  w      public.templates;
  cl     public.clients;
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
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.doc_templates x where x.id = p_template;
  if t.id is null or t.removed_at is not null then return jsonb_build_object('error', 'no-template'); end if;
  v_fam := case when p_client is null then 'other' else 'client' end;
  if not public.register_may(v_fam, 'work') then return jsonb_build_object('error', 'not-allowed'); end if;
  if not public.doc_day_ok(v_day) then return jsonb_build_object('error', 'bad-date'); end if;
  if length(v_sub) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if p_client is not null then
    select * into cl from public.clients c where c.id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
  end if;
  if v_signer <> '' and not public.issuer_name_ok(v_signer) then return jsonb_build_object('error', 'issuer-name', 'name', v_signer); end if;
  if t.signed and v_signer = '' then return jsonb_build_object('error', 'no-signatory'); end if;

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

  v_ref := public.doc_series_ref(t.series, v_day);
  if v_ref is null then return jsonb_build_object('error', 'no-serial'); end if;
  -- The page's values for the recipient, the signer and the date; the
  -- reference, the subject and the agency's fields are the database's.
  v_vals := public.agency_fields()
    || coalesce((select jsonb_object_agg(public.template_norm(k), left(btrim(v), 400))
                   from jsonb_each_text(case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end) e(k, v)
                  where public.template_norm(k) in ('date', 'recipient name', 'attention', 'company', 'address')), '{}'::jsonb)
    || jsonb_build_object('reference', v_ref, 'subject', v_sub,
         'signer name', v_signer, 'signer title', btrim(coalesce(p_signatory ->> 'designation', '')));
  foreach v_part in array array['to', 'attn', 'address', 'date', 'title', 'body'] loop
    v_f := public.template_fill(case v_part when 'to' then t.to_line when 'attn' then t.attention_line
      when 'address' then t.address_line when 'date' then t.date_line when 'title' then w.subject else w.body end, v_vals);
    v_miss := v_f -> 'missing' ->> 0;
    if v_miss is not null then return jsonb_build_object('error', 'missing-field', 'field', v_miss); end if;
    v_out := v_out || jsonb_build_object(v_part, v_f ->> 'text');
  end loop;

  insert into public.documents
    (type_id, family, kind, serial, client_id, issued_at, title, salutation, closing, recipient, body, languages,
     signatory, signed, source, issued_by, idem_key, template_id, template_version)
  values
    (null, v_fam, t.name, v_ref, p_client, v_day, v_out ->> 'title', '', '',
     jsonb_build_object('name', v_out ->> 'to', 'attn', v_out ->> 'attn', 'address', v_out ->> 'address', 'date', v_out ->> 'date'),
     jsonb_build_object(t.language, v_out ->> 'body', 'template',
       jsonb_build_object('format', t.format, 'internal', t.internal, 'subject', v_sub)),
     array[t.language],
     case when v_signer <> '' then jsonb_build_object('name', v_signer, 'designation', btrim(coalesce(p_signatory ->> 'designation', ''))) end,
     t.signed, 'portal', me.name, nullif(btrim(p_idem), ''), t.id, w.version)
  returning id into v_id;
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
revoke all on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text) from public, anon;
grant execute on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text) to authenticated;

/* A template's changes are filed under Documents. */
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
                    'client.touch_restored', 'contact.added', 'contact.deleted',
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
                    'document.template', 'register.added', 'register.edited') then 'register'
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

-- END OF DOCUMENT TEMPLATES ----------------------------------------------------

select public.functions_tidy();
