-- ===========================================================================
-- AUTOMATIC SENDS NAMED, CLOSE: NO RESPONSE (2026-12-07)
-- ===========================================================================
-- WHY: QR approved on 7 Dec 2026 (1) HR closing a candidate who stopped
-- answering as Close: no response, by hand alone (no automatic close), and
-- (2) every email the portal sends by itself naming itself in every history
-- and log ("Reminder sent automatically: voice screening"), never a bare
-- Email by Portal.
-- LAYERS (DESIGN.md §7): the kinds are content (layer 3) held once each
-- side: `auto_send_kinds()` here, `ADspaceWords.AUTO` on the pages
-- (`tests/autosendsql.js` holds the two equal); a history row names its
-- kind by key (layer 1), never by its words.
-- WHAT IT CHANGES
--   * `auto_send_kinds()`: every automatic send's kind and its English
--     label (immutable, the database's copy; the pages' is the console's
--     own lines, `ADspaceWords.AUTO`, so no client page downloads it).
--   * `hiring_events.mail_kind`: the automatic email a candidate's history
--     row is about, one of `auto_send_kinds()`; the three automatic hiring
--     emails (the voice screening's reminder and closed notice, an offer's or
--     contract's expiry notice) file it, their detail the outcome alone
--     (`hiring_mail_said`); rows filed before it are given theirs.
--   * `hiring_get` answers each event's `mail_kind`; the Owner still never
--     reads an expiry notice.
--   * `hiring_candidates.outcome` takes `noreply`; `hiring_decide` takes it
--     (HR alone, as every decision): the candidate Closed, filed Closed: no
--     response, no email (`email` false; the outcome emails refuse it as
--     before, `no-email`). The candidate's page reads it as any closed
--     application, unchanged.
-- ORDER: this file first, then the pages. An old open tab meets
-- `mail_kind` unread (its history reads as before) and offers no
-- Close: no response; the new page before this file would be refused
-- `bad-outcome` (said in place). A failed run leaves the database as it
-- was (one transaction). Safe to run twice.
-- ROLLBACK (in order): run `hiring_decide` and `hiring_get` from
-- 2026-11-29-hiring-roles.sql or the schema before this banner,
-- `voice_remind_done` and `voice_expired_mail_done` from
-- 2026-11-30-voice-reminders.sql, `hiring_expire_mail_done` from the
-- schema before this banner; then `update public.hiring_candidates set
-- outcome = 'not' where outcome = 'noreply'` and restore the outcome check
-- without `noreply`; `alter table public.hiring_events drop column
-- mail_kind`; drop `hiring_mail_said(text)` and `auto_send_kinds()`.
-- ===========================================================================

/* Every send the portal makes by itself, its kind (the Email log's, a
   WhatsApp purpose after `wa_`) and its English label. The pages' copy is
   `ADspaceWords.AUTO` (admin/index.html #consoleLines); a new automatic
   send joins both. */
create or replace function public.auto_send_kinds()
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'hiring_screen_reminder', 'Reminder sent automatically: voice screening',
    'hiring_screen_expired', 'Notice sent automatically: voice screening expired',
    'hiring_expired', 'Notice sent automatically: offer or contract expired',
    'team_digest', 'Reminder sent automatically: daily reminder',
    'team_urgent', 'Reminder sent automatically: urgent reminder',
    'pos_receipt', 'Receipt sent automatically: payment',
    'creator_received', 'Email sent automatically: details received',
    'creator_review', 'Email sent automatically: details to review',
    'creator_approved', 'Email sent automatically: details approved',
    'creator_changed', 'Email sent automatically: details changed',
    'creator_request', 'Email sent automatically: payment request',
    'creator_posted', 'Email sent automatically: post recorded',
    'creator_paid', 'Email sent automatically: payment sent',
    'wa_reminder', 'Reminder sent automatically: team reminder',
    'wa_creator', 'Message sent automatically: booking confirmed',
    'wa_creator_changed', 'Message sent automatically: payment details changed',
    'wa_quote_ready', 'Message sent automatically: quotation ready')
$$;
revoke all on function public.auto_send_kinds() from public, anon, authenticated;

/* What became of a candidate's email, in the history's words. */
create or replace function public.hiring_mail_said(p_status text)
returns text language sql immutable set search_path = public as $$
  select case p_status when 'sent' then 'Emailed to the candidate.'
    when 'unknown' then 'Sent to the candidate, but its delivery could not be verified.'
    else 'Could not be emailed to the candidate.' end
