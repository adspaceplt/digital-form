-- ===========================================================================
-- SUPPLIER EMAILS ON TEMPLATES (audit 2, release 13.1; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`), as the
-- client emails have been since 2026-11-28. QR approved release 13 on
-- 2026-12-10: storage only, every screen unchanged, one family a release,
-- the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The three supplier emails (approved, document, request) are copied
--     once into `templates` as `supplier.<purpose>`, kind `supplier`,
--     English, version 1, live from the day each was last saved.
--   * `supplier_email_templates_list()` reads the version in force today;
--     it answers the same keys as before, with `version` beside them.
--   * `supplier_email_template_save(text, text, text)` keeps its refusals
--     and adds the next version, live from today, rather than overwriting:
--     every earlier wording is kept with who saved it.
--   * `supplier_email_prepare(uuid, text, uuid)` fills the version in force
--     today. supplier-mail calls it as before; no function is redeployed.
--   * `supplier_email_templates` is left in place and read by nothing; it
--     goes in 13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates and Send email read the same keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after this file is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- SUPPLIER EMAILS ON TEMPLATES -----------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select 'supplier.' || s.purpose, 'supplier', 'en', 1, s.subject, s.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.supplier_email_templates s
 where not exists (select 1 from public.templates x where x.key = 'supplier.' || s.purpose);

create or replace function public.supplier_email_templates_list()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if (public.ops_me()).id is null or not (public.allowed('suppliers', 'view') or public.email_template_may('supplier')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('purpose', k.purpose, 'subject', t.subject, 'body', t.body,
             'version', t.version, 'updated_at', t.created_at, 'updated_by', m.name) order by k.purpose)
      from unnest(array['approved', 'document', 'request']) k (purpose)
      cross join lateral public.template_in_force('supplier.' || k.purpose, 'en', v_today) t
      left join public.team_members m on m.id = t.created_by_id
     where t.id is not null), '[]'::jsonb));
end $$;
revoke all on function public.supplier_email_templates_list() from public, anon;
grant execute on function public.supplier_email_templates_list() to authenticated;

create or replace function public.supplier_email_template_save(p_purpose text, p_subject text, p_body text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  t   public.templates;
  v_s text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g')));
  v_b text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  moved text[] := '{}';
  v_bad jsonb;
  v_ver int;
begin
  if me.id is null or not public.email_template_may('supplier') then return jsonb_build_object('error', 'denied'); end if;
  if p_purpose is null or p_purpose not in ('approved', 'document', 'request') then return jsonb_build_object('error', 'bad-purpose'); end if;
  perform pg_advisory_xact_lock(hashtext('templates:supplier.' || p_purpose));
  t := public.template_in_force('supplier.' || p_purpose, 'en', v_today);
  if t.id is null then return jsonb_build_object('error', 'bad-purpose'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b, 'supplier');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Body'::text; end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  select coalesce(max(x.version), 0) + 1 into v_ver from public.templates x where x.key = t.key and x.language = 'en';
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values (t.key, 'supplier', 'en', v_ver, v_s, v_b, 'live', v_today, me.id, me.id, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'supplier.edited', 'Supplier emails',
          case p_purpose when 'approved' then 'Supplier approved' when 'request' then 'Supplier details request' else 'Document' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true, 'version', v_ver);
end $$;
revoke all on function public.supplier_email_template_save(text, text, text) from public, anon;
grant execute on function public.supplier_email_template_save(text, text, text) to authenticated;

create or replace function public.supplier_email_prepare(p_supplier uuid, p_purpose text, p_document uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.suppliers;
  d     public.documents;
  f     public.supplier_forms;
  t     public.templates;
  v     jsonb;
  hours numeric;
  r     public.supplier_emails;
begin
  if me.id is null or not public.allowed('suppliers', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  select * into s from public.suppliers x where x.id = p_supplier;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- The wording in force today (SUPPLIER EMAILS ON TEMPLATES, 2026-12-10).
  if p_purpose is null or p_purpose not in ('approved', 'document', 'request') then return jsonb_build_object('error', 'bad-purpose'); end if;
  t := public.template_in_force('supplier.' || p_purpose, 'en', (now() at time zone public.agency_tz())::date);
  if t.id is null then return jsonb_build_object('error', 'bad-purpose'); end if;
  if coalesce(s.email, '') = '' then return jsonb_build_object('error', 'no-email'); end if;
  if p_purpose = 'approved' and s.status <> 'active' then return jsonb_build_object('error', 'not-active'); end if;
  -- A details request goes with the supplier's open form alone, while the
  -- supplier waits to be approved (SUPPLIER DETAILS REQUEST, 2026-11-29).
  if p_purpose = 'request' then
    if s.status <> 'pending' then return jsonb_build_object('error', 'not-pending'); end if;
    select * into f from public.supplier_forms x
     where x.supplier_id = s.id and x.purpose = 'details' and x.voided_at is null and x.submitted_at is null
       and x.expires_at > now()
     order by x.created_at desc limit 1;
    if f.id is null then return jsonb_build_object('error', 'no-form'); end if;
  end if;
  if p_purpose = 'document' then
    select * into d from public.documents x where x.id = p_document and x.supplier_id = s.id;
    if d.id is null or d.voided_at is not null then return jsonb_build_object('error', 'bad-document'); end if;
  end if;
  v := jsonb_build_object(
    'supplier name', coalesce(s.name, s.code), 'supplier id', s.code,
    'contact name', coalesce(s.contact_name, ''), 'designation', coalesce(s.designation, ''),
    'payment term', coalesce(s.payment_term, ''),
    'currency', case s.currency when 'SGD' then 'SGD' else public.agency('currency') end,
    'document title', coalesce(d.kind, ''), 'document reference', coalesce(d.serial, ''),
    'document date', case when d.issued_at is null then ''
      else to_char(d.issued_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'reply by', case when f.id is null then ''
      else to_char(f.expires_at at time zone public.agency_tz(), 'FMDD FMMonth YYYY') end,
    'sender name', coalesce(me.name, ''));
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 then
    select * into r from public.supplier_emails x
     where x.supplier_id = s.id and x.purpose = p_purpose and x.document_id is not distinct from d.id
       and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
  end if;
  return jsonb_build_object('ok', true,
    'to', jsonb_build_object('name', coalesce(s.contact_name, coalesce(s.name, s.code)), 'email', s.email),
    'cc', nullif(coalesce(s.finance_email, ''), s.email),
    'values', v,
    'subject', public.supplier_email_fill(t.subject, v),
    'body', public.supplier_email_fill(t.body, v),
    'key', f.access_key,
    'document', case when d.id is null then null else jsonb_build_object('id', d.id, 'serial', d.serial, 'kind', d.kind) end,
    'recent', case when r.id is null then null else jsonb_build_object('at', r.created_at, 'to', r.to_email,
      'by', (select m.name from public.team_members m where m.id = r.sent_by)) end);
end $$;
revoke all on function public.supplier_email_prepare(uuid, text, uuid) from public, anon;
grant execute on function public.supplier_email_prepare(uuid, text, uuid) to authenticated;

-- END OF SUPPLIER EMAILS ON TEMPLATES ----------------------------------------

select public.functions_tidy();
