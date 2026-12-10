-- ===========================================================================
-- INVOICE EMAILS ON TEMPLATES (audit 2, release 13.2; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The overdue reminder (`invoice_email_template`) and the invoice email
--     (`invoice_send_template`) are copied once into `templates`, kind
--     `invoice`, English, version 1, live from the day each was last saved,
--     four keys each (which = reminder or send):
--       invoice.<which>             subject = one invoice's subject, body
--       invoice.<which>.many        subject = several invoices' subject
--       invoice.<which>.legal       body = the legal note
--       invoice.<which>.disclaimer  body = the disclaimer
--   * An empty part is an empty version: `templates.body` keeps its 20000
--     ceiling and loses its floor of one character. Every writer keeps its
--     own floor (template_draft_save 2, every email save 2); a legal note
--     or disclaimer may be cleared, as the editor has always allowed.
--   * `invoice_tpl(text, date)` (internal) reads the four keys in force on a
--     day as the old row's keys; `invoice_tpl_save` (internal) is the one
--     save, adding the next version of each key that changed, live today.
--   * `invoice_email_template_get()` and `invoice_send_template_get()`
--     answer the same keys as before. Their two saves keep their refusals
--     and their log entry. `invoice_mail_begin` fills the version in force
--     today; invoice-mail calls it as before; no function is redeployed.
--   * The two old tables are left in place and read by nothing; they go in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates and the invoice sheet read the
--   same keys.
-- ROLLBACK: restate the five functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql), drop invoice_tpl and
--   invoice_tpl_save, and put the floor back once no empty body stands:
--     alter table public.templates drop constraint if exists templates_body_check;
--     alter table public.templates add constraint templates_body_check
--       check (length(body) between 1 and 20000);
--   (an empty legal note or disclaimer must first be removed or filled).
--   The old tables still hold the words as they stood at this file; a
--   wording saved after it is in `templates` only: copy it back by hand.
-- ===========================================================================

-- INVOICE EMAILS ON TEMPLATES ------------------------------------------------

alter table public.templates drop constraint if exists templates_body_check;
alter table public.templates add constraint templates_body_check check (length(body) <= 20000);

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'invoice', 'en', 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from (select 'reminder' as which, x.subject_one, x.subject_many, x.body, x.legal, x.disclaimer, x.updated_at, x.updated_by
          from public.invoice_email_template x where x.id = 1
        union all
        select 'send', x.subject_one, x.subject_many, x.body, x.legal, x.disclaimer, x.updated_at, x.updated_by
          from public.invoice_send_template x where x.id = 1) s
 cross join lateral (values ('invoice.' || s.which, s.subject_one, s.body),
                            ('invoice.' || s.which || '.many', s.subject_many, ''),
                            ('invoice.' || s.which || '.legal', '', coalesce(s.legal, '')),
                            ('invoice.' || s.which || '.disclaimer', '', coalesce(s.disclaimer, ''))) p (key, subject, body)
 where not exists (select 1 from public.templates x where x.key = p.key);

/* An invoice email's words in force on a day, as the old row's keys: the
   one invoice's subject and the body, the several invoices' subject, the
   legal note and the disclaimer; the latest save among the four and its
   author. Internal. */
create or replace function public.invoice_tpl(p_which text, p_at date)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('subject_one', m.subject, 'subject_many', n.subject, 'body', m.body,
           'legal', coalesce(l.body, ''), 'disclaimer', coalesce(d.body, ''),
           'updated_at', w.ts, 'updated_by_id', w.who)
    from public.template_in_force('invoice.' || p_which, 'en', p_at) m
   cross join public.template_in_force('invoice.' || p_which || '.many', 'en', p_at) n
   cross join public.template_in_force('invoice.' || p_which || '.legal', 'en', p_at) l
   cross join public.template_in_force('invoice.' || p_which || '.disclaimer', 'en', p_at) d
    left join lateral (select v.ts, v.who
                         from (values (m.created_at, m.created_by_id), (n.created_at, n.created_by_id),
                                      (l.created_at, l.created_by_id), (d.created_at, d.created_by_id)) v (ts, who)
                        where v.ts is not null order by v.ts desc limit 1) w on true $$;
