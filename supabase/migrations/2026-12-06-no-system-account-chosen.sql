-- ===========================================================================
-- NO SYSTEM ACCOUNT CHOSEN — a system account is never a signer, an
-- assignee or a colleague chosen for anything (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, through the coordinator; the second time it reached the
-- user): the IT account ("ADspace · Administrator") was offered as Signed
-- by in Settings › Templates › Documents, and the database took it as a
-- template's signer, a task's owner, a commission's colleague and a talk's
-- colleague, each checking `active` alone.
-- LAYERS (DESIGN.md §7): identity (a colleague by `team_members.id`); no
-- new table, value or word.
-- WHAT IT CHANGES
--   * `team_choosable(p_member)`: active, not removed, not a system
--     account. The one database reading of "a colleague who may be
--     chosen", as `ADspaceAdmin.choosable` is the page's.
--   * `ops_takes_tasks` (a task's owner, a month's people, a hand-off),
--     `doc_template_save` (Signed by, `bad-signer`), `perf_commission_add`
--     (`bad-member`) and `health_talk_ask` (`bad-colleague`) ask it.
--   * `issuer_name_ok` refuses a system account's name as a signatory
--     unless a colleague who may be chosen carries it too, so
--     `doc_template_issue` (a template's own signer or one chosen),
--     `issue_document`, `document_reissue` and `issue_letter` refuse it
--     (`issuer-name`). It is now plpgsql, stable (it reads the team).
--   * `feedback_request` names the client's manager through `client_rep`
--     (as every client page does), never a system account, a leaver or a
--     typed name; none named, the manager's questions are left out.
--   * `namecard_get` answers no system account's or removed colleague's card.
-- ORDER: this file, then the pages. An open tab from before still lists
-- the system account in the two Documents pickers; choosing it is refused
-- with the words each sheet already has.
-- ROLLBACK: run each function from the migration that made it last
-- (`issuer_name_ok` 2026-09-18-letter-void-and-delete.sql; `ops_takes_tasks`
-- 2026-10-18-tasks-need-my-work-at-work.sql; `doc_template_save`
-- 2026-12-05-letters-on-templates.sql; `perf_commission_add`
-- 2026-09-28-performance-rewards.sql; `health_talk_ask`
-- 2026-11-30-modules-on-the-server.sql; `feedback_request`
-- 2026-11-30-feedback-second-channel.sql; `namecard_get`
-- 2026-10-07-namecard-short-link-shown.sql), then
-- drop function public.team_choosable(uuid);
-- Safe to run twice.

create or replace function public.team_choosable(p_member uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members t
                  where t.id = p_member and t.active and t.removed_at is null and not coalesce(t.system, false))
$$;
revoke all on function public.team_choosable(uuid) from public, anon, authenticated;

create or replace function public.issuer_name_ok(p_name text)
returns boolean
language plpgsql stable set search_path = public as $$
begin
  if coalesce(btrim(p_name), '') = '' or position('@' in p_name) > 0
     or lower(btrim(p_name)) in (
       'superadmin', 'super admin', 'admin', 'administrator', 'team member',
       'team', 'marketing', 'sales', 'account', 'user', 'root', 'owner',
       'staff', 'system', 'support', 'test') then
    return false;
  end if;
  /* A system account signs nothing (2026-12-06): its name passes only
     where a colleague who may be chosen carries it too. */
  return not exists (select 1 from public.team_members s
                      where coalesce(s.system, false) and lower(btrim(s.name)) = lower(btrim(p_name)))
      or exists (select 1 from public.team_members m
                  where m.active and m.removed_at is null and not coalesce(m.system, false)
                    and lower(btrim(m.name)) = lower(btrim(p_name)));
end $$;
grant execute on function public.issuer_name_ok(text) to authenticated;

create or replace function public.ops_takes_tasks(p_member uuid)
returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.team_members t
     where t.id = p_member and t.active and t.removed_at is null and not coalesce(t.system, false)
       and (coalesce(t.is_admin, false) or coalesce(t.role, '') = 'admin'
            or public.level_rank(t.access ->> 'ops') >= 2));
$$;
revoke all on function public.ops_takes_tasks(uuid) from public, anon, authenticated;

