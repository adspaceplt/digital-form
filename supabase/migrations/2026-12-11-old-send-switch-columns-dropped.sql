-- ===========================================================================
-- OLD SEND SWITCH COLUMNS DROPPED (audit 2, release 16c, S3; QR, 2026-12-09;
-- approved by the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: ONE SWITCH PER SEND copied every send's switch into `send_switches`
-- and restated every reader and writer. Nothing reads the four columns.
--
-- WHAT: drop `hiring_email_templates.on_send`,
--   `creator_email_templates.on_send`, `creator_sheet_settings.on_send` and
--   `wa_templates.active`.
--
-- ORDER: after 2026-12-11-one-switch-per-send.sql. Refuses (dropping
--   nothing) while any send has no `send_switches` row.
--   Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the four columns, e.g.
--   select json_build_object(
--     'hiring', (select json_object_agg(kind, on_send) from public.hiring_email_templates),
--     'creator', (select json_object_agg(purpose, on_send) from public.creator_email_templates),
--     'sheet', (select on_send from public.creator_sheet_settings where id = 1),
--     'whatsapp', (select json_object_agg(purpose, active) from public.wa_templates));
--
-- ROLLBACK: add each column back as its band made it
--   (`on_send boolean not null default true` on the three, `active boolean
--   not null default false` on wa_templates), copy the switches back (the
--   four updates in 2026-12-11-one-switch-per-send.sql's rollback), then
--   that file's rollback.
-- ===========================================================================

-- OLD SEND SWITCH COLUMNS DROPPED --------------------------------------------

do $$
declare
  n bigint;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'hiring_email_templates' and column_name = 'on_send') then
    execute $q$select count(*) from public.hiring_email_templates t
      where not exists (select 1 from public.send_switches s where s.send_key = 'email.candidate.' || t.kind)$q$ into n;
    if n > 0 then raise exception '% candidate email switches have no send_switches row: run 2026-12-11-one-switch-per-send.sql first', n; end if;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'creator_email_templates' and column_name = 'on_send') then
    execute $q$select count(*) from public.creator_email_templates t
      where not exists (select 1 from public.send_switches s where s.send_key = 'email.creator.' || t.purpose)$q$ into n;
    if n > 0 then raise exception '% creator email switches have no send_switches row: run 2026-12-11-one-switch-per-send.sql first', n; end if;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'creator_sheet_settings' and column_name = 'on_send') then
    execute $q$select count(*) from public.creator_sheet_settings t
      where not exists (select 1 from public.send_switches s where s.send_key = 'sheet.creator_pay')$q$ into n;
    if n > 0 then raise exception 'the creator payments sheet switch has no send_switches row: run 2026-12-11-one-switch-per-send.sql first'; end if;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wa_templates' and column_name = 'active') then
    execute $q$select count(*) from public.wa_templates t
      where not exists (select 1 from public.send_switches s where s.send_key = 'whatsapp.' || t.purpose)$q$ into n;
    if n > 0 then raise exception '% WhatsApp purpose switches have no send_switches row: run 2026-12-11-one-switch-per-send.sql first', n; end if;
  end if;
end $$;
alter table public.hiring_email_templates drop column if exists on_send;
alter table public.creator_email_templates drop column if exists on_send;
alter table public.creator_sheet_settings drop column if exists on_send;
alter table public.wa_templates drop column if exists active;

-- END OF OLD SEND SWITCH COLUMNS DROPPED -------------------------------------

select public.functions_tidy();
