-- ===========================================================================
-- ASSISTANT: HANDBOOK ANSWERS AND CLIENT STAGE SUGGESTIONS (2026-12-08)
-- ===========================================================================
-- WHY: QR approved the two held parts of the Assistant's upgrade (8 Dec
-- 2026): the Assistant answers Handbook questions from a document's words,
-- not its title, and suggests a lead's stage move, which the colleague
-- confirms with one press.
--
-- WHAT IT CHANGES
--   * `handbook_texts` (new): a Handbook version's words, read from its file
--     in the admin's browser as it is added; read at `is_team()` while the
--     Handbook module is on, as `handbook_versions`; RLS on, no write policy.
--   * `handbook_text_set(uuid, text, integer)` (new): writes them, at
--     `team.handbook` Work, as every Handbook write.
--   * `activity_section()`: `assistant.client` (a client's stage moved
--     through the Assistant) files under Clients (the console's
--     `ACTION_LABEL`, held equal by `tests/sql.js`).
--   * `activity_routine()`: `assistant.client` is a routine line, as
--     `client.stage` (the console's `ACTION_ROUTINE`, `tests/actkeepsql.js`).
--
-- ORDER: this file, then the pages, then `portal-agent`. Before the pages,
-- nothing writes the table or files the tag. Safe to run twice.
-- ROLLBACK: drop function public.handbook_text_set(uuid, text, integer);
--   drop table public.handbook_texts; run `activity_section` and
--   `activity_routine` from 2026-11-30-assistant-r3-activity.sql again
--   (lines filed stay, read as `other`).
-- ===========================================================================

-- HANDBOOK TEXT FOR THE ASSISTANT ---------------------------------------------
/* A Handbook version's words, read from its file as it is added
   (2026-12-08; QR: the Assistant answers from a document's contents), so
   the Assistant quotes the passage a question asks about, not the title.
   Read under the Handbook's own access (`is_team()` while its module is on,
   as `handbook_versions`);
   written only by `handbook_text_set`, at the Handbook's adding level
   (`team.handbook`), never by the table. Gone with its version. */
create table if not exists public.handbook_texts (
  version_id  uuid primary key references public.handbook_versions(id) on delete cascade,
  doc_id      uuid not null references public.handbook_docs(id) on delete cascade,
  body        text not null,
  pages       integer,
  created_at  timestamptz not null default now()
);
create index if not exists handbook_texts_doc_idx on public.handbook_texts (doc_id);
alter table public.handbook_texts enable row level security;
revoke all on public.handbook_texts from anon;
drop policy if exists handbook_texts_read on public.handbook_texts;
create policy handbook_texts_read on public.handbook_texts for select to authenticated using (public.is_team() and public.module_on('handbook'));

create or replace function public.handbook_text_set(p_version uuid, p_body text, p_pages integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_doc uuid;
begin
  if not public.ops_granted('team.handbook', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select hv.doc_id into v_doc from public.handbook_versions hv where hv.id = p_version;
  if v_doc is null then return jsonb_build_object('error', 'not-found'); end if;
  if btrim(coalesce(p_body, '')) = '' then return jsonb_build_object('error', 'empty'); end if;
  insert into public.handbook_texts (version_id, doc_id, body, pages)
  values (p_version, v_doc, left(p_body, 500000), case when p_pages > 0 then p_pages end)
  on conflict (version_id) do update set body = excluded.body, pages = excluded.pages, created_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.handbook_text_set(uuid, text, integer) from public, anon;
grant execute on function public.handbook_text_set(uuid, text, integer) to authenticated;
-- END OF HANDBOOK TEXT FOR THE ASSISTANT

create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.client', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'document.sealed', 'document.sent', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.combined', 'post.deleted', 'post.edited', 'post.restored', 'post.split',
                    'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed',
                    'asset.acknowledged', 'asset.added', 'asset.assigned', 'asset.deleted', 'asset.edited',
                    'asset.file', 'asset.returned', 'asset.type', 'asset.undone',
                    'asset.reported', 'asset.report_edited', 'asset.report_deleted', 'asset.recommended', 'asset.decided',
                    'asset.reverted', 'asset.accepted', 'asset.disputed', 'asset.paid', 'asset.deducted', 'asset.repair',
                    'asset.repaired', 'asset.disposed', 'asset.check',
                    'asset.loaned', 'asset.loan_returned', 'asset.loan_undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

create or replace function public.activity_routine(p_action text)
returns boolean
language sql immutable parallel safe set search_path = public as $$
  select coalesce(p_action in (
    'assistant.call', 'assistant.campaign', 'assistant.checklist', 'assistant.client', 'assistant.followup',
    'assistant.meeting', 'assistant.report', 'assistant.schedule', 'assistant.set', 'assistant.stage',
    'assistant.taken', 'assistant.task', 'assistant.whatsapp', 'campaign.bulk',
    'campaign.closed', 'campaign.dates', 'campaign.file_added', 'campaign.file_hidden',
    'campaign.file_shown', 'campaign.keyed', 'campaign.offered', 'campaign.opened', 'campaign.qc',
    'campaign.rated', 'campaign.results', 'campaign.stage', 'campaign.task_linked',
    'campaign.task_unlinked', 'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp',
    'client.action_done', 'client.action_reopened', 'client.drive', 'client.handles',
    'client.review_on', 'client.stage', 'client.touch', 'client.touch_edited',
    'client.touch_restored', 'creator.links', 'creator.links_restored', 'creator.links_self',
    'document.verified', 'drive.imported', 'email.sent', 'ops.trip_closed', 'post.added',
    'post.edited', 'quotation.opened', 'reapproval.requested', 'report.ai_drafted',
    'report.ai_failed', 'report.audited', 'report.confirmed', 'report.created',
    'report.reassigned', 'report.returned', 'report.revised', 'report.saved', 'report.submitted',
    'script.created', 'script.saved', 'script.shot', 'set.created', 'set.month', 'set.published',
    'set.renamed', 'set.task_linked', 'set.task_unlinked', 'set.withdrawn', 'wa.sent'
  ), false)
$$;
revoke all on function public.activity_routine(text) from public, anon, authenticated;

select public.functions_tidy();
