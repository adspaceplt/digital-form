-- ===========================================================================
-- HIRING ROLES (2026-11-29)
-- ===========================================================================
-- WHY: the user, 29 Nov 2026: "the Owner is built wrongly". HR (the part
-- `team.hiring`) is the highest place and does everything; the Owner (the
-- manager judging team fit) arranges the interviews, adds Interviewers and
-- recommends on their scorecard; an Interviewer sees what is arranged and
-- the CV and fills their own sheet. Until now the Owner drafted, sent and
-- read the offers and contracts, decided, edited the candidate and held
-- their link, and an Interviewer read every score, the email and phone.
-- WHAT IT CHANGES (each function restated whole; every refusal kept)
--   * HR alone: Edit (`hiring_save`), the link and Reset link (`hiring_link`,
--     `hiring_get` `link_key` and `link_ends`), the decision and its email
--     (`hiring_decide`, `hiring_outcome_mail_*`), Close application on a
--     missed interview and its Undo, every offer and contract function
--     (`hiring_docs_of`, `hiring_doc_*`, the documents' `*_mail_*`,
--     `hiring_doc_wording`), the hire (`hiring_hire_state`), every file
--     but the CV (`hiring_file_ok`), adding or removing an Owner.
--   * The Owner: adds and removes Interviewers (`hiring_person_set`,
--     `hiring_person_remove`); reads the email, phone and note, the history
--     without its document, link and hire lines, and the list's step for
--     interview times alone (`hiring_row`, `hiring_waiting`).
--   * An Interviewer: no email, phone, note, history or step; the other
--     scores and sheets once their own scorecard is saved (`locked`), the
--     decision without its note or email.
--   * Voice screening (`voice_screens_of`): read by the Owner and, once
--     their scorecard is saved, an Interviewer; Send, the set and the
--     health declaration HR's alone; its notice opens the Scores tab
--     (`hiring_screens_notice`).
--   * The candidate's reference is their request reference: candidates
--     added before it was stamped take one from their month (one
--     statement each, `public_request_ref`); Onboarding names the
--     application a colleague was hired from (`onboarding_get`
--     `hired_from`, by the candidate's id).
--   * Add candidate takes its Owner from the sheet (the adder unless
--     another or none is chosen, `hiring_add` `owner`); a decision date's
--     reminders tell HR and the Owners; another colleague's interview
--     sheet is deleted by HR alone (`hiring_sheet_remove`). The user's
--     choices 1 to 3 of 29 Nov.
--   * The bell: an offer accepted or declined, a contract signed, a
--     document expired and the talent pool's answer tell HR
--     (`hiring_hr_is`), never the Owners.
-- ORDER: pages first (they read `locked` and draw only what a role may
-- use), then this file. An open tab from before the pages keeps drawing the
-- Owner's Offer tab, Edit and Decide until refreshed: each press is refused
-- (denied) and said. Between the pages and this file the new pages read
-- the old payloads (no `locked`: nothing held back yet).
-- ROLLBACK: pages first, then restate each function from the file that last
-- made it, and drop `hiring_hr_is` once `hiring_tell` and
-- `hiring_tell_once` are restated:
--   2026-11-16-hiring.sql: hiring_save, hiring_link, hiring_person_remove
--   2026-11-17-hiring-interview-sheet.sql: hiring_sheets_of
--   2026-11-17-hiring-offers.sql: hiring_docs_of, hiring_doc_save,
--     hiring_doc_withdraw, hiring_doc_seal, hiring_doc_replace,
--     hiring_doc_delete, hiring_doc_record
--   2026-11-17-hiring-outcomes.sql: hiring_outcome_of
--   2026-11-17-hiring-records-held.sql: hiring_hire_state
--   2026-11-17-hr-documents-verify.sql: hiring_file_ok
--   2026-11-20-hiring-before-first-hire.sql: hiring_doc_send, hiring_doc_send_back
--   2026-11-21-candidate-emails.sql: hiring_doc_mail_prepare,
--     hiring_confirmed_mail_prepare
--   2026-11-21-candidate-step.sql: hiring_waiting
--   2026-11-21-hiring-and-record-lines-worded.sql: hiring_outcome_mail_done,
--     hiring_doc_mail_done, hiring_confirmed_mail_done
--   2026-11-26-interview-cancel-stage.sql: hiring_decide
--   2026-11-26-interview-missed.sql: hiring_interview_missed,
--     hiring_interview_missed_undo
--   2026-11-26-public-request-ref.sql: hiring_row
--   2026-11-28-agency-values-server.sql: hiring_person_set, hiring_tell,
--     hiring_tell_once
--   2026-11-28-country-profile.sql: hiring_outcome_mail_prepare,
--     hiring_outcome_mail_queue, hiring_doc_mark, hiring_get
--   2026-11-28-hr-wording.sql: hiring_doc_wording
--   2026-11-29-voice-sets-free-standing.sql: voice_screens_of,
--     hiring_screens_notice
--   2026-11-17-hiring-onboarding.sql: onboarding_get
--   2026-11-26-public-request-ref.sql: hiring_add
--   2026-11-23-deletes-for-what-is-added.sql: hiring_sheet_remove
-- The backfill of `request_ref` is kept (a reference given is never taken
-- back: it may have been read on a page or in an email). No table, column
-- or grant changes. Safe to run twice.

-- HIRING ROLES ------------------------------------------------------------------

/* Whether a colleague is HR: Hiring (`team.hiring`) at Work, as
   `ops_granted` answers for the caller (an admin by itself), never by
   inheritance from Team. Who the bell tells of an offer (2026-11-29). */
create or replace function public.hiring_hr_is(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members t
                  where t.id = p_member and t.active and t.removed_at is null and not t.system
                    and (t.access_until is null or t.is_admin or t.role = 'admin'
                         or public.team_access_ends(t.access_until, t.access_until_time) > now())
                    and (t.is_admin or t.role = 'admin'
                         or public.level_rank(t.access ->> 'team.hiring') >= public.level_rank('work')));
$$;
revoke all on function public.hiring_hr_is(uuid) from public, anon, authenticated;

create or replace function public.hiring_save(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v jsonb;
  v_path text;
  v_said text[] := '{}';
  k text;
  w text[] := array['name', 'Name', 'email', 'Email', 'phone', 'Phone', 'position', 'Position', 'source', 'Source',
                    'cv_url', 'CV link', 'note', 'Note'];
  i int;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and c.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'updated_at', c.updated_at);
  end if;
  v := public.hiring_values(coalesce(p_values, '{}'::jsonb) - 'cv_path' - 'cv_name');
  if v ? 'error' then return v; end if;
  if p_values ? 'cv_path' then
    v_path := nullif(btrim(coalesce(p_values->>'cv_path', '')), '');
    if v_path is not null and (v_path not like c.id::text || '/%' or v_path ~ '\.\.' or char_length(v_path) > 300) then
      return jsonb_build_object('error', 'bad-cv');
    end if;
    if v_path is distinct from c.cv_path then v_said := v_said || case when v_path is null then 'CV file removed' else 'CV file added' end; end if;
  end if;
  if v ? 'email' and lower(v->>'email') is distinct from lower(c.email) and exists (
       select 1 from public.hiring_candidates x where lower(x.email) = v->>'email' and x.id <> c.id
          and x.removed_at is null and x.stage not in ('hired', 'closed')) then
    return jsonb_build_object('error', 'taken');
  end if;
  for i in 1 .. array_length(w, 1) by 2 loop
    k := w[i];
    if v ? k and (v->>k) is distinct from (to_jsonb(c)->>k) then
      v_said := v_said || (w[i + 1] || case when k in ('note', 'cv_url', 'email', 'phone') then ' changed'
                  else ': ' || coalesce(to_jsonb(c)->>k, 'not set') || ' → ' || coalesce(v->>k, 'not set') end);
    end if;
  end loop;
  if array_length(v_said, 1) is null then return jsonb_build_object('ok', true, 'same', true, 'updated_at', c.updated_at); end if;
  update public.hiring_candidates x set
    name = coalesce(v->>'name', x.name), email = coalesce(v->>'email', x.email),
    phone = case when v ? 'phone' then v->>'phone' else x.phone end,
    position = coalesce(v->>'position', x.position), source = coalesce(v->>'source', x.source),
    cv_url = case when v ? 'cv_url' then v->>'cv_url' else x.cv_url end,
    cv_path = case when p_values ? 'cv_path' then v_path else x.cv_path end,
    cv_name = case when p_values ? 'cv_path' then case when v_path is null then null
                else left(coalesce(nullif(btrim(p_values->>'cv_name'), ''), 'CV'), 200) end else x.cv_name end,
    note = case when v ? 'note' then v->>'note' else x.note end,
    updated_at = now()
   where x.id = p_id returning * into c;
  perform public.hiring_log(p_id, 'candidate.edited', array_to_string(v_said, ' · '));
  return jsonb_build_object('ok', true, 'updated_at', c.updated_at);
end $$;

create or replace function public.hiring_link(p_id uuid, p_reset boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(p_reset, false) or c.link_key is null then
    update public.hiring_candidates set link_key = public.new_link_key(), last_step_at = now(), updated_at = now()
     where id = p_id returning * into c;
    perform public.hiring_log(p_id, 'candidate.link', case when p_reset then 'Link reset' else 'Link created' end);
  end if;
  return jsonb_build_object('ok', true, 'key', c.link_key, 'updated_at', c.updated_at);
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
  if coalesce(p_outcome, '') not in ('proceed', 'pool', 'not', 'reopen') then return jsonb_build_object('error', 'bad-outcome'); end if;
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
    case p_outcome when 'proceed' then 'Proceed' when 'pool' then 'Keep in talent pool' else 'Do not proceed' end);
  return jsonb_build_object('ok', true, 'was', c.outcome, 'email', p_outcome in ('pool', 'not'), 'meets', to_jsonb(v_meets));
end $$;

create or replace function public.hiring_outcome_mail_prepare(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  v_missed uuid;
begin
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.outcome not in ('pool', 'not') then return jsonb_build_object('error', 'no-email'); end if;
  -- Closed at Did not attend: the missed interview's own email (2026-11-26).
  v_missed := public.hiring_closed_missed(c.id);
  return jsonb_build_object('id', c.id, 'kind', case when v_missed is not null then 'missed' else c.outcome end,
    'to', c.email, 'name', c.name, 'position', c.position, 'key', c.link_key,
    'months', coalesce(public.app_setting('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int, 12),
    'when', (select public.hiring_when(m.slots[m.picked]) from public.hiring_interviews m where m.id = v_missed),
    'contact', case when v_missed is not null then public.mail_sender('careers')->>'reply_to' end,
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;

create or replace function public.hiring_outcome_mail_done(p_id uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_role text := public.hiring_role(p_id);
begin
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_candidates set outcome_mail = p_status, outcome_mail_at = now(), updated_at = now() where id = p_id;
  perform public.hiring_log(p_id, 'candidate.email', 'Decision' || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_outcome_mail_queue(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_role text := public.hiring_role(p_id); c public.hiring_candidates;
  v_secs integer := greatest(coalesce(public.app_setting('send_undo_seconds', (now() at time zone public.agency_tz())::date), 60)::integer, 10);
begin
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.outcome is null or c.outcome not in ('pool', 'not') then return jsonb_build_object('error', 'no-email'); end if;
  if c.outcome_mail in ('sent', 'sending') then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.hiring_candidates set outcome_mail = 'queued', outcome_mail_at = null,
    outcome_mail_due = now() + make_interval(secs => v_secs), updated_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'due', now() + make_interval(secs => v_secs), 'seconds', v_secs);
end $$;

create or replace function public.hiring_docs_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.hiring_role(p_id);
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(public.hiring_doc_row(d) order by d.made_at desc)
    from public.hiring_docs d where d.candidate_id = p_id), '[]'::jsonb));
end $$;

create or replace function public.hiring_doc_save(p_candidate uuid, p_doc uuid, p_kind text, p_terms jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_candidate);
  c public.hiring_candidates;
  d public.hiring_docs;
  t jsonb;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_candidate for update;
  if c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_doc is not null then
    select * into d from public.hiring_docs where id = p_doc and candidate_id = p_candidate for update;
    if d.id is null then return jsonb_build_object('error', 'gone'); end if;
    if d.state <> 'draft' then return jsonb_build_object('error', 'not-draft'); end if;
    if p_expected is not null and d.updated_at <> p_expected then
      return jsonb_build_object('error', 'stale', 'row', public.hiring_doc_row(d));
    end if;
    t := public.hiring_doc_terms(d.kind, p_terms);
    if t ? 'error' then return t; end if;
    update public.hiring_docs set terms = t->'terms', updated_at = now() where id = d.id returning * into d;
    perform public.hiring_log(c.id, 'candidate.document', (case d.kind when 'offer' then 'Employment Offer' else 'Employment Contract' end) || ' draft edited');
    return jsonb_build_object('ok', true, 'row', public.hiring_doc_row(d));
  end if;
  if coalesce(p_kind, '') not in ('offer', 'contract') then return jsonb_build_object('error', 'bad-request'); end if;
  if c.stage <> 'offer' then return jsonb_build_object('error', 'not-offer'); end if;
  if p_kind = 'contract' and not exists (select 1 from public.hiring_docs x where x.candidate_id = c.id and x.kind = 'offer' and x.state = 'confirmed') then
    return jsonb_build_object('error', 'offer-first');
  end if;
  if exists (select 1 from public.hiring_docs x where x.candidate_id = c.id and x.kind = p_kind
              and x.state in ('draft', 'sent', 'signed', 'confirmed') and x.replaces is null
              and not exists (select 1 from public.hiring_docs y where y.replaces = x.id)) then
    return jsonb_build_object('error', 'exists');
  end if;
  t := public.hiring_doc_terms(p_kind, p_terms);
  if t ? 'error' then return t; end if;
  insert into public.hiring_docs (candidate_id, kind, terms, made_by) values (c.id, p_kind, t->'terms', me.id) returning * into d;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  perform public.hiring_log(c.id, 'candidate.document', (case p_kind when 'offer' then 'Employment Offer' else 'Employment Contract' end) || ' drafted');
  return jsonb_build_object('ok', true, 'row', public.hiring_doc_row(d));
end $$;

create or replace function public.hiring_doc_withdraw(p_doc uuid, p_restore boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_restore, false) then
    if d.state <> 'withdrawn' then return jsonb_build_object('ok', true, 'same', true); end if;
    if d.reply_by <= now() then return jsonb_build_object('error', 'expired'); end if;
    update public.hiring_docs set state = 'sent', updated_at = now() where id = d.id;
    perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' restored');
  else
    if d.state <> 'sent' then return jsonb_build_object('error', 'not-sent'); end if;
    update public.hiring_docs set state = 'withdrawn', updated_at = now() where id = d.id;
    perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' withdrawn');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_doc_seal(p_doc uuid, p_path text, p_sha text, p_pages_sha text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'confirmed' then return jsonb_build_object('error', 'not-confirmed'); end if;
  if d.seal_path is not null then return jsonb_build_object('ok', true, 'kept', true, 'path', d.seal_path); end if;
  if coalesce(p_path, '') !~ ('^' || d.candidate_id::text || '/sealed-[0-9a-f-]{36}\.pdf$') then return jsonb_build_object('error', 'bad-file'); end if;
  if coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' or coalesce(p_pages_sha, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad-sha'); end if;
  update public.hiring_docs set seal_path = p_path, seal_sha = p_sha, seal_pages_sha = p_pages_sha, sealed_at = now(), sealed_by = me.name,
    updated_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' sealed');
  return jsonb_build_object('ok', true, 'path', p_path);
end $$;

create or replace function public.hiring_doc_replace(p_doc uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; n public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state not in ('sent', 'withdrawn', 'declined', 'signed') then return jsonb_build_object('error', 'bad-state'); end if;
  if exists (select 1 from public.hiring_docs x where x.replaces = d.id and x.state = 'draft') then return jsonb_build_object('error', 'exists'); end if;
  insert into public.hiring_docs (candidate_id, kind, terms, replaces, made_by)
  values (d.candidate_id, d.kind, d.terms, d.id, me.id) returning * into n;
  perform public.hiring_log(d.candidate_id, 'candidate.document', 'Replacement for ' || d.serial || ' drafted');
  return jsonb_build_object('ok', true, 'row', public.hiring_doc_row(n));
end $$;

create or replace function public.hiring_doc_delete(p_doc uuid, p_serial text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('ok', true, 'same', true); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if d.state = 'draft' then
    if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  elsif d.state = 'void' then
    if not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
    if btrim(coalesce(p_serial, '')) <> d.serial then return jsonb_build_object('error', 'bad-serial'); end if;
  else
    return jsonb_build_object('error', 'bad-state');
  end if;
  delete from public.hiring_docs where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', coalesce(d.serial, case d.kind when 'offer' then 'Employment Offer draft' else 'Employment Contract draft' end) || ' deleted');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_doc_record(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d public.hiring_docs; c public.hiring_candidates; v_role text; v_steps jsonb;
  h jsonb;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id;
  v_steps := jsonb_build_array(jsonb_build_object('step', 'issued', 'at', d.made_at, 'team', true,
    'by', (select t.name from public.team_members t where t.id = d.made_by)));
  if d.sent_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'sent', 'at', d.sent_at, 'team', true, 'via', 'page',
      'by', (select t.name from public.team_members t where t.id = d.sent_by)));
  end if;
  v_steps := v_steps || coalesce((
    select jsonb_agg(jsonb_build_object('step', g.step, 'at', g.at, 'team', false, 'party', 'Candidate', 'email', g.email,
             'ip', g.ip, 'country', g.country, 'device', g.device) order by g.at)
      from public.signing_steps g where g.doc_kind = 'hiring_doc' and g.doc_id = d.id), '[]'::jsonb);
  for h in select x from jsonb_array_elements(d.history) x loop
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'signed', 'at', h->>'at', 'team', false, 'party', 'Candidate',
        'by', h->'signed'->>'name', 'via', coalesce(h->'signed'->>'via', 'online'), 'email', h->'signed'->'record'->>'email',
        'ip', h->'signed'->'record'->>'ip', 'country', h->'signed'->'record'->>'country', 'device', h->'signed'->'record'->>'device',
        'entered_by', case when h->'signed'->>'via' <> 'online' then h->'signed'->'record'->>'by' end),
      jsonb_build_object('step', 'returned', 'at', h->>'returned_at', 'team', true, 'by', h->>'returned_by', 'note', h->>'note'));
  end loop;
  if d.signed is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'signed', 'at', d.signed_at, 'team', false, 'party', 'Candidate',
      'by', coalesce(d.signed->>'name', c.name), 'via', case when d.signed->>'via' = 'online' then 'online' else 'paper' end,
      'email', d.signed->'record'->>'email', 'ip', d.signed->'record'->>'ip', 'country', d.signed->'record'->>'country',
      'device', d.signed->'record'->>'device',
      'entered_by', case when d.signed->>'via' <> 'online' then d.signed->'record'->>'by' end));
  end if;
  if d.state = 'declined' then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'declined', 'at', d.answered_at, 'team', false,
      'party', 'Candidate', 'note', d.decline_note));
  end if;
  if d.confirmed_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'confirmed', 'at', d.confirmed_at, 'team', true,
      'by', (select t.name from public.team_members t where t.id = d.confirmed_by),
      'role', (select t.designation from public.team_members t where t.id = d.confirmed_by)));
    if d.stamp_no is not null then
      v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'stamped', 'at', d.confirmed_at, 'team', true,
        'by', (select t.name from public.team_members t where t.id = d.confirmed_by), 'note', d.stamp_no));
    end if;
  end if;
  if d.sealed_at is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'sealed', 'at', d.sealed_at, 'team', true, 'by', d.sealed_by, 'note', d.seal_sha));
  end if;
  if d.state = 'void' then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('step', 'withdrawn', 'at', d.voided_at, 'team', true, 'by', d.voided_by, 'note', d.void_note));
  end if;
  return jsonb_build_object('ok', true, 'id', d.id, 'ref', d.serial, 'steps', v_steps, 'signed', d.signed is not null,
    'confirmed', d.confirmed_at is not null, 'withdrawn', d.state = 'void',
    'seal', case when d.seal_sha is not null then jsonb_build_object('sha', d.seal_sha, 'pages_sha', d.seal_pages_sha, 'at', d.sealed_at) end);
