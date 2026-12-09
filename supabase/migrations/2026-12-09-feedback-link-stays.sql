-- ===========================================================================
-- LINKS STAY ON THE RECORD: A CLIENT'S FEEDBACK REQUEST (2026-12-09)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026: a feedback request's link lives on the client record
-- until it is answered or closed: Copy link, Copy message, Email and Send
-- again at any time; never shown once in a pop-up and lost.
-- WHAT IT CHANGES
--   * `feedback_client`: each request also answers its contact, when it
--     was emailed and its email's state, and, open and to a colleague at
--     Clients Work in the client's scope, its link key.
--   * `feedback_mail_again(p_id)` (new, Clients Work): an open request
--     emailed on its own link, the same request, to the contact it was made
--     for (else the primary contact with an address); `closed`, `sending`,
--     `no-contact`, `send-off`, `email-off`.
--   * `feedback_mail_done`, `mail_queue_settle`, `mail_queue_mark`: a
--     request emailed before stays open when a send again fails or is
--     cancelled, its first email's time kept.
-- ORDER: this file, then `supplier-mail` (a body naming `request` sends it
--   again), then the pages. Before the function, the page's Email reads
--   the house line for a missing feature; before this file, the record
--   draws no link (the key is not answered). Safe to run twice.
-- ROLLBACK: restate `feedback_client` from 2026-11-27-feedback-whatsapp-copy.sql,
--   `feedback_mail_done`, `mail_queue_settle` and `mail_queue_mark` from
--   2026-11-30-feedback-second-channel.sql,
--   then `drop function if exists public.feedback_mail_again(uuid);`
--   and redeploy `supplier-mail` from main before this release.
-- ===========================================================================

-- LINKS STAY ON THE RECORD --------------------------------------------------