create or replace function public.doc_template_save(p_id uuid, p_name text, p_language text, p_format text,
  p_internal boolean, p_signed boolean, p_series text, p_to text, p_attention text, p_address text,
  p_date_line text, p_subject text, p_body text, p_use_section text, p_use_level text, p_expected timestamptz default null,
  p_signing jsonb default null, p_closing text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_s text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_to text := btrim(coalesce(p_to, ''));
  v_at text := btrim(coalesce(p_attention, ''));
  v_ad text := btrim(replace(coalesce(p_address, ''), E'\r', ''));
  v_dl text := btrim(coalesce(p_date_line, ''));
  v_int boolean := coalesce(p_internal, false) and p_format = 'standard';
  v_row public.doc_templates;
  v_cur public.templates;
  v_chk jsonb;
  v_ver int;
  v_key text;
  v_sg jsonb := case when jsonb_typeof(p_signing) = 'object' then p_signing end;
  v_old public.doc_templates;
  v_rcpt boolean;
  v_cs boolean;
  v_how text;
  v_cc boolean;
  v_chop boolean;
  v_seal boolean;
  v_signer uuid;
  v_fields jsonb;
  v_own text[];
  v_cl text;
  v_fam text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_use_section is null or p_use_section not in ('register.documents', 'clients.documents', 'register.hr')
     or p_use_level is null or p_use_level not in ('work', 'manage') then return jsonb_build_object('error', 'bad-use'); end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if p_language is null or p_language not in ('en', 'zh') then return jsonb_build_object('error', 'bad-lang'); end if;
  if p_format is null or p_format not in ('letter', 'standard') then return jsonb_build_object('error', 'bad-format'); end if;
  if length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 20000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_to) > 200 or length(v_at) > 200 or length(v_ad) > 400 or length(v_dl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
  if p_id is not null then
    select * into v_old from public.doc_templates t where t.id = p_id;
  end if;
  /* A template that upgrades a document type (LETTERS ON TEMPLATES,
     2026-12-05) keeps its type's reference and stays an Official letter;
     an HR letter stays HR's, a client letter never HR's. Any other takes
     one of the three series. */
  if v_old.type_id is not null then
    select d.family into v_fam from public.doc_types d where d.id = v_old.type_id;
    if p_series is distinct from 'type' then return jsonb_build_object('error', 'bad-series'); end if;
    if p_format is distinct from 'letter' then return jsonb_build_object('error', 'bad-format'); end if;
    if (v_fam = 'hr') <> (p_use_section = 'register.hr') then return jsonb_build_object('error', 'bad-use'); end if;
  elsif p_series is null or p_series not in ('doc_letter', 'doc_internal', 'doc_standard') then
    return jsonb_build_object('error', 'bad-series');
  end if;
  v_cl := btrim(coalesce(p_closing, v_old.closing_line, ''));
  if length(v_cl) > 200 then return jsonb_build_object('error', 'too-long'); end if;
  /* Step 3 and the fields asked at issue: what the page sent, else what
     the template holds (a page from before sends none). An option that
     cannot apply is off: nothing signs an internal form, a chop of the
     client's needs the client's signature. */
  v_rcpt := coalesce((v_sg ->> 'recipient')::boolean, v_old.recipient, true);
  v_cs := coalesce((v_sg ->> 'client_signs')::boolean, v_old.client_signs, false) and not v_int;
  v_how := coalesce(v_sg ->> 'sign_how', v_old.sign_how, 'online');
  /* A client's chop comes only on paper, on the scan: online signing is
     the signature alone (the user, 5 Dec). */
  v_cc := coalesce((v_sg ->> 'client_chop')::boolean, v_old.client_chop, false) and v_cs and v_how = 'paper';
  v_chop := coalesce((v_sg ->> 'company_chop')::boolean, v_old.company_chop, false);
  v_seal := coalesce((v_sg ->> 'sealed')::boolean, v_old.sealed, false) and not v_int;
  v_signer := case when v_sg is not null and v_sg ? 'signer_id' then nullif(v_sg ->> 'signer_id', '')::uuid else v_old.signer_id end;
  v_fields := public.doc_issue_fields(case when v_sg is not null and v_sg ? 'fields' then v_sg -> 'fields' else coalesce(v_old.issue_fields, '[]'::jsonb) end);
  if jsonb_typeof(v_fields) = 'object' then return v_fields; end if;
  if v_how not in ('online', 'paper') then return jsonb_build_object('error', 'bad-how'); end if;
  if v_chop and coalesce(public.agency('chop_url'), '') = '' then return jsonb_build_object('error', 'no-chop'); end if;
  if v_signer is not null and not public.team_choosable(v_signer) then
    return jsonb_build_object('error', 'bad-signer');
  end if;
  select coalesce(array_agg(f ->> 'name'), '{}'::text[]) into v_own from jsonb_array_elements(v_fields) f;
  v_chk := public.doc_template_check(concat_ws(E'\n', v_to, v_at, v_ad, v_dl, v_s, v_b, v_cl), v_own);
  if v_chk is not null then return v_chk; end if;
  if exists (select 1 from public.doc_templates t where lower(btrim(t.name)) = lower(v_name) and t.removed_at is null
              and t.id is distinct from p_id) then
    return jsonb_build_object('error', 'taken');
  end if;

  if p_id is null then
    v_key := 'document.' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    insert into public.doc_templates (name, language, format, internal, signed, series, to_line, attention_line,
      address_line, date_line, use_section, use_level, tpl_key, created_by_id, recipient, client_signs, sign_how,
      client_chop, company_chop, sealed, signer_id, issue_fields, closing_line)
    values (v_name, p_language, p_format, v_int, coalesce(p_signed, false), p_series, v_to, v_at, v_ad, v_dl,
      p_use_section, p_use_level, v_key, me.id, v_rcpt, v_cs, v_how, v_cc, v_chop, v_seal, v_signer, v_fields, v_cl)
    returning * into v_row;
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
      created_by_id, published_by_id, published_at)
    values (v_key, 'document', p_language, 1, v_s, v_b, 'live', v_today, me.id, me.id, now());
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'document.template', 'Document templates', v_name || ' · created');
    return jsonb_build_object('ok', true, 'id', v_row.id, 'version', 1, 'updated_at', v_row.updated_at);
  end if;

  select * into v_row from public.doc_templates t where t.id = p_id for update;
  if v_row.id is null or v_row.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if p_expected is not null and v_row.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'updated_at', v_row.updated_at);
  end if;
  perform pg_advisory_xact_lock(hashtext('templates:' || v_row.tpl_key));
  select * into v_cur from public.templates x
   where x.key = v_row.tpl_key and x.language = p_language and x.status = 'live'
   order by x.effective_from desc, x.version desc limit 1;
  v_ver := coalesce(v_cur.version, 0);
  if v_cur.id is null or v_cur.subject is distinct from v_s or v_cur.body is distinct from v_b then
    select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x
     where x.key = v_row.tpl_key and x.language = p_language;
    insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
      created_by_id, published_by_id, published_at)
    values (v_row.tpl_key, 'document', p_language, v_ver, v_s, v_b, 'live',
      greatest(v_today, coalesce(v_cur.effective_from, v_today)), me.id, me.id, now());
  end if;
  update public.doc_templates t set name = v_name, language = p_language, format = p_format, internal = v_int,
    signed = coalesce(p_signed, false), series = p_series, to_line = v_to, attention_line = v_at,
    address_line = v_ad, date_line = v_dl, use_section = p_use_section, use_level = p_use_level,
    recipient = v_rcpt, client_signs = v_cs, sign_how = v_how, client_chop = v_cc, company_chop = v_chop,
    sealed = v_seal, signer_id = v_signer, issue_fields = v_fields, closing_line = v_cl, updated_at = now()
   where t.id = v_row.id
  returning * into v_row;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.template', 'Document templates', v_name || ' · Version ' || v_ver);
  return jsonb_build_object('ok', true, 'id', v_row.id, 'version', v_ver, 'updated_at', v_row.updated_at);