end $$;

create or replace function public.hiring_doc_send(p_doc uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d public.hiring_docs;
  o public.hiring_docs;
  c public.hiring_candidates;
  v_role text;
  v_serial text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'draft' then return jsonb_build_object('error', 'not-draft'); end if;
  if not exists (select 1 from public.hiring_doc_pay p where p.doc_id = d.id) then return jsonb_build_object('error', 'no-pay'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id for update;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage <> 'offer' then return jsonb_build_object('error', 'not-offer'); end if;
  if d.replaces is not null then
    select * into o from public.hiring_docs where id = d.replaces for update;
    if o.id is null or o.state not in ('sent', 'withdrawn', 'declined', 'signed') then return jsonb_build_object('error', 'replaced'); end if;
    v_serial := o.serial;
    update public.hiring_docs set state = 'void', void_note = 'Replaced', voided_at = now(), voided_by = me.name, updated_at = now()
     where id = o.id;
  else
    v_serial := public.hiring_doc_serial(d.kind);
  end if;
  update public.hiring_docs set state = 'sent', serial = v_serial, sent_by = me.id, sent_at = now(),
    reply_by = public.hiring_day_end(now(), coalesce((d.terms->>'reply_days')::int, 3)), mail = null, mail_at = null, updated_at = now()
   where id = d.id returning * into d;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  perform public.hiring_log(c.id, 'candidate.document', (case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end) || v_serial || ' sent');
  return jsonb_build_object('ok', true, 'row', public.hiring_doc_row(d));
end $$;

create or replace function public.hiring_doc_send_back(p_doc uuid, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'signed' then return jsonb_build_object('error', 'not-signed'); end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 2 and 500 then return jsonb_build_object('error', 'bad-note'); end if;
  update public.hiring_docs set state = 'sent', history = history || jsonb_build_array(jsonb_build_object('signed', signed, 'at', signed_at,
      'returned_at', now(), 'returned_by', me.name, 'note', btrim(p_note))),
    signed = null, signed_at = null, answered_at = null, returned_at = now(), returned_by = me.name, returned_note = btrim(p_note),
    reply_by = public.hiring_day_end(now(), coalesce((d.terms->>'reply_days')::int, 3)), updated_at = now()
   where id = d.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' sent back: ' || btrim(p_note));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_doc_mark(p_doc uuid, p_route text, p_on date, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d public.hiring_docs; v_role text;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state not in ('sent', 'withdrawn') then return jsonb_build_object('error', 'not-sent'); end if;
  if coalesce(p_route, '') not in ('scan', 'paper') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_on is null or p_on > v_today or p_on < (d.sent_at at time zone public.agency_tz())::date then return jsonb_build_object('error', 'bad-date'); end if;
  if coalesce(p_path, '') !~ ('^' || d.candidate_id::text || '/[0-9]{10,16}-[A-Za-z0-9._ -]{1,120}\.pdf$') then
    return jsonb_build_object('error', 'bad-file');
  end if;
  update public.hiring_docs set state = 'signed', signed_at = now(), answered_at = now(),
    signed = jsonb_build_object('via', p_route, 'on', p_on, 'path', p_path, 'record', jsonb_build_object('by', me.name, 'at', now())),
    updated_at = now()
   where id = d.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || case p_route when 'scan' then ' signed by scan' else ' signed on paper' end ||
    ' on ' || public.register_day(p_on));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_doc_mail_prepare(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; c public.hiring_candidates; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'sent' then return jsonb_build_object('error', 'not-sent'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('id', d.id, 'kind', 'doc', 'doc', d.kind, 'ref', d.serial, 'to', c.email, 'name', c.name,
    'position', d.terms->>'position', 'key', c.link_key, 'reply_by', public.hiring_when(d.reply_by),
    'returned', d.returned_note is not null, 'returned_note', d.returned_note, 'sent_key', extract(epoch from coalesce(d.returned_at, d.sent_at))::bigint,
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;

create or replace function public.hiring_doc_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set mail = p_status, mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_confirmed_mail_prepare(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; c public.hiring_candidates; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'confirmed' then return jsonb_build_object('error', 'not-confirmed'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('id', d.id, 'kind', 'confirmed', 'doc', d.kind, 'ref', d.serial, 'to', c.email, 'name', c.name,
    'position', d.terms->>'position', 'key', c.link_key, 'sender', me.name, 'system', coalesce(me.system, false));
end $$;

create or replace function public.hiring_confirmed_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set confirm_mail = p_status, confirm_mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', 'Confirmation of ' || case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_doc_wording(p_doc uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.hiring_docs; v_role text; v_at date;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  v_at := (coalesce(d.sent_at, now()) at time zone public.agency_tz())::date;
  return jsonb_build_object('ok', true, 'at', v_at, 'wording', public.hr_wording(v_at));
end $$;

create or replace function public.hiring_hire_state(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_role text := public.hiring_role(p_id);
  ctr public.hiring_docs;
  m public.team_members;
  w public.team_welcome;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* Hiring the candidate is HR's alone (2026-11-29). */
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if c.member_id is not null then
    select * into m from public.team_members where id = c.member_id;
    select * into w from public.team_welcome where member_id = c.member_id;
    return jsonb_build_object('ok', true, 'made', true, 'member', jsonb_strip_nulls(jsonb_build_object(
      'id', m.id, 'name', m.name, 'staff_code', m.staff_code, 'email', m.email, 'active', m.active,
      'first_day', w.first_day, 'hired_at', c.hired_at, 'welcomed_at', w.acked_at)));
  end if;
  select * into ctr from public.hiring_docs where candidate_id = c.id and kind = 'contract' and state = 'confirmed'
   order by confirmed_at desc limit 1;
  return jsonb_build_object('ok', true, 'made', false,
    'ready', ctr.id is not null and exists (select 1 from public.hiring_docs d where d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed')
             and c.removed_at is null,
    'may', public.ops_granted('team.hiring', 'work') and public.allowed('team', 'manage'),
    'terms', case when ctr.id is not null then jsonb_strip_nulls(jsonb_build_object('position', ctr.terms->>'position',
      'start', ctr.terms->>'start', 'type', ctr.terms->>'type')) end);
end $$;

create or replace function public.hiring_file_ok(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  v_role text;
begin
  begin
    v_id := split_part(coalesce(p_name, ''), '/', 1)::uuid;
  exception when others then return false;
  end;
  v_role := public.hiring_role(v_id);
  if v_role is null then
    return not coalesce(p_write, false) and public.register_may('hr', 'view')
       and exists (select 1 from public.hiring_docs x
                    where x.candidate_id = v_id and x.seal_path = p_name and x.confirmed_at is not null);
  end if;
  /* HR every file; the Owner and the Interviewer read the CV alone
     (2026-11-29). */
  if v_role = 'admin' then return true; end if;
  return not coalesce(p_write, false)
     and exists (select 1 from public.hiring_candidates c where c.id = v_id and c.cv_path = p_name);
end $$;

create or replace function public.hiring_row(c public.hiring_candidates, p_role text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position, 'source', c.source, 'stage', c.stage,
    'created_at', c.created_at, 'request_ref', c.request_ref, 'last_step_at', c.last_step_at, 'removed_at', c.removed_at, 'role', p_role,
    'owners', coalesce((select jsonb_agg(t.name order by t.name) from public.hiring_people p
                         join public.team_members t on t.id = p.team_member_id
                        where p.candidate_id = c.id and p.role = 'owner'), '[]'::jsonb))
    || coalesce((select jsonb_build_object('step', s->>'step', 'step_at', s->'at') from public.hiring_step(c.id) s
                  where s is not null
                    and (p_role = 'admin' or (p_role = 'owner' and s->>'step' in ('picked', 'none')))), '{}'::jsonb);
$$;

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
    'events', coalesce((select jsonb_agg(jsonb_build_object('actor', e.actor, 'action', e.action, 'detail', e.detail,
                          'created_at', e.created_at) order by e.created_at desc)
                          from (select * from public.hiring_events e where e.candidate_id = c.id
                                   /* The history: HR whole; the Owner without the documents,
                                      the link and the hire; an Interviewer none (2026-11-29). */
                                   and (v_role = 'admin' or (v_role = 'owner'
                                     and e.action not in ('candidate.document', 'candidate.link', 'candidate.hired')
                                     and not (e.action = 'candidate.email'
                                              and e.detail ~ '^(Employment (Offer|Contract)|Confirmation of|Expiry notice)')))
                                 order by e.created_at desc limit 100) e), '[]'::jsonb));
end $$;

create or replace function public.hiring_waiting()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_admin boolean := public.ops_granted('team.hiring', 'work');
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'position', w.position, 'step', w.s->>'step', 'at', w.s->'at')
                     order by w.s->>'at')
      from (
        select c.id, c.name, c.position, public.hiring_step(c.id) s,
               exists (select 1 from public.hiring_people p where p.candidate_id = c.id and p.team_member_id = me.id and p.role = 'owner') own
          from public.hiring_candidates c
         where c.removed_at is null and c.stage not in ('hired', 'closed', 'pool')
           and (v_admin or exists (select 1 from public.hiring_people p where p.candidate_id = c.id
                                     and p.team_member_id = me.id and p.role = 'owner'))
      ) w
     where w.s is not null
       and (v_admin or (w.own and w.s->>'step' in ('picked', 'none')))), '[]'::jsonb));
end $$;

create or replace function public.hiring_outcome_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  c public.hiring_candidates;
  s public.hiring_scorecards;
  v_seen boolean;
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  /* An Interviewer reads the others' scores once their own is saved
     (2026-11-29). */
  v_seen := v_role in ('admin', 'owner') or exists (select 1 from public.hiring_scores y where y.candidate_id = p_id and y.team_member_id = me.id);
  select * into c from public.hiring_candidates where id = p_id;
  s := public.hiring_scorecard_for(c.position);
  return jsonb_build_object('ok', true, 'role', v_role, 'locked', not v_seen,
    'scorecard', jsonb_build_object('position', s.position, 'criteria', s.criteria, 'standard', s.standard),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'mine', t.id = me.id, 'scores', x.scores,
        'recommend', x.recommend, 'note', x.note, 'updated_at', x.updated_at,
        'total', (select round(avg((v.value)::numeric), 1) from jsonb_each_text(x.scores) v)) order by (t.id <> me.id), x.updated_at)
      from public.hiring_scores x join public.team_members t on t.id = x.team_member_id
       where x.candidate_id = c.id and (v_seen or x.team_member_id = me.id)), '[]'::jsonb),
    /* An Interviewer reads the decision alone, never its note or email. */
    'outcome', case when v_role = 'interviews' then jsonb_strip_nulls(jsonb_build_object('outcome', c.outcome)) else jsonb_strip_nulls(jsonb_build_object('outcome', c.outcome, 'note', c.outcome_note, 'at', c.outcome_at,
      'by', (select t.name from public.team_members t where t.id = c.outcome_by), 'pool_consent', c.pool_consent,
      'pool_until', c.pool_until, 'mail', c.outcome_mail, 'mail_at', c.outcome_mail_at)) end);
