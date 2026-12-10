-- ===========================================================================
-- POLYMORPHIC KEYS (audit 2, release 17b; QR, 2026-12-09)
-- ===========================================================================
-- WHY: sixteen uuid columns name a record of one of several kinds by a kind
-- and a bare id, so nothing holds the record they name (audit 2, F1). The
-- Bukku family was settled by BUKKU LINK KEYS (17a).
--
-- WHAT IT CHANGES
--   * `ops_task_links`: a task's link to a record (`ref_type`, `ref_id`)
--     takes `campaign_id` and `batch_id`, generated from the pair and
--     stored (`derived:`), each with its foreign key on delete cascade (a
--     link to a record gone opens nothing), added `not valid` and validated
--     where none names a record gone (live, 11 Dec: one link, to a campaign
--     that stands).
--   * Every other id is a record kept past what it names, or a message's
--     subject, and takes no key; its column says so (`history:`):
--     `signing_steps.doc_id` (a signing trail outlives its document: live,
--     two quotations' trails stand after the quotation was deleted),
--     `activity_log.ref`, `wa_outbox.ref_id` and `to_id`,
--     `system_emails.ref_id`, `client_emails.ref_id`, `verify_checks.doc_id`,
--     `verify_check_totals.doc_id`, `agent_schedules.condition_ref`,
--     `ops_tasks.source_id` (no row holds one, live) and `mail_queue.log_id`
--     (its key settled with the one mail log, release 18).
--   * No function changes; the pair stays what every function reads.
--
-- ORDER: this file alone. Safe to run twice.
-- ROLLBACK: alter table public.ops_task_links drop column if exists campaign_id,
--   drop column if exists batch_id; the comments may stay.
-- ===========================================================================

-- POLYMORPHIC KEYS -----------------------------------------------------------

alter table public.ops_task_links add column if not exists campaign_id uuid
  generated always as (case when ref_type = 'campaign' then ref_id end) stored;
comment on column public.ops_task_links.campaign_id is 'derived: the campaign a record link names, generated from ref_type and ref_id';
alter table public.ops_task_links drop constraint if exists ops_task_links_campaign_id_fkey;
alter table public.ops_task_links add constraint ops_task_links_campaign_id_fkey
  foreign key (campaign_id) references public.campaigns (id) on delete cascade not valid;
create index if not exists ops_task_links_campaign_id_idx on public.ops_task_links (campaign_id) where campaign_id is not null;

alter table public.ops_task_links add column if not exists batch_id uuid
  generated always as (case when ref_type = 'set' then ref_id end) stored;
comment on column public.ops_task_links.batch_id is 'derived: the content set a record link names, generated from ref_type and ref_id';
alter table public.ops_task_links drop constraint if exists ops_task_links_batch_id_fkey;
alter table public.ops_task_links add constraint ops_task_links_batch_id_fkey
  foreign key (batch_id) references public.batches (id) on delete cascade not valid;
create index if not exists ops_task_links_batch_id_idx on public.ops_task_links (batch_id) where batch_id is not null;

/* Each key validated where no link names a record gone. */
do $pk$
begin
  if not exists (select 1 from public.ops_task_links l where l.campaign_id is not null
                  and not exists (select 1 from public.campaigns c where c.id = l.campaign_id)) then
    alter table public.ops_task_links validate constraint ops_task_links_campaign_id_fkey;
  end if;
  if not exists (select 1 from public.ops_task_links l where l.batch_id is not null
                  and not exists (select 1 from public.batches b where b.id = l.batch_id)) then
    alter table public.ops_task_links validate constraint ops_task_links_batch_id_fkey;
  end if;
end $pk$;

comment on column public.signing_steps.doc_id is 'history: the document a signing step names (by doc_kind); the trail outlives its document';
comment on column public.activity_log.ref is 'history: the record an entry names (by its action); the entry outlives the record';
comment on column public.wa_outbox.ref_id is 'history: the record a message is about (by its purpose); the message outlives it';
comment on column public.wa_outbox.to_id is 'history: the contact or colleague a message went to (by to_kind); the message outlives them';
comment on column public.system_emails.ref_id is 'history: the record an email is about (by its kind); the email outlives it';
comment on column public.client_emails.ref_id is 'history: the record an email is about (by its kind); the email outlives it';
comment on column public.verify_checks.doc_id is 'history: the document a reference check read (by its kind); the check outlives it';
comment on column public.verify_check_totals.doc_id is 'history: the document a count of checks names (by its kind); the count outlives it';
comment on column public.agent_schedules.condition_ref is 'history: the record a scheduled act waits on (by its condition); the schedule outlives it';
comment on column public.ops_tasks.source_id is 'history: the record a task was made from (by source_type); the task outlives it';
comment on column public.mail_queue.log_id is 'history: the log row of the email queued (by source); settled with the one mail log';

-- END OF POLYMORPHIC KEYS ----------------------------------------------------

select public.functions_tidy();
