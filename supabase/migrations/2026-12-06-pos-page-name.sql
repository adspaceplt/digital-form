-- ===========================================================================
-- POS PAGE NAME — Page availability names /pos/ POS (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, relayed by the coordinator): the page reads ADspace POS in
-- its own title and the gate's cover; Settings › Page availability named it
-- Payments.
-- LAYERS (DESIGN.md §7): presentation (one page's name); no table, value or
-- word elsewhere.
-- WHAT IT CHANGES
--   * `page_name('pos')` answers POS. Every other name stays.
-- ORDER: this file alone; an open Settings tab reads the new name on its
-- next load.
-- ROLLBACK: run `page_name` from 2026-12-05-assets-loans.sql.
-- Safe to run twice.
-- ===========================================================================

-- POS PAGE NAME ----------------------------------------------------------------

create or replace function public.page_name(p text)
returns text
language sql immutable set search_path = public as $$
  select case p when 'admin' then 'Console' when 'client' then 'Client portal' when 'review' then 'Content Review'
    when 'script' then 'Video Scripts' when 'details' then 'Details form' when 'creators' then 'Creator selection'
    when 'creator' then 'Creator page' when 'quote' then 'Quotation portal' when 'supplier' then 'Supplier form'
    when 'verify' then 'Verify a document' when 'careers' then 'Candidate page' when 'feedback' then 'Feedback form'
    when 'home' then 'Front page' when 'notfound' then 'Page not found' when 'card' then 'Namecards'
    when 'pos' then 'POS' when 'sign' then 'Document signing'
    when 'scan' then 'Equipment scan' end
$$;
revoke all on function public.page_name(text) from public, anon, authenticated;

-- END OF POS PAGE NAME ---------------------------------------------------------
select public.functions_tidy();
