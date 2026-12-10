-- ===========================================================================
-- MEETING MESSAGE ON TEMPLATES (audit 2, release 15.5; QR, 2026-12-09)
-- ===========================================================================
-- WHY: the content meeting's WhatsApp message stood in its own one-row
-- table (`meeting_message_template`) beside the one versioned store every
-- other wording uses, each save writing over the last.
--
-- WHAT IT CHANGES
--   * The message is copied once into `templates`, kind `meeting` (its
--     fields already `template_fields('meeting')`), key `meeting.message`,
--     English, version 1, live from the day it was last saved, by whom.
--   * `meeting_message_get()` answers the version in force (body, when and
--     by whom it was saved) as the table did; `meeting_message_save` keeps
--     every refusal (`denied`, `bad-body`, `no-date`, `unknown-field`) and
--     its entry, an unchanged save filing nothing, and writes the next
--     version, live from today. Each earlier version is kept.
--   * `meeting_message_template` stays, unread; it is dropped in its own
--     file after the snapshot.
--
-- ORDER: this file; the pages are unchanged (each payload is the same).
--   Safe to run twice (the copy runs only while the table stands, once).
-- ROLLBACK: restate `meeting_message_get` and `meeting_message_save` from
--   schema.sql's history (git show HEAD~1:supabase/schema.sql). A version
--   saved after this file is in `templates` alone: copy it back first,
--     update public.meeting_message_template m set body = t.body,
--            updated_at = t.published_at, updated_by = t.published_by_id
--       from public.template_in_force('meeting.message', 'en',
--              (now() at time zone public.agency_tz())::date) t where m.id = 1;
--   The copied rows are live and kept by `templates_guard`.
-- ===========================================================================

-- MEETING MESSAGE ON TEMPLATES -----------------------------------------------

do $mmt$
begin
  if to_regclass('public.meeting_message_template') is not null then
    execute $q$
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                    created_by_id, created_at, updated_at, published_by_id, published_at)
      select 'meeting.message', 'meeting', 'en', 1, '', m.body, 'live',
             least((m.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
             m.updated_by, m.updated_at, m.updated_at, m.updated_by, m.updated_at
        from public.meeting_message_template m
       where m.id = 1
         and not exists (select 1 from public.templates x where x.key = 'meeting.message' and x.language = 'en')
    $q$;
  end if;
end $mmt$;

create or replace function public.meeting_message_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t public.templates;
begin
  if not public.module_on('ops') then return jsonb_build_object('error', 'module-off'); end if;
  if (public.ops_me()).id is null then return jsonb_build_object('error', 'denied'); end if;
  t := public.template_in_force('meeting.message', 'en', (now() at time zone public.agency_tz())::date);
  return jsonb_build_object('ok', true, 'body', t.body, 'updated_at', t.published_at,
    'updated_by', (select m.name from public.team_members m where m.id = t.published_by_id));
end $$;
revoke all on function public.meeting_message_get() from public, anon;
grant execute on function public.meeting_message_get() to authenticated;

create or replace function public.meeting_message_save(p_body text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  t   public.templates;
  v_b text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_bad jsonb;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_b) < 2 or length(v_b) > 3000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*date\s*\}' then return jsonb_build_object('error', 'no-date'); end if;
  v_bad := public.template_check(v_b, 'meeting');
  if v_bad is not null then return v_bad; end if;
  perform pg_advisory_xact_lock(hashtext('templates:meeting.message'));
  t := public.template_in_force('meeting.message', 'en', v_today);
  if t.body is not distinct from v_b then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('meeting.message', 'meeting', 'en',
          coalesce((select max(x.version) from public.templates x where x.key = 'meeting.message' and x.language = 'en'), 0) + 1,
          '', v_b, 'live', v_today, me.id, me.id, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Meeting message', 'Message');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.meeting_message_save(text) from public, anon;
grant execute on function public.meeting_message_save(text) to authenticated;

-- END OF MEETING MESSAGE ON TEMPLATES ----------------------------------------

select public.functions_tidy();