end $$;

create or replace function public.hiring_sheets_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  v_seen boolean;
begin
  if me.id is null or v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  /* An Interviewer reads the others' sheets once their own scorecard is
     saved (2026-11-29). */
  v_seen := v_role in ('admin', 'owner') or exists (select 1 from public.hiring_scores y where y.candidate_id = p_id and y.team_member_id = me.id);
  return jsonb_build_object('ok', true, 'locked', not v_seen, 'sheets', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', t.id, 'name', t.name, 'mine', t.id = me.id, 'rating', x.rating, 'answers', x.answers, 'updated_at', x.updated_at))
      order by (t.id <> me.id), x.updated_at)
    from public.hiring_sheets x join public.team_members t on t.id = x.team_member_id where x.candidate_id = p_id and (v_seen or x.team_member_id = me.id)), '[]'::jsonb));
end $$;

create or replace function public.hiring_person_set(p_id uuid, p_member uuid, p_role text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  t public.team_members;
  v_was text;
  v_hr boolean := public.ops_granted('team.hiring', 'work');
begin
  /* HR places anyone; an Owner adds Interviewers alone (2026-11-29). */
  if me.id is null or not (v_hr or public.hiring_role(p_id) = 'owner') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_role, '') not in ('owner', 'interviews') then return jsonb_build_object('error', 'bad-role'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  select * into t from public.team_members where id = p_member and active and removed_at is null and not system;
  if t.id is null then return jsonb_build_object('error', 'bad-colleague'); end if;
  select role into v_was from public.hiring_people where candidate_id = p_id and team_member_id = p_member;
  if v_was = p_role then return jsonb_build_object('ok', true, 'same', true); end if;
  if not v_hr and (p_role <> 'interviews' or v_was is not null) then return jsonb_build_object('error', 'denied'); end if;
  insert into public.hiring_people (candidate_id, team_member_id, role, added_by)
  values (p_id, p_member, p_role, me.id)
  on conflict (candidate_id, team_member_id) do update set role = excluded.role;
  perform public.hiring_log(p_id, 'candidate.people', t.name || case when v_was is null then ' added as ' else ': ' || initcap(v_was) || ' → ' end
    || case p_role when 'owner' then 'Owner' else 'Interviewer' end);
  if v_was is null and t.id <> me.id then
    insert into public.ops_notifications (team_member_id, kind, title, body, link)
    values (t.id, 'hiring.added', 'You were added to a candidate',
            c.position || ' · ' || case p_role when 'owner' then 'Owner' else 'Interviewer' end || ' · added by ' || me.name,
            'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hiring_person_remove(p_id uuid, p_member uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text;
  v_name text;
  v_hr boolean := public.ops_granted('team.hiring', 'work');
begin
  /* HR takes anyone off; an Owner an Interviewer alone (2026-11-29). */
  if me.id is null or not (v_hr or public.hiring_role(p_id) = 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select p.role, t.name into v_role, v_name from public.hiring_people p join public.team_members t on t.id = p.team_member_id
   where p.candidate_id = p_id and p.team_member_id = p_member;
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if not v_hr and v_role <> 'interviews' then return jsonb_build_object('error', 'denied'); end if;
  delete from public.hiring_people where candidate_id = p_id and team_member_id = p_member;
  perform public.hiring_log(p_id, 'candidate.people', v_name || ' removed (' || case v_role when 'owner' then 'Owner' else 'Interviewer' end || ')');
  return jsonb_build_object('ok', true, 'role', v_role);
end $$;

create or replace function public.hiring_tell(p_candidate uuid, p_kind text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* An offer's or contract's answer, its expiry and the talent pool's
        answer reach HR; a decision date's reminder HR and the Owners;
        every other step the candidate's Owners (2026-11-29). */
     and case when p_kind in ('hiring.signed', 'hiring.declined', 'hiring.doc_expired', 'hiring.pool') then public.hiring_hr_is(t.id)
              when p_kind like 'hiring.decide\_%' then public.hiring_hr_is(t.id) or exists (select 1 from public.hiring_people p
                where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner')
              else exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner') end;
end $$;

create or replace function public.hiring_tell_once(p_candidate uuid, p_kind text, p_title text, p_body text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate,
         p_key || ':' || t.id
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* An offer's or contract's answer, its expiry and the talent pool's
        answer reach HR; a decision date's reminder HR and the Owners;
        every other step the candidate's Owners (2026-11-29). */
     and case when p_kind in ('hiring.signed', 'hiring.declined', 'hiring.doc_expired', 'hiring.pool') then public.hiring_hr_is(t.id)
              when p_kind like 'hiring.decide\_%' then public.hiring_hr_is(t.id) or exists (select 1 from public.hiring_people p
                where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner')
              else exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner') end
  on conflict (dedupe_key) do nothing;
end $$;

create or replace function public.hiring_interview_missed(p_interview uuid, p_next text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  i public.hiring_interviews;
  c public.hiring_candidates;
  v_role text;
  v_n int;
  v_close jsonb;
begin
  select * into i from public.hiring_interviews where id = p_interview for update;
  if i.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(i.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = i.candidate_id for update;
  if c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if i.state = 'missed' then return jsonb_build_object('ok', true, 'same', true); end if;
  if i.held_at is not null then return jsonb_build_object('error', 'held'); end if;
  if i.state <> 'confirmed' or i.picked is null then return jsonb_build_object('error', 'not-confirmed'); end if;
  if c.outcome is not null or c.stage <> 'interview' then return jsonb_build_object('error', 'decided'); end if;
  if i.slots[i.picked] > now() then return jsonb_build_object('error', 'not-yet'); end if;
  if coalesce(p_next, '') not in ('times', 'close') then return jsonb_build_object('error', 'bad-next'); end if;
  /* Closing the application is a decision: HR's (2026-11-29). */
  if p_next = 'close' and v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  update public.hiring_interviews set state = 'missed', missed_at = now(), missed_by = me.id, updated_at = now() where id = i.id;
  select count(*) into v_n from public.hiring_interviews m where m.candidate_id = c.id and m.state = 'missed';
  perform public.hiring_log(c.id, 'candidate.interview', 'Did not attend the interview on ' || public.hiring_when(i.slots[i.picked]) || '.' ||
    case when v_n > 1 then ' Interviews missed: ' || v_n || '.' else '' end);
  if p_next = 'close' then
    v_close := public.hiring_decide(c.id, 'not', null);
    if v_close ? 'error' then raise exception 'hiring_interview_missed: %', v_close->>'error'; end if;
    return jsonb_build_object('ok', true, 'next', 'close', 'missed', v_n, 'meets', coalesce(v_close->'meets', '[]'::jsonb));
  end if;
  update public.hiring_candidates set stage = public.hiring_interview_stage(id, 'new'), last_step_at = now(), updated_at = now()
   where id = c.id and outcome is null;
  return jsonb_build_object('ok', true, 'next', 'times', 'missed', v_n);
end $$;

create or replace function public.hiring_interview_missed_undo(p_interview uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  i public.hiring_interviews;
  c public.hiring_candidates;
  v_role text;
  v_back jsonb;
begin
  select * into i from public.hiring_interviews where id = p_interview for update;
  if i.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(i.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  if i.state <> 'missed' then return jsonb_build_object('ok', true, 'same', true); end if;
  if i.missed_at < now() - interval '2 minutes' then return jsonb_build_object('error', 'too-late'); end if;
  if exists (select 1 from public.hiring_interviews j where j.candidate_id = i.candidate_id and j.id <> i.id
               and j.invited_at > i.invited_at and j.state <> 'replaced') then
    return jsonb_build_object('error', 'moved-on');
  end if;
  select * into c from public.hiring_candidates where id = i.candidate_id for update;
  if c.outcome is not null then
    if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
    if public.hiring_closed_missed(c.id) is distinct from i.id then return jsonb_build_object('error', 'decided'); end if;
    if c.outcome_mail in ('sent', 'sending', 'unknown', 'failed') then return jsonb_build_object('error', 'mail-sent'); end if;
    v_back := public.hiring_decide(c.id, 'reopen', null);
    if v_back ? 'error' then raise exception 'hiring_interview_missed_undo: %', v_back->>'error'; end if;
  end if;
  update public.hiring_interviews set state = 'confirmed', missed_at = null, missed_by = null, updated_at = now() where id = i.id;
  update public.hiring_candidates set stage = public.hiring_interview_stage(id, 'new'), last_step_at = now(), updated_at = now()
   where id = c.id and outcome is null;
  perform public.hiring_log(c.id, 'candidate.interview', 'Did not attend undone.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.voice_screens_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  v_sets jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_role text := public.hiring_role(p_candidate);
  v_hr boolean := v_role = 'admin';
begin
  /* Everyone on the candidate reads the screening; an Interviewer once
     their own scorecard is saved; Send, the sets and the health
     declaration are HR's alone (2026-11-29). */
  if v_role is null then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role = 'interviews' and not exists (select 1 from public.hiring_scores y where y.candidate_id = c.id and y.team_member_id = me.id) then
    return jsonb_build_object('ok', true, 'can_send', false, 'locked', true, 'rows', '[]'::jsonb);
  end if;
  /* The sets HR may send: each with a version in force. */
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'standard', v.standard, 'version', f.version,
           'count', jsonb_array_length(f.body::jsonb -> 'questions'), 'limit', (f.body::jsonb ->> 'limit')::int)
           order by v.standard desc, lower(v.name)), '[]'::jsonb)
    into v_sets
    from public.voice_sets v
    cross join lateral public.template_in_force('voice.' || v.id::text, 'en', v_today) f
   where v.removed_at is null and f.id is not null;
  return jsonb_build_object('ok', true,
    'can_send', v_hr and c.removed_at is null and c.stage = 'new' and jsonb_array_length(v_sets) > 0
      and not exists (select 1 from public.hiring_screens s where s.candidate_id = c.id and s.state in ('sent', 'calling')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id,
        /* A screening sent at New ends when the candidate moves on (the
           step's link ends with its step), derived on every read. */
        'state', case when s.state in ('sent', 'calling') and (c.stage <> 'new' or c.removed_at is not null) then 'ended' else s.state end,
        'why', s.written_why,
        'sent_at', s.sent_at, 'sent_by', s.sent_by, 'sent_by_id', s.sent_by_id,
        'mail', s.mail, 'mail_at', s.mail_at,
        'set', jsonb_build_object('id', s.set_id, 'name', coalesce(v.name, t.subject), 'position', coalesce(v.name, t.subject),
          'version', t.version, 'from', t.effective_from,
          'weights', (t.body::jsonb) -> 'english', 'count', jsonb_array_length((t.body::jsonb) -> 'questions')),
        'calls', s.calls, 'seconds', s.seconds, 'consent_at', s.consent_at, 'result_at', s.result_at, 'written_at', s.written_at,
        'summary', s.summary, 'score', s.score, 'english', s.english,
        'transcript', s.transcript, 'transcript_gone_at', s.transcript_gone_at,
        'answers', coalesce((select jsonb_agg(jsonb_build_object('position', a.position, 'question', a.question,
            'answer', a.answer, 'rating', a.rating, 'source', a.source) order by a.position)
            from public.hiring_screen_answers a where a.screen_id = s.id), '[]'::jsonb))
        /* The health declaration: HR's alone, absent for anyone else. */
        || case when v_hr then jsonb_build_object('health', s.health_at is not null, 'health_at', s.health_at) else '{}'::jsonb end
        order by s.sent_at desc)
      from public.hiring_screens s join public.templates t on t.id = s.template_id
      left join public.voice_sets v on v.id = s.set_id
     where s.candidate_id = c.id), '[]'::jsonb))
    || case when v_hr then jsonb_build_object('has_set', jsonb_array_length(v_sets) > 0, 'sets', v_sets,
         'suggested', public.voice_set_suggested(c.id)) else '{}'::jsonb end;
end $$;

/* The candidate's reference is their application's request reference
   (ADP/REQ{YYMM}-{AAA}; the user, 29 Nov 2026: no separate candidate
   code), stamped on every insert by `request_ref_on_add`. Candidates added
   before it carry none: each takes one from the month it was added, one
   statement a candidate so each sees the one before. Safe to run twice. */
do $rr$
declare r record;
begin
  for r in select id, created_at from public.hiring_candidates where request_ref is null order by created_at, id loop
    update public.hiring_candidates set request_ref = public.public_request_ref(r.created_at)
     where id = r.id and request_ref is null;
  end loop;
end $rr$;

create or replace function public.onboarding_get(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.team_members;
  o public.team_onboarding;
  r public.personnel_records;
  w public.team_welcome;
  c public.hiring_candidates;
begin
  if not public.onboarding_may() then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.team_members where id = p_member;
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into o from public.team_onboarding where member_id = p_member;
  select * into r from public.personnel_records where team_member_id = p_member;
  select * into w from public.team_welcome where member_id = p_member;
  select * into c from public.hiring_candidates where member_id = p_member order by hired_at desc limit 1;
  return jsonb_build_object('ok', true, 'updated_at', o.updated_at,
    /* The application they were hired from: the candidate's id, its
       reference for display (2026-11-29). */
    'hired_from', case when c.id is not null then jsonb_build_object('id', c.id, 'request_ref', c.request_ref) end,
    'ticks', coalesce(o.ticks, '{}'::jsonb), 'assets', coalesce(o.assets, '[]'::jsonb),
    'known', jsonb_strip_nulls(jsonb_build_object(
      'offer', (select min(d.confirmed_at) from public.hiring_docs d where c.id is not null and d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed'),
      'contract', (select min(d.confirmed_at) from public.hiring_docs d where c.id is not null and d.candidate_id = c.id and d.kind = 'contract' and d.state = 'confirmed'),
      'record', r.declared_at,
      'nric', case when r.files ? 'nric_front' and r.files ? 'nric_back'
                   then greatest((r.files->'nric_front'->>'at')::timestamptz, (r.files->'nric_back'->>'at')::timestamptz) end,
      'welcome', w.acked_at, 'welcome_due', w.member_id is not null and w.acked_at is null,
      'handbook_total', (select count(*) from public.handbook_docs d where d.required and d.archived_at is null
                          and (d.current_version > 0 or d.link_url is not null)),
      'handbook_done', (select count(*) from public.handbook_docs d join public.handbook_reads h
                          on h.doc_id = d.id and h.member_id = p_member and h.version_no = d.current_version and h.acked_at is not null
                         where d.required and d.archived_at is null and (d.current_version > 0 or d.link_url is not null)))));
end $$;

create or replace function public.hiring_add(p_values jsonb, p_idem text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v jsonb;
  c public.hiring_candidates;
  v_dup public.hiring_candidates;
  v_owner uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_idem, '') !~ '^[A-Za-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad-request'); end if;
  perform pg_advisory_xact_lock(hashtext('hiring_add:' || p_idem));
  select * into c from public.hiring_candidates where idem = p_idem;
  if c.id is not null then return jsonb_build_object('ok', true, 'id', c.id, 'again', true); end if;
  /* The Owner: the colleague adding it unless the sheet names another, or
     none (HR may leave it; 2026-11-29, the user: the portal suggests, the
     person decides). */
  if p_values ? 'owner' then
    if nullif(p_values->>'owner', '') is not null then
      begin v_owner := (p_values->>'owner')::uuid; exception when others then return jsonb_build_object('error', 'bad-colleague'); end;
      if not exists (select 1 from public.team_members t where t.id = v_owner and t.active and t.removed_at is null and not t.system) then
        return jsonb_build_object('error', 'bad-colleague');
      end if;
    end if;
  else
    v_owner := me.id;
  end if;
  v := public.hiring_values((p_values - 'owner') || jsonb_build_object(
    'name', coalesce(p_values->>'name', ''), 'email', coalesce(p_values->>'email', ''),
    'position', coalesce(p_values->>'position', ''), 'source', coalesce(p_values->>'source', '')));
  if v ? 'error' then return v; end if;
  select * into v_dup from public.hiring_candidates
   where lower(email) = v->>'email' and removed_at is null and stage not in ('hired', 'closed') limit 1;
  if v_dup.id is not null then
    return jsonb_build_object('error', 'taken', 'id', v_dup.id, 'name', v_dup.name);
  end if;
  insert into public.hiring_candidates (name, email, phone, position, source, cv_url, note, link_key, idem, created_by)
  values (v->>'name', v->>'email', v->>'phone', v->>'position', v->>'source', v->>'cv_url', v->>'note',
          public.new_link_key(), p_idem, me.id)
  returning * into c;
  if v_owner is not null then
    insert into public.hiring_people (candidate_id, team_member_id, role, added_by) values (c.id, v_owner, 'owner', me.id);
    if v_owner <> me.id then
      insert into public.ops_notifications (team_member_id, kind, title, body, link)
      values (v_owner, 'hiring.added', 'You were added to a candidate', c.position || ' · Owner · added by ' || me.name,
              'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id);
    end if;
  end if;
  perform public.hiring_log(c.id, 'candidate.added', c.position || ' · ' || initcap(replace(c.source, '_', '-')) || coalesce(' · ' || c.request_ref, ''));
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;

create or replace function public.hiring_sheet_remove(p_id uuid, p_member uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role(p_id);
  v_who uuid;
  c public.hiring_candidates;
  s public.hiring_sheets;
  x public.hiring_scores;
  v_name text;
begin
  if me.id is null or v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  v_who := coalesce(p_member, me.id);
  /* Another colleague's sheet is HR's to delete; one's own anyone's
     (2026-11-29). */
  if v_who <> me.id and v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.stage in ('hired', 'closed') then return jsonb_build_object('error', 'closed'); end if;
  delete from public.hiring_sheets where candidate_id = p_id and team_member_id = v_who returning * into s;
  delete from public.hiring_scores where candidate_id = p_id and team_member_id = v_who returning * into x;
  if s.candidate_id is null and x.candidate_id is null then return jsonb_build_object('error', 'not-found'); end if;
  select t.name into v_name from public.team_members t where t.id = v_who;
  perform public.hiring_log(p_id, 'candidate.scored',
    case when v_who = me.id then 'Interview sheet removed' else 'Interview sheet of ' || coalesce(v_name, 'a colleague') || ' deleted' end);
  return jsonb_build_object('ok', true, 'sheet', s.candidate_id is not null, 'rating', s.rating, 'answers', s.answers,
    'scored', x.candidate_id is not null, 'scores', x.scores, 'recommend', x.recommend, 'note', x.note);
end $$;

/* The screening's notice opens the Scores tab, where its part now stands. */
create or replace function public.hiring_screens_notice()
returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.hiring_candidates; v_title text; v_kind text;
begin
  if new.state is not distinct from old.state then return null; end if;
  if new.state = 'done' then v_kind := 'done'; v_title := 'Voice screening completed';
  elsif new.state = 'written' and new.written_why = 'timeout' then v_kind := 'timeout'; v_title := 'Voice screening ended without a result';
  elsif new.state = 'written' then v_kind := 'written'; v_title := 'Voice screening moved to written answers';
  else return null;
  end if;
  begin
    select * into c from public.hiring_candidates x where x.id = new.candidate_id;
    /* The candidate's name and the state alone: never a score, an answer
       or why a screening moved to written answers (the health declaration). */
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    select tm.id, 'hiring.voice', v_title || ' · ' || c.name, null,
           'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || c.id || '&ctab=scores',
           'hiring.voice:' || new.id || ':' || v_kind || ':' || tm.id
      from public.team_members tm
     where tm.active and tm.removed_at is null and not coalesce(tm.system, false)
       /* The part, as `ops_granted` reads it for HR's own reads: never the
          section's level standing in for it. */
       and (tm.is_admin or tm.role = 'admin'
            or ((tm.access_until is null or public.team_access_ends(tm.access_until, tm.access_until_time) > now())
                and public.level_rank(tm.access ->> 'team.hiring') >= public.level_rank('work')))
    on conflict (dedupe_key) do nothing;
  exception when others then
    return null;
  end;
  return null;
end $$;

-- END OF HIRING ROLES -----------------------------------------------------------

select public.functions_tidy();
