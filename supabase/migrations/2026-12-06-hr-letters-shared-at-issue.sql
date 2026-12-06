-- ===========================================================================
-- HR LETTERS SHARED AT ISSUE — the share in the issue's transaction, the NRIC
-- on every HR document naming a colleague (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, from a code review of #1758, relayed by the coordinator):
-- the New document sheet shared an HR letter with a second call after the
-- issue; a dropped connection left the letter issued, and the re-press came
-- back `repeat` with the share skipped silently. And an HR document naming
-- its colleague from a template that upgrades no type carried no NRIC.
-- LAYERS (DESIGN.md §7): identity (the colleague by `team_members.id`);
-- no new value, word or table.
-- WHAT IT CHANGES
--   * `doc_template_issue` takes `p_share`: an HR document naming its
--     colleague is shared in the same transaction (`shared_at`, the
--     colleague's notice, the Activity record, as `document_share` does)
--     where the issuer may share HR letters; the answer says `shared`, a
--     repeat too. The NRIC (`no-nric`, `bad-nric`, `recipient.ic`) is
--     required of every HR document naming a colleague, not only a type's.
-- ORDER: this file, then the pages. An open tab from before sends no
-- `p_share` and shares with its second call, as before.
-- ROLLBACK: drop function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid, boolean);
-- then run doc_template_issue from LETTERS ON TEMPLATES
-- (2026-12-05-letters-on-templates.sql) with its grants.
-- Safe to run twice.
-- ===========================================================================

-- HR LETTERS SHARED AT ISSUE ----------------------------------------------------

drop function if exists public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid);

create or replace function public.doc_template_issue(p_template uuid, p_client uuid, p_values jsonb,
  p_subject text, p_issued_at date, p_signatory jsonb, p_idem text,
  p_fields jsonb default null, p_email text default null, p_drafted_at timestamptz default null,
  p_member uuid default null, p_share boolean default null)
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
  v_shared boolean := false;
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
  /* An HR document naming its colleague carries their NRIC after the
     Employee ID: typed at issue, else Personnel's; kept in the document
     alone. 12 digits are written 900101-01-1234; a passport number stands
     as typed. */
  if mb.id is not null then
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
    if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial,
      'shared', v_old.shared_at is not null); end if;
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
  /* Shared with the colleague it names in the same transaction as the
     issue, as `document_share` shares it: a lost answer leaves nothing
     half done, and a repeat says whether it is shared. */
  if mb.id is not null and coalesce(p_share, false) and public.register_may('hr', 'work') then
    update public.documents set shared_at = now(), shared_by = me.name where id = v_id;
    insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
    values (mb.id, 'hr.letter', 'A letter was issued to you', t.name, 'hr.letter:' || v_id::text)
    on conflict (dedupe_key) do nothing;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'register.edited', 'HR', 'Shared with the colleague: ' || t.name);
    v_shared := true;
  end if;
  /* An HR document is filed under HR with its kind alone, as every HR
     letter is: the Activity record is read by more people than HR is. */
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.issued', case when v_fam = 'hr' then 'HR' else coalesce(cl.name, 'Documents') end,
          case when v_fam = 'hr' then t.name else v_ref || ' · ' || t.name end);
  return jsonb_build_object('ok', true, 'id', v_id, 'serial', v_ref, 'shared', v_shared);
exception
  when unique_violation then
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial,
      'shared', v_old.shared_at is not null); end if;
    end if;
    return jsonb_build_object('error', 'serial-taken');
end $$;
revoke all on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid, boolean) to authenticated;

-- END OF HR LETTERS SHARED AT ISSUE ---------------------------------------------

select public.functions_tidy();
