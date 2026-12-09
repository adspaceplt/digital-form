-- ===========================================================================
-- UNIQUE KEYS AND CODES BY KIND (audit 2, release 11; QR, 2026-12-08)
-- ===========================================================================
-- WHY: every shared thing has one id, and what a person reads as a key is
-- held unique by the database. Client and supplier codes are two sequences,
-- unique per kind; a document type's code is its own; a company's registered
-- name is one billing entity's.
--
-- WHAT IT CHANGES
--   * `id_formats` kinds `client` (AC) and `supplier` (AS): the prefix alone,
--     the next number one past the highest held (Settings, Agency, Identity:
--     Numbers and references, Reference prefixes). `client_code_next()` reads
--     its prefix and width there; `supplier_code_next()` is new, at Suppliers
--     Work. Two kinds never share a prefix (`prefix-taken`).
--   * `party_code_guard`: a Client ID written in the supplier series, or a
--     Supplier ID in the client series, is refused (`code-kind`). It fires on
--     a code given or changed alone, so the one kept exception (a client that
--     kept its supplier-series code by QR's decision, 2026-12-08,
--     `docs/rules/numbering.md`) stands untouched.
--   * `doc_types.code`: GL stays the HR Letter's (an HR reference prints it);
--     the client and supplier letters print no code and hold none. A code is
--     one type's (`doc_types_code_uidx`); `doc_type_save` checks it across
--     every type, a retired one included.
--   * A registered company name is one billing entity's, read without case or
--     repeated spaces (`billing_entities_legal_uidx`), refused in words
--     (`name-taken`) by `billing_entity_name_guard`.
--   * Unique indexes on the natural keys the audit found unenforced, none
--     with a live duplicate on 2026-12-09.
--
-- ORDER: this file, then the pages. An old page offers the next code from
--   its own list (AC, AS) and meets the same refusals. Safe to run twice.
-- ROLLBACK: drop the indexes and triggers named here, the functions
--   `supplier_code_next`, `party_code_guard`, `billing_entity_name_guard`;
--   restate `client_code_next`, `id_format_set`, `id_formats_list` and
--   `doc_type_save` from the schema before this file; delete the two
--   `id_formats` rows; set `doc_types.code` = 'GL' on client_letter and
--   supplier_letter.
-- ===========================================================================

do $$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'id_formats_kind_check'
      and c.conrelid = 'public.id_formats'::regclass and pg_get_constraintdef(c.oid) like '%''supplier''%') then
    alter table public.id_formats drop constraint if exists id_formats_kind_check;
    alter table public.id_formats add constraint id_formats_kind_check check (kind in ('creator', 'campaign', 'job', 'trip', 'request', 'revision',
      'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage', 'portal', 'hr', 'quote', 'client', 'supplier'));
  end if;
end $$;
insert into public.id_formats (kind, prefix, width, next_no) values ('client', 'AC', 3, 1), ('supplier', 'AS', 3, 1)
on conflict (kind) do nothing;
create unique index if not exists id_formats_prefix_uidx
  on public.id_formats (upper(btrim(prefix))) where btrim(coalesce(prefix, '')) <> '';

/* The next free Client ID: one past the highest held in the client series,
   as wide as that one, never narrower than the setting. */
create or replace function public.client_code_next()
returns text language plpgsql stable security definer set search_path = public as $$
declare
  f   public.id_formats;
  v_n bigint := 0;
  v_w int;
  r   record;
begin
  if not public.allowed('clients', 'work') then
    raise exception 'denied';
  end if;
  select * into f from public.id_formats x where x.kind = 'client';
  v_w := coalesce(f.width, 3);
  for r in
    select substring(c.client_code from length(f.prefix) + 1) as d
      from public.clients c
     where c.client_code ~ ('^' || f.prefix || '[0-9]+$')
  loop
    if r.d::bigint >= v_n then
      v_n := r.d::bigint;
      v_w := greatest(coalesce(f.width, 3), length(r.d));
    end if;
  end loop;
  return f.prefix || lpad((v_n + 1)::text, v_w, '0');
end $$;
revoke all on function public.client_code_next() from public, anon;
grant execute on function public.client_code_next() to authenticated;

/* The next free Supplier ID, as the Client ID's. */
create or replace function public.supplier_code_next()
returns text language plpgsql stable security definer set search_path = public as $$
declare
  f   public.id_formats;
  v_n bigint := 0;
  v_w int;
  r   record;
