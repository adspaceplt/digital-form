-- ===========================================================================
-- QUOTE EMAILS ON TEMPLATES (audit 2, release 13.7; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * A website request's Ask for details (`quote_email_templates`, kind
--     `details`, English and 中文) is copied once into `templates`, kind
--     `quote`, version 1, live from the day each was last saved:
--     `quote.details` (subject and message) and `quote.details.button` (the
--     button's words as body), each in `en` and `zh`.
--   * `quote_email_templates_get()` answers the same keys, from the version
--     in force today; `quote_email_template_save` keeps every refusal and
--     its entry (its button part named Button label, as 13.6) and adds the
--     next version of each key that moved, in its language, live from today.
--   * `quote_details_words` fills the version in force. No function is
--     redeployed.
--   * `quote_email_templates` is left in place, read by nothing; it goes in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates and Ask for details read the same
--   keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- QUOTE EMAILS ON TEMPLATES --------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'quote', s.lang, 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.quote_email_templates s
 cross join lateral (values ('quote.' || s.kind, s.subject, s.body),
                            ('quote.' || s.kind || '.button', '', s.button)) p (key, subject, body)
 where not exists (select 1 from public.templates x where x.key = p.key and x.language = s.lang);

create or replace function public.quote_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', k.kind, 'lang', l.lang, 'subject', t.subject, 'body', t.body, 'button', coalesce(b.body, ''),
      'version', t.version, 'updated_at', w.ts, 'updated_by', m.name)
      order by k.kind, array_position(array['en', 'zh'], l.lang))
      from unnest(array['details']) k (kind)
      cross join unnest(array['en', 'zh']) l (lang)
      cross join lateral public.template_in_force('quote.' || k.kind, l.lang, (now() at time zone public.agency_tz())::date) t
      cross join lateral public.template_in_force('quote.' || k.kind || '.button', l.lang, (now() at time zone public.agency_tz())::date) b
      cross join lateral (select case when b.created_at > t.created_at then b.created_at else t.created_at end as ts,
                                 case when b.created_at > t.created_at then b.created_by_id else t.created_by_id end as who) w
      left join public.team_members m on m.id = w.who
     where t.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.quote_email_templates_get() from public, anon;
grant execute on function public.quote_email_templates_get() to authenticated;

create or replace function public.quote_email_template_save(p_kind text, p_lang text, p_subject text, p_body text, p_button text)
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
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'quote');
  if v_bad is not null then return v_bad; end if;
  -- The wording in force today (QUOTE EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind is null or p_kind not in ('details') or p_lang is null or p_lang not in ('en', 'zh') then
    return jsonb_build_object('error', 'not-found');
  end if;
  perform pg_advisory_xact_lock(hashtext('templates:quote.' || p_kind));
  t := public.template_in_force('quote.' || p_kind, p_lang, v_today);
  tb := public.template_in_force('quote.' || p_kind || '.button', p_lang, v_today);
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if tb.body is distinct from v_btn then moved := moved || ('Button label: ' || coalesce(tb.body, '') || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'quote', p_lang,
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = p_lang), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('quote.' || p_kind, v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('quote.' || p_kind || '.button', '', v_btn, tb.body is distinct from v_btn)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          'Ask for details (' || case p_lang when 'zh' then '中文' else 'English' end || ') · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.quote_email_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.quote_email_template_save(text, text, text, text, text) to authenticated;

create or replace function public.quote_details_words(p_id uuid, p_fields text[], p_note text, p_due timestamptz, p_channel text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_f   text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due timestamptz := coalesce(p_due, public.ops_add_business_days(now(),
    public.app_setting_must('quote_details_days', (now() at time zone public.agency_tz())::date)::int));
  v_zh  boolean;
  v_t   public.templates;
  v_tb  public.templates;
  v_link text;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_channel is null or p_channel not in ('email', 'whatsapp') then return jsonb_build_object('error', 'bad-request'); end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(coalesce(p_fields, '{}')));
  -- Every email in English (the user, 2026-11-28); a WhatsApp copy in the
  -- prospect's own language.
  v_zh := p_channel = 'whatsapp' and coalesce(q.contact->>'lang', 'en') = 'zh';
  -- The wording in force today (QUOTE EMAILS ON TEMPLATES, 2026-12-10).
  v_t := public.template_in_force('quote.details', case when v_zh then 'zh' else 'en' end, (now() at time zone public.agency_tz())::date);
  v_tb := public.template_in_force('quote.details.button', case when v_zh then 'zh' else 'en' end, (now() at time zone public.agency_tz())::date);
  if v_t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v_link := 'https://' || public.agency('portal_domain') || '/quote/?q=' || q.access_key;
  v_s := public.agency_fill(v_t.subject); v_b := public.agency_fill(v_t.body); v_btn := public.agency_fill(coalesce(v_tb.body, ''));
  if p_channel = 'whatsapp' then v_b := coalesce(v_b, ''); end if;
  foreach v_k in array array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(q.contact->>'salutation', q.contact->>'name')
      when 'brand' then coalesce(q.contact->>'brand', q.brand) when 'reference' then q.ref
      when 'details' then public.quote_details_lines(v_f, v_note, v_zh)
      when 'reply by' then public.quote_day_word((v_due at time zone public.agency_tz())::date, v_zh)
      else v_link end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  if p_channel = 'whatsapp' then
    return jsonb_build_object('ok', true, 'text', v_b || E'\n\n' || v_link, 'key', q.access_key);
  end if;
  return jsonb_build_object('ok', true, 'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'key', q.access_key,
    'to_email', lower(btrim(coalesce(q.contact->>'email', ''))),
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'));
end $$;
revoke all on function public.quote_details_words(uuid, text[], text, timestamptz, text) from public, anon;
grant execute on function public.quote_details_words(uuid, text[], text, timestamptz, text) to authenticated;

-- END OF QUOTE EMAILS ON TEMPLATES -------------------------------------------

select public.functions_tidy();
