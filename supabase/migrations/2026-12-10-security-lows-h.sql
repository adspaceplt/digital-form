-- SECURITY LOWS H (2026-12-10): HR, hiring, documents, assets, outstation
-- and team hold to who may act and what each read answers
--
-- WHY (whole-portal security audit of 10 Dec, group H lows; QR approved
-- fixing them on 10 Dec): each act below took the caller's word or
-- answered more than its reader needs.
--
-- LAYERS (DESIGN.md §7): identity (a supplier's bank change keeps the id of
-- the colleague who made it beside its time); presentation untouched; no
-- agency value, wording or business figure typed.
--
-- WHAT IT GUARANTEES
--   1. Outstation: the shared place lookup queues a few seconds at most and
--      is otherwise answered busy without asking the geocoder
--      (`outstation_geo_turn` answers -1); a reading's place is looked up at
--      most 20 times in 10 minutes a colleague (`outstation_geo_asks`,
--      `outstation_geo_near_may`).
--   2. Candidate emails: every send's outcome is filed by hiring-mail as
--      the service role once its prepare passed as the colleague, the step
--      asked again (`hiring_mail_open`, shared with `hiring_mail_prepare`);
--      the candidate's link key is read by hiring-mail alone
--      (`hiring_mail_key`) and never answered to a colleague's prepare.
--   3. Company assets: the terms' status is read where the types are; a
--      code read at /scan/ names an item that is not shared equipment by its
--      reference alone but to a reader of the register; a return and a
--      report's edit are refused to the colleague they are about below Full
--      control (`asset_self`, `own`, `own-report`); with Who decides at two
--      steps, the colleague who recommended does not decide
--      (`own-recommendation`); a report's recommendation names its
--      colleague's id (`by_id`).
--   4. Performance: one field of a review is never written or read back by
--      the colleague it is about (`own-review`, as the whole save).
--   5. Handed-over access counts a giver still active alone, and a giver's
--      own access changing composes each colleague holding their duties
--      again (`access_handover_giver_changed`).
--   6. Suppliers: a change of payee, bank or account is stamped with its
--      time and the colleague whose session made it (`bank_changed_at`,
--      `bank_changed_by_id`, `suppliers_bank_stamp`); a move to Active after
--      such a change is an approval, whatever the status it leaves, and is
--      refused to that colleague (`own-bank`; `supplier_json` `bank_mine`);
--      bank details taken in exactly as the supplier's own form gave them
--      are the supplier's change (`supplier_save`).
--   7. An HR document's signing, paper signing, revert and seal are filed
--      under HR, naming no address or signer (`doc_subject`).
--   8. A candidate's notices reach a follower only while they hold Hiring.
--   9. A drawn signature is kept only as the pad writes it, every point in
--      its 300 by 100 box (`sign_path_ok`), for a quotation, a document and
--      a candidate's contract alike.
--
-- ORDER: this file, then the edge functions `hiring-mail` (with
-- `_shared/mail.ts`, `mailrender.ts`, `agency.ts`, `cors.ts`, `module.ts`)
-- and `outstation-geo` (with `cors.ts`, `module.ts`, `agency.ts`), then the
-- pages. Between this file and hiring-mail's deploy an email sent at once
-- (not queued) is sent and filed in the Email log, its step's outcome left
-- unfiled; a queued email is closed as before. outstation-geo before its
-- deploy keeps asking `allowed` for a reading's place, unlimited as before.
-- An old open tab draws Return, Edit, Decide and Approve as before and
-- meets the refusal in words it already has, or Not saved. Nothing is half
-- written. Safe to run twice.
--
-- ROLLBACK: restate every function below from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql),
-- grant execute on the five `*_mail_done` functions to authenticated again, then:
--   drop trigger if exists access_handover_giver_changed on public.team_members;
--   drop function if exists public.access_handover_giver_changed();
--   drop trigger if exists suppliers_bank_stamp on public.suppliers;
--   drop function if exists public.suppliers_bank_stamp();
--   alter table public.suppliers drop column if exists bank_changed_at, drop column if exists bank_changed_by_id;
--   drop function if exists public.outstation_geo_near_may();
--   drop table if exists public.outstation_geo_asks;
--   drop function if exists public.hiring_mail_key(uuid);
--   drop function if exists public.asset_self(uuid);
--   drop function if exists public.doc_subject(public.documents);
--   drop function if exists public.hiring_mail_open(public.hiring_interviews, public.hiring_candidates, text);
--   drop function if exists public.sign_path_ok(text);

-- 1. Outstation lookups -----------------------------------------------------

/* Each colleague's place lookups before a stop is saved, counted over a
   short window (RLS on, no policy, no grant). */
create table if not exists public.outstation_geo_asks (
  member_id uuid primary key references public.team_members(id) on delete cascade,
  since     timestamptz not null default now(),
  n         integer not null default 0
);
alter table public.outstation_geo_asks enable row level security;
revoke all on public.outstation_geo_asks from public, anon, authenticated;

/* One OpenStreetMap lookup a second across the portal: answers how many
   milliseconds the caller waits before its own, or -1 while the queue is
   full. */
create or replace function public.outstation_geo_turn()
returns integer
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz; v_next timestamptz;
begin
  select g.last into v_at from public.outstation_geo_turns g where g.id for update;
  v_next := greatest(clock_timestamp(), coalesce(v_at, clock_timestamp()) + interval '1100 milliseconds');
  /* The queue holds a few seconds at most: past that the lookup is busy
     (-1) and its slot is not taken. */
  if v_next > clock_timestamp() + interval '5 seconds' then return -1; end if;
  update public.outstation_geo_turns set last = v_next where id;
  return greatest(0, ceil(extract(epoch from (v_next - clock_timestamp())) * 1000))::integer;
end $$;
revoke all on function public.outstation_geo_turn() from public, anon, authenticated;
grant execute on function public.outstation_geo_turn() to service_role;

/* What outstation-geo asks as the caller before it names the place of a
   reading not yet saved: a colleague who may record trips, within 20
   lookups in 10 minutes. */
create or replace function public.outstation_geo_near_may()
returns text language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); q public.outstation_geo_asks;
begin
  if me.id is null or not public.allowed('ops', 'work') then return 'denied'; end if;
  insert into public.outstation_geo_asks (member_id) values (me.id) on conflict (member_id) do nothing;
  select * into q from public.outstation_geo_asks x where x.member_id = me.id for update;
  if q.since < now() - interval '10 minutes' then
    update public.outstation_geo_asks x set since = now(), n = 1 where x.member_id = me.id;
    return 'ok';
  end if;
  if q.n >= 20 then return 'busy'; end if;
  update public.outstation_geo_asks x set n = x.n + 1 where x.member_id = me.id;
  return 'ok';
end $$;
revoke all on function public.outstation_geo_near_may() from public, anon;
grant execute on function public.outstation_geo_near_may() to authenticated;

-- 2. Candidate emails: the outcome filed by hiring-mail, the link kept by it --

/* An interview email's step still open, as hiring_mail_prepare asks it and
   hiring_mail_done asks it again: the error, or null. */