begin
  if not public.allowed('suppliers', 'work') then
    raise exception 'denied';
  end if;
  select * into f from public.id_formats x where x.kind = 'supplier';
  v_w := coalesce(f.width, 3);
  for r in
    select substring(upper(s.code) from length(f.prefix) + 1) as d
      from public.suppliers s
     where upper(s.code) ~ ('^' || f.prefix || '[0-9]+$')
  loop
    if r.d::bigint >= v_n then
      v_n := r.d::bigint;
      v_w := greatest(coalesce(f.width, 3), length(r.d));
    end if;
  end loop;
  return f.prefix || lpad((v_n + 1)::text, v_w, '0');
end $$;
revoke all on function public.supplier_code_next() from public, anon;
grant execute on function public.supplier_code_next() to authenticated;

/* A code in the other kind's series is refused where it is given or
   changed; a code standing untouched is never re-read. */
create or replace function public.party_code_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_code  text;
  v_was   text;
  v_other text;
begin
  if tg_table_name = 'clients' then
    v_code := new.client_code;
    v_was := case when tg_op = 'UPDATE' then old.client_code end;
    select x.prefix into v_other from public.id_formats x where x.kind = 'supplier';
  else
    v_code := upper(new.code);
    v_was := case when tg_op = 'UPDATE' then upper(old.code) end;
    select x.prefix into v_other from public.id_formats x where x.kind = 'client';
  end if;
  if v_code is null or v_code is not distinct from v_was or coalesce(v_other, '') = '' then return new; end if;
  if v_code ~ ('^' || v_other || '[0-9]+$') then
    raise exception '%', case when tg_table_name = 'clients'
      then v_other || ' is the Supplier ID prefix. Enter a Client ID.'
      else v_other || ' is the Client ID prefix. Enter a Supplier ID.' end
      using errcode = '23514', hint = 'code-kind';
  end if;
  return new;
end $$;
revoke all on function public.party_code_guard() from public, anon, authenticated;
drop trigger if exists clients_code_guard on public.clients;
create trigger clients_code_guard before insert or update of client_code on public.clients
  for each row execute function public.party_code_guard();
drop trigger if exists suppliers_code_guard on public.suppliers;
create trigger suppliers_code_guard before insert or update of code on public.suppliers
  for each row execute function public.party_code_guard();

/* One billing entity a registered company name, read without case or
   repeated spaces, refused in words before the index meets it. */
create or replace function public.billing_entity_name_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_key text := lower(regexp_replace(btrim(coalesce(new.legal_name, '')), '\s+', ' ', 'g'));
begin
  if v_key = '' then return new; end if;
  if tg_op = 'UPDATE' and v_key = lower(regexp_replace(btrim(coalesce(old.legal_name, '')), '\s+', ' ', 'g')) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('entity-name:' || v_key, 0));
  if exists (select 1 from public.billing_entities e
              where e.id <> new.id and lower(regexp_replace(btrim(coalesce(e.legal_name, '')), '\s+', ' ', 'g')) = v_key) then
    raise exception 'An entity with this Registered Company Name already exists. Add that entity instead.'
      using errcode = '23505', hint = 'name-taken';
  end if;
  return new;
end $$;
revoke all on function public.billing_entity_name_guard() from public, anon, authenticated;
drop trigger if exists billing_entity_name_guard on public.billing_entities;
create trigger billing_entity_name_guard before insert or update of legal_name on public.billing_entities
  for each row execute function public.billing_entity_name_guard();
create unique index if not exists billing_entities_legal_uidx
  on public.billing_entities (lower(regexp_replace(btrim(legal_name), '\s+', ' ', 'g'))) where btrim(coalesce(legal_name, '')) <> '';

