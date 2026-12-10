-- ===========================================================================
-- ONE SWITCH PER SEND (audit 2, release 16c, S3; QR, 2026-12-09; approved by
-- the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: whether one send goes out was held in four places: `on_send` on each
-- candidate email (`hiring_email_templates`) and creator email
-- (`creator_email_templates`), `creator_sheet_settings.on_send` (the
-- creator payments sheet) and `wa_templates.active` (a WhatsApp purpose).
-- One table holds a row a send; the template rows keep their words and
-- details alone. The six global switches stay in `settings`.
--
-- WHAT IT CHANGES
--   * `send_switches` (send_key, is_on, set_by_id, set_at), one row a send:
--     `email.candidate.{kind}`, `email.creator.{purpose}`,
--     `sheet.creator_pay`, `whatsapp.{purpose}`. RLS on, no policy, closed
--     to every page. `send_on(key, default)` reads one (a send with no row
--     answers its old column's default: an email or the sheet on, a
--     WhatsApp purpose off); `send_switch_put(key, on, by)` writes one. Both
--     are the functions' alone.
--   * Backfilled from the four columns while they stand (a key already
--     held is kept).
--   * Every reader and writer restated over it, each answering as before
--     (`tests/sendswitchsql.js` holds them output-equal): creator_pay_requests_sheet,
--     creator_sheet_get, creator_sheet_set, creator_sheet_claim,
--     agent_schedule_check, agent_schedule_do, wa_enqueue, wa_templates_read,
--     wa_template_set, quotation_resend, quotation_release,
--     creator_email_templates_get, creator_email_templates_save,
--     creator_mail_queue, creator_mail_job, hiring_email_templates_get,
--     hiring_email_templates_save, hiring_mail_gate. Every switch stays
--     where it is flipped today and reads and saves the same.
--   * The four columns stay, unwritten, until
--     2026-12-11-old-send-switch-columns-dropped.sql.
--
-- ORDER: this file, then the drop file the same hour. No edge function
--   changes (creator-mail and hiring-mail read `creator_sheet_claim` and
--   `hiring_mail_gate`, which answer as before). An old tab reads and saves
--   through the same functions.
--
-- ROLLBACK: restate the eighteen functions as main held them before this
--   file (each from its last band in supabase/schema.sql at 2060df5); while
--   the columns stand, copy each switch back first:
--   update public.hiring_email_templates t set on_send = s.is_on from public.send_switches s where s.send_key = 'email.candidate.' || t.kind;
--   update public.creator_email_templates t set on_send = s.is_on from public.send_switches s where s.send_key = 'email.creator.' || t.purpose;
--   update public.creator_sheet_settings t set on_send = s.is_on from public.send_switches s where s.send_key = 'sheet.creator_pay';
--   update public.wa_templates t set active = s.is_on from public.send_switches s where s.send_key = 'whatsapp.' || t.purpose;
--   then drop function public.send_switch_put(text, boolean, uuid);
--   drop function public.send_on(text, boolean); drop table public.send_switches.
--   Safe to run twice.
-- ===========================================================================

-- ONE SWITCH PER SEND --------------------------------------------------------

create table if not exists public.send_switches (
  send_key  text primary key check (send_key ~ '^(email\.(candidate|creator)|whatsapp|sheet)\.[a-z_]+$'),
  is_on     boolean not null,
  set_by_id uuid,
  set_at    timestamptz not null default now()
);
alter table public.send_switches enable row level security;
revoke all on table public.send_switches from public, anon, authenticated;
alter table public.send_switches drop constraint if exists send_switches_set_by_id_fkey;
alter table public.send_switches add constraint send_switches_set_by_id_fkey foreign key (set_by_id) references public.team_members(id) on delete set null;

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'hiring_email_templates' and column_name = 'on_send') then
    execute $q$insert into public.send_switches (send_key, is_on, set_by_id, set_at)
      select 'email.candidate.' || t.kind, t.on_send, (select m.id from public.team_members m where m.id = t.updated_by), t.updated_at
        from public.hiring_email_templates t
      on conflict (send_key) do nothing$q$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'creator_email_templates' and column_name = 'on_send') then
    execute $q$insert into public.send_switches (send_key, is_on, set_by_id, set_at)
      select 'email.creator.' || t.purpose, t.on_send, (select m.id from public.team_members m where m.id = t.updated_by), t.updated_at
        from public.creator_email_templates t
      on conflict (send_key) do nothing$q$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'creator_sheet_settings' and column_name = 'on_send') then
    execute $q$insert into public.send_switches (send_key, is_on, set_by_id, set_at)
      select 'sheet.creator_pay', t.on_send, (select m.id from public.team_members m where m.id = t.updated_by), t.updated_at
        from public.creator_sheet_settings t where t.id = 1
      on conflict (send_key) do nothing$q$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wa_templates' and column_name = 'active') then
    execute $q$insert into public.send_switches (send_key, is_on, set_by_id, set_at)
      select 'whatsapp.' || t.purpose, t.active, (select m.id from public.team_members m where m.id = t.set_by_id), coalesce(t.set_at, now())
        from public.wa_templates t
      on conflict (send_key) do nothing$q$;
  end if;
end $$;

/* Whether one send is on; a send with no row answers its default. */
create or replace function public.send_on(p_key text, p_default boolean)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.is_on from public.send_switches s where s.send_key = p_key), p_default)
$$;
revoke all on function public.send_on(text, boolean) from public, anon, authenticated;

/* One send switched, by whom and when; an unchanged switch is left as it was. */
create or replace function public.send_switch_put(p_key text, p_on boolean, p_by uuid)
returns void
language sql volatile security definer set search_path = public as $$
  insert into public.send_switches as s (send_key, is_on, set_by_id, set_at)
  values (p_key, p_on, p_by, now())
  on conflict (send_key) do update set is_on = excluded.is_on, set_by_id = excluded.set_by_id, set_at = excluded.set_at
   where s.is_on is distinct from excluded.is_on
