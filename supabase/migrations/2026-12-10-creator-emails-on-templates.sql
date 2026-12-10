-- ===========================================================================
-- CREATOR EMAILS ON TEMPLATES (audit 2, release 13.3; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, the old
-- tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The seven creator emails (received, review, approved, changed,
--     request, posted, paid) are copied once into `templates` as
--     `creator.<purpose>`, kind `creator`, English, version 1, live from
--     the day each was last saved.
--   * Each email's send switch (`on_send`) and the finance address
--     (`to_email`, Details to review's) stay in `creator_email_templates`
--     until r16, with the row's last saved time and author; its subject and
--     body are read by nothing.
--   * `creator_email_templates_get()` answers the same keys, the words from
--     the version in force today.
--   * `creator_email_templates_save(jsonb)` keeps every refusal and checks
--     every row before it writes any; changed words add the next version,
--     live today; a switch or the finance address is written where it was.
--   * `creator_mail_queue(text, uuid)` and `creator_mail_job(text, uuid)`
--     fill the version in force today. No function is redeployed.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates reads the same keys.
-- ROLLBACK: restate the four functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- CREATOR EMAILS ON TEMPLATES ------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select 'creator.' || s.purpose, 'creator', 'en', 1, s.subject, s.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.creator_email_templates s
 where not exists (select 1 from public.templates x where x.key = 'creator.' || s.purpose);

create or replace function public.creator_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'purpose', t.purpose, 'on', t.on_send, 'subject', w.subject, 'body', w.body, 'to_email', t.to_email,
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
    w := public.template_in_force('creator.' || t.purpose, 'en', v_today);
    v_to := nullif(lower(btrim(coalesce(x->>'to_email', ''))), '');
    if t.purpose <> 'review' then v_to := null; end if;
    v_on := coalesce((x->>'on')::boolean, true);
    v_s := public.template_agency_fields(btrim(x->>'subject'));
    v_b := public.template_agency_fields(btrim(x->>'body'));
    if (t.on_send, w.subject, w.body, t.to_email) is distinct from (v_on, v_s, v_b, v_to) then
      v_word := case t.purpose when 'received' then 'Details received' when 'review' then 'Details to review'
        when 'approved' then 'Details approved' when 'changed' then 'Details changed' when 'request' then 'Payment request' when 'posted' then 'Post recorded'
        else 'Payment sent' end;
      v_moved := v_moved || (v_word ||
        case when t.on_send is distinct from v_on
             then ': ' || case when t.on_send then 'Sent → Not sent' else 'Not sent → Sent' end
             when t.to_email is distinct from v_to then ': finance email changed'
             else ': wording changed' end);
      if (w.subject, w.body) is distinct from (v_s, v_b) then
        insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                      created_by_id, published_by_id, published_at)
        values (w.key, 'creator', 'en',
                (select coalesce(max(y.version), 0) + 1 from public.templates y where y.key = w.key and y.language = 'en'),
                v_s, v_b, 'live', v_today, me.id, me.id, now());
      end if;
      update public.creator_email_templates y set on_send = v_on, to_email = v_to, updated_at = now(), updated_by = me.id
       where y.purpose = t.purpose;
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
  if t.purpose is null or not t.on_send then return; end if;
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
  if t.purpose is null or not t.on_send then return; end if;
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

-- END OF CREATOR EMAILS ON TEMPLATES -----------------------------------------

select public.functions_tidy();
