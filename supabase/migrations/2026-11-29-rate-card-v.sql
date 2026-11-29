-- ===========================================================================
-- RATE CARD V. ON THE QUOTATION (2026-11-29)
-- ===========================================================================
-- WHY: the quotation PDF read "Rate Card Version {n}" while /quote/ reads
-- "Rate Card v.{n}" (the user, 2026-11-29: "use v."). The PDF's two lines
-- take the page's term, in English; 中文 already reads v.
-- WHAT IT CHANGES
--   * Seed: version 2 of `quotation.terms.basis` and `quotation.notes.basis`
--     (English), live from 2026-11-29, each only where its key holds no
--     version 2. Version 1 stays live and untouched (`templates_guard`): a
--     quotation issued before that day redraws as it went out.
-- ORDER: this file alone; the pages read the store and change nothing. An
-- open tab reads the new words at its next PDF.
-- ROLLBACK: the versions are live and kept by `templates_guard`; to take
-- them out, disable the trigger for one statement:
--   alter table public.templates disable trigger templates_guard;
--   delete from public.templates where key in ('quotation.terms.basis',
--     'quotation.notes.basis') and language = 'en' and version = 2;
--   alter table public.templates enable trigger templates_guard;
-- Safe to run twice.

-- RATE CARD V. ON THE QUOTATION -----------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from)
select x.key, 'quotation-terms', 'en', 2, '', x.body, 'live', date '2026-11-29'
  from (values
    ('quotation.terms.basis',
     'All rates are based on the {agency} Rate Card v.{rate card version}. E&OE.'),
    ('quotation.notes.basis',
     'Rates are based on the {agency} Rate Card v.{rate card version}. E&OE.')
  ) as x (key, body)
 where not exists (select 1 from public.templates t where t.key = x.key and t.language = 'en' and t.version = 2);

-- END OF RATE CARD V. ON THE QUOTATION ----------------------------------------

select public.functions_tidy();