$$;
revoke all on function public.send_switch_put(text, boolean, uuid) from public, anon, authenticated;

create or replace function public.creator_pay_requests_sheet()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from 'approved' or old.status = 'approved' then return null; end if;
  begin
    if exists (select 1 from public.creator_sheet_settings s where s.id = 1 and public.send_on('sheet.creator_pay', true) and s.spreadsheet_id is not null) then
      insert into public.creator_sheet_rows (request_id) values (new.id) on conflict (request_id) do nothing;
      perform public.creator_mail_kick();
    end if;
  exception when others then
    return null;
  end;
  return null;
end $$;
revoke all on function public.creator_pay_requests_sheet() from public, anon, authenticated;

create or replace function public.creator_sheet_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'on', public.send_on('sheet.creator_pay', true), 'spreadsheet_id', s.spreadsheet_id, 'tab', s.tab,
      'updated_at', s.updated_at, 'updated_by', m.name,
      'added', (select count(*) from public.creator_sheet_rows r where r.status = 'added'),
      'waiting', (select count(*) from public.creator_sheet_rows r where r.status in ('queued', 'sending') or (r.status = 'failed' and r.tries < 5)),
      'failed', (select count(*) from public.creator_sheet_rows r where r.status = 'failed' and r.tries >= 5),
      'last_error', (select r.error from public.creator_sheet_rows r where r.status = 'failed' order by r.claimed_at desc nulls last limit 1)) end
    from public.creator_sheet_settings s left join public.team_members m on m.id = s.updated_by
   where s.id = 1
$$;
revoke all on function public.creator_sheet_get() from public, anon;
grant execute on function public.creator_sheet_get() to authenticated;

create or replace function public.creator_sheet_set(p_on boolean, p_sheet text, p_tab text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  s  public.creator_sheet_settings;
  v_id text := nullif(btrim(coalesce(p_sheet, '')), '');
  v_tab text := nullif(btrim(coalesce(p_tab, '')), '');
  v_moved text[] := '{}';
  v_was boolean;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_id ~ '/spreadsheets/d/' then v_id := substring(v_id from '/spreadsheets/d/([A-Za-z0-9_-]+)'); end if;
  if v_id is not null and v_id !~ '^[A-Za-z0-9_-]{20,100}$' then return jsonb_build_object('error', 'bad-sheet'); end if;
  if coalesce(p_on, false) and v_id is null then return jsonb_build_object('error', 'bad-sheet'); end if;
  if v_tab is not null and length(v_tab) > 100 then return jsonb_build_object('error', 'bad-tab'); end if;
  select * into s from public.creator_sheet_settings where id = 1 for update;
  v_was := public.send_on('sheet.creator_pay', true);
  if v_was is distinct from coalesce(p_on, false) then
    v_moved := v_moved || ('Add rows: ' || case when v_was then 'On → Off' else 'Off → On' end);
  end if;
  if s.spreadsheet_id is distinct from v_id then v_moved := v_moved || 'Google Sheets link changed'::text; end if;
  if s.tab is distinct from v_tab then
    v_moved := v_moved || ('Tab: ' || coalesce(s.tab, 'First tab') || ' → ' || coalesce(v_tab, 'First tab'));
  end if;
  if cardinality(v_moved) = 0 then return jsonb_build_object('ok', true); end if;
  update public.creator_sheet_settings set spreadsheet_id = v_id, tab = v_tab,
    updated_at = now(), updated_by = me.id where id = 1;
  perform public.send_switch_put('sheet.creator_pay', coalesce(p_on, false), me.id);
  -- The sheet corrected: every row it refused is tried afresh, never one
  -- Google may have taken (audit 2026-11-15).
  update public.creator_sheet_rows x set status = 'queued', tries = 0, error = null
   where x.status = 'failed' and coalesce(x.error, '') not like 'Not confirmed%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Creator payments sheet', array_to_string(v_moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.creator_sheet_set(boolean, text, text) from public, anon;
grant execute on function public.creator_sheet_set(boolean, text, text) to authenticated;

create or replace function public.creator_sheet_claim(p_n int default 5)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb;
begin
  with c as (
    update public.creator_sheet_rows x set status = 'sending', claimed_at = now(), tries = x.tries + 1
     where x.id in (select y.id from public.creator_sheet_rows y
                     where y.status = 'queued' or (y.status = 'failed' and y.tries < 5)
                     order by y.created_at limit least(greatest(coalesce(p_n, 5), 1), 20) for update skip locked)
    returning x.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'values', jsonb_build_object(
      'creator_id', k.creator_code, 'creator_name', k.name, 'reference', r.ref,
      'billing_as', case r.bill_kind when 'nric' then 'Individual (NRIC)' when 'passport' then 'Individual (Passport)' else 'Company' end,
      'id_no', r.id_no, 'legal_name', r.legal_name, 'tin', r.tin, 'address', r.address, 'currency', r.currency,
      'method', public.creator_pay_method(r.method, null), 'bank', r.bank, 'account', r.account, 'payee', r.payee,
      'email', r.email, 'whatsapp', r.whatsapp,
      'submitted', to_char(r.created_at at time zone public.agency_tz(), 'YYYY-MM-DD HH24:MI'),
      'approved', to_char(r.decided_at at time zone public.agency_tz(), 'YYYY-MM-DD HH24:MI'),
      'approved_by', m.name))), '[]'::jsonb)
    into v
    from c join public.creator_pay_requests r on r.id = c.request_id
    join public.creators k on k.id = r.creator_id
    left join public.team_members m on m.id = r.decided_by;
  return jsonb_build_object('rows', v,
    'sheet', (select jsonb_build_object('on', public.send_on('sheet.creator_pay', true), 'spreadsheet_id', s.spreadsheet_id, 'tab', s.tab)
                from public.creator_sheet_settings s where s.id = 1));