revoke all on function public.invoice_tpl(text, date) from public, anon, authenticated;

/* The one save of an invoice email's words: the refusals each editor has
   always met, then the next version of each key that changed, live from
   today (Malaysia), the earlier kept; one entry naming what moved. */
create or replace function public.invoice_tpl_save(p_which text, p_label text, p_subject_one text, p_subject_many text,
  p_body text, p_legal text, p_disclaimer text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_1   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject_one, ''), '\s+', ' ', 'g')));
  v_n   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject_many, ''), '\s+', ' ', 'g')));
  v_b   text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  v_l   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_legal, ''), '\s+', ' ', 'g')));
  v_d   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_disclaimer, ''), '\s+', ' ', 'g')));
  t     jsonb;
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_which is null or p_which not in ('reminder', 'send') then return jsonb_build_object('error', 'bad-request'); end if;
  if length(v_1) < 2 or length(v_1) > 200 or length(v_n) < 2 or length(v_n) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  if length(v_l) > 1000 or length(v_d) > 1000 then return jsonb_build_object('error', 'too-long'); end if;
  v_bad := public.template_check(concat_ws(E'\n', v_1, v_n, v_b, v_l, v_d), 'invoice');
  if v_bad is not null then return v_bad; end if;
  perform pg_advisory_xact_lock(hashtext('templates:invoice.' || p_which));
  t := public.invoice_tpl(p_which, v_today);
  if t->>'subject_one' is distinct from v_1 then moved := moved || ('Subject, one invoice: ' || coalesce(t->>'subject_one', '') || ' → ' || v_1); end if;
  if t->>'subject_many' is distinct from v_n then moved := moved || ('Subject, several invoices: ' || coalesce(t->>'subject_many', '') || ' → ' || v_n); end if;
  if t->>'body' is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t->>'legal' is distinct from v_l then moved := moved || 'Legal note'::text; end if;
  if t->>'disclaimer' is distinct from v_d then moved := moved || 'Disclaimer'::text; end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'invoice', 'en',
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = 'en'), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('invoice.' || p_which, v_1, v_b, (t->>'subject_one', t->>'body') is distinct from (v_1, v_b)),
                 ('invoice.' || p_which || '.many', v_n, '', t->>'subject_many' is distinct from v_n),
                 ('invoice.' || p_which || '.legal', '', v_l, t->>'legal' is distinct from v_l),
                 ('invoice.' || p_which || '.disclaimer', '', v_d, t->>'disclaimer' is distinct from v_d)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', p_label, array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.invoice_tpl_save(text, text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.invoice_email_template_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t jsonb;
