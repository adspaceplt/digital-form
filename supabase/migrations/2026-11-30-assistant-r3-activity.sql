-- ===========================================================================
-- ASSISTANT RELEASE 3 ACTIVITY (2026-11-30)
-- ===========================================================================
-- WHY: release 3 of the Assistant (approved by the user, 30 Nov 2026): seven
-- acts behind a card (an extension approved or declined, a task moved to its
-- next step, a task's title, brief or priority changed, a task taken, a
-- checklist item ticked, a follow-up marked done, a month marked as needing
-- no meeting), each written through its screen's own function. Each act
-- files its own line in the Activity record.
--
-- WHAT IT CHANGES
--   * `activity_section()`: `assistant.extension`, `assistant.stage`,
--     `assistant.taken` and `assistant.checklist` file under My Work,
--     `assistant.followup` under Clients (the console's `ACTION_LABEL`,
--     held equal by `tests/sql.js`). A title, brief or priority changed
--     files the standing `assistant.task`; a month with no meeting
--     `assistant.meeting`.
--   * `activity_routine()`: the four everyday tags (stage, taken,
--     checklist, followup) are kept the routine months, as every other
--     `assistant.` tag; `assistant.extension`, a decision on a deadline, is
--     key (the console's `ACTION_ROUTINE`, held equal by
--     `tests/actkeepsql.js`).
--
-- ORDER: this file, then the pages, then `portal-agent`, then the prompt.
-- Before it, a page filing a new tag files it as `other`, read by whoever
-- reads the record; after it and before the pages, nothing files the new
-- tags. Safe to run twice: two functions restated whole.
-- ROLLBACK: run `activity_section` from
-- 2026-11-25-outstation-office-checkout-editor.sql and `activity_routine` from
-- ACTIVITY KEPT BY KIND (2026-11-28-activity-kept-by-kind.sql) again. Lines
-- filed stay, read as `other` by the record's readers.
-- ===========================================================================

-- ASSISTANT RELEASE 3 ACTIVITY ------------------------------------------------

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
    when action in ('assistant.call', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'contact.added', 'contact.deleted',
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
                    'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.deleted', 'post.edited', 'reapproval.requested',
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
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;
grant execute on function public.activity_section(text) to authenticated;

create or replace function public.activity_routine(p_action text)
returns boolean
language sql immutable parallel safe set search_path = public as $$
  select coalesce(p_action in (
    'assistant.call', 'assistant.campaign', 'assistant.checklist', 'assistant.followup',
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

-- END OF ASSISTANT RELEASE 3 ACTIVITY ----------------------------------------

select public.functions_tidy();
