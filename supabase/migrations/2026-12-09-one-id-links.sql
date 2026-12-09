-- ===========================================================================
-- ONE ID, OTHERS LINK TO IT (audit 2, release 12; QR, 2026-12-08)
-- ===========================================================================
-- WHY: every shared thing has one id and the rest link to it; a copy beside
-- an id stands only as one of five exceptions, each said by its column's
-- comment (DESIGN.md §7, layer 1): `snapshot:` (an issued document's
-- copy), `history:` (a log's name as it was, a recorded decision's id),
-- `external:` (another system's id, stored once), a check constraint (a
-- value set the code relies on), `derived:` (a cache its stamp writes from
-- the id). `tests/copyguard.js` and `tests/idguard.js` fail anything else
-- new.
--
-- WHAT IT CHANGES
--   * Foreign keys on three ids that held none, none pointing at nothing on
--     2026-12-09: `creator_upload_counts.option_id` (cascade: a count cannot
--     stand without its option), `perf_breaches.client_id` (set null: the
--     breach is kept), `industries.updated_by` (set null).
--   * The exception markers on the columns that are one: thirty other
--     systems' ids, the logs' names as they were, three issued copies, two
--     recorded decisions' ids, two names `owner_id_stamp` writes from the id.
--     Comments alone: no value moves.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- ROLLBACK: drop the three constraints named here; `comment on column … is
--   null` for each column below.
-- ===========================================================================

alter table public.creator_upload_counts drop constraint if exists creator_upload_counts_option_id_fkey;
alter table public.creator_upload_counts add constraint creator_upload_counts_option_id_fkey
  foreign key (option_id) references public.campaign_options(id) on delete cascade not valid;
alter table public.perf_breaches drop constraint if exists perf_breaches_client_id_fkey;
alter table public.perf_breaches add constraint perf_breaches_client_id_fkey
  foreign key (client_id) references public.clients(id) on delete set null not valid;
alter table public.industries drop constraint if exists industries_updated_by_fkey;
alter table public.industries add constraint industries_updated_by_fkey
  foreign key (updated_by) references public.team_members(id) on delete set null not valid;
alter table public.creator_upload_counts validate constraint creator_upload_counts_option_id_fkey;
alter table public.perf_breaches validate constraint perf_breaches_client_id_fkey;
alter table public.industries validate constraint industries_updated_by_fkey;

comment on column public.asset_bills.bill_id is 'external: Bukku''s bill id, stored once';
comment on column public.asset_bills.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.bukku_docs.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.bukku_docs.doc_id is 'external: Bukku''s document id, stored once';
comment on column public.bukku_links.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.bukku_links_gone.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.campaigns.bukku_invoice_id is 'external: Bukku''s invoice id, stored once';
comment on column public.client_ad_debtors.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.client_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.client_touches.meet_event_id is 'external: Google Calendar''s event id, stored once';
comment on column public.creator_bills.bill_id is 'external: Bukku''s bill id, stored once';
comment on column public.creator_bills.contact_id is 'external: Bukku''s contact id, stored once';
comment on column public.creator_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.creator_sheet_settings.spreadsheet_id is 'external: Google Sheets'' spreadsheet id, stored once';
comment on column public.drive_assets.drive_id is 'external: Google Drive''s file id, stored once';
comment on column public.hiring_interviews.meeting_event_id is 'external: Google Calendar''s event id, stored once';
comment on column public.invoice_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.mail_queue.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.ops_engagements.meeting_event_id is 'external: Google Calendar''s event id, stored once';
comment on column public.pos_payments.hitpay_id is 'external: HitPay''s payment request id, stored once';
comment on column public.pos_payments.invoice_doc_id is 'external: Bukku''s invoice id, stored once';
comment on column public.quotation_invoices.bukku_id is 'external: Bukku''s document id, stored once';
comment on column public.signin_last.session_id is 'external: the sign-in service''s session id, stored once';
comment on column public.supplier_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.system_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.tax_codes.bukku_id is 'external: Bukku''s tax code id, stored once';
comment on column public.team_emails.provider_id is 'external: the mail provider''s message id, stored once';
comment on column public.voice_agents.agent_id is 'external: the voice provider''s agent id, stored once';
comment on column public.voice_calls.conversation_id is 'external: the voice provider''s conversation id, stored once';
comment on column public.wa_outbox.wa_id is 'external: WhatsApp''s message id, stored once';
comment on column public.activity_log.actor is 'history: the name as it was beside actor_id';
comment on column public.campaign_confirmations.campaign_id is 'history: a recorded decision keeps its campaign past it';
comment on column public.campaign_confirmations.client_id is 'history: a recorded decision keeps its client past it';
comment on column public.campaigns.owner is 'derived: written from owner_id by owner_id_stamp';
comment on column public.client_documents.client_code is 'snapshot: the Client ID as the letter was issued';
comment on column public.clients.owner is 'derived: written from owner_id by owner_id_stamp';
comment on column public.document_signing.sealed_by is 'history: the name as it was';
comment on column public.document_signing.sent_by is 'history: the name as it was';
comment on column public.hiring_screens.sent_by is 'history: the name as it was';
comment on column public.invoice_emails.client_name is 'snapshot: the client as the email went out';
comment on column public.ops_engagement_events.actor_email is 'history: the address as it was';
comment on column public.ops_task_events.actor_email is 'history: the address as it was';
comment on column public.perf_events.actor_email is 'history: the address as it was';
comment on column public.pos_payments.client_name is 'snapshot: the client as the payment link was issued';
comment on column public.quotation_versions.made_by is 'history: the name as it was';
comment on column public.quotation_versions.saved_by is 'history: the name as it was';
comment on column public.quotation_versions.version is 'history: the version as saved';
comment on column public.sm_report_audits.by_name is 'history: the name as it was beside by_id';
comment on column public.wa_outbox.to_name is 'history: the name the message went to';

-- END OF ONE ID, OTHERS LINK TO IT

select public.functions_tidy();