begin
  if (public.ops_me()).id is null or not (public.allowed('clients.billing', 'view') or public.ops_granted('team.settings', 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  t := public.invoice_tpl('reminder', (now() at time zone public.agency_tz())::date);
  return jsonb_build_object('ok', true, 'updated_by', (select m.name from public.team_members m where m.id = (t->>'updated_by_id')::uuid))
    || (t - 'updated_by_id');
end $$;
revoke all on function public.invoice_email_template_get() from public, anon;
grant execute on function public.invoice_email_template_get() to authenticated;

create or replace function public.invoice_send_template_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t jsonb;
begin
  if (public.ops_me()).id is null or not (public.allowed('clients.billing', 'view') or public.ops_granted('team.settings', 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  t := public.invoice_tpl('send', (now() at time zone public.agency_tz())::date);
  return jsonb_build_object('ok', true, 'updated_by', (select m.name from public.team_members m where m.id = (t->>'updated_by_id')::uuid))
    || (t - 'updated_by_id');
end $$;
revoke all on function public.invoice_send_template_get() from public, anon;
grant execute on function public.invoice_send_template_get() to authenticated;

create or replace function public.invoice_email_template_save(p_subject_one text, p_subject_many text, p_body text,
  p_legal text, p_disclaimer text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  return public.invoice_tpl_save('reminder', 'Overdue reminder', p_subject_one, p_subject_many, p_body, p_legal, p_disclaimer);
end $$;
revoke all on function public.invoice_email_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.invoice_email_template_save(text, text, text, text, text) to authenticated;

create or replace function public.invoice_send_template_save(p_subject_one text, p_subject_many text, p_body text,
  p_legal text, p_disclaimer text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  return public.invoice_tpl_save('send', 'Invoice email', p_subject_one, p_subject_many, p_body, p_legal, p_disclaimer);
end $$;
revoke all on function public.invoice_send_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.invoice_send_template_save(text, text, text, text, text) to authenticated;

create or replace function public.invoice_mail_begin(p_purpose text, p_actor uuid, p_client uuid, p_contact bigint, p_name text,
  p_email text, p_invoices jsonb, p_cc boolean, p_subject text, p_body text, p_again boolean, p_to text, p_ccs text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members;
  t      jsonb;
  rcp    jsonb;
  opts   jsonb;
  pick   jsonb;
  inv    jsonb;
  hours  numeric;
  r      public.invoice_emails;
  v_n    int;
  v_k    int;
  v_m    int;
  v_d    int;
  v_to   text;
  v_cc   text;
  v_who  text;
  v_nm   boolean;
  v_co   text;
  v_tot  text;
  v_nos  text;
  v_list text[];
  v_vals jsonb;
  v_s    text;
  v_b    text;
  v_id   uuid;
begin
  select * into me from public.team_members x where x.id = p_actor and x.active;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok_of(me.id, 'email') then return jsonb_build_object('error', 'send-off'); end if;
  if p_purpose is null or p_purpose not in ('reminder', 'invoice') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-request'); end if;
  if jsonb_typeof(p_invoices) <> 'array' or jsonb_array_length(p_invoices) < 1 or jsonb_array_length(p_invoices) > 50 then
    return jsonb_build_object('error', 'bad-invoices');
  end if;
  for inv in select value from jsonb_array_elements(p_invoices) loop
    if btrim(coalesce(inv->>'number', '')) = '' or coalesce(inv->>'number', '') !~ '^[^[:cntrl:]]{1,60}$' or coalesce(inv->>'currency', '') !~ '^[A-Z]{3}$'
       or (inv->>'amount') is null or (inv->>'amount')::numeric <= 0
       or (coalesce(inv->>'link', '') <> '' and inv->>'link' !~ '^https://[a-z0-9-]+\.bukku\.my/[A-Za-z0-9/_-]+$') then
      return jsonb_build_object('error', 'bad-invoices');
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('invoice-mail:' || p_contact::text, 0));
  select * into r from public.invoice_emails x
   where x.bukku_contact = p_contact and x.status = 'sending' and x.created_at > now() - interval '10 minutes'
   order by x.created_at desc limit 1;
  if r.id is not null then return jsonb_build_object('error', 'sending'); end if;
  hours := public.app_setting_must('wa_repeat_hours', (now() at time zone public.agency_tz())::date);
  if hours > 0 and not coalesce(p_again, false) then
    select * into r from public.invoice_emails x
     where x.bukku_contact = p_contact and x.purpose = p_purpose and x.status not in ('failed', 'cancelled') and x.created_at > now() - make_interval(secs => hours * 3600)
     order by x.created_at desc limit 1;
    if r.id is not null then
      return jsonb_build_object('error', 'recent', 'recent', jsonb_build_object('at', r.created_at, 'to', r.to_email,
        'by', (select m.name from public.team_members m where m.id = r.sent_by)));
    end if;
  end if;
  rcp := case when p_client is null then null else public.invoice_recipient_for(p_client, p_contact) end;
  /* The addresses chosen on the sheet: the client's own, nothing typed. */
  if p_to is not null or p_ccs is not null then opts := public.invoice_recipient_options(p_client, p_contact); end if;
  if p_to is not null then
    select x into pick from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(p_to)) limit 1;
    if pick is null then return jsonb_build_object('error', 'bad-recipient'); end if;
    v_to := pick->>'email';
    v_who := coalesce(pick->>'name', 'Sir or Madam');
    v_nm := pick->>'name' is not null;
  else
    v_to := coalesce(rcp->>'email', nullif(btrim(coalesce(p_email, '')), ''));
    v_who := coalesce(rcp->>'name', 'Sir or Madam');
    v_nm := rcp->>'name' is not null;
  end if;
  if v_to is null or v_to !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then return jsonb_build_object('error', 'no-email'); end if;
  if p_ccs is not null then
    select count(*), count(o.e), count(distinct lower(o.e)), count(*) filter (where lower(o.e) = lower(v_to)),
           string_agg(o.e, ', ' order by o.i)
      into v_k, v_m, v_d, v_n, v_cc
      from (select a.i, (select x->>'email' from jsonb_array_elements(opts) x where lower(x->>'email') = lower(btrim(a.v)) limit 1) as e
              from unnest(p_ccs) with ordinality as a (v, i)
             where nullif(btrim(coalesce(a.v, '')), '') is not null) o;
    if v_k > 5 or v_m <> v_k or v_d <> v_m or v_n > 0 then return jsonb_build_object('error', 'bad-copy'); end if;
  else
    v_cc := case when coalesce(p_cc, false) and lower(coalesce(rcp->>'cc', '')) <> lower(v_to) then rcp->>'cc' end;
  end if;
  v_co := coalesce(rcp->>'company', nullif(btrim(coalesce(p_name, '')), ''), 'Client');
  v_n := jsonb_array_length(p_invoices);
  select string_agg(public.invoice_money(s.amt, s.cur), ' and ' order by s.cur) into v_tot
    from (select x->>'currency' as cur, sum((x->>'amount')::numeric) as amt
            from jsonb_array_elements(p_invoices) x group by x->>'currency') s;
  select array_agg(x->>'number' order by o) into v_list from jsonb_array_elements(p_invoices) with ordinality as a (x, o);
  v_nos := case when v_n = 1 then v_list[1]
                else array_to_string(v_list[1:v_n - 1], ', ') || ' and ' || v_list[v_n] end;
  v_vals := jsonb_build_object('contact name', v_who, 'client', v_co, 'invoice no', v_nos, 'count', v_n::text,
    'total', v_tot, 'sign off', case when v_nm then 'Yours sincerely' else 'Yours faithfully' end);
  -- The wording in force today (INVOICE EMAILS ON TEMPLATES, 2026-12-10).
  t := public.invoice_tpl(case p_purpose when 'invoice' then 'send' else 'reminder' end, (now() at time zone public.agency_tz())::date);
  if t->>'body' is null then return jsonb_build_object('error', 'bad-request'); end if;
  v_s := btrim(regexp_replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_subject, '')), ''),
           case when v_n = 1 then (t->>'subject_one') else (t->>'subject_many') end), v_vals), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_body, '')), ''), (t->>'body')), v_vals), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  insert into public.invoice_emails (client_id, bukku_contact, client_name, invoices, to_email, cc_email, subject, body, sent_by, purpose)
  values (p_client, p_contact, v_co, p_invoices, v_to, nullif(v_cc, ''), v_s, v_b, me.id, p_purpose)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'subject', v_s, 'body', v_b,
    'legal', public.agency_fill((t->>'legal')), 'disclaimer', public.agency_fill((t->>'disclaimer')));
end $$;
revoke all on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) to service_role;

-- END OF INVOICE EMAILS ON TEMPLATES -----------------------------------------

select public.functions_tidy();