create or replace function public.hiring_mail_open(i public.hiring_interviews, c public.hiring_candidates, p_kind text)
returns text language plpgsql stable set search_path = public as $$
begin
  if c.id is null or c.removed_at is not null or c.link_key is null then return 'not-found'; end if;
  if p_kind = 'invite' and public.hiring_interview_state(i) not in ('invited', 'none') then return 'not-open'; end if;
  if p_kind in ('confirm', 'rescheduled') and i.state <> 'confirmed' then return 'not-confirmed'; end if;
  if p_kind in ('confirm', 'rescheduled') and i.mode = 'online' and i.meeting_link is null then return 'no-meet'; end if;
  /* The time changed (2026-11-22): a confirmed interview not yet held that
     was moved, its previous time and its new one. */
  if p_kind = 'rescheduled' and (i.moved_from is null or i.held_at is not null) then return 'not-moved'; end if;
  if p_kind in ('held', 'moved') and (i.held_at is null or c.decide_by is null or c.outcome is not null) then return 'not-held'; end if;
  /* A cancellation is told only of a confirmed interview, and only while no
     newer interview has been sent. */
  if p_kind = 'cancelled' and (i.state <> 'cancelled' or i.approved_at is null or i.picked is null) then return 'not-cancelled'; end if;
  if p_kind = 'cancelled' and exists (select 1 from public.hiring_interviews j where j.candidate_id = i.candidate_id
       and j.id <> i.id and j.invited_at > i.invited_at and j.state not in ('cancelled', 'replaced')) then
    return 'replaced';
  end if;
  if p_kind not in ('invite', 'confirm', 'rescheduled', 'held', 'moved', 'cancelled') then return 'bad-kind'; end if;
  return null;
end $$;
revoke all on function public.hiring_mail_open(public.hiring_interviews, public.hiring_candidates, text) from public, anon, authenticated;

/* The candidate's link key an email carries, for hiring-mail as the
   service role, from the id it sends about: an interview, a document, a
   screening or the candidate. Never answered to a colleague's session. */