$$;
revoke all on function public.hiring_mail_said(text) from public, anon, authenticated;

alter table public.hiring_events add column if not exists mail_kind text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hiring_events_mail_kind_check') then
    alter table public.hiring_events add constraint hiring_events_mail_kind_check
      check (mail_kind is null or public.auto_send_kinds() ? mail_kind);
  end if;
end $$;

/* The rows filed before it, given their kind; their detail the outcome. */
update public.hiring_events set mail_kind = 'hiring_screen_reminder',
       detail = public.hiring_mail_said(case when detail like '% emailed to the candidate.' then 'sent'
                                             when detail like '%could not be verified.' then 'unknown' else 'failed' end)
 where mail_kind is null and action = 'candidate.email' and detail like 'Voice screening reminder %';
update public.hiring_events set mail_kind = 'hiring_screen_expired',
       detail = public.hiring_mail_said(case when detail like '% emailed to the candidate.' then 'sent'
                                             when detail like '%could not be verified.' then 'unknown' else 'failed' end)
 where mail_kind is null and action = 'candidate.email' and detail like 'Voice screening closed notice %';
update public.hiring_events set mail_kind = 'hiring_expired',
       detail = regexp_replace(regexp_replace(detail, '^Expiry notice for ', ''), ' (emailed|sent|could)', ': \1')
 where mail_kind is null and action = 'candidate.email' and detail like 'Expiry notice for %';

/* Close: no response (QR, 7 Dec 2026). The check is restated only while it
   lacks `noreply`, so a re-run never narrows it. */
do $$
declare v_def text;
begin
  select pg_get_constraintdef(k.oid) into v_def from pg_constraint k
   where k.conrelid = 'public.hiring_candidates'::regclass and k.conname = 'hiring_candidates_outcome_check';
  if v_def is null or v_def not like '%noreply%' then
    alter table public.hiring_candidates drop constraint if exists hiring_candidates_outcome_check;
    alter table public.hiring_candidates add constraint hiring_candidates_outcome_check
      check (outcome is null or outcome in ('proceed', 'pool', 'not', 'noreply'));
  end if;
end $$;

create or replace function public.hiring_decide(p_id uuid, p_outcome text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v_back text;
  v_meets uuid[];
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_outcome, '') not in ('proceed', 'pool', 'not', 'noreply', 'reopen') then return jsonb_build_object('error', 'bad-outcome'); end if;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage = 'hired' then return jsonb_build_object('error', 'closed'); end if;
  if p_outcome = 'reopen' then
    if c.outcome is null then return jsonb_build_object('ok', true, 'same', true); end if;
    v_back := public.hiring_interview_stage(c.id, 'new');
    update public.hiring_candidates set stage = v_back, outcome = null, outcome_note = null, outcome_by = null, outcome_at = null,
      pool_consent = null, pool_until = null, outcome_mail = null, outcome_mail_at = null, outcome_mail_due = null,
      decide_by = null, decide_note = null, decide_soon_at = null, decide_due_at = null, decide_moved_at = null, last_step_at = now(), updated_at = now()
     where id = c.id;
    update public.hiring_docs set state = 'withdrawn', updated_at = now() where candidate_id = c.id and state = 'sent';
    perform public.hiring_log(c.id, 'candidate.decided', 'Reopened');
    return jsonb_build_object('ok', true, 'was', c.outcome, 'note', c.outcome_note);
  end if;
  if c.outcome = p_outcome then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.hiring_candidates set
    stage = case p_outcome when 'proceed' then 'offer' when 'pool' then 'pool' else 'closed' end,
    outcome = p_outcome, outcome_note = nullif(btrim(coalesce(p_note, '')), ''), outcome_by = me.id, outcome_at = now(),
    pool_consent = case when p_outcome = 'pool' then 'asked' end, pool_until = null, outcome_mail = null, outcome_mail_at = null, outcome_mail_due = null,
    decide_by = null, decide_note = null, decide_soon_at = null, decide_due_at = null, decide_moved_at = null,
    last_step_at = now(), updated_at = now()
   where id = c.id;
  -- The interviews it cancels whose Google Meet the page then removes.
  with gone as (
    update public.hiring_interviews set state = 'cancelled', updated_at = now()
     where candidate_id = c.id
       and (state in ('invited', 'none')
            or (p_outcome <> 'proceed' and (state = 'picked' or (state = 'confirmed' and held_at is null))))
    returning id, meeting_event_id)
  select coalesce(array_agg(g.id) filter (where g.meeting_event_id is not null), '{}') into v_meets from gone g;
  update public.hiring_docs set state = 'withdrawn', updated_at = now()
   where candidate_id = c.id and p_outcome <> 'proceed' and state = 'sent';
  perform public.hiring_log(c.id, 'candidate.decided',
    case p_outcome when 'proceed' then 'Proceed' when 'pool' then 'Keep in talent pool' when 'noreply' then 'Closed: no response' else 'Do not proceed' end);
  return jsonb_build_object('ok', true, 'was', c.outcome, 'email', p_outcome in ('pool', 'not'), 'meets', to_jsonb(v_meets));