create or replace function public.feedback_client(p_client uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
begin
  if me.id is null or not public.allowed('clients', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not public.client_seen(p_client, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'requests', coalesce((
    select jsonb_agg(jsonb_build_object(
             -- Who sent it and to whom are read from their ids, a send again
             -- moving the ids alone; the names stamped at the request stand in
             -- for a colleague or contact since removed.
             'id', r.id, 'kind', r.kind, 'created_at', r.created_at,
             'sent_by', coalesce((select m.name from public.team_members m where m.id = r.sent_by), r.sent_by_name),
             'to_name', coalesce((select k.name from public.client_contacts k where k.id = r.contact_id), r.sent_to_name),
             'to_email', r.sent_to_email, 'manager', r.manager_name,
             'channel', r.channel, 'contact_id', r.contact_id, 'mailed_at', r.mailed_at, 'mail_status', r.mail_status,
             -- An open request's link stays on the record for whoever may
             -- send it (LINKS STAY ON THE RECORD, QR 2026-12-08).
             'key', case when r.closed_at is null and r.answered_at is null and public.allowed('clients', 'work')
                              and public.client_seen(p_client, 'work') then r.access_key end,
             'opened_at', r.opened_at, 'answered_at', r.answered_at, 'closed_at', r.closed_at,
             'closed_reason', r.closed_reason,
             'response', case when s.id is null then null else jsonb_build_object(
               'id', s.id, 'score', s.score, 'band', s.band, 'submitted_at', s.submitted_at, 'by', s.contact_name, 'request_ref', s.request_ref,
               'max', (select x.scale_max from public.feedback_questions x where x.kind = s.kind and x.lead),
               'manager_score', case when public.feedback_sees_manager(s.manager_id) then s.manager_score end,
               'answers', public.feedback_answers_of(s, r.manager_name, public.feedback_sees_manager(s.manager_id)),
               'task_id', s.followup_task_id,
               'task_done', (select t.completed_at is not null from public.ops_tasks t where t.id = s.followup_task_id)) end)
           order by r.created_at desc)
      from public.feedback_requests r
      left join public.feedback_responses s on s.request_id = r.id
     where r.client_id = p_client), '[]'::jsonb));
end $$;
revoke all on function public.feedback_client(uuid) from public, anon;
grant execute on function public.feedback_client(uuid) to authenticated;

/* An open request emailed (again) on its own link: the same request, its
   key kept, to the contact it was made for, the colleague pressing it its
   sender from now (LINKS STAY ON THE RECORD, QR 2026-12-08). */
create or replace function public.feedback_mail_again(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  q   public.feedback_requests;
  v_ct public.client_contacts;
  w   jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  select * into q from public.feedback_requests x where x.id = p_id for update;
  if q.id is null or not public.client_seen(q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.closed_at is not null or q.answered_at is not null then return jsonb_build_object('error', 'closed'); end if;
  if q.mail_status in ('sending', 'queued') then return jsonb_build_object('error', 'sending'); end if;
  -- The contact it was made for, else the client's primary contact with an
  -- address (a request copied for WhatsApp to one who has none).
  select * into v_ct from public.client_contacts k
   where k.id = q.contact_id and k.client_id = q.client_id and k.archived_at is null and nullif(btrim(coalesce(k.email, '')), '') is not null;
  if v_ct.id is null then
    select * into v_ct from public.client_contacts k
     where k.client_id = q.client_id and k.is_primary and k.archived_at is null and nullif(btrim(coalesce(k.email, '')), '') is not null
     limit 1;
  end if;
  if v_ct.id is null then return jsonb_build_object('error', 'no-contact'); end if;
  w := public.feedback_mail_words(q.client_id, q.kind, 'email', v_ct.id, q.access_key);
  if w ? 'error' then return w; end if;
  update public.feedback_requests x
     set mail_status = 'sending', mail_subject = w->>'subject', mail_error = null,
         sent_by = me.id, contact_id = v_ct.id, sent_to_email = btrim(v_ct.email),
         channel = case when x.channel = 'whatsapp' then 'both' else x.channel end
   where x.id = q.id;
  return jsonb_build_object('ok', true, 'id', q.id, 'key', q.access_key, 'kind', q.kind,
    'to_name', v_ct.name, 'to_email', btrim(v_ct.email), 'again', q.mailed_at is not null,
    'subject', w->>'subject', 'body', w->>'body', 'button', w->>'button', 'lang', 'en');
end $$;
revoke all on function public.feedback_mail_again(uuid) from public, anon;
grant execute on function public.feedback_mail_again(uuid) to authenticated;

create or replace function public.feedback_mail_done(p_id uuid, p_status text, p_provider text, p_error text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  q   public.feedback_requests;
  c   public.clients;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into q from public.feedback_requests x where x.id = p_id and x.sent_by = me.id and x.mail_status = 'sending' for update;
  if q.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- A request also copied for WhatsApp whose email did not go stays open
  -- as the copy it was; one emailed alone is withdrawn, unless an earlier
  -- email of it went (a send again that fails leaves it open).
  update public.feedback_requests x
     set mail_status = p_status, mail_provider = nullif(p_provider, ''), mail_error = left(nullif(p_error, ''), 480),
         mailed_at = case when p_status = 'sent' then now() else x.mailed_at end,
         channel = case when p_status = 'failed' and x.channel = 'both' then 'whatsapp' else x.channel end,
         closed_at = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then now() else x.closed_at end,
         closed_reason = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then 'withdrawn' else x.closed_reason end
   where x.id = p_id;
  select * into c from public.clients x where x.id = q.client_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.edited', coalesce(c.name, 'Client'),
          (case q.kind when 'quick' then 'Service rating' else 'Performance review' end) ||
          case p_status when 'sent' then ' emailed to ' when 'unknown' then ' emailed, not confirmed, to ' else ' not emailed to ' end ||
          q.sent_to_email);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.feedback_mail_done(uuid, text, text, text) from public, anon;
grant execute on function public.feedback_mail_done(uuid, text, text, text) to authenticated;

create or replace function public.mail_queue_mark(q public.mail_queue, p_state text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_was text := case p_state when 'queued' then 'sending' when 'sending' then 'queued' else 'queued' end;
begin
  if q.source = 'supplier' then update public.supplier_emails x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.id = q.log_id and x.status = v_was;
  elsif q.source = 'client' then update public.client_emails x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.id = q.log_id and x.status = v_was;
  elsif q.source = 'manual' then update public.team_emails x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.id = q.log_id and x.status = v_was;
  elsif q.source = 'invoice' then update public.invoice_emails x set status = p_state, error = case when p_state = 'cancelled' then 'cancelled' else x.error end where x.id = q.log_id and x.status = v_was;
  elsif q.source = 'feedback' then
    -- A feedback request whose email is cancelled is withdrawn, as one that
    -- failed; one also copied for WhatsApp, or emailed before, stays open.
    update public.feedback_requests x set mail_status = p_state,
      channel = case when p_state = 'cancelled' and x.channel = 'both' then 'whatsapp' else x.channel end,
      closed_at = case when p_state = 'cancelled' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then now() else x.closed_at end,
      closed_reason = case when p_state = 'cancelled' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then 'withdrawn' else x.closed_reason end
     where x.id = q.log_id and x.mail_status = v_was;
  elsif q.source = 'system' then
    update public.system_emails x set status = p_state where x.id = q.log_id and x.status = v_was;
    if p_state <> 'sending' then
      if q.close->>'fn' = 'interview' then
        update public.hiring_interviews i set
          invite_mail = case when q.close->>'kind' = 'invite' then p_state else i.invite_mail end,
          confirm_mail = case when q.close->>'kind' = 'confirm' then p_state else i.confirm_mail end,
          reschedule_mail = case when q.close->>'kind' = 'rescheduled' then p_state else i.reschedule_mail end,
          cancel_mail = case when q.close->>'kind' = 'cancelled' then p_state else i.cancel_mail end,
          held_mail = case when q.close->>'kind' in ('held', 'moved') then p_state else i.held_mail end,
          updated_at = now()
         where i.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'doc' then update public.hiring_docs d set mail = p_state, mail_at = now() where d.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'confirmed' then update public.hiring_docs d set confirm_mail = p_state, confirm_mail_at = now() where d.id = (q.close->>'ref')::uuid;
      elsif q.close->>'fn' = 'outcome' then update public.hiring_candidates c set outcome_mail = p_state, outcome_mail_at = now(), updated_at = now() where c.id = (q.close->>'ref')::uuid;
      end if;
    end if;
  end if;
end $$;
revoke all on function public.mail_queue_mark(public.mail_queue, text) from public, anon, authenticated;

create or replace function public.mail_queue_settle(q public.mail_queue, p_status text, p_provider text, p_error text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  v_pid text := nullif(p_provider, '');
  v_err text := left(nullif(p_error, ''), 480);
  v_at  timestamptz := case when p_status = 'sent' then now() end;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return; end if;
  if q.source = 'supplier' then
    update public.supplier_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'client' then
    update public.client_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'manual' then
    update public.team_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'invoice' then
    update public.invoice_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
  elsif q.source = 'feedback' then
    -- One emailed before stays open when a send again fails.
    update public.feedback_requests x set mail_status = p_status, mail_provider = v_pid, mail_error = v_err, mailed_at = coalesce(v_at, x.mailed_at),
      channel = case when p_status = 'failed' and x.channel = 'both' then 'whatsapp' else x.channel end,
      closed_at = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then now() else x.closed_at end,
      closed_reason = case when p_status = 'failed' and x.closed_at is null and x.channel <> 'both' and x.mailed_at is null then 'withdrawn' else x.closed_reason end
     where x.id = q.log_id and x.mail_status = 'sending';
  elsif q.source = 'system' then
    update public.system_emails x set status = p_status, provider_id = v_pid, error = v_err, sent_at = v_at where x.id = q.log_id and x.status = 'sending';
    -- A candidate's step reads Queued until its email is closed (the claim
    -- moves its log alone).
    if q.close->>'fn' = 'interview' then
      update public.hiring_interviews i set
        invite_mail = case when q.close->>'kind' = 'invite' and i.invite_mail in ('queued', 'sending') then p_status else i.invite_mail end,
        confirm_mail = case when q.close->>'kind' = 'confirm' and i.confirm_mail in ('queued', 'sending') then p_status else i.confirm_mail end,
        reschedule_mail = case when q.close->>'kind' = 'rescheduled' and i.reschedule_mail in ('queued', 'sending') then p_status else i.reschedule_mail end,
        cancel_mail = case when q.close->>'kind' = 'cancelled' and i.cancel_mail in ('queued', 'sending') then p_status else i.cancel_mail end,
        held_mail = case when q.close->>'kind' in ('held', 'moved') and i.held_mail in ('queued', 'sending') then p_status else i.held_mail end,
        updated_at = now()
       where i.id = (q.close->>'ref')::uuid;
    elsif q.close->>'fn' = 'doc' then
      update public.hiring_docs d set mail = p_status, mail_at = now() where d.id = (q.close->>'ref')::uuid and d.mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'confirmed' then
      update public.hiring_docs d set confirm_mail = p_status, confirm_mail_at = now() where d.id = (q.close->>'ref')::uuid and d.confirm_mail in ('queued', 'sending');
    elsif q.close->>'fn' = 'outcome' then
      update public.hiring_candidates c set outcome_mail = p_status, outcome_mail_at = now(), updated_at = now()
       where c.id = (q.close->>'ref')::uuid and c.outcome_mail in ('queued', 'sending');
    end if;
  end if;
end $$;
revoke all on function public.mail_queue_settle(public.mail_queue, text, text, text) from public, anon, authenticated;

-- END OF LINKS STAY ON THE RECORD

select public.functions_tidy();