create or replace function public.hiring_mail_key(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select c.link_key from public.hiring_candidates c
   where c.removed_at is null
     and c.id = coalesce((select i.candidate_id from public.hiring_interviews i where i.id = p_id),
                         (select d.candidate_id from public.hiring_docs d where d.id = p_id),
                         (select s.candidate_id from public.hiring_screens s where s.id = p_id), p_id)
$$;
revoke all on function public.hiring_mail_key(uuid) from public, anon, authenticated;
grant execute on function public.hiring_mail_key(uuid) to service_role;

create or replace function public.hiring_mail_prepare(p_interview uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  i public.hiring_interviews;
  c public.hiring_candidates;
  v_role text;
  v_err text;
begin
  select * into i from public.hiring_interviews where id = p_interview;
  if i.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role(i.candidate_id);
  if v_role is null or v_role not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates where id = i.candidate_id;
  v_err := public.hiring_mail_open(i, c, p_kind);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  return jsonb_build_object('id', i.id, 'candidate', c.id, 'kind', p_kind, 'to', c.email, 'name', c.name, 'position', c.position,
    'mode', i.mode, 'minutes', i.minutes, 'note', i.note, 'link', case when p_kind <> 'cancelled' then i.meeting_link end,
    'times', (select jsonb_agg(public.hiring_when(s) order by s) from unnest(i.slots) s),
    'when', case when i.picked is not null then public.hiring_when(i.slots[i.picked]) end,
    'was', case when p_kind = 'rescheduled' then public.hiring_when(i.moved_from) end,
    'contact', case when p_kind in ('confirm', 'rescheduled') then public.mail_sender('careers')->>'reply_to' end,
    'moved_key', case when p_kind = 'rescheduled' then (extract(epoch from i.moved_at) * 1000)::bigint end,
    'reply_by', case when p_kind = 'invite' and i.state = 'invited' then public.hiring_when(i.reply_by) end,
    'decide_by', case when p_kind in ('held', 'moved') then public.hiring_when(c.decide_by) end,
    'decide_note', case when p_kind = 'moved' then c.decide_note end,
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.hiring_mail_prepare(uuid, text) from public, anon;
grant execute on function public.hiring_mail_prepare(uuid, text) to authenticated;
grant execute on function public.hiring_mail_prepare(uuid, text) to service_role;

create or replace function public.voice_mail_prepare(p_screen uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); s public.hiring_screens; c public.hiring_candidates;
begin
  select * into s from public.hiring_screens x where x.id = p_screen;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(public.hiring_role(s.candidate_id), '') not in ('admin', 'owner') then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.hiring_candidates x where x.id = s.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.state not in ('sent', 'declined') or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  return jsonb_build_object('id', s.id, 'kind', 'screen', 'to', c.email, 'name', c.name, 'position', c.position,
    'ref', c.request_ref,
    'reply_by', case when s.due_at is not null then public.register_day((s.due_at at time zone public.agency_tz())::date)
      || ', ' || to_char(s.due_at at time zone public.agency_tz(), 'FMHH12:MIam') end, 'contact', public.mail_sender('careers')->>'reply_to',
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.voice_mail_prepare(uuid) from public, anon;
grant execute on function public.voice_mail_prepare(uuid) to authenticated;

/* An interview email's outcome, filed by hiring-mail as the service role
   once its prepare passed as the colleague, the step asked again. */
create or replace function public.hiring_mail_done(p_interview uuid, p_kind text, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare i public.hiring_interviews; c public.hiring_candidates; v_err text;
begin
  select * into i from public.hiring_interviews where id = p_interview for update;
  if i.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = i.candidate_id;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') or coalesce(p_kind, '') not in ('invite', 'confirm', 'rescheduled', 'held', 'moved', 'cancelled') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  v_err := public.hiring_mail_open(i, c, p_kind);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if p_kind = 'invite' then update public.hiring_interviews set invite_mail = p_status, invite_mail_at = now(), updated_at = now() where id = i.id;
  elsif p_kind = 'confirm' then update public.hiring_interviews set confirm_mail = p_status, confirm_mail_at = now(), updated_at = now() where id = i.id;
  /* The time changed, once sent, confirms the new time too (2026-11-22). */
  elsif p_kind = 'rescheduled' then update public.hiring_interviews set reschedule_mail = p_status, reschedule_mail_at = now(),
    confirm_mail = case when p_status = 'sent' then 'sent' else confirm_mail end,
    confirm_mail_at = case when p_status = 'sent' then now() else confirm_mail_at end, updated_at = now() where id = i.id;
  elsif p_kind = 'cancelled' then update public.hiring_interviews set cancel_mail = p_status, cancel_mail_at = now(), updated_at = now() where id = i.id;
  else update public.hiring_interviews set held_mail = p_status, held_mail_at = now(), updated_at = now() where id = i.id; end if;
  perform public.hiring_log(i.candidate_id, 'candidate.email',
    case p_kind when 'invite' then 'Interview invitation' when 'confirm' then 'Interview confirmation'
      when 'rescheduled' then 'New interview time'
      when 'cancelled' then 'Interview cancellation' when 'held' then 'Decision date' else 'New decision date' end ||
    case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_mail_done(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.hiring_mail_done(uuid, text, text, text) to service_role;

/* A decision email's outcome, filed by hiring-mail as the service role. */
create or replace function public.hiring_outcome_mail_done(p_id uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c public.hiring_candidates;
begin
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.outcome is null or c.outcome not in ('pool', 'not') then return jsonb_build_object('error', 'no-email'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_candidates set outcome_mail = p_status, outcome_mail_at = now(), updated_at = now() where id = p_id;
  perform public.hiring_log(p_id, 'candidate.email', 'Decision' || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_outcome_mail_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hiring_outcome_mail_done(uuid, text, text) to service_role;

/* A document email's outcome, filed by hiring-mail as the service role. */
create or replace function public.hiring_doc_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if d.state <> 'sent' then return jsonb_build_object('error', 'not-sent'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set mail = p_status, mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_doc_mail_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hiring_doc_mail_done(uuid, text, text) to service_role;

/* A confirmation email's outcome, filed by hiring-mail as the service role. */
create or replace function public.hiring_confirmed_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if d.state <> 'confirmed' then return jsonb_build_object('error', 'not-confirmed'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set confirm_mail = p_status, confirm_mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', 'Confirmation of ' || case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_confirmed_mail_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hiring_confirmed_mail_done(uuid, text, text) to service_role;

create or replace function public.voice_mail_done(p_screen uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.hiring_screens;
begin
  select * into s from public.hiring_screens x where x.id = p_screen for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.state not in ('sent', 'declined') then return jsonb_build_object('error', 'not-open'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_screens set mail = p_status, mail_at = now(), updated_at = now() where id = s.id;
  perform public.hiring_log(s.candidate_id, 'candidate.email', 'Voice screening invitation' ||
    case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.voice_mail_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.voice_mail_done(uuid, text, text) to service_role;
-- 3. Company assets ---------------------------------------------------------

/* Settings › Assets: the terms in force and how many holders
   acknowledged them, read where the types are. */
create or replace function public.asset_terms_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := public.asset_terms_now();
begin
  if not (public.ops_granted('team.settings', 'work') or public.assets_may('view')) then return jsonb_build_object('error', 'denied'); end if;
  if v is null then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'version', v -> 'version', 'from', v -> 'from', 'zh', (v ->> 'zh') is not null,
    'holders', (select count(distinct h.member_id) from public.asset_assignments h where h.returned_on is null and h.member_id is not null),
    'acked', (select count(distinct h.member_id) from public.asset_assignments h
               join public.asset_terms_acks k on k.member_id = h.member_id and k.version = (v ->> 'version')::int
              where h.returned_on is null));
end $$;
revoke all on function public.asset_terms_status() from public, anon;
grant execute on function public.asset_terms_status() to authenticated;

create or replace function public.scan_read(p_code text, p_area text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_area text := btrim(coalesce(p_area, ''));
  v_id uuid;
  v jsonb;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if char_length(v_code) > 40 or char_length(v_area) > 120 then return jsonb_build_object('error', 'not-found'); end if;
  if v_code <> '' then
    select a.id into v_id from public.assets a where upper(a.ref) = v_code;
    if v_id is null then return jsonb_build_object('error', 'not-found'); end if;
    v := public.scan_item(v_id, me.id);
    /* An item that is not shared equipment is named by its reference
       alone, but to a reader of the register. */
    if not coalesce((v ->> 'shared')::boolean, false) and not public.assets_may('view') then
      v := (v - 'type' - 'location') || jsonb_build_object('name', v ->> 'ref');
    end if;
    return jsonb_build_object('ok', true, 'me', me.name, 'rows', jsonb_build_array(v));
  end if;
  if v_area <> '' then
    if not exists (select 1 from public.assets a join public.asset_types t on t.id = a.type_id
                    where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area)) then
      return jsonb_build_object('error', 'not-found');
    end if;
    return jsonb_build_object('ok', true, 'me', me.name,
      'area', (select a.location from public.assets a join public.asset_types t on t.id = a.type_id
                where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area) order by a.created_at limit 1),
      'rows', (select jsonb_agg(public.scan_item(a.id, me.id) order by lower(a.name), a.ref)
                 from public.assets a join public.asset_types t on t.id = a.type_id
                where t.grp = 'gear' and lower(btrim(a.location)) = lower(v_area)));
  end if;
  return jsonb_build_object('ok', true, 'me', me.name, 'rows', '[]'::jsonb);
end $$;
revoke all on function public.scan_read(text, text) from public, anon;
grant execute on function public.scan_read(text, text) to authenticated;

/* Whether the caller is the colleague an asset's return or report is
   about, and acts on it below Team › Assets Full control: one rule for
   every such act. */
create or replace function public.asset_self(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_member is not null and p_member = (public.ops_me()).id and not public.allowed('team.assets', 'manage')
$$;
revoke all on function public.asset_self(uuid) from public, anon, authenticated;

create or replace function public.asset_return(p_assignment uuid, p_on date, p_condition text, p_note text, p_files uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  h  public.asset_assignments;
  a  public.assets;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_word text;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into h from public.asset_assignments x where x.id = p_assignment for update;
  if h.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if h.returned_on is not null then return jsonb_build_object('error', 'returned'); end if;
  /* An asset is received back by someone other than its holder, an admin
     aside (security audit, 10 Dec 2026). */
  if public.asset_self(h.member_id) then return jsonb_build_object('error', 'own'); end if;
  if p_on is null or p_on > v_today or p_on < h.handed_on then return jsonb_build_object('error', 'bad-date'); end if;
  if coalesce(p_condition, '') not in ('good', 'fair', 'damaged', 'missing') then return jsonb_build_object('error', 'bad-condition'); end if;
  if p_condition in ('damaged', 'missing') and v_note is null then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(coalesce(v_note, '')) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 2000); end if;
  select * into a from public.assets x where x.id = h.asset_id;
  update public.asset_assignments
     set returned_on = p_on, received_by = me.name, received_by_id = me.id, return_condition = p_condition,
         return_note = v_note, returned_at = now(), updated_at = now()
   where id = h.id returning * into h;
  perform public.asset_files_join(a.id, p_files, 'return', h.id);
  v_word := case p_condition when 'good' then 'Good' when 'fair' then 'Fair' when 'damaged' then 'Damaged' else 'Missing parts' end;
  if h.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (h.member_id, 'asset.returned', 'Returned: ' || a.name,
            'Received by ' || me.name || ' on ' || public.register_day(p_on) || ' · ' || v_word,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.returned:' || h.id::text)
    on conflict (dedupe_key) do nothing;
    update public.ops_notifications set read_at = coalesce(read_at, now())
     where dedupe_key = 'asset.issued:' || h.id::text;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.returned', a.ref, a.name || ' returned by ' || h.member_name || ' · ' || v_word);
  return jsonb_build_object('ok', true, 'row', public.asset_json(a.id));
end $$;
revoke all on function public.asset_return(uuid, date, text, text, uuid[]) from public, anon;
grant execute on function public.asset_return(uuid, date, text, text, uuid[]) to authenticated;

create or replace function public.asset_report_edit(p_id uuid, p_kind text, p_on date, p_what text, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  v_what text := btrim(coalesce(p_what, ''));
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.asset_self(r.member_id) then return jsonb_build_object('error', 'own-report'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if coalesce(p_kind, '') not in ('damaged', 'lost', 'stolen', 'stopped') then return jsonb_build_object('error', 'bad-kind'); end if;
  if p_on is null or p_on > v_today or p_on < v_today - 365 then return jsonb_build_object('error', 'bad-date'); end if;
  if char_length(v_what) = 0 then return jsonb_build_object('error', 'note-needed'); end if;
  if char_length(v_what) > 2000 then return jsonb_build_object('error', 'too-long', 'field', 'what', 'max', 2000); end if;
  if (r.kind, r.happened_on, r.what) is not distinct from (p_kind, p_on, v_what) then return jsonb_build_object('ok', true, 'same', true); end if;
  update public.asset_reports set kind = p_kind, happened_on = p_on, what = v_what, updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.report_edited', r.ref, 'Description edited');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_edit(uuid, text, date, text, timestamptz) from public, anon;
grant execute on function public.asset_report_edit(uuid, text, date, text, timestamptz) to authenticated;

create or replace function public.asset_report_decide(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  c jsonb;
  a public.assets;
  v_days int := public.app_setting_must('asset_dispute_days', null)::int;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* A report is settled by someone other than the colleague it is about
     (security audit, 10 Dec 2026). */
  if r.member_id = me.id then return jsonb_build_object('error', 'own-report'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if public.app_setting_must('asset_decide_two', null) = 1 and r.rec_at is null then
    return jsonb_build_object('error', 'not-recommended');
  end if;
  /* Two steps are two colleagues: who recommended does not decide. */
  if public.app_setting_must('asset_decide_two', null) = 1 and r.rec_by_id = me.id then
    return jsonb_build_object('error', 'own-recommendation');
  end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set outcome = c->>'outcome', cause = c->>'cause', cost = (c->>'cost')::numeric, pct = (c->>'pct')::numeric,
         amount = (c->>'amount')::numeric, how = c->>'how', months = (c->>'months')::int, note = c->>'note',
         decided_by = me.name, decided_by_id = me.id, decided_at = now(), window_days = v_days, updated_at = now()
   where id = r.id returning * into r;
  select * into a from public.assets x where x.id = r.asset_id;
  if r.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.decided', 'Decision: ' || a.name,
            case when r.amount > 0 then 'You pay ' || public.agency('currency_sign') || ' ' || to_char(r.amount, 'FM999,999,990.00') || '. Accept or dispute by ' ||
                   public.register_day(v_today + v_days) || '.'
                 else public.asset_decision_word(c) || '.' end,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.decided:' || r.id::text || ':' || extract(epoch from r.decided_at)::bigint::text)
    on conflict (dedupe_key) do nothing;
  end if;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.recommended:' || r.id::text || '%' or dedupe_key like 'asset.reported:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.decided', r.ref, public.asset_decision_word(c) ||
          case when r.rec_at is null then '' when (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months) then ', as HR recommended' else ', changed from HR''s recommendation' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_decide(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_report_decide(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.asset_report_json(r public.asset_reports, p_full boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.assets;
  v_paid numeric;
  v_owed numeric;
  v_state text;
  v_until date;
begin
  select * into a from public.assets x where x.id = r.asset_id;
  select coalesce(sum(p.amount), 0) into v_paid from public.asset_payments p where p.report_id = r.id and p.done_at is not null;
  v_owed := case when r.decided_at is not null then greatest(0, coalesce(r.amount, 0) - v_paid) else 0 end;
  v_state := case
    when r.decided_at is null then case when r.rec_at is not null then 'recommended'
                                        when jsonb_array_length(r.rounds) > 0 then 'disputed' else 'reported' end
    when v_owed = 0 then 'closed'
    when r.accepted_at is null and v_paid = 0 then 'decided'
    else 'settling' end;
  v_until := case when r.decided_at is not null then (r.decided_at at time zone public.agency_tz())::date + coalesce(r.window_days, 7) end;
  return jsonb_build_object('id', r.id, 'ref', r.ref, 'asset_id', r.asset_id, 'asset', a.name, 'asset_ref', a.ref,
    'member_id', r.member_id, 'name', r.member_name, 'kind', r.kind, 'happened_on', r.happened_on, 'what', r.what,
    'made_by', r.made_by, 'made_by_id', r.made_by_id, 'created_at', r.created_at, 'updated_at', r.updated_at, 'state', v_state,
    'paid', v_paid, 'owed', v_owed, 'until', v_until,
    'final', case when r.decided_at is not null then jsonb_build_object('outcome', r.outcome, 'cause', r.cause, 'cost', r.cost,
      'pct', r.pct, 'amount', r.amount, 'how', r.how, 'months', r.months, 'note', r.note, 'by', r.decided_by,
      'at', r.decided_at) end,
    'accepted_at', r.accepted_at, 'consent_name', r.consent_name, 'consent_words', r.consent_words,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'month', p.month, 'n', p.n, 'of_n', p.of_n,
        'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note, 'done_at', p.done_at, 'done_by', p.done_by)
        order by p.month nulls last, p.created_at) from public.asset_payments p where p.report_id = r.id), '[]'::jsonb))
    || case when p_full then jsonb_build_object(
      'rec', case when r.rec_at is not null then jsonb_build_object('outcome', r.rec_outcome, 'cause', r.rec_cause, 'cost', r.rec_cost,
        'pct', r.rec_pct, 'amount', r.rec_amount, 'how', r.rec_how, 'months', r.rec_months, 'note', r.rec_note, 'by', r.rec_by,
        'by_id', r.rec_by_id, 'at', r.rec_at) end,
      'rounds', r.rounds,
      'as_rec', r.rec_at is not null and r.decided_at is not null
        and (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months)) else '{}'::jsonb end;
end $$;
revoke all on function public.asset_report_json(public.asset_reports, boolean) from public, anon, authenticated;

-- 4. Performance -------------------------------------------------------------

create or replace function public.perf_save_field(p_token text, p_member uuid, p_period date,
                                                  p_field text, p_value jsonb, p_prior jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  err text; r public.perf_reviews; p date := date_trunc('month', p_period)::date;
  part text := split_part(coalesce(p_field, ''), '.', 1);
  k text := split_part(coalesce(p_field, ''), '.', 2);
  cur jsonb; v jsonb; was jsonb; payload jsonb; who text;
  /* A value as the page draws it: an empty text, a null and no value alike;
     a number as its number, so 24 and 24.0 are one value. */
  norm_v jsonb; norm_c jsonb;
begin
  err := public.perf_check(p_token, 'work');
  if err is not null then return jsonb_build_object('error', err); end if;
  /* A colleague never writes, nor reads back, their own review. */
  if p_member = (public.ops_me()).id then return jsonb_build_object('error', 'own-review'); end if;
  if not ((part = 'score' and k in ('output', 'accuracy', 'delivery', 'client', 'comms', 'initiative'))
       or (part = 'note' and k in ('output', 'accuracy', 'delivery', 'client', 'comms', 'initiative'))
       or (part = 'rate' and k in ('posting', 'timeline', 'satisfaction', 'pacing', 'sla'))
       or (part = 'plan' and k in ('improvement', 'review_by', 'reward_step', 'evaluated_on'))) then
    return jsonb_build_object('error', 'bad-field', 'field', p_field);
  end if;
  v := case when p_value is null or jsonb_typeof(p_value) = 'null' then null
            when jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '' then null
            else p_value end;
  if part = 'note' and v is not null and (jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 2000) then
    return jsonb_build_object('error', 'too-long', 'field', p_field, 'max', 2000);
  end if;

  select * into r from public.perf_reviews where team_member_id = p_member and period = p for update;
  cur := public.perf_field_value(r, p_field);
  norm_c := case when cur is null or jsonb_typeof(cur) = 'null' then null
                 when jsonb_typeof(cur) = 'number' then to_jsonb((cur #>> '{}')::numeric)
                 else to_jsonb(btrim(cur #>> '{}')) end;
  was := case when p_prior is null or jsonb_typeof(p_prior) = 'null' then null
              when jsonb_typeof(p_prior) = 'string' and btrim(p_prior #>> '{}') = '' then null
              when jsonb_typeof(p_prior) = 'number' then to_jsonb((p_prior #>> '{}')::numeric)
              when jsonb_typeof(p_prior) = 'string' and part in ('score', 'rate')
                   and (p_prior #>> '{}') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then to_jsonb((p_prior #>> '{}')::numeric)
              else to_jsonb(btrim(p_prior #>> '{}')) end;
  /* Somebody else wrote this field since the page read it: the second
     writer is refused and shown what stands, never written over. */
  if was is distinct from norm_c then
    if r.id is not null then
      select m.name into who
        from public.perf_events e left join public.team_members m on m.id = e.actor_id
       where e.review_id = r.id and e.kind = 'scored'
         and exists (select 1 from jsonb_array_elements(coalesce(e.detail -> 'changed', '[]'::jsonb)) c
                      where (part in ('score', 'rate') and c ->> 'key' = k)
                         or (part = 'note' and c ->> 'key' = 'notes' and c ->> 'field' = k)
                         or (part = 'plan' and k = 'evaluated_on' and c ->> 'key' = 'evaluated_on')
                         or (part = 'plan' and k <> 'evaluated_on' and c ->> 'key' = 'plan'))
       order by e.created_at desc limit 1;
    end if;
    return jsonb_build_object('error', 'changed', 'field', p_field, 'value', cur, 'by', who,
                              'record', case when r.id is null then null else public.perf_json(r, true) end);
  end if;
  norm_v := case when v is null then null
                 when jsonb_typeof(v) = 'number' then to_jsonb((v #>> '{}')::numeric)
                 else to_jsonb(btrim(v #>> '{}')) end;
  /* Nothing to write: the field already holds it. */
  if r.id is not null and norm_v is not distinct from norm_c then
    return public.perf_json(r, true);
  end if;

  payload := case part
    when 'score' then jsonb_build_object('scores', jsonb_build_object(k, v))
    when 'rate'  then jsonb_build_object('rates', jsonb_build_object(k, v))
    when 'note'  then jsonb_build_object('notes',
                        case when v is null then coalesce(r.notes, '{}'::jsonb) - k
                             else coalesce(r.notes, '{}'::jsonb) || jsonb_build_object(k, btrim(v #>> '{}')) end)
    else jsonb_build_object(k, coalesce(v #>> '{}', ''))
  end;
  return public.perf_save(p_token, p_member, p_period, payload, case when r.id is null then null else r.rev end);
end $$;
revoke all on function public.perf_save_field(text, uuid, date, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.perf_save_field(text, uuid, date, text, jsonb, jsonb) to authenticated;

-- 5. Handed-over access ------------------------------------------------------

/* What the duties handed to a colleague give them today: each module at the
   highest level a giver holds it at (a giver's own role and exceptions,
   never what was handed to the giver; an admin giver holds each at Manage),
   from a giver still active alone. */
create or replace function public.access_handover_jobs(p_member uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.job, x.lv), '{}'::jsonb)
    from (select d.job,
                 (array['none', 'view', 'work', 'manage'])[max(array_position(array['none', 'view', 'work', 'manage'],
                   case when coalesce(g.is_admin, false) then 'manage'
                        else coalesce((coalesce(r.jobs, '{}'::jsonb) || coalesce(g.access_plus, '{}'::jsonb)) ->> d.job, 'none') end))] as lv
            from public.access_handovers h
            join public.team_members g on g.id = h.from_id
            left join public.team_roles r on r.slug = g.role
            cross join lateral unnest(h.duties) d(job)
           where h.to_id = p_member and h.ended_at is null
             and g.active and g.removed_at is null
             and h.starts_on <= (now() at time zone public.agency_tz())::date
             and (h.ends_on is null or h.ends_on >= (now() at time zone public.agency_tz())::date)
           group by d.job) x
   where x.lv <> 'none'
$$;
revoke all on function public.access_handover_jobs(uuid) from public, anon, authenticated;

/* A giver's own access changed (their role, exceptions, admin, active or
   removal): each colleague holding their duties is composed again. */
create or replace function public.access_handover_giver_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.team_members x set access_plus = x.access_plus
   where x.id <> new.id
     and x.id in (select h.to_id from public.access_handovers h where h.from_id = new.id and h.ended_at is null);
  return null;
end $$;
revoke all on function public.access_handover_giver_changed() from public, anon, authenticated;
drop trigger if exists access_handover_giver_changed on public.team_members;
create trigger access_handover_giver_changed after update on public.team_members
  for each row when (old.role is distinct from new.role or old.access_plus is distinct from new.access_plus
                     or old.is_admin is distinct from new.is_admin or old.active is distinct from new.active
                     or old.removed_at is distinct from new.removed_at)
  execute function public.access_handover_giver_changed();

-- 6. Supplier bank details approved by another colleague ---------------------

alter table public.suppliers add column if not exists bank_changed_at timestamptz;
alter table public.suppliers add column if not exists bank_changed_by_id uuid references public.team_members(id) on delete set null;
comment on column public.suppliers.bank_changed_by_id is 'derived: the colleague whose session last changed the payee, bank or account (none for the supplier''s own form), stamped by suppliers_bank_stamp';

/* When the payee, the bank or the account last changed, and whose session
   changed it (none for the supplier's own form). */
create or replace function public.suppliers_bank_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.payee_name, new.bank_name, new.bank_account) is not null then
      new.bank_changed_at := now(); new.bank_changed_by_id := (public.ops_me()).id;
    end if;
  elsif (new.payee_name, new.bank_name, new.bank_account) is distinct from (old.payee_name, old.bank_name, old.bank_account) then
    new.bank_changed_at := now(); new.bank_changed_by_id := (public.ops_me()).id;
  end if;
  return new;
end $$;
revoke all on function public.suppliers_bank_stamp() from public, anon, authenticated;
drop trigger if exists suppliers_bank_stamp on public.suppliers;
create trigger suppliers_bank_stamp before insert or update on public.suppliers
  for each row execute function public.suppliers_bank_stamp();

create or replace function public.supplier_json(s public.suppliers, p_pay boolean)
returns jsonb
language sql stable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'code', s.code, 'name', s.name, 'kind', s.kind, 'brn', s.brn, 'tin', s.tin, 'sst_no', s.sst_no,
    'phone', s.phone, 'address', s.address, 'contact_name', s.contact_name, 'designation', s.designation,
    'email', s.email, 'mobile', s.mobile, 'payment_term', s.payment_term, 'currency', s.currency,
    'finance_email', s.finance_email, 'status', s.status, 'created_at', s.created_at, 'updated_at', s.updated_at,
    'approved_at', s.approved_at,
    'bank_mine', s.bank_changed_by_id is not null and s.bank_changed_by_id = (public.ops_me()).id
      and s.bank_changed_at > coalesce(s.approved_at, '-infinity'::timestamptz),
    'approved_by', (select m.name from public.team_members m where m.id = s.approved_by and not coalesce(m.system, false)))
    || case when p_pay then jsonb_strip_nulls(jsonb_build_object(
      'nric', s.nric, 'payee_name', s.payee_name, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
      'swift', s.swift, 'bank_address', s.bank_address)) else '{}'::jsonb end)
$$;
revoke all on function public.supplier_json(public.suppliers, boolean) from public, anon, authenticated;

create or replace function public.supplier_save(p_id uuid, p_values jsonb, p_form uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  pay   boolean := public.ops_granted('suppliers.pay', 'work');
  v     jsonb;
  v_code text;
  moved text[] := '{}';
  k     text;
  word  constant jsonb := '{"code":"Supplier ID","name":"Name","kind":"Type","brn":"BRN","tin":"TIN","sst_no":"SST Registration No.",
    "phone":"Office / mobile","address":"Billing address","contact_name":"Legal name","designation":"Designation",
    "email":"Email","mobile":"Mobile / WhatsApp","payment_term":"Payment term","currency":"Currency",
    "finance_email":"Finance email","nric":"NRIC","payee_name":"Payee name","bank_name":"Bank",
    "bank_account":"Account number","swift":"SWIFT code","bank_address":"Bank address"}';
  secret constant text[] := array['nric', 'payee_name', 'bank_name', 'bank_account', 'swift', 'bank_address'];
  was   jsonb;
  repend boolean := false;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into s from public.suppliers x where x.id = p_id for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* The copy the sheet opened on: a write over a newer one is refused,
     and the page repaints from the supplier answered with it. */
  if (p_values ? 'expected') and s.updated_at is distinct from (p_values->>'expected')::timestamptz then
    return jsonb_build_object('error', 'stale', 'supplier', public.supplier_json(s, public.ops_granted('suppliers.pay', 'view')));
  end if;
  /* Only the fields sent move; the rest keep what is stored, so a phone
     edit never writes back an older bank account. */
  p_values := (to_jsonb(s) - 'id' - 'status' - 'created_at' - 'updated_at') || (coalesce(p_values, '{}'::jsonb) - 'expected');
  v_code := upper(regexp_replace(coalesce(p_values->>'code', ''), '\s+', '', 'g'));
  if v_code !~ '^[A-Z0-9]{2,12}$' then return jsonb_build_object('error', 'bad-code'); end if;
  if exists (select 1 from public.suppliers x where upper(x.code) = v_code and x.id <> p_id) then
    return jsonb_build_object('error', 'code-taken', 'name', (select x.name from public.suppliers x where upper(x.code) = v_code));
  end if;
  v := public.supplier_values_check(coalesce(p_values, '{}'::jsonb), pay);
  if v ? 'error' then return v; end if;
  v := v || jsonb_build_object('code', v_code);
  was := to_jsonb(s);
  for k in select jsonb_object_keys(v) loop
    if (was->>k) is distinct from (v->>k) then
      moved := moved || case when k = any (secret) then (word->>k)
        else (word->>k) || ': ' || coalesce(was->>k, 'not set') || ' → ' || coalesce(v->>k, 'not set') end;
    end if;
  end loop;
  /* A bank account changed on an approved supplier is approved again. */
  repend := pay and s.status = 'active' and s.bank_account is not null and (
    (v->>'payee_name') is distinct from s.payee_name or (v->>'bank_name') is distinct from s.bank_name
    or (v->>'bank_account') is distinct from s.bank_account);
  update public.suppliers x set
    code = v_code, name = v->>'name', kind = v->>'kind', brn = v->>'brn', tin = v->>'tin', sst_no = v->>'sst_no',
    phone = v->>'phone', address = v->>'address', contact_name = v->>'contact_name', designation = v->>'designation',
    email = v->>'email', mobile = v->>'mobile', payment_term = v->>'payment_term', currency = v->>'currency',
    finance_email = v->>'finance_email',
    nric = case when pay then v->>'nric' else x.nric end,
    payee_name = case when pay then v->>'payee_name' else x.payee_name end,
    bank_name = case when pay then v->>'bank_name' else x.bank_name end,
    bank_account = case when pay then v->>'bank_account' else x.bank_account end,
    swift = case when pay then v->>'swift' else x.swift end,
    bank_address = case when pay then v->>'bank_address' else x.bank_address end,
    status = case when repend then 'pending' else x.status end,
    updated_at = now()
   where x.id = p_id;
  if p_form is not null then
    update public.supplier_forms f set used_at = coalesce(f.used_at, now()), used_by = coalesce(f.used_by, me.id)
     where f.id = p_form and f.supplier_id = p_id and f.submitted_at is not null;
    /* Bank details taken in as the supplier's own form gave them are the
       supplier's change: any colleague may approve them. */
    update public.suppliers x set bank_changed_by_id = null
     where x.id = p_id and x.bank_changed_by_id = me.id
       and exists (select 1 from public.supplier_forms f where f.id = p_form and f.supplier_id = p_id and f.submitted_at is not null
                    and (x.payee_name, x.bank_name, x.bank_account) is not distinct from
                        (f.answers ->> 'payee_name', f.answers ->> 'bank_name', f.answers ->> 'bank_account'));
  end if;
  if array_length(moved, 1) is not null then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'supplier.edited', v->>'name', v_code || ' · ' || array_to_string(moved, ' · ') ||
            case when p_form is not null then ' · from the details form' else '' end ||
            case when repend then ' · Active → Pending until approved again' else '' end);
  end if;
  return jsonb_build_object('ok', true, 'repending', repend, 'supplier',
    public.supplier_json((select x from public.suppliers x where x.id = p_id), public.ops_granted('suppliers.pay', 'view')));
end $$;
revoke all on function public.supplier_save(uuid, jsonb, uuid) from public, anon;
grant execute on function public.supplier_save(uuid, jsonb, uuid) to authenticated;

create or replace function public.supplier_set_status(p_id uuid, p_status text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  s  public.suppliers;
  n  int;
  v_approve boolean;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_status not in ('active', 'inactive') then return jsonb_build_object('error', 'bad-status'); end if;
  select * into s from public.suppliers x where x.id = p_id for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if s.status = p_status then return jsonb_build_object('ok', true, 'status', s.status); end if;
  if p_status = 'active' and (s.name is null or s.kind is null or s.tin is null or s.address is null or s.email is null
      or s.payment_term is null or s.bank_account is null) then
    return jsonb_build_object('error', 'incomplete');
  end if;
  /* A move to Active is an approval while pending, or once the payee, bank
     or account changed since it was approved; never by the colleague who
     made that change. */
  v_approve := p_status = 'active' and (s.status = 'pending'
    or (s.bank_changed_at is not null and s.bank_changed_at > coalesce(s.approved_at, '-infinity'::timestamptz)));
  if v_approve and s.bank_changed_by_id = me.id and s.bank_changed_at > coalesce(s.approved_at, '-infinity'::timestamptz) then
    return jsonb_build_object('error', 'own-bank');
  end if;
  update public.suppliers x set status = p_status, updated_at = now(),
    approved_at = case when v_approve then now() else x.approved_at end,
    approved_by = case when v_approve then me.id else x.approved_by end
   where x.id = p_id;
  /* A link is made for one step: a move of status ends every one open. */
  update public.supplier_forms x set expires_at = now()
   where x.supplier_id = p_id and x.voided_at is null and x.submitted_at is null and x.expires_at > now();
  get diagnostics n = row_count;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, case when v_approve then 'supplier.approved' else 'supplier.edited' end, coalesce(s.name, s.code),
          s.code || ' · ' || initcap(s.status) || ' → ' || initcap(p_status) ||
          case when n > 0 then ' · details form link closed' else '' end);
  return jsonb_build_object('ok', true, 'status', p_status, 'closed', n);
end $$;
revoke all on function public.supplier_set_status(uuid, text) from public, anon;
grant execute on function public.supplier_set_status(uuid, text) to authenticated;

-- 7. HR documents' signing filed under HR ------------------------------------

/* The Activity record's subject for a document: HR for an HR letter
   (read by HR alone), else its client, else Documents. */
create or replace function public.doc_subject(d public.documents)
returns text language sql stable set search_path = public as $$
  select case when d.family = 'hr' then 'HR'
              else coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents') end
$$;
revoke all on function public.doc_subject(public.documents) from public, anon, authenticated;

create or replace function public.doc_sign_send(p_doc uuid, p_email text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
  v_email text;
  v_key text;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if d.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if not coalesce((d.body -> 'template' ->> 'client_signs')::boolean, false) then return jsonb_build_object('error', 'not-signed-kind'); end if;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  v_email := lower(btrim(coalesce(nullif(btrim(p_email), ''), d.recipient ->> 'email', '')));
  if length(v_email) > 254 or v_email !~ '^[^@\s<>"'']+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if g.sign_key is null or g.sent_to is distinct from v_email then
    v_key := left(encode(gen_random_bytes(9), 'hex'), 12);
    update public.document_sign_codes s set used_at = now() where s.document_id = d.id and s.used_at is null;
  else
    v_key := g.sign_key;
  end if;
  update public.document_signing x set sign_key = v_key, sent_at = now(), sent_to = v_email, sent_by = me.name, sent_by_id = me.id,
         updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step, email) values ('document', d.id, 'sent', v_email);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.sent', public.doc_subject(d),
    d.serial || ' · sent for signature' || case when d.family = 'hr' then '' else ' to ' || v_email end);
  return jsonb_build_object('ok', true, 'id', d.id, 'email', v_email);
end $$;
revoke all on function public.doc_sign_send(uuid, text) from public, anon;
grant execute on function public.doc_sign_send(uuid, text) to authenticated;

create or replace function public.doc_sign_paper(p_doc uuid, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
  pl jsonb := case when jsonb_typeof(p_payload) = 'object' then p_payload else '{}'::jsonb end;
  v_key  text := btrim(coalesce(pl ->> 'scan_key', ''));
  v_name text := btrim(regexp_replace(coalesce(pl ->> 'name', ''), '\s+', ' ', 'g'));
  v_role text := btrim(regexp_replace(coalesce(pl ->> 'designation', ''), '\s+', ' ', 'g'));
  v_on   date;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if d.voided_at is not null then return jsonb_build_object('error', 'voided'); end if;
  if not coalesce((d.body -> 'template' ->> 'client_signs')::boolean, false) then return jsonb_build_object('error', 'not-signed-kind'); end if;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.document_id is null then return jsonb_build_object('error', 'not-found'); end if;
  if g.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if v_key !~ ('^private/documents/' || d.id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$') then return jsonb_build_object('error', 'no-scan'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if length(v_role) > 80 then return jsonb_build_object('error', 'too-long'); end if;
  if coalesce(pl ->> 'signed_on', '') !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(pl ->> 'signed_on', 'date') then
    return jsonb_build_object('error', 'bad-date');
  end if;
  v_on := (pl ->> 'signed_on')::date;
  if v_on < d.issued_at or v_on > v_today then return jsonb_build_object('error', 'bad-date', 'from', d.issued_at); end if;
  update public.document_signing x
     set signed_at = now(), scan_key = v_key, updated_at = now(),
         signed = jsonb_build_object('via', 'paper', 'signer', jsonb_build_object('name', v_name, 'designation', v_role),
           'on', v_on, 'chop', coalesce((pl ->> 'chop')::boolean, false), 'by', me.name, 'by_id', me.id)
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'paper');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.signed', public.doc_subject(d),
    d.serial || ' · signed on paper' || case when d.family = 'hr' then '' else ' by ' || v_name end);
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_sign_paper(uuid, jsonb) from public, anon;
grant execute on function public.doc_sign_paper(uuid, jsonb) to authenticated;

create or replace function public.doc_sign_revert(p_doc uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into d from public.documents x where x.id = p_doc;
  if d.id is null or not public.register_may(d.family, 'view') then return jsonb_build_object('error', 'not-found'); end if;
  if not public.register_may(d.family, 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.document_id is null or g.signed_at is null then return jsonb_build_object('error', 'not-signed'); end if;
  if g.seal_key is not null then return jsonb_build_object('error', 'sealed'); end if;
  if coalesce(g.signed ->> 'via', '') <> 'paper' then return jsonb_build_object('error', 'online'); end if;
  update public.document_signing x set signed_at = null, signed = null, scan_key = null, updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'unsigned');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.unsigned', public.doc_subject(d),
    d.serial || ' · marked not signed');
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_sign_revert(uuid) from public, anon;
grant execute on function public.doc_sign_revert(uuid) to authenticated;

create or replace function public.doc_seal(p_doc uuid, p_key text, p_sha text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d  public.documents;
  g  public.document_signing;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if public.doc_file_may(p_doc, 'seal') is null then
    select * into g from public.document_signing x where x.document_id = p_doc;
    if g.seal_key is not null then return jsonb_build_object('ok', true, 'kept', true); end if;
    return jsonb_build_object('error', 'not-ready');
  end if;
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = d.id for update;
  if g.seal_key is not null then return jsonb_build_object('ok', true, 'kept', true); end if;
  if g.seal_intent is null or g.seal_intent ->> 'key' is distinct from p_key then return jsonb_build_object('error', 'bad-key'); end if;
  if coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad-sha'); end if;
  update public.document_signing x
     set seal_key = p_key, file_sha = g.seal_intent ->> 'sha', seal_sha = p_sha, sealed_at = now(),
         sealed_by = me.name, sealed_by_id = me.id, updated_at = now()
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step) values ('document', d.id, 'sealed');
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.sealed', public.doc_subject(d),
    d.serial || ' · sealed');
  return public.doc_record(d.id);
end $$;
revoke all on function public.doc_seal(uuid, text, text) from public, anon;
grant execute on function public.doc_seal(uuid, text, text) to authenticated;

create or replace function public.doc_sign_finish(p_key text, p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.doc_sign_open(p_key);
  g   public.document_signing;
  d   public.documents;
  n   public.document_sign_codes;
  s   public.document_sign_codes;
  h   json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_at timestamptz := now();
  v_c text := regexp_replace(coalesce(p_code, ''), '\s+', '', 'g');
  v_lock integer;
begin
  if o ? 'error' then return o; end if;
  select * into g from public.document_signing x where x.document_id = (o ->> 'id')::uuid for update;
  o := public.doc_sign_open(p_key);
  if o ? 'error' then return o; end if;
  select * into d from public.documents x where x.id = g.document_id;
  select * into n from public.document_sign_codes x where x.document_id = d.id and x.used_at is null
   order by x.created_at desc limit 1 for update;
  if n.id is null then return jsonb_build_object('error', 'no-code'); end if;
  if n.expires_at <= now() then return jsonb_build_object('error', 'code-expired'); end if;
  if n.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  -- The newest code alone is compared, and every try is counted against the
  -- document as well as the code, so a new code adds no tries (KEY TRIES,
  -- 2026-12-10).
  if v_c ~ '^[0-9]{6}$' and crypt(v_c, n.code_hash) = n.code_hash then s := n; end if;
  v_lock := public.key_try('sign-code', s.id is not null, d.id::text);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if s.id is null then
    update public.document_sign_codes x set tries = x.tries + 1 where x.id = n.id;
    return jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - n.tries));
  end if;
  update public.document_sign_codes x set used_at = v_at where x.id = s.id;
  update public.document_signing x
     set signed_at = v_at, updated_at = now(),
         signed = jsonb_build_object('via', 'online', 'signer', s.payload -> 'signer', 'signature', s.payload -> 'signature',
           'record', jsonb_build_object('at', v_at, 'email', s.email, 'ip', nullif(public.request_ip(), ''),
             'country', nullif(public.request_country(), ''), 'agent', left(coalesce(h ->> 'user-agent', ''), 300),
             'device', s.payload ->> 'device'))
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step, email, ip, country, device)
  values ('document', d.id, 'signed', s.email, nullif(public.request_ip(), ''), nullif(public.request_country(), ''), s.payload ->> 'device');
  insert into public.activity_log (actor, action, subject, detail)
  values ('Signing page', 'document.signed', public.doc_subject(d),
    d.serial || ' · signed online' || case when d.family = 'hr' then '' else ' by ' || (s.payload -> 'signer' ->> 'name') end);
  return jsonb_build_object('ok', true, 'at', v_at);
end $$;
revoke all on function public.doc_sign_finish(text, text) from public;
grant execute on function public.doc_sign_finish(text, text) to anon, authenticated;

-- 8. Candidate notices to followers who still hold Hiring -------------------

create or replace function public.hiring_tell(p_candidate uuid, p_kind text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* Every step reaches the candidate's Owner, their interview panel
        and whoever follows them while they hold Hiring, never everyone at
        Hiring (QR, 8 Dec 2026). */
     and (exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id)
          or (exists (select 1 from public.hiring_follows f where f.candidate_id = p_candidate and f.team_member_id = t.id)
              and (t.is_admin or t.role = 'admin' or public.level_rank(t.access ->> 'team.hiring') >= public.level_rank('work'))));
end $$;
revoke all on function public.hiring_tell(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.hiring_tell_once(p_candidate uuid, p_kind text, p_title text, p_body text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate,
         p_key || ':' || t.id
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* Every step reaches the candidate's Owner, their interview panel
        and whoever follows them while they hold Hiring, never everyone at
        Hiring (QR, 8 Dec 2026). */
     and (exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id)
          or (exists (select 1 from public.hiring_follows f where f.candidate_id = p_candidate and f.team_member_id = t.id)
              and (t.is_admin or t.role = 'admin' or public.level_rank(t.access ->> 'team.hiring') >= public.level_rank('work'))))
  on conflict (dedupe_key) do nothing;
end $$;
revoke all on function public.hiring_tell_once(uuid, text, text, text, text) from public, anon, authenticated;

-- 9. A drawn signature held to its pad -------------------------------------

/* A signature drawn on the pad, as the pad writes it: strokes of absolute
   points (M then L), each inside its 300 by 100 box. */
create or replace function public.sign_path_ok(p text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(char_length(p) between 8 and 30000
    and p ~ '^M[0-9]{1,3}(\.[0-9]{1,6})? [0-9]{1,3}(\.[0-9]{1,6})?( [ML][0-9]{1,3}(\.[0-9]{1,6})? [0-9]{1,3}(\.[0-9]{1,6})?)*$'
    and not exists (select 1 from regexp_matches(p, '[ML]([0-9.]+) ([0-9.]+)', 'g') m
                     where m[1]::numeric > 301 or m[2]::numeric > 101), false)
$$;
revoke all on function public.sign_path_ok(text) from public, anon, authenticated;

create or replace function public.quote_sign_signer(sg jsonb, sig jsonb)
returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  v_name text := btrim(regexp_replace(coalesce(sg->>'name', ''), '\s+', ' ', 'g'));
  v_role text := btrim(regexp_replace(coalesce(sg->>'designation', ''), '\s+', ' ', 'g'));
  v_text text := btrim(coalesce(sig->>'text', ''));
  v_sig  jsonb;
begin
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-signer_name'); end if;
  if length(v_role) < 2 or length(v_role) > 80 then return jsonb_build_object('error', 'bad-signer_designation'); end if;
  if sig->>'type' = 'drawn' and public.sign_path_ok(sig->>'path') then
    v_sig := jsonb_build_object('type', 'drawn', 'path', sig->>'path');
  elsif sig->>'type' = 'typed' and length(v_text) between 2 and 80 then
    v_sig := jsonb_build_object('type', 'typed', 'text', v_text);
  else
    return jsonb_build_object('error', 'bad-signature');
  end if;
  return jsonb_build_object('signer', jsonb_build_object('name', v_name, 'designation', v_role), 'signature', v_sig);
end $$;
revoke all on function public.quote_sign_signer(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.careers_doc_answer(p_key text, p_doc uuid, p_view text, p_answer text, p_payload jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  d public.hiring_docs := public.careers_doc_of(p_key, p_doc);
  s public.hiring_doc_codes;
  p public.hiring_doc_pay;
  pl jsonb := coalesce(p_payload, '{}'::jsonb);
  v_name text := btrim(coalesce(pl->>'name', ''));
  v_id text := upper(btrim(coalesce(pl->>'id_no', '')));
  v_sig text := coalesce(pl->>'signature', '');
  v_at timestamptz := now();
  v_title text;
begin
  if d.id is null then return jsonb_build_object('error', 'not_found'); end if;
  s := public.careers_doc_view(d.id, p_view);
  if s.id is null then return jsonb_build_object('error', 'code-needed'); end if;
  select * into d from public.hiring_docs where id = d.id for update;
  if d.state <> 'sent' then return jsonb_build_object('error', 'answered'); end if;
  if d.reply_by <= now() then return jsonb_build_object('error', 'expired'); end if;
  v_title := case d.kind when 'offer' then 'Employment Offer' else 'Employment Contract' end;
  if p_answer = 'decline' then
    if d.kind <> 'offer' then return jsonb_build_object('error', 'bad-request'); end if;
    if char_length(coalesce(pl->>'note', '')) > 500 then return jsonb_build_object('error', 'too-long'); end if;
    update public.hiring_docs set state = 'declined', answered_at = v_at, decline_note = nullif(btrim(coalesce(pl->>'note', '')), ''),
      updated_at = now() where id = d.id;
    update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (d.candidate_id, 'Candidate page', 'candidate.document', d.serial || ' declined');
    perform public.hiring_tell_once(d.candidate_id, 'hiring.declined', 'A candidate declined an offer',
      v_title || ' ' || d.serial || coalesce(' for the position of ' || nullif(btrim(d.terms->>'position'), ''), '') ||
      '. Open the candidate to decide the next step.', 'hiring.declined:' || d.id);
    return jsonb_build_object('ok', true);
  end if;
  if coalesce(p_answer, '') not in ('accept', 'sign') or (p_answer = 'accept') <> (d.kind = 'offer') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if char_length(v_name) not between 2 and 120 then return jsonb_build_object('error', 'bad-name'); end if;
  if coalesce(pl->>'agree', '') <> 'true' then return jsonb_build_object('error', 'bad-agree'); end if;
  if d.kind = 'contract' then
    if v_id !~ '^([0-9]{6}-[0-9]{2}-[0-9]{4}|[A-Z0-9]{6,20})$' then return jsonb_build_object('error', 'bad-id'); end if;
    if not public.sign_path_ok(v_sig) then return jsonb_build_object('error', 'bad-signature'); end if;
  end if;
  select * into p from public.hiring_doc_pay where doc_id = d.id;
  update public.hiring_docs set state = 'signed', signed_at = v_at, answered_at = v_at,
    signed = jsonb_strip_nulls(jsonb_build_object('via', 'online', 'name', v_name,
      'id_no', case when d.kind = 'contract' then v_id end, 'signature', case when d.kind = 'contract' then v_sig end,
      'record', jsonb_build_object('at', v_at, 'email', s.email, 'ip', nullif(public.request_ip(), ''),
        'country', nullif(public.request_country(), ''), 'device', public.seal_device(pl->>'device'),
        'fingerprint', upper(left(encode(digest(d.serial || d.terms::text || coalesce(p.basic::text, '') || coalesce(p.probation::text, '') ||
          v_name || v_at::text, 'sha256'), 'hex'), 16))))),
    updated_at = now()
   where id = d.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (d.candidate_id, 'Candidate page', 'candidate.document', d.serial || case d.kind when 'offer' then ' accepted' else ' signed' end || ' on the candidate page');
  perform public.hiring_tell(d.candidate_id, 'hiring.signed', case d.kind when 'offer' then 'A candidate accepted an offer' else 'A candidate signed a contract' end,
    v_title || ' ' || d.serial || coalesce(' for the position of ' || nullif(btrim(d.terms->>'position'), ''), '') ||
    '. Open the candidate to confirm it.');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.careers_doc_answer(text, uuid, text, text, jsonb) from public;
grant execute on function public.careers_doc_answer(text, uuid, text, text, jsonb) to anon, authenticated;
-- END OF SECURITY LOWS H ----------------------------------------------------
select public.functions_tidy();
