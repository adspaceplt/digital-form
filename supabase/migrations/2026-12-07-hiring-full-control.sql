-- ============================================================================
-- HIRING AT EDIT AND AT MANAGE (2026-12-07)
-- ============================================================================
-- WHY (QR, 2026-12-07: "leads no salary"). Since 2026-12-07-hiring-job.sql
-- the Leads of Creative, Marketing and Sales hold Hiring at Edit, and Edit
-- was everything HR does, an offer's and a contract's salary included.
-- Hiring now has two levels:
--   * Edit: candidates and their interviews (add, edit, the link, stages
--     and decisions, interviews, scorecards, voice screening, people on a
--     candidate, Remove), never an offer, a contract, the salary, the
--     hire or onboarding;
--   * Manage: everything HR does, as Edit did before.
-- Withheld in each function, never only on the page.
-- LAYERS (DESIGN.md §7): identity (the candidate and the colleague by id);
-- no new table, column or word in the database.
--
-- WHAT
--   * hiring_hr() (the caller holds team.hiring at Manage),
--     hiring_role_hr(candidate) (hiring_role, Edit read `edit`) and
--     hiring_offer_is(member) (told of an offer's answer at Manage).
--   * Every offer, contract, salary, hire and onboarding function asks
--     Manage: hiring_docs_of, hiring_doc_save, _withdraw, _seal, _replace,
--     _delete, _record, _send, _send_back, _mark, _mail_prepare,
--     _mail_done, hiring_confirmed_mail_prepare, _done, hiring_doc_wording,
--     hiring_hire_state, hiring_doc_confirm, hiring_doc_void,
--     hiring_unlock, hiring_pay_check (so hiring_doc_pay_get, _set and
--     hiring_doc_signed), hiring_make_colleague, onboarding_may.
--   * hiring_get answers `hr` and, at Edit, a history without the
--     documents and the hire; hiring_list answers `hr`; hiring_row and
--     hiring_waiting give an offer's or contract's answer (Offer accepted,
--     Contract signed, Offer declined) to Manage alone; hiring_file_ok
--     keeps an offer's and a contract's files (signed scan, stamp, sealed
--     copy) from Edit; hiring_tell and hiring_tell_once tell an offer's
--     answer and expiry to Manage.
--   * access_job_keys: hiring at Manage writes team.hiring manage;
--     access_cell_set and team_member_exception_set offer Hiring None,
--     Edit or Manage.
--   * First run: every cell holding Hiring at Edit with People at Edit or
--     Manage (HR, Management) takes Hiring at Manage, an exception the
--     same; every colleague's allowed_of, every key at View, Edit and
--     Manage, is compared with what it was, the one difference allowed
--     team.hiring at Manage for a colleague who held Hiring and HR letters
--     at Edit; any other undoes the whole file (hiring-moved). A second
--     run restates the functions alone.
--
-- ORDER: this file, then the pages. In between, an open tab at Edit still
-- draws the Offer tab, which reads Could not load (`denied`); Make
-- colleague and the salary refuse the same. After the pages, Edit draws no
-- Offer tab and the grid offers Manage.
--
-- ROLLBACK (Hiring Edit as everything HR does again):
--   update public.access_job_keys set keys = '{"team.hiring": "work"}'::jsonb where job = 'hiring' and level = 'manage';
--   update public.access_grid set jobs = jobs || '{"hiring": "work"}'::jsonb where jobs ->> 'hiring' = 'manage';
--   update public.team_members set access_plus = access_plus || '{"hiring": "work"}'::jsonb where access_plus ->> 'hiring' = 'manage';
--   update public.team_roles r set jobs = g.jobs, access = public.access_compose(g.jobs) from public.access_grid g where r.jobs is not null and not coalesce(r.is_admin, false) and r.department = g.department and r.level = g.level;
--   update public.team_members set access_plus = access_plus where access_plus <> '{}'::jsonb;
--   then every function restated here from `git show 7fbdf0e:supabase/schema.sql`,
--   and hiring_hr, hiring_role_hr and hiring_offer_is dropped.
-- ============================================================================


/* Whether the caller is HR: Hiring (`team.hiring`) at Manage, as
   `ops_granted` answers it (an admin by itself). Offers, contracts,
   salary, the hire and onboarding ask it. */
create or replace function public.hiring_hr()
returns boolean language sql stable security definer set search_path = public as $$
  select public.ops_granted('team.hiring', 'manage')
$$;
revoke all on function public.hiring_hr() from public, anon, authenticated;

/* `hiring_role` for an offer's, a contract's, the salary's and the hire's
   functions: Hiring at Edit reads `edit`, never `admin`, so each answers
   it `denied`. */
create or replace function public.hiring_role_hr(p_candidate uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when r = 'admin' and not public.hiring_hr() then 'edit' else r end
    from (select public.hiring_role(p_candidate) r) x
$$;
revoke all on function public.hiring_role_hr(uuid) from public, anon, authenticated;

/* Whether a colleague is told of an offer's or contract's answer or its
   expiry: Hiring at Manage, as `hiring_hr_is` reads Edit. */
create or replace function public.hiring_offer_is(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members t
                  where t.id = p_member and t.active and t.removed_at is null and not t.system
                    and (t.access_until is null or t.is_admin or t.role = 'admin'
                         or public.team_access_ends(t.access_until, t.access_until_time) > now())
                    and (t.is_admin or t.role = 'admin'
                         or public.level_rank(t.access ->> 'team.hiring') >= public.level_rank('manage')));
$$;
revoke all on function public.hiring_offer_is(uuid) from public, anon, authenticated;


/* Offers, contracts, salary, the hire and onboarding: Hiring at Manage
   (`hiring_role_hr` reads Edit as `edit`, which each refuses `denied`). */

create or replace function public.hiring_docs_of(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.hiring_role_hr(p_id);
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(public.hiring_doc_row(d) order by d.made_at desc)
    from public.hiring_docs d where d.candidate_id = p_id), '[]'::jsonb));
