-- ===========================================================================
-- EVERY NAME BESIDE AN ID SAYS WHY (audit 2, release 12c; QR, 2026-12-08)
-- ===========================================================================
-- WHY: a copy beside an id stands only as one of five exceptions, each said
-- by its column's comment (DESIGN.md §7 layer 1). Sixteen of the copies
-- `copyguard` held on its baseline were read on 10 Dec, writers and readers
-- alike, and each is one already: a log's or a decision's name as it was
-- at the act (`history:`), the words as they went out on an issued or sent
-- record (`snapshot:`), or a cache its stamp rewrites from the id on every
-- write (`derived:`). This file says so on each; no value moves.
--
-- Left on the baseline for their own release: three live copies
-- (`asset_repairs.supplier_name`, `hiring_scorecards.position`,
-- `work_orders.lead_name`) and two bank words written before their id
-- (`suppliers.bank_name`, `creator_pay_requests.bank`).
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- ROLLBACK: `comment on column … is null` for each column below.
-- ===========================================================================

-- EVERY NAME BESIDE AN ID SAYS WHY -------------------------------------------

comment on column public.access_handovers.made_by is 'history: the colleague''s name as it was when they handed over';
comment on column public.access_handovers.ended_by is 'history: the colleague''s name as it was when they ended the hand-over';
comment on column public.asset_assignments.member_name is 'history: the colleague''s name as it was when the asset was handed to them';
comment on column public.asset_check_answers.member_name is 'history: the colleague''s name as it was when the check was asked';
comment on column public.asset_reports.member_name is 'history: the colleague''s name as it was when the report was made';
comment on column public.campaign_confirmations.campaign_title is 'history: the campaign''s title as it was when the client confirmed';
comment on column public.client_requests.contact_name is 'history: the contact''s name as it was when the request was made';
comment on column public.client_requests.service_label is 'history: the service''s label as it was when the request was made';
comment on column public.feedback_responses.contact_name is 'history: the contact''s name as it was when they answered';
comment on column public.quotations.reviewer_name is 'history: the reviewer''s name as it was when the quotation was sent for review';
comment on column public.feedback_requests.manager_name is 'snapshot: the manager''s name as the questions went to the client';
comment on column public.quotations.made_by is 'snapshot: the maker''s name as the quotation was issued';
comment on column public.quotations.submitted_by is 'snapshot: the sender''s name as the quotation was submitted';
comment on column public.quotations.version is 'snapshot: the rate card version as the quotation was priced';
comment on column public.sm_reports.brand_name is 'snapshot: the brand''s name as the report was published';
comment on column public.hiring_candidates.position is 'derived: written from position_id by position_stamp on every write';

-- END OF EVERY NAME BESIDE AN ID SAYS WHY ------------------------------------

select public.functions_tidy();
