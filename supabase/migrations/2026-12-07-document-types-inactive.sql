-- DOCUMENT TYPES INACTIVE (2026-12-07): a document type set inactive stays
-- in Settings › Templates › Documents, marked, so an admin can turn it back on
--
-- WHY (the 7 Dec fix train, #1809): unticking a type's Active took it out of
-- Standard documents, the only place types are managed, with no way back.
--
-- WHAT: `doc_templates_list` answers an admin each inactive type too, with
-- `active` on every type; a type a standing template upgrades stays that
-- template's alone (as `doc_types_on_template()`); a colleague who is not an
-- admin is answered the active types alone, as before. Issued documents are
-- untouched; Create document offers the active types alone (the page).
--
-- ORDER: this file, then the pages (an old tab reads an inactive type as an
-- active one in the list until it reloads; Issue still refuses nothing new:
-- `issue_document` reads the type's own row). Safe to run twice.
--
-- ROLLBACK: restore `doc_templates_list` from 2026-12-05-letters-on-templates.sql.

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
       Offer and the employment letters, each with who can use it. A type
       set inactive stays an admin's, marked, so it can be turned back on;
       a type a standing template upgrades is that template's alone. */
    'builtins', coalesce((select jsonb_agg(b order by b ->> 'order', b ->> 'name') from (
      select jsonb_build_object('kind', 'type', 'key', d.id, 'name', d.name, 'family', d.family, 'signed', d.signed, 'active', d.active,
               'use_section', public.doc_type_use(d.family, d.use_section), 'use_level', d.use_level,
               'may_use', public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work'),
               'last_used_at', (select max(x.created_at) from public.documents x where x.type_id = d.id),
               'order', '1-' || lpad(d.position::text, 4, '0')) as b
        from public.doc_types d
       where d.family <> 'quote_cover'
         and ((d.active and (v_admin or (public.allowed(public.doc_type_use(d.family, d.use_section), d.use_level) and public.register_may(d.family, 'work'))))
           or (not d.active and v_admin
               and not exists (select 1 from public.doc_templates x where x.type_id = d.id and x.removed_at is null)))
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
-- END OF DOCUMENT TYPES INACTIVE

select public.functions_tidy();