end $$;
revoke all on function public.creator_sheet_claim(int) from public, anon, authenticated;
grant execute on function public.creator_sheet_claim(int) to service_role;

create or replace function public.agent_schedule_check(p_kind text, p_payload jsonb)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  b public.batches;
  r public.sm_reports;
  v_prep jsonb;
begin
  if p_kind = 'reminder' then
    if length(btrim(coalesce(p_payload ->> 'message', ''))) not between 2 and 500 then return 'bad-payload'; end if;
    return null;
  end if;
  if p_kind = 'mark_sent' then
    if not public.allowed('reports', 'work') then return 'denied'; end if;
    v_id := nullif(p_payload ->> 'report_id', '')::uuid;
    select * into r from public.sm_reports x where x.id = v_id;
    if r.id is null or not public.client_seen(r.client_id, 'view') then return 'not-found'; end if;
    return null;
  end if;
  if p_kind = 'add_task' then
    if not public.allowed('ops', 'work') then return 'denied'; end if;
    if length(btrim(coalesce(p_payload ->> 'title', ''))) not between 1 and 200 then return 'bad-payload'; end if;
    return null;
  end if;
  if p_kind in ('publish_set', 'unpublish_set') then
    if not public.allowed('review.sets', 'work') then return 'denied'; end if;
    v_id := nullif(p_payload ->> 'set_id', '')::uuid;
    select * into b from public.batches x where x.id = v_id;
    if b.id is null or not public.client_seen(b.client_id, 'view') then return 'not-found'; end if;
    return null;
  end if;
  if p_kind = 'whatsapp' then
    if coalesce(p_payload ->> 'purpose', '') not in ('approval', 'feedback', 'representative') then return 'bad-payload'; end if;
    v_prep := public.wa_compose_prepare('contact', nullif(p_payload ->> 'to_id', '')::uuid, p_payload ->> 'purpose',
                                        nullif(p_payload ->> 'ref', '')::uuid);
    if v_prep ? 'error' then return v_prep ->> 'error'; end if;
    if not exists (select 1 from public.wa_templates t where t.purpose = p_payload ->> 'purpose' and public.send_on('whatsapp.' || t.purpose, false) and t.name <> '') then
      return 'wa-off';
    end if;
    return null;
  end if;
  return 'bad-kind';
exception when invalid_text_representation then
  return 'bad-payload';
end $$;
revoke all on function public.agent_schedule_check(text, jsonb) from public, anon, authenticated;

create or replace function public.agent_schedule_do(s public.agent_schedules, m public.team_members)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p jsonb := s.payload;
  v jsonb;
  b public.batches;
  c public.clients;
  v_on boolean;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_day   date;
  v_n integer;
  v_what text;
  v_rec jsonb;