end $$;
grant execute on function public.hiring_docs_of(uuid) to authenticated;


create or replace function public.hiring_doc_save(p_candidate uuid, p_doc uuid, p_kind text, p_terms jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_role text := public.hiring_role_hr(p_candidate);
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
grant execute on function public.hiring_doc_save(uuid, uuid, text, jsonb, timestamptz) to authenticated;


create or replace function public.hiring_doc_withdraw(p_doc uuid, p_restore boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_withdraw(uuid, boolean) to authenticated;


create or replace function public.hiring_doc_seal(p_doc uuid, p_path text, p_sha text, p_pages_sha text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_seal(uuid, text, text, text) to authenticated;


create or replace function public.hiring_doc_replace(p_doc uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; n public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state not in ('sent', 'withdrawn', 'declined', 'signed') then return jsonb_build_object('error', 'bad-state'); end if;
  if exists (select 1 from public.hiring_docs x where x.replaces = d.id and x.state = 'draft') then return jsonb_build_object('error', 'exists'); end if;
  insert into public.hiring_docs (candidate_id, kind, terms, replaces, made_by)
  values (d.candidate_id, d.kind, d.terms, d.id, me.id) returning * into n;
  perform public.hiring_log(d.candidate_id, 'candidate.document', 'Replacement for ' || d.serial || ' drafted');
  return jsonb_build_object('ok', true, 'row', public.hiring_doc_row(n));
end $$;
grant execute on function public.hiring_doc_replace(uuid) to authenticated;


create or replace function public.hiring_doc_delete(p_doc uuid, p_serial text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('ok', true, 'same', true); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if d.state = 'draft' then
    if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  elsif d.state = 'void' then
    if not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
    if btrim(coalesce(p_serial, '')) <> d.serial then return jsonb_build_object('error', 'bad-serial'); end if;
  else
    return jsonb_build_object('error', 'bad-state');
  end if;
  delete from public.hiring_docs where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', coalesce(d.serial, case d.kind when 'offer' then 'Employment Offer draft' else 'Employment Contract draft' end) || ' deleted');
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_doc_delete(uuid, text) to authenticated;


create or replace function public.hiring_doc_record(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d public.hiring_docs; c public.hiring_candidates; v_role text; v_steps jsonb;
  h jsonb;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_record(uuid) to authenticated;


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
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_send(uuid) to authenticated;


create or replace function public.hiring_doc_send_back(p_doc uuid, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_send_back(uuid, text) to authenticated;


create or replace function public.hiring_doc_mark(p_doc uuid, p_route text, p_on date, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d public.hiring_docs; v_role text;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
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
grant execute on function public.hiring_doc_mark(uuid, text, date, text) to authenticated;


create or replace function public.hiring_doc_mail_prepare(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; c public.hiring_candidates; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'sent' then return jsonb_build_object('error', 'not-sent'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('id', d.id, 'kind', 'doc', 'doc', d.kind, 'ref', d.serial, 'to', c.email, 'name', c.name,
    'position', d.terms->>'position', 'key', c.link_key, 'reply_by', public.hiring_when(d.reply_by),
    'returned', d.returned_note is not null, 'returned_note', d.returned_note, 'sent_key', extract(epoch from coalesce(d.returned_at, d.sent_at))::bigint,
    'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.hiring_doc_mail_prepare(uuid) from public, anon;
grant execute on function public.hiring_doc_mail_prepare(uuid) to authenticated;
grant execute on function public.hiring_doc_mail_prepare(uuid) to service_role;


create or replace function public.hiring_doc_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set mail = p_status, mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_doc_mail_done(uuid, text, text) to authenticated;


create or replace function public.hiring_confirmed_mail_prepare(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs; c public.hiring_candidates; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'confirmed' then return jsonb_build_object('error', 'not-confirmed'); end if;
  select * into c from public.hiring_candidates where id = d.candidate_id;
  if c.removed_at is not null or c.link_key is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('id', d.id, 'kind', 'confirmed', 'doc', d.kind, 'ref', d.serial, 'to', c.email, 'name', c.name,
    'position', d.terms->>'position', 'key', c.link_key, 'sender', me.name, 'system', coalesce(me.system, false));
end $$;
revoke all on function public.hiring_confirmed_mail_prepare(uuid) from public, anon;
grant execute on function public.hiring_confirmed_mail_prepare(uuid) to authenticated;


create or replace function public.hiring_confirmed_mail_done(p_doc uuid, p_status text, p_error text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs; v_role text;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_status, '') not in ('sent', 'failed', 'unknown') then return jsonb_build_object('error', 'bad-request'); end if;
  update public.hiring_docs set confirm_mail = p_status, confirm_mail_at = now() where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.email', 'Confirmation of ' || case d.kind when 'offer' then 'Employment Offer ' else 'Employment Contract ' end || d.serial || case p_status when 'sent' then ' emailed to the candidate.'
    when 'unknown' then ' sent to the candidate, but its delivery could not be verified.'
    else ' could not be emailed to the candidate.' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_confirmed_mail_done(uuid, text, text) from public, anon;
grant execute on function public.hiring_confirmed_mail_done(uuid, text, text) to authenticated;


create or replace function public.hiring_doc_wording(p_doc uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d public.hiring_docs; v_role text; v_at date;
begin
  select * into d from public.hiring_docs where id = p_doc;
  if d.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null or v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  v_at := (coalesce(d.sent_at, now()) at time zone public.agency_tz())::date;
  return jsonb_build_object('ok', true, 'at', v_at, 'wording', public.hr_wording(v_at));
end $$;
revoke all on function public.hiring_doc_wording(uuid) from public, anon;
grant execute on function public.hiring_doc_wording(uuid) to authenticated;


create or replace function public.hiring_hire_state(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_role text := public.hiring_role_hr(p_id);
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
    'may', public.ops_granted('team.hiring', 'manage') and public.allowed('team', 'manage'),
    'terms', case when ctr.id is not null then jsonb_strip_nulls(jsonb_build_object('position', ctr.terms->>'position',
      'start', ctr.terms->>'start', 'type', ctr.terms->>'type')) end);
end $$;
revoke all on function public.hiring_hire_state(uuid) from public, anon;
grant execute on function public.hiring_hire_state(uuid) to authenticated;


create or replace function public.hiring_doc_confirm(p_doc uuid, p_stamp_no text, p_stamp_path text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  if public.hiring_role(d.candidate_id) is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if d.state <> 'signed' then return jsonb_build_object('error', 'not-signed'); end if;
  if nullif(btrim(coalesce(p_stamp_no, '')), '') is not null and btrim(p_stamp_no) !~ '^[A-Za-z0-9/\-]{4,40}$' then
    return jsonb_build_object('error', 'bad-stamp');
  end if;
  if nullif(p_stamp_path, '') is not null and p_stamp_path !~ ('^' || d.candidate_id::text || '/[0-9]{10,16}-[A-Za-z0-9._ -]{1,120}\.pdf$') then
    return jsonb_build_object('error', 'bad-file');
  end if;
  update public.hiring_docs set state = 'confirmed', confirmed_by = me.id, confirmed_at = now(),
    stamp_no = nullif(btrim(coalesce(p_stamp_no, '')), ''), stamp_path = nullif(p_stamp_path, ''), updated_at = now()
   where id = d.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' confirmed' ||
    case when nullif(btrim(coalesce(p_stamp_no, '')), '') is not null then ' · stamped' else '' end);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_doc_confirm(uuid, text, text) to authenticated;


create or replace function public.hiring_doc_void(p_doc uuid, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); d public.hiring_docs;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  if public.hiring_role(d.candidate_id) is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if d.state in ('draft', 'void') then return jsonb_build_object('error', 'bad-state'); end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 2 and 500 then return jsonb_build_object('error', 'bad-note'); end if;
  update public.hiring_docs set state = 'void', void_note = btrim(p_note), voided_at = now(), voided_by = me.name, updated_at = now()
   where id = d.id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || ' voided: ' || btrim(p_note));
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_doc_void(uuid, text) to authenticated;


create or replace function public.hiring_unlock(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.team_members; h text; a public.perf_attempts; tok text; f integer;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select value into h from public.app_secrets where key = 'perf_code';
  if coalesce(h, '') = '' then return jsonb_build_object('error', 'no-code'); end if;
  insert into public.perf_attempts (team_member_id, failures) values (m.id, 0)
  on conflict (team_member_id) do nothing;
  select * into a from public.perf_attempts where team_member_id = m.id for update;
  if a.locked_until > now() then
    return jsonb_build_object('error', 'locked', 'until', a.locked_until);
  end if;
  if crypt(coalesce(p_code, ''), h) <> h then
    f := case when a.locked_until is not null then 1 else coalesce(a.failures, 0) + 1 end;
    update public.perf_attempts set failures = f,
           locked_until = case when f >= 5 then now() + interval '15 minutes' end
     where team_member_id = m.id;
    perform public.perf_log(null, null, 'unlock_failed', jsonb_build_object('failures', f));
    if f >= 5 then
      return jsonb_build_object('error', 'locked', 'until', now() + interval '15 minutes');
    end if;
    return jsonb_build_object('error', 'wrong-code', 'left', 5 - f);
  end if;
  update public.perf_attempts set failures = 0, locked_until = null where team_member_id = m.id;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.perf_unlocks (token_hash, team_member_id, expires_at)
  values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), m.id, now() + interval '15 minutes');
  perform public.perf_log(null, null, 'unlocked', '{}'::jsonb);
  return jsonb_build_object('token', tok, 'expires_at', now() + interval '15 minutes');
end $$;
revoke all on function public.hiring_unlock(text) from public, anon;
grant execute on function public.hiring_unlock(text) to authenticated;


create or replace function public.hiring_pay_check(p_token text)
returns text
language plpgsql security definer set search_path = public as $$
declare m public.team_members; n integer;
begin
  m := public.ops_me();
  if m.id is null then return 'not-team'; end if;
  if not public.ops_granted('team.hiring', 'manage') then return 'denied'; end if;
  if not public.perf_code_set() then return 'no-code'; end if;
  update public.perf_unlocks set expires_at = now() + interval '15 minutes'
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
     and team_member_id = m.id and expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then return 'code-needed'; end if;
  return null;
end $$;
revoke all on function public.hiring_pay_check(text) from public, anon, authenticated;


create or replace function public.hiring_make_colleague(p_id uuid, p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  ctr public.hiring_docs;
  v jsonb := coalesce(p_values, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v->>'email', '')));
  v_role text := btrim(coalesce(v->>'role', ''));
  v_staff text := upper(btrim(coalesce(v->>'staff_code', '')));
  v_dept text := btrim(coalesce(v->>'department', ''));
  v_pos text := btrim(coalesce(v->>'designation', ''));
  v_day date;
  v_dm uuid;
  v_mobile text;
  v_type text;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  /* A sign-in is made as Add member makes one: Team Full Access too. */
  if not public.allowed('team', 'manage') then return jsonb_build_object('error', 'team-access'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.member_id is not null then return jsonb_build_object('ok', true, 'id', c.member_id, 'again', true); end if;
  select * into ctr from public.hiring_docs where candidate_id = c.id and kind = 'contract' and state = 'confirmed'
   order by confirmed_at desc limit 1;
  if ctr.id is null or not exists (select 1 from public.hiring_docs d where d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed') then
    return jsonb_build_object('error', 'not-ready');
  end if;
  begin
    v_day := nullif(v->>'first_day', '')::date;
    v_dm := nullif(v->>'dm', '')::uuid;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  if char_length(v_email) not between 5 and 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if not exists (select 1 from public.team_roles r where r.slug = v_role) then return jsonb_build_object('error', 'bad-role'); end if;
  if v_staff !~ '^[A-Z0-9]{3,8}$' then return jsonb_build_object('error', 'bad-staff'); end if;
  if not exists (select 1 from public.departments d where d.key = v_dept and d.active) then return jsonb_build_object('error', 'bad-department'); end if;
  if char_length(v_pos) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  if v_day is null or v_day < date '2023-08-14' or v_day > date '2099-12-31' then return jsonb_build_object('error', 'bad-day'); end if;
  if v_dm is null or not exists (select 1 from public.team_members t where t.id = v_dm and t.active) then return jsonb_build_object('error', 'bad-dm'); end if;
  if exists (select 1 from public.team_members t where lower(t.email) = v_email and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'email');
  end if;
  if exists (select 1 from public.team_members t where t.staff_code = v_staff and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'staff_code');
  end if;
  if exists (select 1 from public.team_members t where lower(t.name) = lower(c.name) and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'name');
  end if;
  v_mobile := case when char_length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) between 8 and 15 then btrim(c.phone) end;
  begin
    insert into public.team_members (name, email, role, staff_code, designation, department, mobile, active)
    values (c.name, v_email, v_role, v_staff, v_pos, v_dept, v_mobile, true)
    returning id into v_id;
  exception
    when unique_violation then return jsonb_build_object('error', 'taken');
    when raise_exception or insufficient_privilege then return jsonb_build_object('error', 'refused', 'reason', sqlerrm);
  end;
  v_type := ctr.terms->>'type';
  insert into public.personnel_records (team_member_id, join_date, employee_status, employee_type, probation_months,
                                        contract_end, superior_id, updated_by)
  values (v_id, v_day,
    case v_type when 'permanent' then 'Permanent' when 'contract' then 'Contract' when 'intern' then 'Interns' when 'part_time' then 'Part time' end,
    case v_type when 'permanent' then 'FT' when 'part_time' then 'PT' else 'CT' end,
    coalesce(nullif(ctr.terms->>'probation_months', '')::int, 0),
    nullif(ctr.terms->>'end', '')::date, v_dm, me.id)
  on conflict (team_member_id) do nothing;
  insert into public.team_welcome (member_id, first_day, dm_id, made_by) values (v_id, v_day, v_dm, me.id)
  on conflict (member_id) do nothing;
  insert into public.team_onboarding (member_id) values (v_id) on conflict (member_id) do nothing;
  update public.hiring_candidates set stage = 'hired', member_id = v_id, hired_at = now(), last_step_at = now(), updated_at = now()
   where id = c.id;
  perform public.hiring_log(c.id, 'candidate.hired', v_staff || ' · first day ' || public.register_day(v_day));
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.added', c.name, v_email || ' · ' || coalesce((select r.name from public.team_roles r where r.slug = v_role), v_role)
    || ' · made from a candidate');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.hiring_make_colleague(uuid, jsonb) from public, anon;
grant execute on function public.hiring_make_colleague(uuid, jsonb) to authenticated;


create or replace function public.onboarding_may()
returns boolean language sql stable security definer set search_path = public as $$
  select public.ops_granted('team.personnel', 'work') or public.ops_granted('team.hiring', 'manage')
$$;
revoke all on function public.onboarding_may() from public, anon, authenticated;


/* A candidate's step: an offer's or contract's answer HR's alone (Hiring
   at Manage); Hiring at Edit, as an Owner, the times chosen or asked for. */
create or replace function public.hiring_row(c public.hiring_candidates, p_role text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'position', c.position, 'source', c.source, 'stage', c.stage,
    'created_at', c.created_at, 'request_ref', c.request_ref, 'last_step_at', c.last_step_at, 'removed_at', c.removed_at, 'role', p_role,
    'owners', coalesce((select jsonb_agg(t.name order by t.name) from public.hiring_people p
                         join public.team_members t on t.id = p.team_member_id
                        where p.candidate_id = c.id and p.role = 'owner'), '[]'::jsonb))
    || coalesce((select jsonb_build_object('step', s->>'step', 'step_at', s->'at') from public.hiring_step(c.id) s
                  where s is not null
                    and ((p_role = 'admin' and (public.hiring_hr() or s->>'step' in ('picked', 'none')))
                         or (p_role = 'owner' and s->>'step' in ('picked', 'none')))), '{}'::jsonb);
$$;
revoke all on function public.hiring_row(public.hiring_candidates, text) from public, anon, authenticated;


create or replace function public.hiring_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_admin boolean := public.ops_granted('team.hiring', 'work');
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'admin', v_admin, 'hr', public.hiring_hr(), 'rows', coalesce((
    select jsonb_agg(public.hiring_row(c, case when v_admin then 'admin' else p.role end) order by c.created_at desc)
      from public.hiring_candidates c
      left join public.hiring_people p on p.candidate_id = c.id and p.team_member_id = me.id
     where (v_admin or (p.role is not null and c.removed_at is null))), '[]'::jsonb));
end $$;
grant execute on function public.hiring_list() to authenticated;


create or replace function public.hiring_waiting()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_admin boolean := public.ops_granted('team.hiring', 'work');
  v_hr boolean := public.hiring_hr();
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
       and (v_hr or ((v_admin or w.own) and w.s->>'step' in ('picked', 'none')))), '[]'::jsonb));
end $$;
revoke all on function public.hiring_waiting() from public, anon;
grant execute on function public.hiring_waiting() to authenticated;


create or replace function public.hiring_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.hiring_candidates;
  v_role text := public.hiring_role(p_id);
  v_hr boolean := public.hiring_hr();
  v_days int := coalesce(public.app_setting('hiring_link_days', (now() at time zone public.agency_tz())::date)::int, 30);
begin
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'role', v_role, 'hr', v_role = 'admin' and v_hr,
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
                                   /* The history: HR whole; Hiring at Edit without the
                                      documents and the hire; the Owner without the link
                                      too; an Interviewer none (2026-11-29, 2026-12-07). */
                                   and ((v_role = 'admin' and v_hr) or (v_role in ('admin', 'owner')
                                     and e.action not in ('candidate.document', 'candidate.hired')
                                     and (v_role = 'admin' or e.action <> 'candidate.link')
                                     and e.mail_kind is distinct from 'hiring_expired'
                                     and not (e.action = 'candidate.email'
                                              and e.detail ~ '^(Employment (Offer|Contract)|Confirmation of|Expiry notice)')))
                                 order by e.created_at desc limit 100) e), '[]'::jsonb));
end $$;
grant execute on function public.hiring_get(uuid) to authenticated;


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
  /* HR every file; Hiring at Edit every file but an offer's or a
     contract's (2026-12-07); the Owner and the Interviewer read the CV
     alone (2026-11-29). */
  if v_role = 'admin' then
    return public.hiring_hr()
        or (p_name not like v_id::text || '/sealed-%'
            and not exists (select 1 from public.hiring_docs x
                             where x.candidate_id = v_id and p_name in (x.seal_path, x.stamp_path, x.signed ->> 'path')));
  end if;
  return not coalesce(p_write, false)
     and exists (select 1 from public.hiring_candidates c where c.id = v_id and c.cv_path = p_name);
end $$;
revoke all on function public.hiring_file_ok(text, boolean) from public, anon;
grant execute on function public.hiring_file_ok(text, boolean) to authenticated;


create or replace function public.hiring_tell(p_candidate uuid, p_kind text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  insert into public.ops_notifications (team_member_id, kind, title, body, link)
  select t.id, p_kind, p_title, p_body, 'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=hiring&candidate=' || p_candidate
    from public.team_members t
   where t.active and t.removed_at is null and not t.system and (me.id is null or t.id <> me.id)
     /* An offer's or contract's answer and its expiry reach Hiring at
        Manage; the talent pool's answer Hiring at Edit; a decision date's
        reminder Hiring at Edit and the Owners; every other step the
        candidate's Owners (2026-11-29, 2026-12-07). */
     and case when p_kind in ('hiring.signed', 'hiring.declined', 'hiring.doc_expired') then public.hiring_offer_is(t.id)
              when p_kind = 'hiring.pool' then public.hiring_hr_is(t.id)
              when p_kind like 'hiring.decide\_%' then public.hiring_hr_is(t.id) or exists (select 1 from public.hiring_people p
                where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner')
              else exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner') end;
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
     /* An offer's or contract's answer and its expiry reach Hiring at
        Manage; the talent pool's answer Hiring at Edit; a decision date's
        reminder Hiring at Edit and the Owners; every other step the
        candidate's Owners (2026-11-29, 2026-12-07). */
     and case when p_kind in ('hiring.signed', 'hiring.declined', 'hiring.doc_expired') then public.hiring_offer_is(t.id)
              when p_kind = 'hiring.pool' then public.hiring_hr_is(t.id)
              when p_kind like 'hiring.decide\_%' then public.hiring_hr_is(t.id) or exists (select 1 from public.hiring_people p
                where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner')
              else exists (select 1 from public.hiring_people p where p.candidate_id = p_candidate and p.team_member_id = t.id and p.role = 'owner') end
  on conflict (dedupe_key) do nothing;
end $$;
revoke all on function public.hiring_tell_once(uuid, text, text, text, text) from public, anon, authenticated;


/* Hiring is offered None, Edit or Manage. */
create or replace function public.access_cell_set(p_department text, p_level text, p_key text, p_value text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  g public.access_grid;
  v_jobs jsonb;
  v_was text;
  v_dept text;
  n int;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_level is null or p_level not in ('intern', 'executive', 'lead', 'director') then
    return jsonb_build_object('error', 'bad-level');
  end if;
  select d.name into v_dept from public.departments d where d.key = p_department;
  if v_dept is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_key in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
               'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    if p_value is null or p_value not in ('none', 'view', 'work', 'manage')
       or (p_key = 'settings' and p_value not in ('none', 'manage'))
       or (p_key = 'hiring' and p_value not in ('none', 'work', 'manage')) then
      return jsonb_build_object('error', 'bad-value');
    end if;
  elsif p_key in ('ai_on', 'email_on', 'whatsapp_on') then
    if p_value is null or p_value not in ('on', 'off') then return jsonb_build_object('error', 'bad-value'); end if;
  elsif p_key = 'client_scope' then
    if p_value is null or p_value not in ('all', 'own') then return jsonb_build_object('error', 'bad-value'); end if;
  else
    return jsonb_build_object('error', 'bad-key');
  end if;

  insert into public.access_grid (department, level, jobs)
  values (p_department, p_level,
          '{"clients": "none", "sales": "none", "content": "none", "reports": "none", "creators": "none", "documents": "none", "client_money": "none", "payments": "none", "people": "none", "hiring": "none", "assets": "none", "team_admin": "none", "settings": "none"}'::jsonb)
  on conflict (department, level) do nothing;
  select * into g from public.access_grid x where x.department = p_department and x.level = p_level for update;

  v_was := case p_key
    when 'ai_on' then case when g.ai_on then 'on' else 'off' end
    when 'email_on' then case when g.email_on then 'on' else 'off' end
    when 'whatsapp_on' then case when g.whatsapp_on then 'on' else 'off' end
    when 'client_scope' then g.client_scope
    else coalesce(g.jobs ->> p_key, 'none') end;
  if v_was = p_value then return jsonb_build_object('ok', true, 'same', true); end if;

  v_jobs := case when p_key in ('ai_on', 'email_on', 'whatsapp_on', 'client_scope') then g.jobs
                 else g.jobs || jsonb_build_object(p_key, p_value) end;
  begin
    update public.access_grid x
       set jobs = v_jobs,
           ai_on = case when p_key = 'ai_on' then p_value = 'on' else x.ai_on end,
           email_on = case when p_key = 'email_on' then p_value = 'on' else x.email_on end,
           whatsapp_on = case when p_key = 'whatsapp_on' then p_value = 'on' else x.whatsapp_on end,
           client_scope = case when p_key = 'client_scope' then p_value else x.client_scope end
     where x.department = p_department and x.level = p_level
    returning * into g;
    update public.team_roles r
       set jobs = g.jobs, ai_on = g.ai_on, email_on = g.email_on, whatsapp_on = g.whatsapp_on,
           client_scope = g.client_scope, access = public.access_compose(g.jobs),
           sensitive_on = coalesce(g.jobs ->> 'client_money', 'none') <> 'none'
                          or coalesce(g.jobs ->> 'payments', 'none') <> 'none',
           updated_at = now()
     where r.jobs is not null and r.department = p_department and r.level = p_level
       and not coalesce(r.is_admin, false);
    get diagnostics n = row_count;
  exception when others then
    if sqlerrm = 'scope-activity' then return jsonb_build_object('error', 'scope-activity'); end if;
    raise;
  end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.group_changed', v_dept || ' · ' || initcap(p_level),
          public.access_job_word(p_key) || ': ' || public.access_value_word(v_was) || ' → ' || public.access_value_word(p_value));
  return jsonb_build_object('ok', true, 'groups', n,
    'cell', jsonb_build_object('department', g.department, 'level', g.level, 'jobs', g.jobs, 'ai_on', g.ai_on,
                               'email_on', g.email_on, 'whatsapp_on', g.whatsapp_on, 'client_scope', g.client_scope));
end $$;
revoke all on function public.access_cell_set(text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_cell_set(text, text, text, text) to authenticated;


create or replace function public.team_member_exception_set(p_member uuid, p_job text, p_level text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.team_members;
  r public.team_roles;
  v_cell text;
  v_was text;
  v_plus jsonb;
begin
  if me.id is null or not public.allowed('admin') then return jsonb_build_object('error', 'admin-only'); end if;
  if p_job is null or p_job not in ('clients', 'sales', 'content', 'reports', 'creators', 'documents', 'client_money',
                                    'payments', 'people', 'hiring', 'assets', 'team_admin', 'settings') then
    return jsonb_build_object('error', 'bad-key');
  end if;
  if p_level is not null and (p_level not in ('none', 'view', 'work', 'manage')
                              or (p_job = 'settings' and p_level not in ('none', 'manage'))
                              or (p_job = 'hiring' and p_level not in ('none', 'work', 'manage'))) then
    return jsonb_build_object('error', 'bad-value');
  end if;
  select * into m from public.team_members x where x.id = p_member and x.removed_at is null for update;
  if m.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into r from public.team_roles x where x.slug = m.role;
  if r.jobs is null or coalesce(r.is_admin, false) then return jsonb_build_object('error', 'no-cell'); end if;
  v_cell := coalesce(r.jobs ->> p_job, 'none');
  v_was := m.access_plus ->> p_job;
  v_plus := case when p_level is null or p_level = v_cell then m.access_plus - p_job
                 else m.access_plus || jsonb_build_object(p_job, p_level) end;
  if v_plus = m.access_plus then return jsonb_build_object('ok', true, 'same', true); end if;
  /* Own clients only is never given with the Activity record, which is not
     scoped (team_roles_scope_guard holds the group; this the colleague). */
  if coalesce(r.client_scope, 'all') = 'own'
     and exists (select 1 from jsonb_each_text(public.access_compose(r.jobs || v_plus)) e
                  where (e.key = 'activity' or e.key like 'activity.%') and e.value <> 'none') then
    return jsonb_build_object('error', 'scope-activity');
  end if;
  update public.team_members x set access_plus = v_plus where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', m.name,
          'Exception: ' || public.access_job_word(p_job) || ': '
            || public.access_value_word(coalesce(v_was, v_cell)) || ' → '
            || public.access_value_word(coalesce(case when p_level = v_cell then null else p_level end, v_cell))
            || case when p_level is null or p_level = v_cell then ' (as their level)' else '' end);
  return jsonb_build_object('ok', true, 'access_plus', v_plus);
end $$;
revoke all on function public.team_member_exception_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_member_exception_set(uuid, text, text) to authenticated;


-- First run: Hiring at Manage writes `team.hiring` at Manage; every cell
-- and exception holding Hiring at Edit with People at Edit or Manage takes
-- Manage, so HR and Management keep every offer, contract and salary.
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_diff text;
begin
  if not exists (select 1 from public.access_job_keys where job = 'hiring') then return; end if;
  if exists (select 1 from public.access_job_keys where job = 'hiring' and level = 'manage'
                and keys ->> 'team.hiring' = 'manage') then return; end if;

  /* What every colleague is allowed today, every key at every level. */
  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_before
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;

  update public.access_job_keys set keys = '{"team.hiring": "manage"}'::jsonb where job = 'hiring' and level = 'manage';

  update public.access_grid
     set jobs = jobs || '{"hiring": "manage"}'::jsonb
   where jobs ->> 'hiring' = 'work' and coalesce(jobs ->> 'people', 'none') in ('work', 'manage');
  /* An exception giving Hiring at Edit to a colleague with People at Edit
     or Manage takes Manage; one now equal to its cell goes. */
  update public.team_members m
     set access_plus = case when coalesce(r.jobs ->> 'hiring', 'none') = 'manage' then m.access_plus - 'hiring'
                            else m.access_plus || '{"hiring": "manage"}'::jsonb end
    from public.team_roles r
   where r.slug = m.role and r.jobs is not null and m.access_plus ->> 'hiring' = 'work'
     and coalesce(m.access_plus ->> 'people', r.jobs ->> 'people', 'none') in ('work', 'manage');
  update public.team_roles r
     set jobs = g.jobs, access = public.access_compose(g.jobs), updated_at = now()
    from public.access_grid g
   where r.jobs is not null and not coalesce(r.is_admin, false)
     and r.department = g.department and r.level = g.level
     and r.jobs is distinct from g.jobs;
  /* A colleague with exceptions composes afresh (team_role_defaults). */
  update public.team_members m set access_plus = m.access_plus
   where m.access_plus <> '{}'::jsonb;

  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_after
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;
  /* The one difference allowed: Hiring at Manage, for a colleague who held
     Hiring and HR letters at Edit. */
  select string_agg(a.key, ', ') into v_diff
    from jsonb_each(v_after) a
   where (v_before -> a.key) is distinct from a.value
     and not (a.key like '%|team.hiring|manage' and a.value = 'true'::jsonb
              and v_before -> (split_part(a.key, '|', 1) || '|team.hiring|work') = 'true'::jsonb
              and v_before -> (split_part(a.key, '|', 1) || '|register.hr|work') = 'true'::jsonb);
  if v_diff is null then
    select string_agg(b.key, ', ') into v_diff from jsonb_each(v_before) b where not (v_after ? b.key);
  end if;
  if v_diff is not null then
    raise exception 'hiring-moved' using detail = left(v_diff, 2000);
  end if;
end $$;


select public.functions_tidy();
