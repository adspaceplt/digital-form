-- ===========================================================================
-- TEMPLATE BLOCKS (2026-12-09)
-- ===========================================================================
-- WHY (QR, 9 Dec, relayed by the coordinator): the Employment
-- Acknowledgement letter always read as currently employed; for a colleague
-- who left it must state the period worked, in the past tense, and it may
-- carry an optional Roles and responsibilities part, off by default. A
-- template could not hold an optional part: every placeholder with no value
-- refused the issue.
-- LAYERS (DESIGN.md §7): content (the wording stays a template, English and
-- Chinese); no new table, column, word in code or agency value.
-- WHAT IT CHANGES
--   * `template_blocks(text, jsonb)`: `{?field}…{/field}` keeps its words
--     only where the field has a value, `{!field}…{/field}` only where it
--     has none; blocks of different fields nest; a skipped block's
--     placeholders are never asked for. `template_fill` reads it first, so
--     every template and document that fills words takes it.
--   * `template_names`, `template_check`, `doc_template_check`: a block's
--     marker names its field, so `{?last day}` stamps and checks `last day`.
--   * `doc_member_nric`: also the colleague's join date from Personnel
--     (`join_date`), for Create document to prefill.
--   * Employment Acknowledgement (an HR template the agency made in
--     Settings, `document.type.employment_acknowledgement`): its next live
--     version in English and its first in Chinese, the present tense for a
--     current colleague and `from {join date} to {last day}` for one who
--     left, and an optional `{responsibilities}` paragraph; its issue fields gain
--     `last day` (date) and `responsibilities` (paragraph). Applied only where that
--     template exists and its version 2 does not.
-- ORDER: this file, then the pages. An old open tab issues the letter with
-- Last day and Responsibilities empty: the present tense, as before; its
-- preview shows the blocks' markers until it is reloaded.
-- ROLLBACK: drop function public.template_blocks(text, jsonb); run
-- `template_fill`, `template_names` and `template_check` from
-- TEMPLATE STORE, `doc_template_check` from DOCUMENT TEMPLATES and
-- `doc_member_nric` from LETTERS ON TEMPLATES (schema.sql); then
-- update public.doc_templates set issue_fields = '[{"hint":"","name":"join date","type":"date"}]'::jsonb
--   where tpl_key = 'document.type.employment_acknowledgement';
-- and the new versions stay as history (a live version is never deleted):
-- publish version 1's words again from Settings if wanted.
-- Safe to run twice.
-- ===========================================================================

-- TEMPLATE BLOCKS -------------------------------------------------------------

/* A text's optional parts resolved from its values: {?field}…{/field} kept
   where the field has a value, {!field}…{/field} where it has none. */
create or replace function public.template_blocks(p_text text, p_values jsonb) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_src   text := coalesce(p_text, '');
  v_out   text := '';
  v_at    int;
  v_open  text;
  v_neg   boolean;
  v_name  text;
  v_pos   int;
  v_i     int;
  v_close text;
  v_end   int;
  v_clen  int;
  v_has   boolean;
begin
  loop
    v_at := regexp_instr(v_src, '\{\s*[?!][^{}]*\}');
    exit when v_at = 0;
    v_open := substr(v_src, v_at, regexp_instr(v_src, '\{\s*[?!][^{}]*\}', 1, 1, 1) - v_at);
    v_neg := substr(btrim(substr(v_open, 2)), 1, 1) = '!';
    v_name := public.template_norm(regexp_replace(v_open, '^\{\s*[?!]|\}$', '', 'g'));
    v_out := v_out || left(v_src, v_at - 1);
    v_src := substr(v_src, v_at + length(v_open));
    v_pos := 1; v_end := 0; v_clen := 0;
    loop
      v_i := regexp_instr(v_src, '\{\s*/[^{}]*\}', v_pos);
      exit when v_i = 0;
      v_close := substr(v_src, v_i, regexp_instr(v_src, '\{\s*/[^{}]*\}', v_pos, 1, 1) - v_i);
      if public.template_norm(regexp_replace(v_close, '^\{\s*/|\}$', '', 'g')) = v_name then
        v_end := v_i; v_clen := length(v_close); exit;
      end if;
      v_pos := v_i + length(v_close);
    end loop;
    continue when v_end = 0;
    v_has := btrim(coalesce(p_values ->> v_name, '')) <> '';
    if v_has <> v_neg then
      v_src := left(v_src, v_end - 1) || substr(v_src, v_end + v_clen);
    else
      v_src := substr(v_src, v_end + v_clen);
    end if;
  end loop;
  return regexp_replace(v_out || v_src, '\{\s*/[^{}]*\}', '', 'g');
end $$;
revoke all on function public.template_blocks(text, jsonb) from public, anon, authenticated;

/* A text filled from its values: its optional parts resolved, then plain
   and escaped, every field with no value kept as {field} and named in
   missing. */