end $$;
grant execute on function public.hiring_decide(uuid, text, text) to authenticated;

create or replace function public.hiring_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_role text := public.hiring_role(p_id);
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'role', v_role,
    'candidate', public.hiring_row(c, v_role) || jsonb_strip_nulls(jsonb_build_object(
      'email', case when v_role in ('admin', 'owner') then c.email end,
      'phone', case when v_role in ('admin', 'owner') then c.phone end, 'cv_url', c.cv_url, 'cv_path', c.cv_path, 'cv_name', c.cv_name,
      'note', case when v_role in ('admin', 'owner') then c.note end, 'updated_at', c.updated_at,
      'link_key', case when v_role = 'admin' then c.link_key end,
      'link_ends', case when v_role = 'admin' then c.last_step_at + make_interval(days => v_days) end)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', p.role,
                          'designation', t.designation) order by (p.role <> 'owner'), t.name)
                          from public.hiring_people p join public.team_members t on t.id = p.team_member_id
                         where p.candidate_id = c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('actor', e.actor, 'action', e.action, 'detail', e.detail,
                          'created_at', e.created_at, 'mail_kind', e.mail_kind)) order by e.created_at desc)
                          from (select * from public.hiring_events e where e.candidate_id = c.id
                                   /* The history: HR whole; the Owner without the documents,
                                      the link and the hire; an Interviewer none (2026-11-29). */
                                   and (v_role = 'admin' or (v_role = 'owner'
                                     and e.action not in ('candidate.document', 'candidate.link', 'candidate.hired')
                                     and e.mail_kind is distinct from 'hiring_expired'
                                     and not (e.action = 'candidate.email'
                                              and e.detail ~ '^(Employment (Offer|Contract)|Confirmation of|Expiry notice)')))
                                 order by e.created_at desc limit 100) e), '[]'::jsonb));
end $$;
grant execute on function public.hiring_get(uuid) to authenticated;

create or replace function public.hiring_expire_mail_done(p_doc uuid, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set expire_mail = p_status, expire_mail_at = now() where id = p_doc and expire_mail = 'sending' returning * into d;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  insert into public.hiring_events (candidate_id, actor, action, detail, mail_kind)
  values (d.candidate_id, 'Portal', 'candidate.email',
    case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || ': ' || lower(left(public.hiring_mail_said(p_status), 1)) || substr(public.hiring_mail_said(p_status), 2),
    'hiring_expired');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_expire_mail_done(uuid, text) from public, anon, authenticated;
grant execute on function public.hiring_expire_mail_done(uuid, text) to service_role;

create or replace function public.voice_remind_done(p_screen uuid, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_screens set remind_mail = p_status, remind_mail_at = now()
   where id = p_screen and remind_mail = 'sending' returning * into s;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  insert into public.hiring_events (candidate_id, actor, action, detail, mail_kind)
  values (s.candidate_id, 'Portal', 'candidate.email', public.hiring_mail_said(p_status), 'hiring_screen_reminder');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_remind_done(uuid, text) from public, anon, authenticated;
grant execute on function public.voice_remind_done(uuid, text) to service_role;

create or replace function public.voice_expired_mail_done(p_screen uuid, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_screens set expired_mail = p_status, expired_mail_at = now()
   where id = p_screen and expired_mail = 'sending' returning * into s;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  insert into public.hiring_events (candidate_id, actor, action, detail, mail_kind)
  values (s.candidate_id, 'Portal', 'candidate.email', public.hiring_mail_said(p_status), 'hiring_screen_expired');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_expired_mail_done(uuid, text) from public, anon, authenticated;
grant execute on function public.voice_expired_mail_done(uuid, text) to service_role;

select public.functions_tidy();
