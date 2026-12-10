-- ===========================================================================
-- DOCUMENT TYPE WORDING ON TEMPLATES (audit 2, release 14.1; QR, 2026-12-09)
-- ===========================================================================
-- WHY: a document type's words stood in three places: `doc_types` (title,
-- salutation, closing, English, 中文 and Malay bodies), a template's own
-- words in `templates` (`document.type.<id>`) and its closing on
-- `doc_templates`. The six types a template issues since LETTERS ON
-- TEMPLATES (2026-12-05) kept stale copies in `doc_types` that had already
-- drifted (audit 2, T3). One versioned store holds every word.
--
-- WHAT IT CHANGES
--   * `templates` takes Malay (`ms`) beside English and 中文: the Quotation
--     Cover is written in all three.
--   * The words of each type no template issues (Quotation Cover, Supplier
--     Service Agreement, Letter to Supplier, and any type added since) are
--     copied once into `templates`, kind `doctype`, version 1, live from
--     today: `doctype.<id>` (the title as subject, the body as body, in
--     `en`, and `zh` and `ms` where the type holds them),
--     `doctype.<id>.salutation` and `doctype.<id>.closing` (`en`). The six a
--     template issues get nothing: their template is their one copy.
--   * `doc_type_words(id)` reads a type's words in force today, null for a
--     type with none; `doc_types_read()` answers every type in the shape
--     the table's `select *` gave, its words from the store, for a
--     colleague (the Register's Document types, Issue, the quotation's
--     cover).
--   * `doc_type_save` keeps every refusal and entry, and writes the next
--     version of each part that moved, live from today (a new type's
--     version 1); `issue_document` and `quotation_words_at_signing` read
--     the words in force.
--   * The six wording columns stay, read by nothing; they go in
--     2026-12-11-document-type-wording-columns-dropped.sql, after the pages.
--
-- ORDER: this file; then the pages (they read `doc_types_read`); then the
--   columns file. Safe to run twice (the copy runs only while the columns
--   stand).
-- An open tab: until the columns file, a tab served before the pages still
--   reads the columns as they stood here; a type edited meanwhile reads its
--   new words only once refreshed.
-- ROLLBACK: restate `doc_type_save`, `issue_document` and
--   `quotation_words_at_signing` from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); drop `doc_types_read` and
--   `doc_type_words`. The columns hold the words as they stood at this file;
--   a type saved after it is in `templates` only: copy it back by hand.
-- ===========================================================================

-- DOCUMENT TYPE WORDING ON TEMPLATES -----------------------------------------

do $lang$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'templates_language_check'
      and c.conrelid = 'public.templates'::regclass and pg_get_constraintdef(c.oid) like '%''ms''%') then
    alter table public.templates drop constraint if exists templates_language_check;
    alter table public.templates add constraint templates_language_check check (language in ('en', 'zh', 'ms'));
  end if;
end $lang$;

/* Copied once, while the columns stand; a type a template issues is that
   template's. */
do $dtw$
begin
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'doc_types' and c.column_name = 'body_ms') then
    execute $q$
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
      select p.key, 'doctype', p.lang, 1, p.subject, p.body, 'live', (now() at time zone public.agency_tz())::date, now()
        from public.doc_types d
       cross join lateral (values
         ('doctype.' || d.id, 'en', coalesce(d.title, ''), coalesce(d.body_en, '')),
         ('doctype.' || d.id, 'zh', '', coalesce(d.body_zh, '')),
         ('doctype.' || d.id, 'ms', '', coalesce(d.body_ms, '')),
         ('doctype.' || d.id || '.salutation', 'en', '', coalesce(d.salutation, '')),
         ('doctype.' || d.id || '.closing', 'en', '', coalesce(d.closing, ''))) p (key, lang, subject, body)
       where not exists (select 1 from public.doc_templates t where t.type_id = d.id)
         and (p.lang = 'en' or p.body <> '')
         and not exists (select 1 from public.templates x where x.key = p.key and x.language = p.lang)
    $q$;
  end if;
end $dtw$;

/* A type's words in force today, as its columns held them: null for a type
   with none (one a template issues). */
create or replace function public.doc_type_words(p_id text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when e.id is null then null else jsonb_build_object(
           'title', e.subject, 'salutation', coalesce(s.body, ''), 'closing', coalesce(c.body, ''),
           'body_en', e.body, 'body_zh', coalesce(z.body, ''), 'body_ms', coalesce(m.body, '')) end
    from (select (now() at time zone public.agency_tz())::date as d) a
    cross join lateral public.template_in_force('doctype.' || p_id, 'en', a.d) e
    cross join lateral public.template_in_force('doctype.' || p_id, 'zh', a.d) z
    cross join lateral public.template_in_force('doctype.' || p_id, 'ms', a.d) m
    cross join lateral public.template_in_force('doctype.' || p_id || '.salutation', 'en', a.d) s
    cross join lateral public.template_in_force('doctype.' || p_id || '.closing', 'en', a.d) c
$$;
revoke all on function public.doc_type_words(text) from public, anon, authenticated;

/* Every type, as the table's `select *` read it, ordered as the pages
   ordered it, its words from the store; for a colleague alone. */
create or replace function public.doc_types_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'family', d.family, 'code', d.code, 'name', d.name,
           'signed', d.signed, 'position', d.position, 'active', d.active, 'fields', d.fields, 'schedule', d.schedule,
           'use_section', d.use_section, 'use_level', d.use_level)
           || coalesce(public.doc_type_words(d.id), jsonb_build_object('title', null, 'salutation', null, 'closing', null,
                                                                        'body_en', null, 'body_zh', null, 'body_ms', null))
           order by d.position, d.name), '[]'::jsonb)
    from public.doc_types d
   where public.is_team()