end $$;
revoke all on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb, text) from public, anon;
grant execute on function public.doc_template_save(uuid, text, text, text, boolean, boolean, text, text, text, text, text, text, text, text, text, timestamptz, jsonb, text) to authenticated;

create or replace function public.perf_commission_add(p_token text, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_err text; v_me public.team_members; v_mem uuid; v_cl uuid; v_mon date; v_np numeric; v_pct numeric;
  v_row public.perf_commissions;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  begin v_mem := (p_payload ->> 'team_member_id')::uuid; exception when others then v_mem := null; end;
  if v_mem is null or not public.team_choosable(v_mem) then
    return jsonb_build_object('error', 'bad-member');
  end if;
  if v_mem = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  if coalesce(p_payload ->> 'client_id', '') <> '' then
    begin v_cl := (p_payload ->> 'client_id')::uuid; exception when others then v_cl := null; end;
    if v_cl is null or not exists (select 1 from public.clients where id = v_cl) then
      return jsonb_build_object('error', 'bad-client');
    end if;
  end if;
  if coalesce(btrim(p_payload ->> 'description'), '') = '' then return jsonb_build_object('error', 'description-needed'); end if;
  begin v_mon := (p_payload ->> 'month')::date; exception when others then v_mon := null; end;
  if v_mon is null or extract(day from v_mon) <> 1 or v_mon < date '2026-06-01'
     or v_mon > date_trunc('month', public.perf_today())::date then
    return jsonb_build_object('error', 'bad-month');
  end if;
  if coalesce(jsonb_typeof(p_payload -> 'net_profit'), '') <> 'number' then return jsonb_build_object('error', 'bad-amount'); end if;
  v_np := (p_payload ->> 'net_profit')::numeric;
  if v_np < 0 or round(v_np, 2) <> v_np or v_np >= 1e12 then return jsonb_build_object('error', 'bad-amount'); end if;
  if coalesce(jsonb_typeof(p_payload -> 'pct'), '') <> 'number' then return jsonb_build_object('error', 'bad-pct'); end if;
  v_pct := (p_payload ->> 'pct')::numeric;
  if v_pct <= 0 or v_pct > 100 or round(v_pct, 2) <> v_pct then return jsonb_build_object('error', 'bad-pct'); end if;
  insert into public.perf_commissions (team_member_id, client_id, description, month, net_profit, pct, created_by)
  values (v_mem, v_cl, btrim(p_payload ->> 'description'), v_mon, v_np, v_pct, v_me.id)
  returning * into v_row;
  perform public.perf_log(null, v_mem, 'commission_added', jsonb_build_object('commission', v_row.id,
    'month', v_mon, 'net_profit', v_np, 'pct', v_pct));
  return public.perf_commission_json(v_row);
end $$;
revoke all on function public.perf_commission_add(text, jsonb) from public, anon, authenticated;
grant execute on function public.perf_commission_add(text, jsonb) to authenticated;

create or replace function public.health_talk_ask(p_with uuid, p_note text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; t uuid;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  if not public.health_agreed(m.id) then return jsonb_build_object('error', 'no-consent'); end if;
  if p_with is null or p_with = m.id
     or not public.team_choosable(p_with) then
    return jsonb_build_object('error', 'bad-colleague');
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  if exists (select 1 from public.health_talks x
              where x.team_member_id = m.id and x.with_id = p_with and x.status = 'open') then
    return jsonb_build_object('error', 'already-asked');
  end if;
  insert into public.health_talks (team_member_id, with_id, note)
  values (m.id, p_with, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into t;
  perform public.perf_notify(p_with, 'health.talk', m.name || ' would like to talk.', 'health.talk.' || t);
  return public.health_mine();
end $$;
revoke all on function public.health_talk_ask(uuid, text) from public, anon, authenticated;
grant execute on function public.health_talk_ask(uuid, text) to authenticated;


create or replace function public.feedback_request(p_client uuid, p_kind text, p_again boolean default false,
  p_channel text default 'email')
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_cl   public.clients;
  v_ct   public.client_contacts;
  v_mgr  public.team_members;
  v_key  text;
  v_req  public.feedback_requests;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('quick', 'review') then return jsonb_build_object('error', 'bad-kind'); end if;
  if p_channel is null or p_channel not in ('email', 'whatsapp') then return jsonb_build_object('error', 'bad-channel'); end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if v_cl.stage in ('lead', 'contacted', 'proposal') then return jsonb_build_object('error', 'not-active'); end if;
  -- An email needs the primary contact's address; a copy for WhatsApp
  -- needs the contact alone (their name and language).
  select * into v_ct from public.client_contacts k
   where k.client_id = p_client and k.is_primary and k.archived_at is null
     and (p_channel = 'whatsapp' or nullif(btrim(coalesce(k.email, '')), '') is not null)
   limit 1;
  if v_ct.id is null then
    return jsonb_build_object('error', case when p_channel = 'whatsapp' then 'no-primary' else 'no-contact' end);
  end if;
  perform pg_advisory_xact_lock(hashtext('feedback_request:' || p_client::text || ':' || p_kind));
  -- None while one is still going out, and none again within the repeat
  -- hours unless asked again, whichever way either went.
  if exists (select 1 from public.feedback_requests r where r.client_id = p_client and r.kind = p_kind
              and r.mail_status = 'sending' and r.created_at > now() - interval '10 minutes') then
    return jsonb_build_object('error', 'sending');
  end if;
  -- The same colleague emailing the same form to the same contact soon
  -- after copying it for WhatsApp (`feedback_reuse_minutes`, 0 off) sends
  -- that request: its link, its row, the channel both, never a second.
  if p_channel = 'email' then
    select * into v_req from public.feedback_requests r
     where r.client_id = p_client and r.kind = p_kind and r.channel = 'whatsapp'
       and r.closed_at is null and r.answered_at is null and r.mail_status is null
       and r.sent_by = me.id and r.contact_id = v_ct.id
       and r.created_at > now() - make_interval(mins => coalesce(public.app_setting('feedback_reuse_minutes', (now() at time zone public.agency_tz())::date), 10)::int)
     order by r.created_at desc limit 1;
    if v_req.id is not null then
      update public.feedback_requests r set channel = 'both', sent_to_email = nullif(lower(btrim(coalesce(v_ct.email, ''))), '')
       where r.id = v_req.id
      returning * into v_req;
      return jsonb_build_object('ok', true, 'id', v_req.id, 'key', v_req.access_key, 'kind', v_req.kind,
        'to_name', v_req.sent_to_name, 'to_email', v_req.sent_to_email, 'lang', coalesce(v_ct.lang, 'en'),
        'manager', v_req.manager_name, 'created_at', v_req.created_at, 'channel', v_req.channel, 'reused', true);
    end if;
  end if;
  select * into v_req from public.feedback_requests r
   where r.client_id = p_client and r.kind = p_kind and coalesce(r.mail_status, 'sent') not in ('failed', 'sending')
     and r.closed_reason is distinct from 'withdrawn'
     and r.created_at > now() - make_interval(hours => coalesce(public.app_setting('wa_repeat_hours', (now() at time zone public.agency_tz())::date), 24)::int)
   order by r.created_at desc limit 1;
  if v_req.id is not null and not coalesce(p_again, false) then
    return jsonb_build_object('error', 'recent', 'recent',
      jsonb_build_object('at', v_req.created_at, 'by', v_req.sent_by_name, 'to', v_req.sent_to_name,
        'channel', v_req.channel));
  end if;
  v_req := null;
  /* The manager named to the client is its Person in charge as every
     client page names one (client_rep: never a system account, a leaver
     or a name typed; 2026-12-06), else nobody. */
  select * into v_mgr from public.team_members m where m.id = public.client_rep(p_client, 'service');
  update public.feedback_requests r set closed_at = now(), closed_reason = 'replaced'
   where r.client_id = p_client and r.kind = p_kind and r.closed_at is null;
  loop
    v_key := public.new_link_key() || public.new_link_key();
    exit when not exists (select 1 from public.feedback_requests r where r.access_key = v_key);
  end loop;
  insert into public.feedback_requests (client_id, kind, access_key, sent_by, sent_by_name, contact_id,
    sent_to_name, sent_to_email, manager_id, manager_name, channel)
  values (p_client, p_kind, v_key, me.id, me.name, v_ct.id, v_ct.name, nullif(lower(btrim(coalesce(v_ct.email, ''))), ''),
    v_mgr.id, v_mgr.name, p_channel)
  returning * into v_req;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.edited', v_cl.name,
          (case p_kind when 'quick' then 'Service rating' else 'Performance review' end)
          || ' requested from ' || v_ct.name
          || case when p_channel = 'whatsapp' then ', copied for WhatsApp' else '' end);
  return jsonb_build_object('ok', true, 'id', v_req.id, 'key', v_req.access_key, 'kind', v_req.kind,
    'to_name', v_req.sent_to_name, 'to_email', v_req.sent_to_email, 'lang', coalesce(v_ct.lang, 'en'),
    'manager', v_req.manager_name, 'created_at', v_req.created_at, 'channel', v_req.channel);
end $$;
revoke all on function public.feedback_request(uuid, text, boolean, text) from public, anon;
grant execute on function public.feedback_request(uuid, text, boolean, text) to authenticated;

create or replace function public.namecard_get(p_key text)
returns jsonb language sql security definer stable set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
             'name', t.name,
             'designation', t.designation,
             'mobile', case when t.card_mobile then nullif(btrim(coalesce(t.mobile, '')), '') end,
             'email', lower(t.email),
             'slug', t.card_slug)
      from public.team_members t
     where t.card_key = lower(btrim(coalesce(p_key, ''))) and t.active and t.card_on
       and t.removed_at is null and not coalesce(t.system, false)
     limit 1), jsonb_build_object('error', 'not-found'))
$$;
grant execute on function public.namecard_get(text) to anon, authenticated;

-- END OF NO SYSTEM ACCOUNT CHOSEN ------------------------------------------
