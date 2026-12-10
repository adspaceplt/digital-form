-- ===========================================================================
-- POS EMAILS ON TEMPLATES (audit 2, release 13.8; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * A payment's two emails (`pos_email_templates`, English alone) are
--     copied once into `templates`, kind `pos`, version 1, live from the day
--     each was last saved: `pos.link` and `pos.receipt` (subject and
--     message) and `pos.link.button` (the link's button words as body). The
--     receipt has no button and no button key.
--   * `pos_email_templates_get()` answers the same keys (the receipt's
--     button null), from the version in force today;
--     `pos_email_template_save` keeps every refusal and its entry (its
--     button part named Button label, as 13.6) and adds the next version of
--     each key that moved, live from today.
--   * `pos_mail` (pay-create, pay-hook) fills the version in force, its
--     answer unchanged. No function is redeployed.
--   * `pos_email_templates` is left in place, read by nothing; it goes in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates reads the same keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- POS EMAILS ON TEMPLATES ----------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'pos', s.lang, 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.pos_email_templates s
 cross join lateral (values ('pos.' || s.kind, s.subject, s.body),
                            ('pos.' || s.kind || '.button', '', s.button)) p (key, subject, body)
 where p.body is not null
   and not exists (select 1 from public.templates x where x.key = p.key and x.language = s.lang);

create or replace function public.pos_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', k.kind, 'lang', 'en', 'subject', t.subject, 'body', t.body,
      'button', case when k.kind = 'link' then coalesce(b.body, '') end,
      'updated_at', w.ts, 'updated_by', m.name)
      order by array_position(array['link', 'receipt'], k.kind))
      from unnest(array['link', 'receipt']) k (kind)
      cross join lateral public.template_in_force('pos.' || k.kind, 'en', (now() at time zone public.agency_tz())::date) t
      left join lateral public.template_in_force('pos.' || k.kind || '.button', 'en', (now() at time zone public.agency_tz())::date) b on k.kind = 'link'
      cross join lateral (select case when b.created_at > t.created_at then b.created_at else t.created_at end as ts,
                                 case when b.created_at > t.created_at then b.created_by_id else t.created_by_id end as who) w
      left join public.team_members m on m.id = w.who
     where t.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.pos_email_templates_get() from public, anon;
grant execute on function public.pos_email_templates_get() to authenticated;

create or replace function public.pos_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  t     public.templates;
  tb    public.templates;
  v_s   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g')));
  v_b   text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  v_btn text := public.template_agency_fields(nullif(btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g')), ''));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- The wording in force today (POS EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind is null or p_kind not in ('link', 'receipt') then return jsonb_build_object('error', 'not-found'); end if;
  perform pg_advisory_xact_lock(hashtext('templates:pos.' || p_kind));
  t := public.template_in_force('pos.' || p_kind, 'en', v_today);
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_kind = 'link' then tb := public.template_in_force('pos.link.button', 'en', v_today); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if p_kind = 'link' and (v_btn is null or length(v_btn) < 2 or length(v_btn) > 40) then return jsonb_build_object('error', 'bad-button'); end if;
  if p_kind = 'receipt' then v_btn := null; end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || coalesce(v_btn, ''), 'pos');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if p_kind = 'link' and tb.body is distinct from v_btn then moved := moved || ('Button label: ' || coalesce(tb.body, '') || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'pos', 'en',
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = 'en'), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('pos.' || p_kind, v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('pos.link.button', '', v_btn, p_kind = 'link' and tb.body is distinct from v_btn)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case p_kind when 'link' then 'Payment link' else 'Payment receipt' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.pos_email_template_save(text, text, text, text) to authenticated;

create or replace function public.pos_mail(p_id uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  x  public.pos_payments;
  t  public.templates;
  tb public.templates;
  v  jsonb;
  f  text;
  r  text[] := '{}';
  o  text;
begin
  select * into x from public.pos_payments where id = p_id;
  -- The wording in force today (POS EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind in ('link', 'receipt') then
    t := public.template_in_force('pos.' || p_kind, 'en', (now() at time zone public.agency_tz())::date);
    if p_kind = 'link' then tb := public.template_in_force('pos.link.button', 'en', (now() at time zone public.agency_tz())::date); end if;
  end if;
  if x.id is null or t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  v := public.agency_fields() || jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(x.payer_name, x.client_name, ''),
    'client name', coalesce(x.client_name, x.payer_name, ''),
    'amount', public.agency('currency_sign') || ' ' || to_char(x.amount, 'FM999,999,990.00'),
    'reference', x.ref,
    'invoice no', coalesce(x.invoice_no, ''),
    'expires', case when x.expires_at is not null then public.register_day((x.expires_at at time zone public.agency_tz())::date)
                    || ' (' || to_char(x.expires_at at time zone public.agency_tz(), 'FMDay') || '), '
                    || lower(to_char(x.expires_at at time zone public.agency_tz(), 'FMHH12:MIam')) end,
    'paid on', case when x.paid_at is not null then public.register_day((x.paid_at at time zone public.agency_tz())::date) end,
    'method', case x.paid_method when 'fpx' then 'FPX' when 'duitnow' then 'DuitNow QR' when 'card' then 'card'
                                 when 'apple_pay' then 'Apple Pay' else coalesce(x.paid_method, '') end,
    'link', coalesce(x.url, '')));
  foreach f in array array[t.subject, t.body, coalesce(tb.body, '')] loop
    o := (public.template_fill(f, v)) ->> 'text';
    o := regexp_replace(o, '\{(name|client name|amount|reference|invoice no|expires|paid on|method|link)\}', '', 'g');
    r := r || o;
  end loop;
  return jsonb_build_object('ok', true, 'subject', r[1], 'body', r[2], 'button', nullif(r[3], ''),
    'to', x.payer_email, 'to_name', coalesce(x.payer_name, x.client_name), 'client', x.client_id, 'ref', x.ref,
    'url', case when public.pos_state(x) = 'waiting' then x.url end, 'by', x.created_by,
    'auto', public.auto_send_on('email'));
end $$;
revoke all on function public.pos_mail(uuid, text) from public, anon, authenticated;
grant execute on function public.pos_mail(uuid, text) to service_role;

-- END OF POS EMAILS ON TEMPLATES ---------------------------------------------

select public.functions_tidy();