begin
  if s.kind = 'reminder' then
    insert into public.ops_notifications (team_member_id, task_id, report_id, client_id, kind, title, body, dedupe_key)
    values (m.id,
            (select t.id from public.ops_tasks t where t.id = nullif(p ->> 'task_id', '')::uuid),
            (select r.id from public.sm_reports r where r.id = nullif(p ->> 'report_id', '')::uuid),
            (select x.id from public.clients x where x.id = nullif(p ->> 'client_id', '')::uuid),
            'assistant.reminder', left(s.title, 200), left(p ->> 'message', 500), 'agent.' || s.id)
    on conflict (dedupe_key) do nothing;
    return jsonb_build_object('ok', true, 'said', 'Reminder sent to you.');
  end if;
  if s.kind = 'mark_sent' then
    -- The record names the day written, never the day it ran (review 2026-11-24).
    v_day := coalesce(nullif(p ->> 'sent_on', '')::date, v_today);
    v := public.sm_report_sent((p ->> 'report_id')::uuid, v_day);
    if v ? 'error' then return v; end if;
    insert into public.activity_log (actor, action, subject, detail)
    values (m.name, 'assistant.report', s.title, 'Marked as sent ' || public.register_day(v_day) || ' · scheduled through the Assistant');
    return jsonb_build_object('ok', true, 'said', 'Marked as sent.');
  end if;
  if s.kind = 'add_task' then
    v := public.ops_create_task(p, 'agent-schedule-' || s.id::text);
    if v ? 'error' then return v; end if;
    insert into public.activity_log (actor, action, subject, detail)
    values (m.name, 'assistant.task', coalesce((select x.name from public.clients x where x.id = nullif(p ->> 'client_id', '')::uuid), 'Internal'),
            'Task added: ' || coalesce(p ->> 'title', '') || ' · scheduled through the Assistant');
    return jsonb_build_object('ok', true, 'said', 'Task added.', 'task_id', v ->> 'id');
  end if;
  if s.kind in ('publish_set', 'unpublish_set') then
    if not public.allowed('review.sets', 'work') then return jsonb_build_object('error', 'denied'); end if;
    select * into b from public.batches x where x.id = (p ->> 'set_id')::uuid for update;
    if b.id is null or not public.client_seen(b.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
    v_on := s.kind = 'publish_set';
    if v_on and not exists (select 1 from public.posts po where po.batch_id = b.id) then
      return jsonb_build_object('error', 'empty');
    end if;
    if b.published = v_on then return jsonb_build_object('ok', true, 'said', case when v_on then 'Already published.' else 'Already unpublished.' end); end if;
    update public.batches x set published = v_on where x.id = b.id;
    select * into c from public.clients x where x.id = b.client_id;
    insert into public.activity_log (actor, action, subject, detail)
    values (m.name, case when v_on then 'set.published' else 'set.withdrawn' end, c.name || ' — ' || b.title, null),
           (m.name, 'assistant.set', c.name || ' — ' || b.title,
            case when v_on then 'Published' else 'Unpublished' end || ' · scheduled through the Assistant');
    return jsonb_build_object('ok', true, 'said', case when v_on then 'Published.' else 'Unpublished.' end);
  end if;
  if s.kind = 'whatsapp' then
    v := public.wa_compose_prepare('contact', (p ->> 'to_id')::uuid, p ->> 'purpose', nullif(p ->> 'ref', '')::uuid);
    if v ? 'error' then return v; end if;
    if not exists (select 1 from public.wa_templates t where t.purpose = p ->> 'purpose' and public.send_on('whatsapp.' || t.purpose, false) and t.name <> '') then
      return jsonb_build_object('error', 'wa-off');
    end if;
    v_rec := public.wa_sent_recently('contact', (p ->> 'to_id')::uuid, p ->> 'purpose', nullif(p ->> 'ref', '')::uuid, null);
    if coalesce((v_rec ->> 'recent')::boolean, false) then
      return jsonb_build_object('skip', true, 'said', 'Not sent: it was sent on WhatsApp recently.');
    end if;
    /* What waits, as the composer words it: the set's undecided posts, or
       the creator's draft. */
    if p ->> 'purpose' = 'approval' then
      select * into b from public.batches x where x.id = nullif(p ->> 'ref', '')::uuid;
      if b.id is not null then
        select count(*)::int into v_n from public.posts po
         where po.batch_id = b.id
           and not exists (select 1 from public.reviews r where r.post_id = po.id and r.undone_at is null
                              and coalesce(r.round, 1) = coalesce(po.round, 1)
                              and (po.review_reset_at is null or r.created_at > po.review_reset_at));
        v_what := v_n || case when v_n = 1 then ' post' else ' posts' end || ' in ' || b.title;
      else
        v_what := coalesce(nullif(p ->> 'what', ''), 'A draft');
      end if;
    end if;
    perform public.wa_enqueue(p ->> 'purpose', v ->> 'number', v ->> 'name',
      jsonb_build_array(v ->> 'greeting', v ->> 'client',
        case p ->> 'purpose' when 'approval' then v_what when 'representative' then v ->> 'rep' else '' end,
        case when p ->> 'purpose' = 'approval' then 'https://' || public.agency('portal_domain') || '/' || coalesce(v ->> 'link', '') else '' end),
      v ->> 'ref_kind', nullif(p ->> 'ref', '')::uuid, (v ->> 'client_id')::uuid,
      case p ->> 'purpose' when 'approval' then v ->> 'link' when 'representative' then v ->> 'code' end);
    /* Sent for a colleague, never Automatic. */
    update public.wa_outbox o set created_by = m.name, to_kind = 'contact', to_id = (p ->> 'to_id')::uuid
     where o.id = (select x.id from public.wa_outbox x where x.created_by = 'system' and x.created_at = now()
                      and x.purpose = p ->> 'purpose' and x.to_number = v ->> 'number' order by x.id limit 1);
    insert into public.activity_log (actor, action, subject, detail)
    values (m.name, 'assistant.whatsapp', coalesce(v ->> 'subject', s.title),
            'Sent on WhatsApp to ' || coalesce(v ->> 'name', '') || ' · scheduled through the Assistant');
    return jsonb_build_object('ok', true, 'said', 'Sent on WhatsApp.');
  end if;
  return jsonb_build_object('error', 'bad-kind');
end $$;
revoke all on function public.agent_schedule_do(public.agent_schedules, public.team_members) from public, anon, authenticated;

create or replace function public.wa_enqueue(p_purpose text, p_number text, p_name text, p_params jsonb,
                                             p_ref_kind text, p_ref_id uuid, p_client uuid, p_button text)
returns void
language plpgsql security definer set search_path = public as $$
declare t public.wa_templates;
begin
  select * into t from public.wa_templates x where x.purpose = p_purpose and public.send_on('whatsapp.' || x.purpose, false) and x.name <> '';
  if t.purpose is null or p_number is null then return; end if;
  -- What the portal sends by itself waits on its switch (2026-11-10).
  if p_purpose in ('reminder', 'creator', 'creator_changed') and not public.auto_send_on('whatsapp') then return; end if;
  insert into public.wa_outbox (purpose, to_number, to_name, template, lang, params, ref_kind, ref_id, client_id, created_by, button,
                                to_kind, to_id, category)
  values (p_purpose, p_number, p_name, t.name, t.lang,
          coalesce((select jsonb_agg(e.value) from (select value from jsonb_array_elements(coalesce(p_params, '[]'::jsonb)) with ordinality e(value, n)
                     where n <= t.params order by n) e), '[]'::jsonb),
          p_ref_kind, p_ref_id, p_client, 'system', nullif(btrim(coalesce(p_button, '')), ''),
          case p_purpose when 'reminder' then 'colleague' when 'creator' then 'creator' when 'creator_changed' then 'creator' else 'contact' end,
          case when p_purpose = 'reminder' then (select n.team_member_id from public.ops_notifications n where n.id = p_ref_id)
               when p_purpose = 'creator' then (select o.creator_id from public.campaign_options o where o.id = p_ref_id)
               when p_purpose = 'creator_changed' then p_ref_id end,
          nullif(t.category, ''));
  perform public.wa_kick();
end $$;
revoke all on function public.wa_enqueue(text, text, text, jsonb, text, uuid, uuid, text) from public, anon, authenticated;

create or replace function public.wa_templates_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or (public.ops_me()).id is null then jsonb_build_object('error', 'denied')
    when not public.module_on('whatsapp') then jsonb_build_object('error', 'module-off')
    else jsonb_build_object('templates', coalesce((select jsonb_agg(jsonb_build_object(
      'purpose', t.purpose, 'name', t.name, 'lang', t.lang, 'params', t.params, 'active', public.send_on('whatsapp.' || t.purpose, false),
      'set_by', t.set_by, 'set_at', t.set_at) order by array_position(array['report', 'feedback', 'reminder', 'creator'], t.purpose))
      from public.wa_templates t), '[]'::jsonb)) end
$$;
revoke all on function public.wa_templates_read() from public, anon;
grant execute on function public.wa_templates_read() to authenticated;

create or replace function public.wa_template_set(p_purpose text, p_name text, p_lang text, p_params integer,
  p_category text, p_active boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  t      public.wa_templates;
  v_name text := btrim(coalesce(p_name, ''));
  v_lang text := btrim(coalesce(p_lang, ''));
  v_cat  text := lower(btrim(coalesce(p_category, '')));
  v_word text;
  v_was  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.wa_templates x where x.purpose = p_purpose;
  if t.purpose is null then return jsonb_build_object('error', 'not-found'); end if;
  v_was := public.send_on('whatsapp.' || t.purpose, false);
  if (v_name !~ '^[a-z0-9_]+$' or length(v_name) > 512) and not (v_name = '' and not coalesce(p_active, false)) then
    return jsonb_build_object('error', 'bad-name');
  end if;
  if v_lang !~ '^[a-z]{2,3}(_[A-Z]{2})?$' then return jsonb_build_object('error', 'bad-lang'); end if;
  if p_params is null or p_params not between 0 and 5 then return jsonb_build_object('error', 'bad-params'); end if;
  if v_cat not in ('', 'utility', 'marketing', 'authentication') then return jsonb_build_object('error', 'bad-category'); end if;
  if t.name = v_name and t.lang = v_lang and t.params = p_params and t.category = v_cat and v_was = coalesce(p_active, false) then
    return jsonb_build_object('ok', true, 'same', true);
  end if;
  update public.wa_templates x
     set name = v_name, lang = v_lang, params = p_params, category = v_cat,
         set_by = me.name, set_at = now()
   where x.purpose = p_purpose;
  perform public.send_switch_put('whatsapp.' || t.purpose, coalesce(p_active, false), me.id);
  v_word := case p_purpose when 'report' then 'Report to client' when 'feedback' then 'Feedback request'
                           when 'reminder' then 'Team reminders' when 'approval' then 'Approval reminder'
                           when 'quotation' then 'Quotation to client' when 'offer' then 'Letter of Offer to client'
                           when 'quote_ready' then 'Quotation ready' when 'representative' then 'Representative to lead'
                           when 'overdue' then 'Overdue invoice reminder' when 'creator_changed' then 'Payment details changed'
                           else 'Creator updates' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'wa.template', 'WhatsApp',
          v_word || ': ' || coalesce(nullif(t.name, ''), 'not set') || ' (' || t.lang || ', ' || case when v_was then 'on' else 'off' end
          || ') → ' || coalesce(nullif(v_name, ''), 'not set') || ' (' || v_lang || ', ' || case when coalesce(p_active, false) then 'on' else 'off' end || ')');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wa_template_set(text, text, text, integer, text, boolean) from public, anon;
grant execute on function public.wa_template_set(text, text, text, integer, text, boolean) to authenticated;

create or replace function public.quotation_resend(p_id uuid, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  t  public.wa_templates;
  o  public.wa_outbox;
  k  public.client_contacts;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_hours numeric;
  v_wa text;
  v_name text;
  v_greet text;
  v_team boolean;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- A draft goes nowhere until it is confirmed (QUOTATIONS CONFIRMED, 2026-11-26).
  if q.confirmed_at is null then return jsonb_build_object('error', 'not-confirmed'); end if;
  v_team := q.source <> 'website';
  if not v_team and q.access_key is null then return jsonb_build_object('error', 'bad-quotation'); end if;
  if not v_team and q.released_at is null then return jsonb_build_object('error', 'not-sent'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  if q.valid_until is not null and q.valid_until < v_today then return jsonb_build_object('error', 'expired'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  if v_team and q.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  select * into t from public.wa_templates x where x.purpose = 'quote_ready' and public.send_on('whatsapp.quote_ready', false) and x.name <> '';
  if t.purpose is null then return jsonb_build_object('error', 'wa-off'); end if;
  if v_team then
    select * into k from public.client_contacts x
     where x.client_id = q.client_id and x.archived_at is null and x.is_primary
     order by x.created_at limit 1;
    v_wa := public.wa_number(case when btrim(coalesce(k.whatsapp, '')) <> '' and btrim(k.whatsapp) !~ '^@' then k.whatsapp else k.phone end);
    v_name := coalesce(nullif(btrim(coalesce(k.name, '')), ''), q.brand);
    v_greet := public.contact_greeting(k.salutation, v_name);
  else
    v_wa := public.quote_website_number(q.contact->>'whatsapp');
    v_name := coalesce(nullif(btrim(q.contact->>'name'), ''), q.brand);
    v_greet := public.contact_greeting(q.contact->>'salutation', v_name);
  end if;
  if v_wa is null or v_wa !~ '^(60|65)[0-9]{8,10}$' then return jsonb_build_object('error', 'no-number'); end if;
  v_hours := public.app_setting_must('wa_repeat_hours', v_today);
  if v_hours > 0 and not coalesce(p_again, false) then
    select * into o from public.wa_outbox x
     where x.purpose = 'quote_ready' and x.ref_id = q.id and x.state <> 'failed'
       and x.created_at > now() - make_interval(secs => v_hours * 3600)
     order by x.created_at desc limit 1;
    if o.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', o.created_at,
        'by', case when coalesce(o.created_by, 'system') = 'system' then null else o.created_by end));
    end if;
  end if;
  if not v_team and not public.quote_wa_allowed(q.id) then
    return jsonb_build_object('error', 'wa-limit', 'cap', public.app_setting_must('quote_wa_day', v_today));
  end if;
  -- A team's quotation takes its link the first time it is sent.
  if q.access_key is null then
    update public.quotations set access_key = public.new_link_key() where id = q.id returning * into q;
  end if;
  perform public.wa_enqueue('quote_ready', v_wa, v_name,
    jsonb_build_array(v_greet, coalesce(q.contact->>'brand', q.brand), q.ref),
    'quotation', q.id, q.client_id, q.access_key);
  update public.wa_outbox x set created_by = me.name
   where x.purpose = 'quote_ready' and x.ref_id = q.id and x.created_at = now() and x.created_by = 'system';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || case when v_team then ' link sent on WhatsApp to ' || v_name else ' sent again to the prospect on WhatsApp' end);
  return jsonb_build_object('ok', true, 'key', q.access_key);
end $$;
revoke all on function public.quotation_resend(uuid, boolean) from public, anon;
grant execute on function public.quotation_resend(uuid, boolean) to authenticated;

create or replace function public.quotation_release(p_id uuid, p_whatsapp boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  q  public.quotations;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int;
  v_wa text;
  v_name text;
  v_queued boolean := false;
  v_on boolean;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_whatsapp and not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or q.removed_at is not null or not public.client_scope_ok('client', q.client_id, 'work') then
    return jsonb_build_object('error', 'not-found');
  end if;
  if q.source <> 'website' then return jsonb_build_object('error', 'bad-quotation'); end if;
  if q.released_at is not null then return jsonb_build_object('ok', true, 'again', true, 'valid_until', q.valid_until); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if exists (select 1 from public.quotations x where x.replaces = q.id and x.removed_at is null) then
    return jsonb_build_object('error', 'revised');
  end if;
  -- A prospect marked Do not contact is not messaged (audit 2026-10-30);
  -- publishing sends them nothing.
  if coalesce(p_whatsapp, true) and q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  -- The day's WhatsApp messages for website quotations are held to
  -- `quote_wa_day` (counted under one lock); at the limit nothing changes and
  -- Publish still shows the rates.
  if coalesce(p_whatsapp, true) and not public.quote_wa_allowed(q.id) then
    return jsonb_build_object('error', 'wa-limit', 'cap', public.app_setting_must('quote_wa_day', v_today));
  end if;
  -- Valid for its own days (Build quote's Valid for), else the Business
  -- setting, from the day it is shown, as the prospect first sees it.
  v_days := coalesce((public.quote_extras(jsonb_build_object('valid', q.selection->'valid'))->>'valid_days')::int, public.app_setting_must('quote_valid_days', v_today))::int;
  -- Send quotation is a request's confirmation: it takes its reference
  -- now (QUOTATIONS CONFIRMED, 2026-11-26); one confirmed before keeps its.
  update public.quotations
     set released_at = now(), released_by = me.name, valid_until = v_today + v_days,
         ref = case when confirmed_at is null then public.quote_ref(brand, now()) else ref end,
         confirmed_at = coalesce(confirmed_at, now()), confirmed_by = coalesce(confirmed_by, me.name)
   where id = q.id returning * into q;
  if coalesce(p_whatsapp, true) then
    v_wa := public.quote_website_number(q.contact->>'whatsapp');
    v_name := coalesce(nullif(btrim(q.contact->>'name'), ''), q.brand);
    -- Sent on WhatsApp only where its template is on: wa_enqueue says nothing
    -- when it is off (audit 2026-10-30).
    select exists (select 1 from public.wa_templates x where x.purpose = 'quote_ready' and public.send_on('whatsapp.quote_ready', false) and x.name <> '') into v_on;
    begin
      if v_on and v_wa ~ '^(60|65)[0-9]{8,10}$' then
        perform public.wa_enqueue('quote_ready', v_wa, v_name,
          jsonb_build_array(public.contact_greeting(q.contact->>'salutation', v_name),
                            coalesce(q.contact->>'brand', q.brand), q.ref),
          'quotation', q.id, q.client_id, q.access_key);
        v_queued := true;
      end if;
    exception when others then v_queued := false;
    end;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand,
          q.ref || case when coalesce(p_whatsapp, true)
                        then ' sent to the prospect' || case when v_queued then ' on WhatsApp' else '' end
                        else ' published on the quotation link' end ||
          ' · valid until ' || public.register_day(q.valid_until));
  return jsonb_build_object('ok', true, 'valid_until', q.valid_until, 'whatsapp', v_queued);
end $$;
revoke all on function public.quotation_release(uuid, boolean) from public, anon, authenticated;

create or replace function public.creator_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'purpose', t.purpose, 'on', public.send_on('email.creator.' || t.purpose, true), 'subject', w.subject, 'body', w.body, 'to_email', t.to_email,
      'version', w.version, 'updated_at', t.updated_at, 'updated_by', m.name)
      order by array_position(array['received', 'review', 'approved', 'changed', 'request', 'posted', 'paid'], t.purpose))
      from public.creator_email_templates t
      cross join lateral public.template_in_force('creator.' || t.purpose, 'en', (now() at time zone public.agency_tz())::date) w
      left join public.team_members m on m.id = t.updated_by
     where w.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.creator_email_templates_get() from public, anon;
