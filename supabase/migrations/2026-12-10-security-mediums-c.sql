-- SECURITY MEDIUMS C (2026-12-10): creators, messages and client feedback
-- each hold to the access their record already asks
--
-- WHY (whole-portal security audit of 10 Dec, medium; QR approved): four
-- functions answered more than the record they serve allows.
--
-- WHAT:
--   * reset_creator_code: a creator's link is reset at Creators Work alone.
--   * wa_may_send: a booking sent on WhatsApp, which carries the creator's
--     own link, needs Creators read as well as Campaigns.
--   * feedback_submit: an answer is filed by the client alone; a signed-in
--     colleague is refused (`colleague`), said on /feedback/. The colleague
--     still copies, sends and resends the link as before.
--   * wa_messages: a copied message keeps its words in Messages; the live
--     link inside a feedback, details form or quotation copy is shown only to
--     a colleague who may hand that link out from its record.
--
-- ORDER: pages first (the creator Reset link and Resend booking read the new
-- refusals; /feedback/ says `colleague`), then this file. No edge function
-- changes. An open tab meets each refusal in words it already has: Reset
-- link and Resend booking are drawn only where the database now answers.
-- Safe to run twice.
--
-- ROLLBACK: restate the four functions as `schema.sql` held them at 7c8605a
-- (`git show 7c8605a:supabase/schema.sql`).

