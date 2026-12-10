-- ===========================================================================
-- FEEDBACK EMAILS ON TEMPLATES (audit 2, release 13.6; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The feedback request emails (`feedback_email_templates`: Service
--     rating `quick` and Performance review `review`, each in English and
--     中文) are copied once into `templates`, kind `feedback`, version 1,
--     live from the day each was last saved: `feedback.<kind>` (subject and
--     message) and `feedback.<kind>.button` (the button's words as body),
--     each in `en` and `zh`.
--   * `feedback_email_templates_get()` answers the same keys, from the
--     version in force today; `feedback_email_template_save` keeps every
--     refusal and its entry and adds the next version of each key that
--     moved, in its language, live from today (the editor saves English
--     alone, as before).
--   * `feedback_mail_words`, `feedback_mail_begin` and `feedback_wa_copy`
--     fill and check the version in force; `mail_log` names an older
--     request's subject from it, as it did from the table.
--   * `feedback_email_templates` is left in place, read by nothing; it
--     goes in 13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates, a client's Feedback and the
--   Email log read the same keys.
-- ROLLBACK: restate the six functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- FEEDBACK EMAILS ON TEMPLATES -----------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'feedback', s.lang, 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.feedback_email_templates s
 cross join lateral (values ('feedback.' || s.kind, s.subject, s.body),
                            ('feedback.' || s.kind || '.button', '', s.button)) p (key, subject, body)
 where not exists (select 1 from public.templates x where x.key = p.key and x.language = s.lang);

create or replace function public.feedback_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', k.kind, 'lang', l.lang, 'subject', t.subject, 'body', t.body, 'button', coalesce(b.body, ''),
      'version', t.version, 'updated_at', w.ts, 'updated_by', m.name)
      order by array_position(array['quick', 'review'], k.kind), array_position(array['en', 'zh'], l.lang))
      from unnest(array['quick', 'review']) k (kind)
      cross join unnest(array['en', 'zh']) l (lang)
      cross join lateral public.template_in_force('feedback.' || k.kind, l.lang, (now() at time zone public.agency_tz())::date) t
      cross join lateral public.template_in_force('feedback.' || k.kind || '.button', l.lang, (now() at time zone public.agency_tz())::date) b
      cross join lateral (select case when b.created_at > t.created_at then b.created_at else t.created_at end as ts,
                                 case when b.created_at > t.created_at then b.created_by_id else t.created_by_id end as who) w
      left join public.team_members m on m.id = w.who
     where t.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.feedback_email_templates_get() from public, anon;
grant execute on function public.feedback_email_templates_get() to authenticated;