create or replace function public.template_fill(p_text text, p_values jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  v_src   text := public.template_blocks(p_text, p_values);
  v_parts text[] := regexp_split_to_array(v_src, '\{[^{}]*\}');
  v_names text[];
  v_i int;
  v_n text;
  v_v text;
  v_t text := '';
  v_h text := '';
  v_miss text[] := '{}'::text[];
begin
  select coalesce(array_agg(x.m[1] order by x.o), '{}'::text[]) into v_names
    from regexp_matches(v_src, '\{([^{}]*)\}', 'g') with ordinality as x (m, o);
  for v_i in 1 .. coalesce(array_length(v_parts, 1), 0) loop
    v_t := v_t || v_parts[v_i];
    v_h := v_h || public.template_esc(v_parts[v_i]);
    if v_i <= coalesce(array_length(v_names, 1), 0) then
      v_n := public.template_norm(v_names[v_i]);
      v_v := coalesce(p_values ->> v_n, '');
      if btrim(v_v) <> '' then
        v_t := v_t || v_v;
        v_h := v_h || public.template_esc(v_v);
      else
        v_t := v_t || '{' || v_n || '}';
        v_h := v_h || public.template_esc('{' || v_n || '}');
        if not (v_n = any (v_miss)) then v_miss := v_miss || v_n; end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('text', v_t, 'html', v_h, 'missing', to_jsonb(v_miss));
end $$;
revoke all on function public.template_fill(text, jsonb) from public, anon, authenticated;

/* The placeholders a text names, each once, in the order first met; a
   block's marker names its field. */
create or replace function public.template_names(p_text text) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(y.n order by y.f), '{}'::text[])
    from (select public.template_norm(x.m[1]) as n, min(x.o) as f
            from regexp_matches(coalesce(p_text, ''), '\{\s*[?!/]?([^{}]*)\}', 'g') with ordinality as x (m, o)
           group by 1) y $$;
revoke all on function public.template_names(text) from public, anon, authenticated;

create or replace function public.template_check(p_text text, p_kind text) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('error', 'unknown-field', 'field', '{' || m[1] || '}',
           'fields', to_jsonb(public.template_fields(p_kind)))
    from regexp_matches(coalesce(p_text, ''), '\{\s*[?!/]?\s*([^{}]*?)\s*\}', 'g') as m
   where lower(regexp_replace(m[1], '\s+', ' ', 'g')) <> all (coalesce(public.template_fields(p_kind), '{}'::text[]))
   limit 1 $$;
revoke all on function public.template_check(text, text) from public, anon, authenticated;

/* A template's words checked against the document's fields and its own. */
create or replace function public.doc_template_check(p_text text, p_own text[])
returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('error', 'unknown-field', 'field', '{' || m[1] || '}',
           'fields', to_jsonb(public.template_fields('document') || coalesce(p_own, '{}'::text[])))
    from regexp_matches(coalesce(p_text, ''), '\{\s*[?!/]?\s*([^{}]*?)\s*\}', 'g') as m
   where lower(regexp_replace(m[1], '\s+', ' ', 'g')) <> all (public.template_fields('document') || coalesce(p_own, '{}'::text[]))
   limit 1 $$;
revoke all on function public.doc_template_check(text, text[]) from public, anon, authenticated;

/* Whether Personnel holds the colleague's NRIC and its last four, and their
   join date, for Create document to prefill. */
create or replace function public.doc_member_nric(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v text; v_join date;
begin
  if (public.ops_me()).id is null or not public.register_may('hr', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select btrim(coalesce(r.data ->> 'nric', '')), r.join_date into v, v_join
    from public.personnel_records r where r.team_member_id = p_member;
  return jsonb_build_object('ok', true, 'held', coalesce(v, '') <> '',
    'ends', case when char_length(coalesce(v, '')) > 4 then right(v, 4) else '' end,
    'join_date', v_join);
end $$;
revoke all on function public.doc_member_nric(uuid) from public, anon, authenticated;
grant execute on function public.doc_member_nric(uuid) to authenticated;

/* Employment Acknowledgement: the period worked for a colleague who left,
   and an optional Roles and responsibilities part (QR, 2026-12-09). Only
   where the agency's template exists and this version does not. */
insert into public.templates (key, kind, language, version, subject, body, status, effective_from)
select v.key, v.kind, x.language, x.version, x.subject, x.body, 'live', (now() at time zone public.agency_tz())::date
  from public.templates v
 cross join (values
   ('en', 2, 'EMPLOYMENT ACKNOWLEDGEMENT', E'Dear Sir/Madam,\n\nWe are writing to formally confirm the employment status of {name} (NRIC {nric}), {!last day}who holds the position of {role} at {agency legal name}. {first name} has been an integral part of our team since {join date}.{/last day}{?last day}who was employed as {role} at {agency legal name} from {join date} to {last day}.{/last day}{?responsibilities}\n\n{!last day}In this role, {first name}''s responsibilities include:{/last day}{?last day}{first name}''s responsibilities included:{/last day}\n{responsibilities}{/responsibilities}\n\nShould you require any additional verification or information regarding {first name}''s employment status, please do not hesitate to contact us directly.\n\nThank you for your attention to this matter.'),
   ('zh', 1, '雇佣证明', E'敬启者：\n\n兹证明{name}（身份证号码 {nric}）的雇佣情况。{!last day}{name}现任{agency legal name}{role}一职，自{join date}起一直是我们团队的重要成员。{/last day}{?last day}{name}于{join date}至{last day}期间受雇于{agency legal name}，担任{role}一职。{/last day}{?responsibilities}\n\n{!last day}{name}在此职位上的职责包括：{/last day}{?last day}{name}在职期间的职责包括：{/last day}\n{responsibilities}{/responsibilities}\n\n如需进一步核实或了解{name}的雇佣情况，请直接与我们联系。\n\n感谢您的关注。')
 ) as x (language, version, subject, body)
 where v.key = 'document.type.employment_acknowledgement' and v.language = 'en' and v.version = 1
   and not exists (select 1 from public.templates y where y.key = v.key and y.language = x.language and y.version = x.version);

update public.doc_templates t
   set issue_fields = '[{"hint":"","name":"join date","type":"date"},{"hint":"","name":"last day","type":"date"},{"hint":"One a line","name":"responsibilities","type":"paragraph"}]'::jsonb
 where t.tpl_key = 'document.type.employment_acknowledgement'
   and not (t.issue_fields @> '[{"name":"last day"}]'::jsonb);

-- END OF TEMPLATE BLOCKS ------------------------------------------------------

select public.functions_tidy();
