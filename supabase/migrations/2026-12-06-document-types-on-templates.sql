-- ===========================================================================
-- DOCUMENT TYPES ON TEMPLATES — Settings › Document types lists only the
-- types no template issues (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, through the coordinator): the six letter types moved to
-- templates (LETTERS ON TEMPLATES, 2026-12-05) still stood in Document
-- types as Inactive, beside their templates: one document in two lists.
-- LAYERS (DESIGN.md §7): identity (a type by its id, `doc_templates.type_id`);
-- no new table, value or word.
-- WHAT IT CHANGES
--   * `doc_types_on_template()`: the ids of the types a standing template
--     upgrades, for any colleague (the types themselves are read by every
--     colleague; which templates stand is read here whatever the reader's
--     own access to each template). Document types leaves them out; their
--     rows stay for the documents already issued under them.
-- ORDER: this file, then the pages. An open tab from before lists the six
-- as Inactive, as it did.
-- ROLLBACK: drop function public.doc_types_on_template();
-- Safe to run twice.

create or replace function public.doc_types_on_template()
returns text[] language sql stable security definer set search_path = public as $$
  select case when public.is_team() then coalesce((select array_agg(distinct t.type_id order by t.type_id)
      from public.doc_templates t where t.type_id is not null and t.removed_at is null), '{}'::text[])
    else '{}'::text[] end
$$;
revoke all on function public.doc_types_on_template() from public, anon;
grant execute on function public.doc_types_on_template() to authenticated;

-- END OF DOCUMENT TYPES ON TEMPLATES ---------------------------------------