/* GL is the HR Letter's: the client and supplier letters print no code. */
update public.doc_types d set code = null where d.id in ('client_letter', 'supplier_letter') and d.code = 'GL';
create unique index if not exists doc_types_code_uidx on public.doc_types (upper(btrim(code))) where code is not null;
create unique index if not exists doc_types_name_uidx on public.doc_types (lower(btrim(name)));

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
  v_monthly boolean := p_kind in ('trip', 'request', 'revision', 'doc_letter', 'doc_internal', 'doc_standard', 'payment');
  -- An asset's or a damage report's separator: 'none' or 'hyphen', else kept.
  v_sep text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into f from public.id_formats where kind = p_kind for update;
  if f.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_word := case p_kind when 'creator' then 'Creator ID' when 'campaign' then 'Campaign ID' when 'trip' then 'Outstation trip number'
    when 'request' then 'Request number' when 'revision' then 'Quotation revision' when 'doc_letter' then 'Letters'
    when 'doc_internal' then 'Internal forms' when 'doc_standard' then 'Standard documents' when 'payment' then 'Payment reference' when 'asset' then 'Asset reference' when 'damage' then 'Damage report reference'
    when 'portal' then 'Portal references' when 'hr' then 'HR references' when 'quote' then 'Quotation references'
    when 'client' then 'Client IDs' when 'supplier' then 'Supplier IDs' else 'Job reference' end;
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
  -- A reference's head (ADP/, ADHR/), the quotation's prefix or a Client
  -- or Supplier ID's: the prefix alone; a reference or ID already issued
  -- keeps the head it was given.
  -- Two kinds never share a prefix (`id_formats_prefix_uidx`): their
  -- counters would issue one reference twice.
  if exists (select 1 from public.id_formats x where x.kind <> p_kind and upper(btrim(x.prefix)) = v_p) then
    return jsonb_build_object('error', 'prefix-taken', 'kind', (select x.kind from public.id_formats x
                                                               where x.kind <> p_kind and upper(btrim(x.prefix)) = v_p limit 1));
  end if;
  if p_kind in ('portal', 'hr', 'quote', 'client', 'supplier') then
    if v_p = f.prefix then return jsonb_build_object('ok', true); end if;
    update public.id_formats set prefix = v_p, updated_at = now(), updated_by = me.id where kind = p_kind;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Reference prefixes', v_word || ': ' || f.prefix || ' → ' || v_p);
    return jsonb_build_object('ok', true);
  end if;
  if p_kind in ('asset', 'damage') then
    if p_pattern is not null and p_pattern not in ('none', 'hyphen') then return jsonb_build_object('error', 'bad-separator'); end if;
    v_sep := case p_pattern when 'none' then '' when 'hyphen' then '-' else case when f.pattern = '' then '' else '-' end end;
  end if;
  if p_width is null or p_width < (case when p_kind = 'revision' then 1 when p_kind in ('request', 'doc_letter', 'doc_internal', 'doc_standard', 'payment') then 3 else 2 end)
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
  elsif p_kind = 'asset' then
    select max(substring(a.ref from length(v_p) + length(v_sep) + 1)::bigint) into v_top
      from public.assets a where a.ref ~ ('^' || v_p || v_sep || '[0-9]+$');
  elsif p_kind = 'damage' then
    select max(substring(r.ref from length(v_p) + length(v_sep) + 1)::bigint) into v_top
      from public.asset_reports r where r.ref ~ ('^' || v_p || v_sep || '[0-9]+$');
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
         then 'payment details reference ' || coalesce(f.pattern, 'not set') || ' → ' || v_t end,
    case when p_kind in ('asset', 'damage') and v_sep is distinct from (case when f.pattern = '' then '' else '-' end)
         then 'separator ' || case when f.pattern = '' then 'none' else 'hyphen' end || ' → ' || case when v_sep = '' then 'none' else 'hyphen' end end], null);
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.id_formats set prefix = v_p, width = p_width, next_no = case when v_monthly then f.next_no else p_next end,
    pattern = case when p_kind = 'creator' and v_t <> '' then v_t when p_kind in ('asset', 'damage') then nullif(v_sep, '-') else pattern end,
    updated_at = now(), updated_by = me.id
   where kind = p_kind;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', case when p_kind = 'trip' then 'Outstation trip numbers' when p_kind in ('request', 'revision') then 'Request and quotation numbers'
    when p_kind in ('doc_letter', 'doc_internal', 'doc_standard') then 'Document numbers' when p_kind = 'payment' then 'Payment numbers' when p_kind = 'asset' then 'Asset numbers' when p_kind = 'damage' then 'Damage report numbers' else 'Creator and campaign IDs' end, v_word || ': ' || array_to_string(v_moved, ', '));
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
                        when f.kind = 'payment' then public.pos_ref_next()
                        else f.next_no end,
           'pattern', f.pattern)
           order by array_position(array['portal', 'hr', 'quote', 'client', 'supplier', 'creator', 'campaign', 'job', 'trip', 'request', 'revision',
             'doc_letter', 'doc_internal', 'doc_standard', 'payment', 'asset', 'damage'], f.kind)), '[]'::jsonb)
         else '[]'::jsonb end
    from public.id_formats f
$$;
revoke all on function public.id_formats_list() from public, anon;
grant execute on function public.id_formats_list() to authenticated;