create or replace function public.feedback_email_template_save(p_kind text, p_lang text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  t     public.templates;
  tb    public.templates;
  v_s   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g')));
  v_b   text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  v_btn text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g')));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'feedback');
  if v_bad is not null then return v_bad; end if;
  -- The wording in force today (FEEDBACK EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind is null or p_kind not in ('quick', 'review') or p_lang is null or p_lang not in ('en', 'zh') then
    return jsonb_build_object('error', 'not-found');
  end if;
  perform pg_advisory_xact_lock(hashtext('templates:feedback.' || p_kind));
  t := public.template_in_force('feedback.' || p_kind, p_lang, v_today);
  tb := public.template_in_force('feedback.' || p_kind || '.button', p_lang, v_today);
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if tb.body is distinct from v_btn then moved := moved || ('Button label: ' || coalesce(tb.body, '') || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'feedback', p_lang,
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = p_lang), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('feedback.' || p_kind, v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('feedback.' || p_kind || '.button', '', v_btn, tb.body is distinct from v_btn)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          (case p_kind when 'quick' then 'Service rating' else 'Performance review' end)
          || ' (' || case p_lang when 'zh' then '中文' else 'English' end || ') · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.feedback_email_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.feedback_email_template_save(text, text, text, text, text) to authenticated;

create or replace function public.feedback_mail_words(p_client uuid, p_kind text, p_channel text, p_contact uuid, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_t   public.templates;
  v_tb  public.templates;
  v_zh  boolean;
  v_url text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_kind is null or p_kind not in ('quick', 'review') or p_channel is null or p_channel not in ('email', 'whatsapp') then
    return jsonb_build_object('error', 'bad-request');
  end if;
  if (public.template_in_force('feedback.' || p_kind, 'en', (now() at time zone public.agency_tz())::date)).id is null or (public.template_in_force('feedback.' || p_kind, 'zh', (now() at time zone public.agency_tz())::date)).id is null then
    return jsonb_build_object('error', 'not-found');
  end if;
  select * into v_cl from public.clients c where c.id = p_client;
  if v_cl.id is null or not public.client_seen(v_cl.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if p_contact is not null then
    select * into v_ct from public.client_contacts k where k.id = p_contact and k.client_id = p_client;
  else
    select * into v_ct from public.client_contacts k
     where k.client_id = p_client and k.is_primary and k.archived_at is null
       and (p_channel = 'whatsapp' or nullif(btrim(coalesce(k.email, '')), '') is not null)
     limit 1;
  end if;
  if v_ct.id is null then
    return jsonb_build_object('error', case when p_channel = 'whatsapp' then 'no-primary' else 'no-contact' end);
  end if;
  -- Every email in English, whatever the contact's language (the user,
  -- 2026-11-28); a WhatsApp copy in the contact's own.
  v_zh := p_channel = 'whatsapp' and coalesce(v_ct.lang, 'en') = 'zh';
  -- The wording in force today (FEEDBACK EMAILS ON TEMPLATES, 2026-12-10).
  v_t := public.template_in_force('feedback.' || p_kind, case when v_zh then 'zh' else 'en' end, (now() at time zone public.agency_tz())::date);
  v_tb := public.template_in_force('feedback.' || p_kind || '.button', case when v_zh then 'zh' else 'en' end, (now() at time zone public.agency_tz())::date);
  v_url := 'https://' || public.agency('portal_domain') || '/feedback/?k=' || coalesce(p_key, '');
  v_s := public.agency_fill(v_t.subject);
  v_b := public.agency_fill(v_t.body);
  v_btn := public.agency_fill(coalesce(v_tb.body, ''));
  foreach v_k in array array['contact name', 'client name', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(v_ct.salutation, v_ct.name)
      when 'client name' then v_cl.name else v_url end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    -- The email's button is the link's words here; a message already
    -- holding the link keeps it where it was written.
    if position(v_url in v_b) = 0 then
      v_b := btrim(v_b) || E'\n\n' || btrim(v_btn) || case when v_zh then '：' else ': ' end || v_url;
    end if;
    return jsonb_build_object('ok', true, 'text', v_b, 'lang', case when v_zh then 'zh' else 'en' end,
      'to_name', case when public.allowed('clients.contacts', 'view') then v_ct.name end);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'lang', 'en',
    -- whom it goes to, for a colleague who may read Contacts
    'to_name', case when public.allowed('clients.contacts', 'view') then v_ct.name end,
    'to_email', case when public.allowed('clients.contacts', 'view') then nullif(lower(btrim(coalesce(v_ct.email, ''))), '') end);
end $$;
revoke all on function public.feedback_mail_words(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.feedback_mail_words(uuid, text, text, uuid, text) to authenticated;

create or replace function public.feedback_mail_begin(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_s   text;
  v_b   text;
  v_btn text;
  w     jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if public.app_setting_must('client_email_on', (now() at time zone public.agency_tz())::date) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind in ('quick', 'review')
     and ((public.template_in_force('feedback.' || p_kind, 'en', (now() at time zone public.agency_tz())::date)).id is null or (public.template_in_force('feedback.' || p_kind, 'zh', (now() at time zone public.agency_tz())::date)).id is null) then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again);
  if r ? 'error' then return r; end if;
  select * into v_cl from public.clients c where c.id = p_client;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  w := public.feedback_mail_words(p_client, p_kind, 'email', v_ct.id, r->>'key');
  if w ? 'error' then return w; end if;
  v_s := w->>'subject';
  v_b := w->>'body';
  v_btn := w->>'button';
  -- The subject as sent, for the Email log (FEEDBACK IN THE EMAIL LOG).
  update public.feedback_requests q set mail_status = 'sending', mail_subject = v_s where q.id = (r->>'id')::uuid;
  return r || jsonb_build_object('subject', v_s, 'body', v_b, 'button', v_btn, 'lang', 'en');
end $$;
revoke all on function public.feedback_mail_begin(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_mail_begin(uuid, text, boolean) to authenticated;

create or replace function public.feedback_wa_copy(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_ct  public.client_contacts;
  w     jsonb;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  if p_kind in ('quick', 'review')
     and ((public.template_in_force('feedback.' || p_kind, 'en', (now() at time zone public.agency_tz())::date)).id is null or (public.template_in_force('feedback.' || p_kind, 'zh', (now() at time zone public.agency_tz())::date)).id is null) then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again, 'whatsapp');
  if r ? 'error' then return r; end if;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  w := public.feedback_mail_words(p_client, p_kind, 'whatsapp', v_ct.id, r->>'key');
  if w ? 'error' then return w; end if;
  return r || jsonb_build_object('text', w->>'text', 'lang', w->>'lang');
end $$;
revoke all on function public.feedback_wa_copy(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_wa_copy(uuid, text, boolean) to authenticated;

create or replace function public.mail_log(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_sup  boolean;
  v_bill boolean;
  v_quo  boolean;
  v_all  boolean;
  v_cr   boolean;
  v_team boolean;
  v_con  boolean;
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  v_sup := public.allowed('suppliers', 'view');
  v_bill := public.allowed('clients.billing', 'view');
  v_quo := public.allowed('clients.quotes', 'view');
  v_all := public.client_scope_free('view');
  v_cr := public.allowed('campaigns.creators', 'view');
  v_team := public.allowed('team', 'view');
  v_con := public.allowed('clients.contacts', 'view');
  return jsonb_build_object(
    'month', v_from,
    'senders', (select jsonb_object_agg(m.key, m.name || ' <' || m.address || '>') from public.mail_senders m),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select * from (
          select 'supplier'::text as source, e.id, e.purpose as kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name as sent_by, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null::uuid as client_id, null::text as client, e.supplier_id, s.name as supplier, s.code as supplier_code,
                 d.serial as reference, null::text as to_name, null::uuid as ref_id, null::uuid as again_of, e.sent_by as sent_by_id
            from public.supplier_emails e
            left join public.suppliers s on s.id = e.supplier_id
            left join public.documents d on d.id = e.document_id
            left join public.team_members t on t.id = e.sent_by
           where v_sup and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'client', e.id, e.kind, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, k.name, null, null, e.sent_by
            from public.client_emails e
            left join public.clients c on c.id = e.client_id
            left join public.client_contacts k on k.id = e.contact_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and public.client_email_may(e.kind, 'view')
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'invoice', e.id, e.purpose, e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, coalesce(c.name, e.client_name), null, null, null,
                 (select string_agg(i->>'number', ', ' order by o) from jsonb_array_elements(e.invoices) with ordinality as a (i, o)),
                 null, null, null, e.sent_by
            from public.invoice_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where v_bill and e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is null then v_all else public.client_seen(e.client_id, 'view') end)
          union all
          select 'manual', e.id, 'message', e.to_email, e.cc_email, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, e.supplier_id, s.name, s.code,
                 e.attachment, e.to_name, null, null, e.sent_by
            from public.team_emails e
            left join public.clients c on c.id = e.client_id
            left join public.suppliers s on s.id = e.supplier_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.client_id is not null then public.allowed('clients.contacts', 'view') and public.client_seen(e.client_id, 'view')
                       when e.supplier_id is not null then v_sup else true end)
             and (not e.finance or v_bill)
          union all
          select 'creator', e.id, 'creator_' || e.purpose, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 null, null, null, null, null,
                 r.ref, k.name, null, e.again_of, e.sent_by
            from public.creator_emails e
            left join public.creators k on k.id = e.creator_id
            left join public.creator_pay_requests r on r.id = e.request_id
            left join public.team_members t on t.id = e.sent_by
           where v_cr and e.created_at >= v_a and e.created_at < v_b
          union all
          select 'system', e.id, e.kind, e.to_email, null, e.subject, e.body,
                 t.name, e.created_at, e.status, e.error, e.sent_at, e.delivered_at, e.opened_at, e.bounced_at,
                 e.client_id, c.name, null, null, null,
                 e.reference, e.to_name, e.ref_id, e.again_of, e.sent_by
            from public.system_emails e
            left join public.clients c on c.id = e.client_id
            left join public.team_members t on t.id = e.sent_by
           where e.created_at >= v_a and e.created_at < v_b
             and (case when e.kind like 'hiring%' then public.hiring_role(e.candidate_id) is not null
                       when e.kind = 'invite_team' then v_team
                       when e.kind = 'invite_client' then v_con and e.client_id is not null and public.client_seen(e.client_id, 'view')
                       -- A code Supabase sent (EVERY SEND IN MESSAGES, 2026-12-01).
                       when e.kind = 'auth_code' then (case when e.client_id is null then v_team
                                                            else v_con and public.client_seen(e.client_id, 'view') end)
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       -- A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04).
                       when e.kind in ('pos_link', 'pos_receipt') then public.allowed('clients.billing', 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       -- A colleague's reminder (TEAM EMAIL REMINDERS, 2026-12-05).
                       when e.kind in ('team_digest', 'team_urgent') then v_team
                       -- A document's request to sign and its signed copy (DOCUMENT
                       -- TEMPLATE SIGNING, 2026-12-05): at Documents, a client's in scope.
                       -- Read as its own document is read: its family's register
                       -- and, for a client's, the client in scope; one filed
                       -- without its document at HR's register too (SECURITY
                       -- MEDIUMS D, 2026-12-10).
                       when e.kind in ('doc_sign_request', 'doc_sign_copy') then
                            case when e.ref_id is not null then exists (select 1 from public.documents dd
                                   where dd.id = e.ref_id and public.register_may(dd.family, 'view')
                                     and (dd.client_id is null or public.client_seen(dd.client_id, 'view')))
                                 else public.register_may('hr', 'view')
                                   and public.register_may(case when e.client_id is null then 'other' else 'client' end, 'view')
                                   and (e.client_id is null or public.client_seen(e.client_id, 'view')) end
                       else false end)
          union all
          -- A feedback request emailed (FEEDBACK IN THE EMAIL LOG, 2026-12-01):
          -- every email tried, `mail_status` set; a WhatsApp copy alone holds
          -- none. Its words carry the form's link, so they are not kept; an
          -- older request's subject is its template's, filled as it was.
          select 'feedback', q.id, 'feedback', q.sent_to_email, null,
                 coalesce(q.mail_subject, (select left(regexp_replace(regexp_replace(regexp_replace(public.agency_fill(ft.subject),
                   '\{\s*contact name\s*\}', replace(coalesce(public.contact_named(k.salutation, k.name), q.sent_to_name, ''), '\', '\\'), 'gi'),
                   '\{\s*client name\s*\}', replace(coalesce(c.name, ''), '\', '\\'), 'gi'), '\{\s*link\s*\}', '', 'gi'), 200)
                   from public.template_in_force('feedback.' || q.kind, 'en', (now() at time zone public.agency_tz())::date) ft where ft.id is not null)),
                 null,
                 t.name, coalesce(q.mailed_at, q.created_at), q.mail_status, q.mail_error, q.mailed_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 null, coalesce(q.sent_to_name, public.contact_named(k.salutation, k.name)), null, null, q.sent_by
            from public.feedback_requests q
            left join public.clients c on c.id = q.client_id
            left join public.client_contacts k on k.id = q.contact_id
            left join public.team_members t on t.id = q.sent_by
           where q.mail_status is not null
             and coalesce(q.mailed_at, q.created_at) >= v_a and coalesce(q.mailed_at, q.created_at) < v_b
             and public.allowed('clients', 'view') and public.client_seen(q.client_id, 'view')
          union all
          select 'signing', g.id, 'signing', g.email, null, 'Your ' || public.agency('trading_name') || ' signing code for quotation ' || q.ref, null,
                 null, g.created_at,
                 case when g.used_at is not null then 'used' when g.expires_at < now() then 'expired' else 'requested' end,
                 null, g.created_at, null, null, null,
                 q.client_id, c.name, null, null, null,
                 q.ref, nullif(btrim(coalesce(g.payload->'contact'->>'salutation', '') || ' ' || coalesce(g.payload->'contact'->>'name', '')), ''),
                 null, null, null::uuid
            from public.quote_sign_codes g
            join public.quotations q on q.id = g.quotation_id
            left join public.clients c on c.id = q.client_id
           where v_quo and g.created_at >= v_a and g.created_at < v_b
             and (case when q.client_id is null then v_all else public.client_seen(q.client_id, 'view') end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb));
end $$;

-- END OF FEEDBACK EMAILS ON TEMPLATES ----------------------------------------

select public.functions_tidy();
