-- ===========================================================================
-- CANDIDATE EMAILS ON TEMPLATES (audit 2, release 13.4; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, the old
-- tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The sixteen candidate emails are copied once into `templates` as
--     `candidate.<kind>`, kind `candidate`, English, version 1, live from
--     the day each was last saved.
--   * Each email's send switch (`on_send`) stays in `hiring_email_templates`
--     until r16, with the row's last saved time and author; its subject and
--     body are read by nothing.
--   * `hiring_email_templates_get()` answers the same keys, the words from
--     the version in force today.
--   * `hiring_email_templates_save(jsonb)` keeps every refusal and checks
--     every row before it writes any; changed words add the next version,
--     live today; a switch is written where it was.
--   * `hiring_mail_gate(text[])`, which hiring-mail calls as the service
--     role, reads the version in force through `template_in_force` (never
--     `template_render`, which refuses a caller with no colleague). No
--     function is redeployed.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates and Hiring read the same keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- CANDIDATE EMAILS ON TEMPLATES ----------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select 'candidate.' || s.kind, 'candidate', 'en', 1, s.subject, s.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.hiring_email_templates s
 where not exists (select 1 from public.templates x where x.key = 'candidate.' || s.kind);

create or replace function public.hiring_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', t.kind, 'on', t.on_send, 'subject', w.subject, 'body', w.body, 'version', w.version,
      'updated_at', t.updated_at, 'updated_by', m.name)
      order by array_position(array['invite', 'confirm', 'rescheduled', 'cancelled', 'held', 'moved', 'pool', 'not', 'missed', 'doc', 'doc_again', 'confirmed', 'expired',
        'screen', 'screen_reminder', 'screen_expired'], t.kind))
      from public.hiring_email_templates t
      cross join lateral public.template_in_force('candidate.' || t.kind, 'en', (now() at time zone public.agency_tz())::date) w
      left join public.team_members m on m.id = t.updated_by
     where w.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.hiring_email_templates_get() from public, anon;
grant execute on function public.hiring_email_templates_get() to authenticated;

create or replace function public.hiring_email_templates_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  x       jsonb;
  t       public.hiring_email_templates;
  w       public.templates;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_on    boolean;
  v_s     text;
  v_b     text;
  v_bad   jsonb;
  v_moved text[] := '{}';
  v_word  text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- Every row is checked before any is written: a refusal saves none
  -- (review 2026-11-24: rows before it stood saved and unrecorded).
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind' for update;
    if t.kind is null then return jsonb_build_object('error', 'bad-request'); end if;
    if length(btrim(coalesce(x->>'subject', ''))) < 3 or length(x->>'subject') > 200 then
      return jsonb_build_object('error', 'bad-subject', 'kind', t.kind);
    end if;
    if length(btrim(coalesce(x->>'body', ''))) < 10 or length(x->>'body') > 5000 then
      return jsonb_build_object('error', 'bad-body', 'kind', t.kind);
    end if;
    v_bad := public.template_check(coalesce(x->>'subject', '') || ' ' || coalesce(x->>'body', ''), 'candidate');
    if v_bad is not null then return v_bad || jsonb_build_object('kind', t.kind); end if;
    perform pg_advisory_xact_lock(hashtext('templates:candidate.' || t.kind));
    w := public.template_in_force('candidate.' || t.kind, 'en', v_today);
    if w.id is null then return jsonb_build_object('error', 'bad-request'); end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind';
    -- The wording in force today (CANDIDATE EMAILS ON TEMPLATES, 2026-12-10).
    w := public.template_in_force('candidate.' || t.kind, 'en', v_today);
    v_on := coalesce((x->>'on')::boolean, true);
    v_s := public.template_agency_fields(btrim(x->>'subject'));
    v_b := public.template_agency_fields(btrim(x->>'body'));
    if (t.on_send, w.subject, w.body) is distinct from (v_on, v_s, v_b) then
      v_word := case t.kind when 'invite' then 'Interview invitation' when 'confirm' then 'Interview confirmed'
        when 'rescheduled' then 'Interview time changed'
        when 'cancelled' then 'Interview cancelled' when 'held' then 'Thank you for your interview'
        when 'moved' then 'Decision date changed' when 'pool' then 'Talent pool' when 'not' then 'Application unsuccessful'
        when 'missed' then 'Interview missed'
        when 'doc' then 'Employment document' when 'doc_again' then 'Employment document sent again'
        when 'confirmed' then 'Document confirmed' when 'screen' then 'Voice screening invitation'
        when 'screen_reminder' then 'Voice screening reminder' when 'screen_expired' then 'Voice screening closed'
        else 'Document expired' end;
      v_moved := v_moved || (v_word ||
        case when t.on_send is distinct from v_on
             then ': ' || case when t.on_send then 'Sent → Not sent' else 'Not sent → Sent' end
             else ': wording changed' end);
      if (w.subject, w.body) is distinct from (v_s, v_b) then
        insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                      created_by_id, published_by_id, published_at)
        values (w.key, 'candidate', 'en',
                (select coalesce(max(y.version), 0) + 1 from public.templates y where y.key = w.key and y.language = 'en'),
                v_s, v_b, 'live', v_today, me.id, me.id, now());
      end if;
      update public.hiring_email_templates y set on_send = v_on, updated_at = now(), updated_by = me.id where y.kind = t.kind;
    end if;
  end loop;
  if cardinality(v_moved) > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Candidate emails', array_to_string(v_moved, ' · '));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_email_templates_save(jsonb) from public, anon;
grant execute on function public.hiring_email_templates_save(jsonb) to authenticated;

create or replace function public.hiring_mail_gate(p_kinds text[])
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (public.is_team() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then jsonb_build_object('error', 'denied')
    when not public.module_on('hiring') then jsonb_build_object('error', 'module-off')
    else jsonb_build_object('ok', true, 'auto', public.auto_send_on('email'),
      'hand', case when public.is_team() then public.send_ok('email') else false end,
      'tpl', coalesce((select jsonb_object_agg(t.kind, jsonb_build_object('on', t.on_send, 'subject', w.subject, 'body', w.body))
        from public.hiring_email_templates t
        cross join lateral public.template_in_force('candidate.' || t.kind, 'en', (now() at time zone public.agency_tz())::date) w
       where t.kind = any (coalesce(p_kinds, '{}'::text[])) and w.id is not null), '{}'::jsonb)) end
$$;
revoke all on function public.hiring_mail_gate(text[]) from public, anon;
grant execute on function public.hiring_mail_gate(text[]) to authenticated, service_role;

-- END OF CANDIDATE EMAILS ON TEMPLATES ---------------------------------------

select public.functions_tidy();