grant execute on function public.creator_email_templates_get() to authenticated;

create or replace function public.creator_email_templates_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  x     jsonb;
  t     public.creator_email_templates;
  w     public.templates;
  v_to  text;
  v_s   text;
  v_b   text;
  v_on  boolean;
  v_moved text[] := '{}';
  v_word text;
  v_bad jsonb;
  v_was boolean;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- Every row is checked before any is written: a refusal saves none
  -- (review 2026-11-24: rows before it stood saved and unrecorded).
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.creator_email_templates y where y.purpose = x->>'purpose' for update;
    if t.purpose is null then return jsonb_build_object('error', 'bad-request'); end if;
    if length(btrim(coalesce(x->>'subject', ''))) < 3 or length(x->>'subject') > 200 then
      return jsonb_build_object('error', 'bad-subject', 'purpose', t.purpose);
    end if;
    if length(btrim(coalesce(x->>'body', ''))) < 10 or length(x->>'body') > 5000 then
      return jsonb_build_object('error', 'bad-body', 'purpose', t.purpose);
    end if;
    v_bad := public.template_check(coalesce(x->>'subject', '') || E'\n' || coalesce(x->>'body', ''),
      case when t.purpose in ('request', 'posted', 'paid') then 'creator-booking' else 'creator-details' end);
    if v_bad is not null then return v_bad || jsonb_build_object('purpose', t.purpose); end if;
    v_to := nullif(lower(btrim(coalesce(x->>'to_email', ''))), '');
    -- The finance address is held on Details to review; Payment request goes to it too.
    if t.purpose = 'review' and (v_to is null or v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_to) > 160) then
      return jsonb_build_object('error', 'bad-email');
    end if;
    perform pg_advisory_xact_lock(hashtext('templates:creator.' || t.purpose));
    w := public.template_in_force('creator.' || t.purpose, 'en', v_today);
    if w.id is null then return jsonb_build_object('error', 'bad-request'); end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.creator_email_templates y where y.purpose = x->>'purpose';
    v_was := public.send_on('email.creator.' || t.purpose, true);
    w := public.template_in_force('creator.' || t.purpose, 'en', v_today);
    v_to := nullif(lower(btrim(coalesce(x->>'to_email', ''))), '');
    if t.purpose <> 'review' then v_to := null; end if;
    v_on := coalesce((x->>'on')::boolean, true);
    v_s := public.template_agency_fields(btrim(x->>'subject'));
    v_b := public.template_agency_fields(btrim(x->>'body'));
    if (v_was, w.subject, w.body, t.to_email) is distinct from (v_on, v_s, v_b, v_to) then
      v_word := case t.purpose when 'received' then 'Details received' when 'review' then 'Details to review'
        when 'approved' then 'Details approved' when 'changed' then 'Details changed' when 'request' then 'Payment request' when 'posted' then 'Post recorded'
        else 'Payment sent' end;
      v_moved := v_moved || (v_word ||
        case when v_was is distinct from v_on
             then ': ' || case when v_was then 'Sent → Not sent' else 'Not sent → Sent' end
             when t.to_email is distinct from v_to then ': finance email changed'
             else ': wording changed' end);
      if (w.subject, w.body) is distinct from (v_s, v_b) then
        insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                      created_by_id, published_by_id, published_at)
        values (w.key, 'creator', 'en',
                (select coalesce(max(y.version), 0) + 1 from public.templates y where y.key = w.key and y.language = 'en'),
                v_s, v_b, 'live', v_today, me.id, me.id, now());
      end if;
      update public.creator_email_templates y set to_email = v_to, updated_at = now(), updated_by = me.id
       where y.purpose = t.purpose;
      perform public.send_switch_put('email.creator.' || t.purpose, v_on, me.id);
    end if;
  end loop;
  if cardinality(v_moved) > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Creator emails', array_to_string(v_moved, ' · '));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.creator_email_templates_save(jsonb) from public, anon;