create or replace function public.doc_type_save(
  p_id         text,
  p_family     text,
  p_name       text,
  p_code       text,
  p_title      text,
  p_salutation text,
  p_closing    text,
  p_body_en    text,
  p_body_zh    text,
  p_body_ms    text,
  p_signed     boolean,
  p_fields     jsonb
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me        public.team_members;
  v_old     public.doc_types%rowtype;
  v_name    text := btrim(coalesce(p_name, ''));
  v_code    text := upper(btrim(coalesce(p_code, '')));
  v_title   text := btrim(coalesce(p_title, ''));
  v_sal     text := btrim(coalesce(p_salutation, ''));
  v_close   text := btrim(coalesce(p_closing, ''));
  v_en      text := btrim(coalesce(p_body_en, ''));
  v_zh      text := btrim(coalesce(p_body_zh, ''));
  v_ms      text := btrim(coalesce(p_body_ms, ''));
  v_signed  boolean := coalesce(p_signed, true);
  v_fields  jsonb := coalesce(p_fields, '{}'::jsonb);
  v_family  text;
  v_id      text;
  v_n       int;
  v_key     text;
  v_kind    text;
  v_moves   text[] := '{}';
  v_said    text;
  v_was     text;
begin
  if not public.ops_granted('register.types', 'work') then return jsonb_build_object('error', 'denied'); end if;
  me := public.ops_me();
  if char_length(v_name) < 2 or char_length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if char_length(v_title) > 200 or char_length(v_sal) > 120 or char_length(v_close) > 120
     or char_length(v_en) > 20000 or char_length(v_zh) > 20000 or char_length(v_ms) > 20000 then
    return jsonb_build_object('error', 'too-long');
  end if;
  if jsonb_typeof(v_fields) <> 'object' or (select count(*) from jsonb_object_keys(v_fields)) > 30 then
    return jsonb_build_object('error', 'bad-fields');
  end if;
  for v_key, v_kind in select e.key, e.value from jsonb_each_text(v_fields) as e loop
    if v_key !~ '^[^{}\n]{1,40}$' or v_kind is null or v_kind not in ('text', 'date', 'long') then
      return jsonb_build_object('error', 'bad-fields');
    end if;
  end loop;

  if coalesce(btrim(p_id), '') <> '' then
    select * into v_old from public.doc_types d where d.id = btrim(p_id);
    if v_old.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if p_family is not null and p_family <> v_old.family then return jsonb_build_object('error', 'family-fixed'); end if;
    v_family := v_old.family;
  else
    if p_family is null or p_family not in ('quote_cover', 'client', 'hr') then return jsonb_build_object('error', 'bad-family'); end if;
    v_family := p_family;
  end if;

  if exists (select 1 from public.doc_types d
              where lower(btrim(d.name)) = lower(v_name) and d.id is distinct from v_old.id) then
    return jsonb_build_object('error', 'taken');
  end if;
  -- An HR letter's reference is ADHR/{Employee ID}/{code}{YYMM}, so its code
  -- is required and is its own among every type, a retired one included
  -- (`doc_types_code_uidx`), so no two types ever print one code.
  if v_family = 'hr' then
    if v_code !~ '^[A-Z0-9]{1,4}$' then return jsonb_build_object('error', 'bad-code'); end if;
    if exists (select 1 from public.doc_types d
                where upper(coalesce(d.code, '')) = v_code and d.id is distinct from v_old.id) then
      return jsonb_build_object('error', 'code-taken');
    end if;
  else
    v_code := v_old.code;
  end if;

  if v_old.id is null then
    v_id := left(coalesce(nullif(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), '_'), ''), 'type'), 40);
    if exists (select 1 from public.doc_types d where d.id = v_id) then
      v_n := 2;
      while exists (select 1 from public.doc_types d where d.id = v_id || '_' || v_n) loop v_n := v_n + 1; end loop;
      v_id := v_id || '_' || v_n;
    end if;
    insert into public.doc_types (id, family, code, name, title, salutation, closing, body_en, body_zh, body_ms,
                                  signed, position, active, fields)
    values (v_id, v_family, v_code, v_name, v_title, v_sal, v_close, v_en, v_zh, v_ms, v_signed,
            coalesce((select max(d.position) from public.doc_types d), 0) + 10, true, v_fields);
    insert into public.activity_log (actor, action, subject, detail)
    values (coalesce(me.name, lower(auth.jwt() ->> 'email')), 'team.changed', 'Document types',
            'Added: ' || v_name || ' · ' || case v_family when 'hr' then 'HR letter · Code ' || v_code
                                                          when 'client' then 'Client letter' else 'Quotation' end);
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;

  -- What changed, from and to; the wording is long, so it is named only.
  if v_old.name <> v_name then v_moves := v_moves || ('Name: ' || v_old.name || ' → ' || v_name); end if;
  if v_family = 'hr' and coalesce(v_old.code, '') <> v_code then
    v_moves := v_moves || ('Code: ' || coalesce(nullif(v_old.code, ''), 'not set') || ' → ' || v_code);
  end if;
  if coalesce(v_old.title, '') <> v_title then
    v_moves := v_moves || ('Title: ' || coalesce(nullif(v_old.title, ''), 'not set') || ' → ' || coalesce(nullif(v_title, ''), 'not set'));
  end if;
  if coalesce(v_old.salutation, '') <> v_sal then
    v_moves := v_moves || ('Salutation: ' || coalesce(nullif(v_old.salutation, ''), 'not set') || ' → ' || coalesce(nullif(v_sal, ''), 'not set'));
  end if;
  if coalesce(v_old.closing, '') <> v_close then
    v_moves := v_moves || ('Closing: ' || coalesce(nullif(v_old.closing, ''), 'not set') || ' → ' || coalesce(nullif(v_close, ''), 'not set'));
  end if;
  if v_old.signed <> v_signed then
    v_moves := v_moves || ('To be signed: ' || case when v_old.signed then 'Yes → No' else 'No → Yes' end);
  end if;
  if coalesce(v_old.body_en, '') <> v_en then v_moves := v_moves || 'Wording changed'::text; end if;
  if coalesce(v_old.body_zh, '') <> v_zh then v_moves := v_moves || 'Chinese wording changed'::text; end if;
  if coalesce(v_old.body_ms, '') <> v_ms then v_moves := v_moves || 'Malay wording changed'::text; end if;
  if coalesce(v_old.fields, '{}'::jsonb) <> v_fields then
    select coalesce(string_agg(e.key || ' (' || case e.value when 'long' then 'paragraph' else e.value end || ')', ', ' order by e.key), 'none')
      into v_was from jsonb_each_text(coalesce(v_old.fields, '{}'::jsonb)) as e;
    select coalesce(string_agg(e.key || ' (' || case e.value when 'long' then 'paragraph' else e.value end || ')', ', ' order by e.key), 'none')
      into v_said from jsonb_each_text(v_fields) as e;
    v_moves := v_moves || ('Fields: ' || v_was || ' → ' || v_said);
  end if;
  if array_length(v_moves, 1) is null then
    return jsonb_build_object('ok', true, 'id', v_old.id, 'unchanged', true);
  end if;

  update public.doc_types d
     set name = v_name, code = v_code, title = v_title, salutation = v_sal, closing = v_close,
         body_en = v_en, body_zh = v_zh, body_ms = v_ms, signed = v_signed, fields = v_fields
   where d.id = v_old.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, lower(auth.jwt() ->> 'email')), 'team.changed', 'Document types',
          v_name || ' · ' || array_to_string(v_moves, ' · '));
  return jsonb_build_object('ok', true, 'id', v_old.id);