$$;
revoke all on function public.doc_types_read() from public, anon;
grant execute on function public.doc_types_read() to authenticated;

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
  v_w       jsonb := '{}'::jsonb;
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
  v_today   date := (now() at time zone public.agency_tz())::date;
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
    insert into public.doc_types (id, family, code, name, signed, position, active, fields)
    values (v_id, v_family, v_code, v_name, v_signed,
            coalesce((select max(d.position) from public.doc_types d), 0) + 10, true, v_fields);
  else
    v_id := v_old.id;
    v_w := coalesce(public.doc_type_words(v_old.id), '{}'::jsonb);
  end if;

  -- The words, each part the next version of its key in its language, live
  -- from today, the agency's own names kept as their fields (DOCUMENT TYPE
  -- WORDING ON TEMPLATES, 2026-12-11).
  perform pg_advisory_xact_lock(hashtext('templates:doctype.' || v_id));
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'doctype', k.lang,
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = k.lang), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values
      ('doctype.' || v_id, 'en', public.agency_unfill(v_title), public.agency_unfill(v_en),
       v_old.id is null or (coalesce(v_w->>'title', ''), coalesce(v_w->>'body_en', '')) is distinct from (v_title, v_en)),
      ('doctype.' || v_id, 'zh', '', public.agency_unfill(v_zh),
       case when v_old.id is null then v_zh <> '' else coalesce(v_w->>'body_zh', '') <> v_zh end),
      ('doctype.' || v_id, 'ms', '', public.agency_unfill(v_ms),
       case when v_old.id is null then v_ms <> '' else coalesce(v_w->>'body_ms', '') <> v_ms end),
      ('doctype.' || v_id || '.salutation', 'en', '', public.agency_unfill(v_sal),
       v_old.id is null or coalesce(v_w->>'salutation', '') <> v_sal),
      ('doctype.' || v_id || '.closing', 'en', '', public.agency_unfill(v_close),
       v_old.id is null or coalesce(v_w->>'closing', '') <> v_close)) k (key, lang, subj, words, moved)
   where k.moved;

  if v_old.id is null then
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
  if coalesce(v_w->>'title', '') <> v_title then
    v_moves := v_moves || ('Title: ' || coalesce(nullif(v_w->>'title', ''), 'not set') || ' → ' || coalesce(nullif(v_title, ''), 'not set'));
  end if;
  if coalesce(v_w->>'salutation', '') <> v_sal then
    v_moves := v_moves || ('Salutation: ' || coalesce(nullif(v_w->>'salutation', ''), 'not set') || ' → ' || coalesce(nullif(v_sal, ''), 'not set'));
  end if;
  if coalesce(v_w->>'closing', '') <> v_close then
    v_moves := v_moves || ('Closing: ' || coalesce(nullif(v_w->>'closing', ''), 'not set') || ' → ' || coalesce(nullif(v_close, ''), 'not set'));
  end if;
  if v_old.signed <> v_signed then
    v_moves := v_moves || ('To be signed: ' || case when v_old.signed then 'Yes → No' else 'No → Yes' end);
  end if;
  if coalesce(v_w->>'body_en', '') <> v_en then v_moves := v_moves || 'Wording changed'::text; end if;
  if coalesce(v_w->>'body_zh', '') <> v_zh then v_moves := v_moves || 'Chinese wording changed'::text; end if;
  if coalesce(v_w->>'body_ms', '') <> v_ms then v_moves := v_moves || 'Malay wording changed'::text; end if;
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
     set name = v_name, code = v_code, signed = v_signed, fields = v_fields
   where d.id = v_old.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, lower(auth.jwt() ->> 'email')), 'team.changed', 'Document types',
          v_name || ' · ' || array_to_string(v_moves, ' · '));
  return jsonb_build_object('ok', true, 'id', v_old.id);
end $$;
revoke all on function public.doc_type_save(text, text, text, text, text, text, text, text, text, text, boolean, jsonb) from public, anon;
grant execute on function public.doc_type_save(text, text, text, text, text, text, text, text, text, text, boolean, jsonb) to authenticated;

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
  v_w     jsonb;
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

  -- The type's words in force today (DOCUMENT TYPE WORDING ON TEMPLATES,
  -- 2026-12-11).
  v_w := coalesce(public.doc_type_words(t.id), '{}'::jsonb);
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
     coalesce(nullif(btrim(p_title), ''), v_w->>'title', ''),
     coalesce(nullif(btrim(p_salutation), ''), v_w->>'salutation', ''), coalesce(v_w->>'closing', ''),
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
revoke all on function public.issue_document(text, uuid, uuid, text, date, text, jsonb, jsonb, jsonb, text[], text, text, boolean, uuid) from public, anon;
grant execute on function public.issue_document(text, uuid, uuid, text, date, text, jsonb, jsonb, jsonb, text[], text, text, boolean, uuid) to authenticated;

/* The cover's words a quotation is signed under, as they stood that day. */
create or replace function public.quotation_words_at_signing()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.signed_at is not null and new.signed_at is distinct from old.signed_at then
    new.signed_words := coalesce(new.signed_words, '{}'::jsonb) - 'cover' || jsonb_build_object('cover',
      (select public.agency_fill_json(jsonb_build_object('title', w->>'title', 'salutation', w->>'salutation',
                                                         'closing', w->>'closing', 'body_en', w->>'body_en'))
         from public.doc_type_words('quote_cover') w where w is not null));
  end if;
  return new;
end $$;
revoke all on function public.quotation_words_at_signing() from public, anon, authenticated;

-- END OF DOCUMENT TYPE WORDING ON TEMPLATES ---------------------------------

select public.functions_tidy();