grant execute on function public.creator_email_templates_save(jsonb) to authenticated;

create or replace function public.creator_mail_queue(p_purpose text, p_req uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
  tw  public.templates;
  r   public.creator_pay_requests;
  c   public.creators;
  v_to text;
  v_sub text;
  v_body text;
  v_vals jsonb;
  w   public.creator_pay_requests;
  v_day date;
begin
  select * into t from public.creator_email_templates x where x.purpose = p_purpose;
  if t.purpose is null or not public.send_on('email.creator.' || t.purpose, true) then return; end if;
  -- The wording in force today (CREATOR EMAILS ON TEMPLATES, 2026-12-10).
  tw := public.template_in_force('creator.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if tw.id is null then return; end if;
  select * into r from public.creator_pay_requests x where x.id = p_req;
  select * into c from public.creators x where x.id = r.creator_id;
  -- Details changed goes to the email on file, the set it replaced.
  select * into w from public.creator_pay_requests x where x.id = r.prior_id;
  v_to := lower(btrim(coalesce(case when p_purpose = 'review' then public.agency_fill(t.to_email)
                                    when p_purpose = 'changed' then w.email else r.email end, '')));
  v_day := (r.created_at at time zone public.agency_tz())::date;
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  v_sub := tw.subject;
  v_body := tw.body;
  v_vals := jsonb_build_object(
    'creator name', c.name, 'creator id', coalesce(c.creator_code, ''), 'reference', r.ref, 'payee', r.payee,
    'method', public.creator_pay_method(r.method, r.bank), 'account ending', right(r.account, 4),
    'review link', 'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=roster&pay=' || c.id,
    'date', public.register_day(v_day),
    'chinese date', to_char(v_day, 'YYYY') || '年' || to_char(v_day, 'FMMM') || '月' || to_char(v_day, 'FMDD') || '日',
    'changes', array_to_string(coalesce(r.changes, '{}'), E'\n'));
  v_sub := public.creator_mail_fill(v_sub, v_vals);
  -- A field filled empty (no changes) leaves no blank lines behind it.
  v_body := regexp_replace(public.creator_mail_fill(v_body, v_vals), E'\n{3,}', E'\n\n', 'g');
  -- Off, the email is kept as Not sent and never sent later (2026-11-10).
  insert into public.creator_emails (purpose, creator_id, request_id, to_email, subject, body, status, error)
  values (p_purpose, c.id, r.id, v_to, left(v_sub, 200), v_body,
          case when public.auto_send_on('email') then 'queued' else 'failed' end,
          case when public.auto_send_on('email') then null else 'off: Automatic emails are off.' end);
  perform public.creator_mail_kick();
end $$;
revoke all on function public.creator_mail_queue(text, uuid) from public, anon, authenticated;

create or replace function public.creator_mail_job(p_purpose text, p_option uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
  fin public.creator_email_templates;
  w   public.templates;
  o   public.campaign_options;
  c   public.creators;
  m   public.campaigns;
  r   public.creator_pay_requests;
  b   public.creator_bills;
  v_to text; v_sub text; v_body text; v_vals jsonb;
begin
  select * into t from public.creator_email_templates x where x.purpose = p_purpose;
  if t.purpose is null or not public.send_on('email.creator.' || t.purpose, true) then return; end if;
  -- The wording in force today (CREATOR EMAILS ON TEMPLATES, 2026-12-10).
  w := public.template_in_force('creator.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if w.id is null then return; end if;
  select * into o from public.campaign_options x where x.id = p_option;
  select * into c from public.creators x where x.id = o.creator_id;
  select * into m from public.campaigns x where x.id = o.campaign_id;
  select * into r from public.creator_pay_requests x where x.creator_id = c.id and x.status = 'approved'
   order by x.decided_at desc limit 1;
  -- The bill this email is about: the one just told paid, else the newest.
  select * into b from public.creator_bills x where x.option_id = o.id and not x.gone
   order by x.paid_told_at desc nulls last, x.bill_date desc nulls last limit 1;
  select * into fin from public.creator_email_templates x where x.purpose = 'review';
  v_to := lower(btrim(coalesce(case when p_purpose = 'request' then fin.to_email else r.email end, '')));
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  v_sub := w.subject;
  v_body := w.body;
  v_vals := jsonb_build_object(
    'creator name', c.name, 'creator id', coalesce(c.creator_code, ''),
    'job reference', coalesce(public.creator_job_ref(o.id), '') || coalesce(' (' || o.earlier_job || ')', ''),
    'campaign', coalesce(m.title, ''),
    'posted date', coalesce(public.register_day(o.posted_on), ''),
    'pay by', coalesce(public.register_day(o.pay_by), ''),
    'payee', coalesce(r.payee, 'Payment details pending approval'),
    'method', coalesce(public.creator_pay_method(r.method, r.bank), ''),
    'account ending', coalesce(right(r.account, 4), ''),
    'amount', case when b.amount is null then '' else
      case coalesce(b.currency, public.agency('currency')) when public.agency('currency') then public.agency('currency_sign') || ' ' when 'SGD' then 'S$ ' else b.currency || ' ' end ||
      to_char(b.amount, 'FM999,999,990.00') end,
    'bill number', coalesce(b.number, ''),
    'review link', 'https://' || public.agency('portal_domain') || '/admin/?s=campaigns&tab=roster&pay=' || c.id);
  v_sub := public.creator_mail_fill(v_sub, v_vals);
  v_body := public.creator_mail_fill(v_body, v_vals);
  -- Off, the email is kept as Not sent and never sent later (2026-11-10).
  insert into public.creator_emails (purpose, creator_id, request_id, option_id, to_email, subject, body, status, error)
  values (p_purpose, c.id, r.id, o.id, v_to, left(v_sub, 200), v_body,
          case when public.auto_send_on('email') then 'queued' else 'failed' end,
          case when public.auto_send_on('email') then null else 'off: Automatic emails are off.' end);
  perform public.creator_mail_kick();
end $$;
revoke all on function public.creator_mail_job(text, uuid) from public, anon, authenticated;

create or replace function public.hiring_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', t.kind, 'on', public.send_on('email.candidate.' || t.kind, true), 'subject', w.subject, 'body', w.body, 'version', w.version,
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
  v_was   boolean;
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
    v_was := public.send_on('email.candidate.' || t.kind, true);
    -- The wording in force today (CANDIDATE EMAILS ON TEMPLATES, 2026-12-10).
    w := public.template_in_force('candidate.' || t.kind, 'en', v_today);
    v_on := coalesce((x->>'on')::boolean, true);
    v_s := public.template_agency_fields(btrim(x->>'subject'));
    v_b := public.template_agency_fields(btrim(x->>'body'));
    if (v_was, w.subject, w.body) is distinct from (v_on, v_s, v_b) then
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
        case when v_was is distinct from v_on
             then ': ' || case when v_was then 'Sent → Not sent' else 'Not sent → Sent' end
             else ': wording changed' end);
      if (w.subject, w.body) is distinct from (v_s, v_b) then
        insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                      created_by_id, published_by_id, published_at)
        values (w.key, 'candidate', 'en',
                (select coalesce(max(y.version), 0) + 1 from public.templates y where y.key = w.key and y.language = 'en'),
                v_s, v_b, 'live', v_today, me.id, me.id, now());
      end if;
      update public.hiring_email_templates y set updated_at = now(), updated_by = me.id where y.kind = t.kind;
      perform public.send_switch_put('email.candidate.' || t.kind, v_on, me.id);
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
      'tpl', coalesce((select jsonb_object_agg(t.kind, jsonb_build_object('on', public.send_on('email.candidate.' || t.kind, true), 'subject', w.subject, 'body', w.body))
        from public.hiring_email_templates t
        cross join lateral public.template_in_force('candidate.' || t.kind, 'en', (now() at time zone public.agency_tz())::date) w
       where t.kind = any (coalesce(p_kinds, '{}'::text[])) and w.id is not null), '{}'::jsonb)) end
$$;
revoke all on function public.hiring_mail_gate(text[]) from public, anon;
grant execute on function public.hiring_mail_gate(text[]) to authenticated, service_role;

-- END OF ONE SWITCH PER SEND ------------------------------------------------

select public.functions_tidy();