create or replace function public.reset_creator_code(p_creator uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  fresh text;
begin
  if not public.module_on('campaigns') then return jsonb_build_object('error', 'module-off'); end if;
  -- A creator's link is reset at Creators Work, as their profile is saved.
  if not public.is_team() or not public.allowed('campaigns.creators', 'work') then
    return jsonb_build_object('error', 'not-allowed');
  end if;
  fresh := public.new_creator_code();
  update creators set access_code = fresh, code_issued_at = now() where id = p_creator;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('code', fresh);
end $$;
revoke all on function public.reset_creator_code(uuid) from public, anon;
grant execute on function public.reset_creator_code(uuid) to authenticated;

create or replace function public.wa_may_send(p_purpose text, p_to_kind text)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.send_ok('whatsapp') and case p_purpose
    when 'report'   then public.allowed('reports', 'view')
    when 'feedback' then public.allowed('clients', 'view')
    -- a booking carries the creator's own link: Creators read, as a message to them
    when 'creator'  then public.allowed('campaigns', 'view') and public.allowed('campaigns.creators', 'view')
    when 'approval' then p_to_kind = 'contact'
                         and (public.allowed('review.sets', 'view') or public.allowed('campaigns.campaigns', 'view'))
    when 'quotation' then p_to_kind = 'contact' and public.allowed('clients.quotes', 'view')
    when 'offer'    then p_to_kind = 'contact' and public.allowed('clients.documents', 'view')
    when 'representative' then p_to_kind = 'contact' and public.allowed('clients.leads', 'view')
    -- an overdue reminder is a billing send, as its email is (2026-12-08)
    when 'overdue'  then p_to_kind = 'contact' and public.allowed('clients.billing', 'work')
    when 'message'  then case p_to_kind when 'contact' then public.allowed('clients.contacts', 'view')
                                        when 'creator' then public.allowed('campaigns.creators', 'view')
                                        else false end
    else false end
$$;
revoke all on function public.wa_may_send(text, text) from public, anon, authenticated;

create or replace function public.feedback_submit(p_key text, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_req   public.feedback_requests;
  v_cl    public.clients;
  a       jsonb := coalesce(p_answers, '{}'::jsonb);
  q       record;
  v_out   jsonb := '{}'::jsonb;
  v_val   text;
  v_int   int;
  v_lead  int;
  v_band  text;
  v_mgr   int;
  v_ct    public.client_contacts;
  v_resp  uuid;
  v_kword text;
  v_ref   text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{16}$' then
    perform public.feedback_throttle(true);
    return jsonb_build_object('error', 'not_found');
  end if;
  if jsonb_typeof(a) <> 'object' then return jsonb_build_object('error', 'bad-answers'); end if;
  select * into v_req from public.feedback_requests r where r.access_key = p_key for update;
  if not public.feedback_throttle(v_req.id is null) then return jsonb_build_object('error', 'busy'); end if;
  if v_req.id is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into v_cl from public.clients c where c.id = v_req.client_id;
  if v_req.closed_reason = 'answered' then
    return jsonb_build_object('error', 'answered', 'answered_at', v_req.answered_at,
      'request_ref', (select s.request_ref from public.feedback_responses s where s.request_id = v_req.id));
  end if;
  if v_req.closed_at is not null then return jsonb_build_object('error', 'closed'); end if;
  -- The client's answer is the client's: a colleague signed in files none,
  -- whoever handed the link out.
  if auth.uid() is not null and exists (select 1 from public.team_members t
                                         where t.auth_user_id = auth.uid() and t.active) then
    return jsonb_build_object('error', 'colleague');
  end if;

  -- The lead question first: its band chooses which note is asked.
  for q in select * from public.feedback_questions x
            where x.kind = v_req.kind and x.lead loop
    v_val := a ->> q.key;
    if v_val is null or v_val !~ '^[0-9]{1,2}$' then return jsonb_build_object('error', 'required', 'key', q.key); end if;
    v_lead := v_val::int;
    if v_lead < q.scale_min or v_lead > q.scale_max then return jsonb_build_object('error', 'bad-score', 'key', q.key); end if;
    v_band := case when v_lead <= q.band_low_max then 'low' when v_lead <= q.band_mid_max then 'mid' else 'high' end;
  end loop;
  if v_lead is null then return jsonb_build_object('error', 'bad-kind'); end if;

  for q in select * from public.feedback_questions x
            where x.kind = v_req.kind
              and (not x.about_manager or v_req.manager_name is not null)
              and (x.band is null or x.band = v_band)
            order by x.n loop
    v_val := a ->> q.key;
    if q.type = 'scale' then
      if v_val is null or v_val !~ '^[0-9]{1,2}$' then
        if q.required then return jsonb_build_object('error', 'required', 'key', q.key); end if;
        continue;
      end if;
      v_int := v_val::int;
      if v_int < q.scale_min or v_int > q.scale_max then return jsonb_build_object('error', 'bad-score', 'key', q.key); end if;
      v_out := v_out || jsonb_build_object(q.key, v_int);
      if q.about_manager then v_mgr := v_int; end if;
    else
      v_val := nullif(btrim(coalesce(v_val, '')), '');
      if v_val is null then
        if q.required then return jsonb_build_object('error', 'required', 'key', q.key); end if;
        continue;
      end if;
      if length(v_val) > 2000 then return jsonb_build_object('error', 'too-long', 'key', q.key); end if;
      v_out := v_out || jsonb_build_object(q.key, v_val);
    end if;
  end loop;

  -- A signed-in contact of this client is named; anyone else is the link.
  if public.portal_contact_name(v_req.client_id) is not null then
    select * into v_ct from public.client_contacts k
     where k.client_id = v_req.client_id and k.portal_access and k.archived_at is null
       and k.auth_user_id = auth.uid()
     order by k.is_primary desc limit 1;
  end if;

  insert into public.feedback_responses (request_id, client_id, kind, answers, score, band,
    manager_id, manager_score, contact_id, contact_name)
  values (v_req.id, v_req.client_id, v_req.kind, v_out, v_lead, v_band,
    v_req.manager_id, v_mgr, v_ct.id, v_ct.name)
  returning id, request_ref into v_resp, v_ref;
  update public.feedback_requests r set answered_at = now(), closed_at = now(), closed_reason = 'answered',
         opened_at = coalesce(r.opened_at, now())
   where r.id = v_req.id;

  v_kword := case v_req.kind when 'quick' then 'Service rating' else 'Performance review' end;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(v_ct.name, 'Feedback form'), 'client.edited', v_cl.name,
          v_kword || ' answered: ' || v_lead || ' of ' ||
          (select x.scale_max from public.feedback_questions x where x.kind = v_req.kind and x.lead) ||
          coalesce(' · ' || v_ref, ''));
  -- The account manager told, else whoever sent it; a low score says so.
  insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
  select m.id, 'client.feedback',
         case when v_band = 'low' then 'Low score · ' else 'Feedback received · ' end || v_cl.name,
         v_kword || ': ' || v_lead || ' of ' ||
         (select x.scale_max from public.feedback_questions x where x.kind = v_req.kind and x.lead) ||
         case when v_band = 'low' then '. Open the client''s Feedback to follow up.' else '.' end,
         v_cl.id, 'client.feedback:' || v_resp || ':' || m.id
    from public.team_members m
   where m.active and m.id = coalesce(v_req.manager_id, v_req.sent_by)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('ok', true, 'request_ref', v_ref);
end $$;
revoke all on function public.feedback_submit(text, jsonb) from public;
grant execute on function public.feedback_submit(text, jsonb) to anon, authenticated;

create or replace function public.wa_messages(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_from date := date_trunc('month', coalesce(p_month, (now() at time zone public.agency_tz())::date))::date;
  v_a    timestamptz;
  v_b    timestamptz;
  v_team boolean := public.allowed('team', 'view');
  v_quo  boolean := public.allowed('clients.quotes', 'view');
  v_all  boolean := public.allowed('whatsapp', 'manage');
begin
  if me.id is null or not public.allowed('whatsapp', 'view') then return jsonb_build_object('error', 'denied'); end if;
  v_a := v_from::timestamp at time zone public.agency_tz();
  v_b := (v_from + interval '1 month')::timestamp at time zone public.agency_tz();
  return jsonb_build_object(
    'month', v_from,
    'items', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select * from (
          select o.id, o.purpose, o.template, o.category, o.to_kind, o.to_name,
                 case when o.to_kind = 'colleague' and not v_team and o.to_number <> ''
                      then '••••' || right(o.to_number, 4) else o.to_number end as to_number, o.client_id,
                 c.name as client, o.state, o.error, o.created_at, o.sent_at, o.created_by,
                 o.delivered_at, o.read_at, o.failed_at, o.fail_code, o.fail_title, o.ref_kind, o.ref_id,
                 false as by_hand, null::text as body
            from public.wa_outbox o
            left join public.clients c on c.id = o.client_id
           where o.created_at >= v_a and o.created_at < v_b
             and (o.client_id is null or public.client_seen(o.client_id, 'view'))
          union all
          -- Copied to send by hand (EVERY SEND IN MESSAGES, 2026-12-01).
          select w.id, w.purpose, null, null, case when w.contact_id is not null then 'contact' end, w.to_name,
                 '', w.client_id, c.name, 'copied', null, w.created_at, w.created_at, t.name,
                 null, null, null, null, null,
                 case when w.feedback_id is not null then 'feedback' when w.quotation_id is not null then 'quotation' end,
                 coalesce(w.feedback_id, w.quotation_id),
                 true,
                 -- A copy's live link is shown to whoever may hand that link
                 -- out from its record; anyone else reads the words alone.
                 case when w.purpose not in ('feedback', 'details', 'details_form')
                        or (w.purpose = 'feedback' and public.allowed('clients', 'work')
                            and w.client_id is not null and public.client_seen(w.client_id, 'work'))
                        or (w.purpose = 'details_form' and public.allowed('clients.billing', 'work')
                            and w.client_id is not null and public.client_seen(w.client_id, 'work'))
                        or (w.purpose = 'details' and public.allowed('clients.quotes', 'work')
                            and (w.client_id is null or public.client_seen(w.client_id, 'work')))
                      then w.body
                      else regexp_replace(w.body, '(https?://)?[A-Za-z0-9.-]+\.[A-Za-z]{2,}/[^\s]*', '[Link not shown]', 'g') end
            from public.wa_copies w
            left join public.clients c on c.id = w.client_id
            left join public.team_members t on t.id = w.created_by
           where w.created_at >= v_a and w.created_at < v_b
             and (case when w.client_id is not null then public.client_seen(w.client_id, 'view')
                       when w.quotation_id is not null then v_quo
                       else v_all or w.created_by = me.id end)
        ) u
        order by u.created_at desc
        limit 2000) x), '[]'::jsonb),
    'counts', (select jsonb_build_object(
        'utility',        count(*) filter (where o.category = 'utility'),
        'marketing',      count(*) filter (where o.category = 'marketing'),
        'authentication', count(*) filter (where o.category = 'authentication'))
      from public.wa_outbox o
     where o.state = 'sent' and o.failed_at is null and o.created_at >= v_a and o.created_at < v_b)
     || jsonb_build_object('copied', (select count(*) from public.wa_copies w
                                       where w.created_at >= v_a and w.created_at < v_b
                                         and (case when w.client_id is not null then public.client_seen(w.client_id, 'view')
                                                   when w.quotation_id is not null then v_quo
                                                   else v_all or w.created_by = me.id end))),
    'queue', (select jsonb_build_object(
        'queued',  count(*) filter (where o.state = 'queued'),
        'sending', count(*) filter (where o.state = 'sending'),
        'failed',  count(*) filter (where o.state = 'failed' and o.created_at > now() - interval '7 days'),
        -- Not confirmed: may have reached the person, so a colleague looks
        -- before sending again (2026-10-17).
        'unknown', count(*) filter (where o.state = 'unknown' and o.created_at > now() - interval '7 days'),
        'oldest',  min(o.created_at) filter (where o.state in ('queued', 'sending')))
      from public.wa_outbox o));
end $$;
revoke all on function public.wa_messages(date) from public, anon;
grant execute on function public.wa_messages(date) to authenticated;

-- END OF SECURITY MEDIUMS C ---------------------------------------------------
select public.functions_tidy();
