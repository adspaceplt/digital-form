-- ===========================================================================
-- TEMPLATE KINDS (audit 2, release 15.4; QR, 2026-12-09)
-- ===========================================================================
-- WHY: a template's kind was any lower-case word (`templates.kind`, a
-- pattern alone), so a kind no sender reads could be stored and a typo
-- would stand as a kind of its own (audit 2, T10).
--
-- WHAT IT CHANGES
--   * `templates_kind_known`: the kinds the code knows, held by a check
--     (DESIGN.md §7, layer 1: a short fixed set the code relies on is a
--     check, never a table; the coordinator, 11 Dec): every kind
--     `template_fields` names, and the store's own kinds that take no
--     fields (creator, doctype, rate-card, voice, health). 29 kinds; live,
--     11 Dec: 25 in use, each in the list.
--   * Added `not valid` and validated where every row holds a known kind.
--     A later band adding a kind restates the check, with every kind here
--     kept, only while it lacks its own (docs/rules/database.md).
--   * The pattern check stays. No function changes.
--
-- ORDER: this file alone. Safe to run twice.
-- ROLLBACK: alter table public.templates drop constraint if exists templates_kind_known;
-- ===========================================================================

-- TEMPLATE KINDS -------------------------------------------------------------

do $tk$
declare
  v_kinds text[] := array['ad-report', 'ai-prompt', 'asset-terms', 'candidate', 'client', 'code', 'consent', 'creator',
    'creator-booking', 'creator-details', 'docsign', 'doctype', 'document', 'feedback', 'free', 'guide', 'health',
    'hr-document', 'invoice', 'letter', 'meeting', 'performance', 'pos', 'quotation-terms', 'quote', 'rate-card',
    'supplier', 'team', 'voice'];
  v_def text;
begin
  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conname = 'templates_kind_known' and c.conrelid = 'public.templates'::regclass;
  if v_def is null or exists (select 1 from unnest(v_kinds) k where position('''' || k || '''' in v_def) = 0) then
    alter table public.templates drop constraint if exists templates_kind_known;
    execute 'alter table public.templates add constraint templates_kind_known check (kind in ('
            || (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k) || ')) not valid';
  end if;
  if not exists (select 1 from public.templates t where not (t.kind = any (v_kinds))) then
    alter table public.templates validate constraint templates_kind_known;
  end if;
end $tk$;

-- END OF TEMPLATE KINDS ------------------------------------------------------

select public.functions_tidy();