end $$;
grant execute on function public.doc_type_save(text, text, text, text, text, text, text, text, text, text, boolean, jsonb) to authenticated;

/* The natural keys held unique (none duplicated live on 2026-12-09); a
   removed row keeps its key where a soft remove stands. */
create unique index if not exists suppliers_name_uidx
  on public.suppliers (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) where btrim(coalesce(name, '')) <> '';
create unique index if not exists client_contacts_email_uidx
  on public.client_contacts (client_id, lower(btrim(email))) where archived_at is null and btrim(coalesce(email, '')) <> '';
create unique index if not exists services_name_uidx on public.services (lower(btrim(name)));
create unique index if not exists ops_workflows_name_uidx on public.ops_workflows (lower(btrim(name)));
create unique index if not exists public_holidays_day_name_uidx on public.public_holidays (day, lower(btrim(name)));
create unique index if not exists tax_codes_code_uidx on public.tax_codes (upper(btrim(code)));
create unique index if not exists tax_codes_bukku_uidx on public.tax_codes (bukku_id) where bukku_id is not null;
create unique index if not exists campaigns_invoice_no_uidx
  on public.campaigns (upper(btrim(invoice_no))) where btrim(coalesce(invoice_no, '')) <> '';
create unique index if not exists quotation_invoices_number_uidx
  on public.quotation_invoices (kind, upper(btrim(number))) where number is not null;
create unique index if not exists quotation_invoices_bukku_uidx
  on public.quotation_invoices (kind, bukku_id) where bukku_id is not null;
create unique index if not exists assets_serial_uidx
  on public.assets (upper(btrim(serial))) where btrim(coalesce(serial, '')) <> '';

-- END OF UNIQUE KEYS AND CODES BY KIND

select public.functions_tidy();
