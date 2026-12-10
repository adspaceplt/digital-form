-- ===========================================================================
-- DOCUMENT TYPE WORDING COLUMNS DROPPED (audit 2, release 14.1; QR, 2026-12-09)
-- ===========================================================================
-- WHY: DOCUMENT TYPE WORDING ON TEMPLATES (2026-12-11) moved every type's
-- words into `templates`; the six columns are read by nothing since the
-- pages read `doc_types_read`. A type keeps its identity alone: id, family,
-- code, name, who may use it, its fields and the agreement's schedule.
--
-- WHAT: `doc_types` drops title, salutation, closing, body_en, body_zh and
-- body_ms; its `agency_fields` trigger keeps `fields` and `schedule`.
--
-- ORDER: after 2026-12-11-document-type-wording-on-templates.sql and the
--   pages' deploy. An old open tab still reading the table sees each type
--   with no words until refreshed (the quotation's cover then draws its
--   built-in words). Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the columns, e.g.
--   select coalesce(json_agg(json_build_object('id', id, 'title', title,
--     'salutation', salutation, 'closing', closing, 'body_en', body_en,
--     'body_zh', body_zh, 'body_ms', body_ms)), '[]') from public.doc_types;
--
-- ROLLBACK: add the six columns back (text not null default '', salutation
--   default 'Dear Sir/Madam,', closing default 'Yours sincerely,'), update
--   each row from the rows kept above, and restate the trigger with the
--   eight columns (schema.sql's AGENCY WORDING loop, `do $aw$`).
-- ===========================================================================

-- DOCUMENT TYPE WORDING COLUMNS DROPPED --------------------------------------

alter table public.doc_types drop column if exists title;
alter table public.doc_types drop column if exists salutation;
alter table public.doc_types drop column if exists closing;
alter table public.doc_types drop column if exists body_en;
alter table public.doc_types drop column if exists body_zh;
alter table public.doc_types drop column if exists body_ms;

drop trigger if exists agency_fields on public.doc_types;
create trigger agency_fields before insert or update on public.doc_types
  for each row execute function public.agency_wording_fields('fields', 'schedule');

-- END OF DOCUMENT TYPE WORDING COLUMNS DROPPED -------------------------------
