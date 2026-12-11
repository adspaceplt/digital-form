-- ===========================================================================
-- MEETING MESSAGE TABLE DROPPED (audit 2, release 15.5b; QR, 2026-12-09;
-- applied for QR by the coordinator)
-- ===========================================================================
-- WHY: MEETING MESSAGE ON TEMPLATES (2026-12-11) copied the content
-- meeting's WhatsApp message into `templates` (`meeting.message`), and
-- `meeting_message_get` and `meeting_message_save` read and write the store;
-- nothing reads `meeting_message_template`.
--
-- WHAT IT CHANGES
--   * Refuses, dropping nothing, while a function names the table, or while
--     the table holds a message `templates` lacks.
--   * drop table public.meeting_message_template.
--   * A database with neither (a new company's, built from schema.sql once
--     the table is gone) is given the message's first version, the words the
--     table was seeded with since MEETING MESSAGE IN CHINESE.
--
-- ORDER: after 2026-12-11-meeting-message-on-templates.sql. No page reads
--   the table (never granted to one). Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the row, e.g.
--   select coalesce(json_agg(m), '[]') from public.meeting_message_template m;
--
-- ROLLBACK: recreate the table as MEETING MESSAGE made it (id int primary
--   key default 1 check (id = 1), body text not null, updated_at timestamptz
--   not null default now(), updated_by uuid references team_members on
--   delete set null; RLS on; revoke all from public, anon, authenticated)
--   and insert the row kept above. The readers do not need it.
-- ===========================================================================

-- MEETING MESSAGE TABLE DROPPED ----------------------------------------------

do $$
declare
  v text;
begin
  select string_agg(p.proname, ' ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.prosrc ~* 'public\.meeting_message_template\M'
     and p.prosrc !~* 'to_regclass\(''public\.meeting_message_template''\)';
  if v is not null then raise exception 'still reading meeting_message_template: % (run 2026-12-11-meeting-message-on-templates.sql first)', v; end if;
  if to_regclass('public.meeting_message_template') is not null then
    execute $q$select case when exists (select 1 from public.meeting_message_template)
        and not exists (select 1 from public.templates x where x.key = 'meeting.message' and x.language = 'en') then 'missing' end$q$ into v;
    if v is not null then raise exception 'the meeting message is not in templates yet (run 2026-12-11-meeting-message-on-templates.sql first)'; end if;
  end if;
end $$;

drop table if exists public.meeting_message_template;

insert into public.templates (key, kind, language, version, subject, body, status, effective_from, published_at)
select 'meeting.message', 'meeting', 'en', 1, '',
       E'Meeting Schedule {meeting}\n\nDate 日期: {date}\nTime 时间: {time}\n\nMeeting Agenda 议程:\n•  {month} Content Discussion 内容讨论\n\nChannel 会议方式:\n{channel}\nLink 链接: {link}',
       'live', (now() at time zone public.agency_tz())::date, now()
 where not exists (select 1 from public.templates x where x.key = 'meeting.message' and x.language = 'en');

-- END OF MEETING MESSAGE TABLE DROPPED ---------------------------------------

select public.functions_tidy();
