-- ===========================================================================
-- DOCSIGN EMAILS ON TEMPLATES (audit 2, release 13.9; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * A document's request to sign and its signed copy
--     (`docsign_email_templates`, English alone) are copied once into
--     `templates`, kind `docsign`, version 1, live from the day each was last
--     saved: `docsign.request` and `docsign.copy` (subject and message) and
--     `docsign.request.button` and `docsign.copy.button` (the button's words
--     as body).
--   * `docsign_email_templates_get()` answers the same keys, from the version
--     in force today; `docsign_email_template_save` keeps every refusal and
--     its entry (its button part named Button label, as 13.6) and adds the
--     next version of each key that moved, live from today.
--   * `doc_sign_words` (doc-sign's send and the preview) fills the version in
--     force and `doc_sign_mail` checks it, their answers unchanged. No
--     function is redeployed.
--   * `docsign_email_templates` is left in place, read by nothing; it goes in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates reads the same keys.
-- ROLLBACK: restate the four functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- DOCSIGN EMAILS ON TEMPLATES ------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'docsign', s.lang, 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.docsign_email_templates s
 cross join lateral (values ('docsign.' || s.kind, s.subject, s.body),
                            ('docsign.' || s.kind || '.button', '', s.button)) p (key, subject, body)
 where not exists (select 1 from public.templates x where x.key = p.key and x.language = s.lang);

create or replace function public.docsign_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', k.kind, 'lang', 'en', 'subject', t.subject, 'body', t.body, 'button', coalesce(b.body, ''),
      'updated_at', w.ts, 'updated_by', m.name)
      order by array_position(array['request', 'copy'], k.kind))
      from unnest(array['request', 'copy']) k (kind)
      cross join lateral public.template_in_force('docsign.' || k.kind, 'en', (now() at time zone public.agency_tz())::date) t
      cross join lateral public.template_in_force('docsign.' || k.kind || '.button', 'en', (now() at time zone public.agency_tz())::date) b
      cross join lateral (select case when b.created_at > t.created_at then b.created_at else t.created_at end as ts,
                                 case when b.created_at > t.created_at then b.created_by_id else t.created_by_id end as who) w
      left join public.team_members m on m.id = w.who
     where t.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.docsign_email_templates_get() from public, anon;
grant execute on function public.docsign_email_templates_get() to authenticated;

create or replace function public.docsign_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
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
  -- The wording in force today (DOCSIGN EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind is null or p_kind not in ('request', 'copy') then return jsonb_build_object('error', 'not-found'); end if;
  perform pg_advisory_xact_lock(hashtext('templates:docsign.' || p_kind));
  t := public.template_in_force('docsign.' || p_kind, 'en', v_today);
  tb := public.template_in_force('docsign.' || p_kind || '.button', 'en', v_today);
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'docsign');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if tb.body is distinct from v_btn then moved := moved || ('Button label: ' || coalesce(tb.body, '') || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'docsign', 'en',
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = 'en'), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('docsign.' || p_kind, v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('docsign.' || p_kind || '.button', '', v_btn, tb.body is distinct from v_btn)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case p_kind when 'request' then 'Request to sign' else 'Signed copy' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.docsign_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.docsign_email_template_save(text, text, text, text) to authenticated;

/* A document's signing email in its words (PREVIEW BEFORE SEND,
   2026-12-06): the request to sign or the signed copy, filled for the
   address it goes to and the signing link's key (none yet: the link
   without it). `doc_sign_mail` sends these words and `doc_sign_preview`
   shows them; the checks are each caller's. */
create or replace function public.doc_sign_words(p_doc uuid, p_kind text, p_to text, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d  public.documents;
  g  public.document_signing;
  t  public.templates;
  tb public.templates;
  v  jsonb;
  f  text;
  r  text[] := '{}';
  sd jsonb;
begin
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = p_doc;
  -- The wording in force today (DOCSIGN EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind in ('request', 'copy') then
    t := public.template_in_force('docsign.' || p_kind, 'en', (now() at time zone public.agency_tz())::date);
    tb := public.template_in_force('docsign.' || p_kind || '.button', 'en', (now() at time zone public.agency_tz())::date);
  end if;
  if d.id is null or t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  sd := coalesce(g.signed, '{}'::jsonb);
  v := public.agency_fields() || jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(nullif(d.recipient ->> 'attn', ''), d.recipient ->> 'name', ''),
    'company', coalesce(d.body -> 'template' ->> 'company', d.recipient ->> 'name', ''),
    'document', d.kind, 'reference', d.serial,
    'issued by', coalesce(d.signatory ->> 'name', d.issued_by, ''),
    'signed by', sd -> 'signer' ->> 'name',
    'signed on', case when g.signed_at is not null then public.register_day((g.signed_at at time zone public.agency_tz())::date) end,
    'document id', case when d.doc_code is not null then left(d.doc_code, 4) || '-' || substr(d.doc_code, 5) end,
    'link', 'https://' || public.agency('portal_domain') || '/sign/?k=' || coalesce(p_key, '')));
  foreach f in array array[t.subject, t.body, coalesce(tb.body, '')] loop
    r := r || ((public.template_fill(f, v)) ->> 'text');
  end loop;
  return jsonb_build_object('ok', true, 'subject', r[1], 'body', r[2], 'button', r[3], 'url', v ->> 'link',
    'to', p_to, 'to_name', v ->> 'name', 'client', d.client_id, 'ref', d.serial);
end $$;
revoke all on function public.doc_sign_words(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.doc_sign_mail(p_doc uuid, p_kind text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d  public.documents;
  g  public.document_signing;
begin
  select * into d from public.documents x where x.id = p_doc;
  select * into g from public.document_signing x where x.document_id = p_doc;
  -- The wording in force today (DOCSIGN EMAILS ON TEMPLATES, 2026-12-10).
  if d.id is null or g.document_id is null or g.sign_key is null or g.sent_to is null
     or p_kind is null or p_kind not in ('request', 'copy')
     or (public.template_in_force('docsign.' || p_kind, 'en', (now() at time zone public.agency_tz())::date)).id is null then
    return jsonb_build_object('error', 'not-found');
  end if;
  if p_kind = 'request' and (g.signed_at is not null or d.voided_at is not null) then return jsonb_build_object('error', 'signed'); end if;
  if p_kind = 'copy' and g.seal_key is null then return jsonb_build_object('error', 'not-sealed'); end if;
  return public.doc_sign_words(p_doc, p_kind, g.sent_to, g.sign_key);
end $$;
revoke all on function public.doc_sign_mail(uuid, text) from public, anon, authenticated;
grant execute on function public.doc_sign_mail(uuid, text) to service_role;

-- END OF DOCSIGN EMAILS ON TEMPLATES -----------------------------------------

select public.functions_tidy();
