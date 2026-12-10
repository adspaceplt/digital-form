-- SECURITY LOWS G (2026-12-10): creators, campaigns, content and devices,
-- from the whole-portal security audit of 10 Dec 2026
--
-- WHY (QR's go, 10 Dec): the audit's low findings for creators, campaigns,
-- content and devices, closed at their cause.
--
-- WHAT:
--   * A figures check is kept only by the report-draft function itself
--     (`ai_check_done`, service role alone, its result and basis held to a
--     size).
--   * A creator's file that changes its address, round or booking voids the
--     quality checks of the round it left, as a new file does; a file on an
--     approved booking is never moved, readdressed or re-rounded from a page
--     (`campaign_deliverables_qc_void`, `campaign_deliverables_guard`).
--   * A scene picture is kept only at the agency's CDN, in the script's
--     client's folder (`video_script_picture`).
--   * A creator's bills list names only bookings of clients in the
--     reader's scope (`creator_bills_list`).
--   * A booking a creator no longer holds (withdrawn, replaced) shows them
--     its campaign and state alone (`get_creator`).
--   * Below `campaigns.rate` Edit a booking keeps its creator and campaign;
--     an agreed price is never changed by a direct write
--     (`campaign_options_rate_guard`).
--   * A confirmation keyed in by the team is always filed as keyed in, its
--     source kept as chosen (`campaign_confirm_creators`).
--   * A confirmation's record of the bookings and prices is read through the
--     functions alone: the browser reads every other column
--     (`campaign_confirmations.snapshot`).
--   * A colleague's device stops hearing their notifications once the
--     sign-in it was turned on under ends, and every device once no
--     sign-in of theirs is left (`push_subscriptions.session_id`,
--     `push_subscribe`, `auth_sessions_push_end` on `auth.sessions`).
--   * The retired Supabase `content` bucket takes no writes
--     (`content_team_write` dropped; its one file kept).
--
-- ORDER: pages first (no page reads what this file withholds), then this
-- file, then the report-draft edge function (keeps a figures check through
-- the service role). Between this file and that deploy, a figures check
-- still answers the page; its kept copy for the reviewer is not saved.
-- Safe to run twice.
--
-- ROLLBACK: restore the restated functions from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql),
-- then:
--   grant select on table public.campaign_confirmations to authenticated;
--   grant execute on function public.ai_check_done(uuid, boolean, jsonb, jsonb) to authenticated;
--   drop trigger if exists auth_sessions_push_end on auth.sessions;
--   drop function if exists public.auth_sessions_push_end();
--   alter table public.push_subscriptions drop column if exists session_id;
--   recreate `content_team_write` as supabase/schema.sql's earlier band does.

-- SECURITY LOWS G -----------------------------------------------------------

create or replace function public.ai_check_done(p_id uuid, p_ok boolean, p_result jsonb, p_basis jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ok boolean := p_ok and coalesce(octet_length(p_result::text), 0) <= 200000
                       and coalesce(octet_length(p_basis::text), 0) <= 2000000;
begin
  update public.ai_drafts d
     set outcome = case when v_ok then 'drafted' else 'failed' end,
         result = case when v_ok then p_result end,
         basis = case when v_ok then p_basis end
   where d.id = p_id and d.purpose = 'check' and d.outcome = 'pending';
end $$;
/* The report-draft function's alone, through the service role: a press is
   kept as the check answered it, never as a page says it did. */
revoke all on function public.ai_check_done(uuid, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ai_check_done(uuid, boolean, jsonb, jsonb) to service_role;

create or replace function public.campaign_deliverables_qc_void() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  /* A file's content is its address, its round and its booking: a change
     to any of them voids the round's checks as a new file does. */
  if tg_op = 'UPDATE' and (new.removed_at, new.url, new.round, new.option_id)
                          is not distinct from (old.removed_at, old.url, old.round, old.option_id) then
    return new;
  end if;
  update public.option_qc q set voided_at = now()
    from public.campaign_options o
   where o.id in (new.option_id, case when tg_op = 'UPDATE' then old.option_id end)
     and o.state = 'submitted'
     and q.option_id = o.id and q.round = coalesce(o.revision_round, 0)
     and q.voided_at is null;
  return new;
end $$;
revoke all on function public.campaign_deliverables_qc_void() from public, anon, authenticated;

create or replace function public.campaign_deliverables_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') and (new.hidden_at is not null or new.hidden_by is not null) then
      raise exception 'hide-function' using hint = 'Hide and Restore go through campaign_file_hide.';
    end if;
    return new;
  end if;
  if current_user in ('authenticated', 'anon')
     and new.removed_at is not null and old.removed_at is null
     and exists (select 1 from public.campaign_options o
                  where o.id in (old.option_id, new.option_id) and o.state in ('scheduled', 'posted', 'completed')) then
    raise exception 'approved-hide' using hint = 'An approved file is hidden, not removed.';
  end if;
  /* An approved file stays the file, the round and the booking approved. */
  if current_user in ('authenticated', 'anon')
     and (new.option_id, new.url, new.round) is distinct from (old.option_id, old.url, old.round)
     and exists (select 1 from public.campaign_options o
                  where o.id in (old.option_id, new.option_id) and o.state in ('scheduled', 'posted', 'completed')) then
    raise exception 'approved-hide' using hint = 'An approved file is hidden, not changed.';
  end if;
  if current_user in ('authenticated', 'anon')
     and (new.hidden_at, new.hidden_by) is distinct from (old.hidden_at, old.hidden_by) then
    raise exception 'hide-function' using hint = 'Hide and Restore go through campaign_file_hide.';
  end if;
  return new;
end $$;
revoke all on function public.campaign_deliverables_guard() from public, anon, authenticated;

create or replace function public.video_script_picture(p_script uuid, p_scene uuid, p_kind text, p_url text,
                                                       p_press uuid default null, p_thumb text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  s     public.video_scripts;
  sc    public.video_script_scenes;
  v_cl  text;
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
  v_det text;
  v_th  text := nullif(btrim(coalesce(p_thumb, '')), '');
begin
  if me.id is null or not public.allowed('scripts', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into s from public.video_scripts x where x.id = p_script for update;
  if s.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(s.client_id, 'work') then return jsonb_build_object('error', 'client-scope'); end if;
  select * into sc from public.video_script_scenes y where y.id = p_scene and y.script_id = p_script;
  if sc.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if coalesce(p_kind, '') not in ('photo', 'ai') then return jsonb_build_object('error', 'bad-kind'); end if;
  /* Only an address sign-upload makes for this script's client: the CDN,
     the client's own folder, a random name and a short extension. */
  if v_url is not null and v_url !~ ('^' || regexp_replace(public.agency('cdn_base'), '([.?*+^$|(){}\[\]\\])', '\\\1', 'g')
                            || '/content/' || s.client_id::text
                            || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,5}$') then
    return jsonb_build_object('error', 'bad-url');
  end if;
  if v_th is not null and (v_th !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or length(v_th) > 200000) then
    return jsonb_build_object('error', 'bad-thumb');
  end if;
  if p_kind = 'ai' then
    if v_url is null then return jsonb_build_object('error', 'bad-url'); end if;
    if not exists (select 1 from public.ai_drafts d where d.id = p_press and d.team_member_id = me.id
                    and d.purpose = 'picture' and d.script_id = p_script and d.created_at > now() - interval '1 day') then
      return jsonb_build_object('error', 'bad-press');
    end if;
    update public.video_script_scenes y set ai_url = v_url, ai_at = now(), ai_thumb = v_th where y.id = p_scene;
    v_det := 'Scene ' || sc.position || ' picture drawn with AI';
  elsif v_url is null then
    if sc.photo_url is null then return jsonb_build_object('ok', true, 'changed', false); end if;
    update public.video_script_scenes y set photo_url = null, photo_by = null, photo_at = null, photo_thumb = null where y.id = p_scene;
    v_det := 'Scene ' || sc.position || ' photo removed';
  else
    update public.video_script_scenes y set photo_url = v_url, photo_by = me.name, photo_at = now(), photo_thumb = v_th where y.id = p_scene;
    v_det := 'Scene ' || sc.position || ' photo ' || case when sc.photo_url is null then 'added' else 'replaced' end;
  end if;
  select c.name into v_cl from public.clients c where c.id = s.client_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'script.saved', v_cl, public.video_script_label(s) || ' · ' || v_det);
  return jsonb_build_object('ok', true, 'changed', true);
end $$;
revoke all on function public.video_script_picture(uuid, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.video_script_picture(uuid, uuid, text, text, uuid, text) to authenticated;

create or replace function public.creator_bills_list(p_creator uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pay boolean := public.ops_granted('campaigns.pay', 'view'); l public.bukku_links;
begin
  if (public.ops_me()).id is null or not public.allowed('campaigns.creators', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.creators c where c.id = p_creator) then return jsonb_build_object('error', 'not-found'); end if;
  select * into l from public.bukku_links x where x.kind = 'creator' and x.record_id = p_creator;
  return jsonb_build_object('ok', true, 'pay', v_pay, 'linked', l.contact_id is not null,
    'read_at', (select max(b.read_at) from public.creator_bills b where b.creator_id = p_creator),
    -- The creator fees (2026-11-13): the standard fee, and whether the
    -- account a bill is posted to is set, at Creator payments View alone.
    'standard_fee', case when v_pay then (select jsonb_build_object('amount', s.amount, 'currency', s.currency)
        from public.creator_standard_fees s where s.creator_id = p_creator) end,
    'bill_account', case when v_pay then exists (select 1 from public.bukku_settings s where s.id = 1 and s.bill_account is not null) end,
    'jobs', coalesce((select jsonb_agg(jsonb_build_object(
        'option', o.id, 'job', public.creator_job_ref(o.id), 'earlier_job', o.earlier_job, 'state', o.state,
        'campaign', m.title, 'campaign_id', m.id, 'posted_on', o.posted_on, 'pay_by', o.pay_by,
        'fee', case when v_pay then (select jsonb_build_object('amount', f.amount, 'currency', f.currency, 'source', f.source)
                 from public.creator_fees f where f.option_id = o.id) end,
        'bill', (select jsonb_build_object('number', b.number, 'ref_no', b.ref_no, 'status', b.status, 'date', b.bill_date,
                   'amount', case when v_pay then b.amount end, 'currency', b.currency, 'paid_on', case when b.status = 'paid' then coalesce(b.paid_on, (b.paid_seen_at at time zone public.agency_tz())::date) end)
                   from public.creator_bills b where b.option_id = o.id and not b.gone
                  order by (b.status = 'processing') desc, b.bill_date desc nulls last limit 1))
        order by o.posted_on desc nulls first, m.created_at desc)
        from public.campaign_options o join public.campaigns m on m.id = o.campaign_id
       where o.creator_id = p_creator and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
         and public.client_seen(m.client_id, 'view')), '[]'::jsonb),
    -- a creator's past job IDs from before the portal, each with the bill
    -- whose reference or number holds it
    'past', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'ref', e.ref,
        'bill', (select jsonb_build_object('number', b.number, 'ref_no', b.ref_no, 'status', b.status, 'date', b.bill_date,
                   'amount', case when v_pay then b.amount end, 'currency', b.currency, 'paid_on', case when b.status = 'paid' then coalesce(b.paid_on, (b.paid_seen_at at time zone public.agency_tz())::date) end)
                   from public.creator_bills b
                  where b.creator_id = p_creator and b.option_id is null and not b.gone
                    and length(public.creator_ref_key(e.ref)) >= 4
                    and (position(public.creator_ref_key(e.ref) in public.creator_ref_key(b.ref)) > 0
                      or position(public.creator_ref_key(e.ref) in public.creator_ref_key(b.number)) > 0)
                  order by (b.status = 'processing') desc, b.bill_date desc nulls last limit 1))
        order by e.ref desc)
        from public.creator_earlier_jobs e where e.creator_id = p_creator and e.removed_at is null), '[]'::jsonb),
    'earlier', coalesce((select jsonb_agg(jsonb_build_object('number', b.number, 'ref', b.ref, 'ref_no', b.ref_no, 'status', b.status, 'date', b.bill_date,
        'amount', case when v_pay then b.amount end, 'currency', b.currency, 'paid_on', case when b.status = 'paid' then coalesce(b.paid_on, (b.paid_seen_at at time zone public.agency_tz())::date) end) order by b.bill_date desc nulls last)
        from public.creator_bills b where b.creator_id = p_creator and b.option_id is null and not b.gone
         and not exists (select 1 from public.creator_earlier_jobs e
                          where e.creator_id = p_creator and e.removed_at is null and length(public.creator_ref_key(e.ref)) >= 4
                            and (position(public.creator_ref_key(e.ref) in public.creator_ref_key(b.ref)) > 0
                              or position(public.creator_ref_key(e.ref) in public.creator_ref_key(b.number)) > 0))), '[]'::jsonb));
end $$;
revoke all on function public.creator_bills_list(uuid) from public, anon;
grant execute on function public.creator_bills_list(uuid) to authenticated;

create or replace function public.get_creator(p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cr     creators%rowtype;
  v_id   uuid;
  v_lock integer;
begin
  select t.o_creator, t.o_locked into v_id, v_lock from public.creator_code_try(p_code) t;
  if v_lock is not null then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  select * into cr from creators where id = v_id;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  if not cr.active then return jsonb_build_object('error', 'inactive'); end if;

  return jsonb_build_object(
    /* Who they are to us: the name the team keyed, since when, and the
       profile links the client's selection page opens, which they may keep
       up to date themselves. Never `client_rate`: that is the client's
       price, not theirs to read. */
    'creator', jsonb_build_object('name', cr.name, 'code', cr.access_code,
      'since', cr.created_at,
      'profiles', coalesce((
        select jsonb_agg(jsonb_build_object('platform', p.platform, 'handle', p.handle, 'url', p.url)
                         order by p.platform, p.url)
          from creator_profiles p where p.creator_id = cr.id), '[]'::jsonb)),
    'bookings', coalesce((
      select jsonb_agg(b order by b->>'sort')
      from (
        /* A booking the creator no longer holds is its campaign and its
           state alone: no shoot, contact, brief or file. */
        select case when o.state in ('withdrawn', 'replaced') then jsonb_build_object(
          'id', o.id,
          'sort', '9999' || c.title,
          'campaign', c.title,
          'campaign_zh', c.title_zh,
          'state', o.state,
          'posts', '[]'::jsonb,
          'files', '[]'::jsonb)
        else jsonb_build_object(
          'id', o.id,
          'sort', coalesce(o.visit_date::text, '9999') || c.title,
          'campaign', c.title,
          'campaign_zh', c.title_zh,
          'brand', cl.name,
          'brief', c.brief,
          'brief_zh', c.brief_zh,
          'deliverable', c.deliverable,
          'push_format', c.push_format,
          'platforms', (select string_agg(cop.platform, ', ' order by cop.position) from public.campaign_option_platforms cop where cop.option_id = o.id),
          /* NO RATE, AND NO CURRENCY. `campaign_options.rate` is what the
             client is quoted for this booking and carries our markup, so it
             is not the creator's to read and is certainly not "their fee";
             what a creator is paid is agreed with them and claimed on AP01,
             which the page links to once the work is approved. `currency`
             existed only to format that one figure and names the client's
             market, which is a fact about the client. */
          'state', o.state,
          'visit_date', o.visit_date,
          'visit_time', o.visit_time,
          'visit_location', o.visit_location,
          'visit_pic', o.visit_pic,
          'visit_pic_phone', o.visit_pic_phone,
          'tracking_no', o.tracking_no,
          'submission_due', o.submission_due,
          'planned_publish', o.planned_publish,
          'revision_round', o.revision_round,
          /* The open request's note, whoever made it: the client's through
             their page, the team's through the send-back (2026-09-27). A
             team round sent back before the record held it is in
             `drop_reason`. */
          'change_note', case when o.state = 'changes' then coalesce(
            (select r.note from public.option_reviews r
              where r.option_id = o.id and r.decision = 'changes' and r.undone_at is null
                and r.source = case when coalesce(o.changes_by, 'client') = 'team' then 'team' else 'client' end
              order by r.created_at desc limit 1),
            case when o.changes_by = 'team' then o.drop_reason end) end,
          /* Each placement's post and its numbers, and the period the team
             set to count them over: the creator fills in the link and the
             figures here (2026-09-27). */
          'posts', coalesce((
            select jsonb_agg(jsonb_build_object(
              'platform', pp.platform, 'post_url', pp.post_url,
              'published_at', pp.published_at,
              'measure_from', pp.measure_from, 'measure_to', pp.measure_to,
              'impressions', pp.impressions, 'engagements', pp.engagements,
              'views', pp.views, 'measured_at', pp.measured_at,
              'entered_by', pp.entered_by) order by pp.platform)
            from public.option_posts pp where pp.option_id = o.id), '[]'::jsonb),
          'caption', o.draft_caption,
          'submitted_at', o.submitted_at,
          'rating', o.creator_rating,
          'can_deliver', public.creator_can_deliver(o.state),
          'files', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', d.id, 'url', d.url, 'name', d.name, 'kind', d.kind,
              'bytes', d.bytes, 'round', d.round)
              order by d.uploaded_at)
            from campaign_deliverables d
             where d.option_id = o.id and d.removed_at is null), '[]'::jsonb)
        ) end as b
        from campaign_options o
        join campaigns c on c.id = o.campaign_id
        join clients cl on cl.id = c.client_id
        where o.creator_id = cr.id
          and c.state <> 'draft'
          and o.state in ('confirmed', 'pending_visit', 'pending_delivery',
                          'pending_draft', 'submitted', 'reviewing', 'changes',
                          'scheduled', 'posted', 'completed', 'withdrawn', 'replaced')
      ) rows), '[]'::jsonb));
end $$;
grant execute on function public.get_creator(text) to anon, authenticated;

create or replace function public.campaign_options_rate_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  /* Once the client has agreed at a price, that price stands, whoever
     writes (as campaign_option_rate_set refuses). */
  if tg_op = 'UPDATE' and new.rate is distinct from old.rate
     and old.state not in ('option', 'shortlisted', 'backup') then
    raise exception 'The client has agreed to this rate, so it cannot be changed.'
      using errcode = 'P0001', hint = 'agreed';
  end if;
  if public.allowed('campaigns.rate', 'work') then return new; end if;
  if tg_op = 'INSERT' then
    new.rate := public.campaign_option_list_rate(new.campaign_id, new.creator_id);
    if new.rate is null or new.rate <= 0 then
      raise exception 'This creator has no client rate. Set the rate in the Creators List.' using errcode = 'P0001', hint = 'rate-unset';
    end if;
    return new;
  end if;
  /* The price belongs to its creator and campaign: neither moves under it. */
  if new.rate is distinct from old.rate
     or new.creator_id is distinct from old.creator_id
     or new.campaign_id is distinct from old.campaign_id then
    raise exception 'You do not have permission to change the client rate. Please ask an admin.'
      using errcode = '42501', hint = 'rate-denied';
  end if;
  return new;
end $$;
revoke all on function public.campaign_options_rate_guard() from public, anon;

create or replace function public.campaign_confirm_creators(
  p_campaign uuid, p_options uuid[], p_person text, p_source text, p_idem text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       public.team_members;
  c        public.campaigns%rowtype;
  v_ids    uuid[] := array(select distinct x from unnest(coalesce(p_options, '{}'::uuid[])) x where x is not null);
  v_idem   text := left(nullif(btrim(coalesce(p_idem, '')), ''), 64);
  v_person text;
  v_source text := case when p_source in ('portal', 'whatsapp', 'email', 'call') then p_source else 'whatsapp' end;
  v_ok     integer;
  v_snap   jsonb;
  v_booked integer;
begin
  if not public.allowed('campaigns.campaigns', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into me from public.ops_me();
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_scope_ok('campaign', c.id, 'work') then
    return jsonb_build_object('error', 'client-scope');
  end if;
  if v_idem is not null and exists (select 1 from public.campaign_confirmations k
                                     where k.campaign_id = c.id and k.idem = v_idem) then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  if cardinality(v_ids) = 0 then return jsonb_build_object('error', 'empty'); end if;
  select count(*) into v_ok from public.campaign_options o
   where o.id = any (v_ids) and o.campaign_id = c.id and o.state = 'shortlisted';
  if v_ok <> cardinality(v_ids) then
    return jsonb_build_object('error', 'stale', 'count', cardinality(v_ids) - v_ok);
  end if;
  -- Never more booked than the campaign's slots (second audit, item 10).
  v_booked := public.campaign_booked(c.id);
  if v_booked + cardinality(v_ids) > coalesce(c.slots, 0) then
    return jsonb_build_object('error', 'over-slots', 'slots', c.slots, 'booked', v_booked);
  end if;
  v_person := coalesce(nullif(btrim(coalesce(p_person, '')), ''), me.name);

  select jsonb_agg(jsonb_build_object('id', o.id, 'creator', cr.name, 'rate', o.rate, 'as', o.state)
                   order by o.position, o.added_at)
    into v_snap
    from public.campaign_options o join public.creators cr on cr.id = o.creator_id
   where o.id = any (v_ids);
  insert into public.campaign_confirmations (campaign_id, kind, person, source, idem, snapshot)
  /* Keyed in by the team, whatever it names as the source: only the
     client's own page files kind `client` (confirm_selection_with). */
  values (c.id, 'keyed_in',
          v_person, v_source, v_idem, coalesce(v_snap, '[]'::jsonb));
  update public.campaign_options
     set state = 'confirmed', confirmed_at = now(), confirmed_by = v_person
   where id = any (v_ids);
  update public.campaigns set state = 'production' where id = c.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'campaign.locked', c.title,
          cardinality(v_ids)::text || ' creators · ' || v_person);

  return jsonb_build_object('ok', true, 'confirmed', cardinality(v_ids));
end $$;
revoke all on function public.campaign_confirm_creators(uuid, uuid[], text, text, text) from public, anon;
grant execute on function public.campaign_confirm_creators(uuid, uuid[], text, text, text) to authenticated;

alter table public.push_subscriptions add column if not exists session_id uuid;
comment on column public.push_subscriptions.session_id is 'external: the auth session a colleague''s device was turned on under; its end ends the device.';

create or replace function public.push_subscribe(
  p_audience text, p_ref text, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'en')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_target uuid;
  v_lang   text := case when p_lang = 'zh' then 'zh' else 'en' end;
  v_lock   integer;
  v_sess   uuid;
begin
  if not public.push_endpoint_ok(p_endpoint)
     or coalesce(length(p_p256dh), 0) not between 80 and 100
     or coalesce(length(p_auth), 0) not between 16 and 32 then
    return jsonb_build_object('error', 'bad-subscription');
  end if;
  if p_audience not in ('team', 'client', 'creator') then
    return jsonb_build_object('error', 'bad-audience');
  end if;
  if p_audience = 'creator' then
    select t.o_creator, t.o_locked into v_target, v_lock from public.creator_code_try(p_ref) t;
    if v_lock is not null then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  end if;
  v_target := public.push_target(p_audience, p_ref);
  if p_audience = 'team' then
    begin
      v_sess := nullif(auth.jwt() ->> 'session_id', '')::uuid;
    exception when others then v_sess := null;
    end;
  end if;
  if v_target is null then
    return jsonb_build_object('error', case when p_audience = 'team' then 'not-team' else 'not-found' end);
  end if;

  if not exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint and s.target = v_target) then
    perform pg_advisory_xact_lock(hashtext('push_subscribe:' || v_target::text));
    if (select count(*) from public.push_subscriptions s
         where s.target = v_target and s.created_at > now() - interval '1 hour') >= 5
       or (select count(*) from public.push_subscriptions s where s.target = v_target) >= 20 then
      return jsonb_build_object('error', 'too-many');
    end if;
  end if;

  if p_audience in ('team', 'creator') then
    delete from public.push_subscriptions s
     where s.endpoint = p_endpoint and s.audience = p_audience and s.target <> v_target;
  end if;
  /* A colleague's device is held to the sign-in it was turned on under:
     that session ended, its notifications end (auth_sessions_push_end). */
  insert into public.push_subscriptions
    (endpoint, p256dh, auth, audience, team_member_id, campaign_id, creator_id, lang, session_id)
  values (p_endpoint, p_p256dh, p_auth, p_audience,
          case when p_audience = 'team' then v_target end,
          case when p_audience = 'client' then v_target end,
          case when p_audience = 'creator' then v_target end, v_lang,
          case when p_audience = 'team' then v_sess end)
  on conflict (endpoint, target) do update
     set lang = excluded.lang, seen_at = now(),
         session_id = coalesce(excluded.session_id, public.push_subscriptions.session_id);
  -- Only this target's row: another link's never takes these keys (audit 2026-11-29, 10).
  update public.push_subscriptions s set p256dh = p_p256dh, auth = p_auth
   where s.endpoint = p_endpoint and s.target = v_target and (s.p256dh <> p_p256dh or s.auth <> p_auth);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.push_subscribe(text, text, text, text, text, text) from public;
grant execute on function public.push_subscribe(text, text, text, text, text, text) to anon, authenticated;

/* A colleague's sign-in ended (signed out on one device or on every one,
   from Team or by the sign-in itself): the notifications turned on under it
   end, and once no sign-in of theirs is left, every device of theirs. Never
   holds the sign-out it follows. */
create or replace function public.auth_sessions_push_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    delete from public.push_subscriptions s
     where s.audience = 'team' and s.session_id = old.id;
    if not exists (select 1 from auth.sessions x where x.user_id = old.user_id) then
      delete from public.push_subscriptions s
       where s.audience = 'team'
         and s.team_member_id in (select t.id from public.team_members t where t.auth_user_id = old.user_id);
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.auth_sessions_push_end() from public, anon, authenticated;
drop trigger if exists auth_sessions_push_end on auth.sessions;
create trigger auth_sessions_push_end after delete on auth.sessions
  for each row execute function public.auth_sessions_push_end();

/* A confirmation's record of the bookings and their prices is read
   through the functions alone: a browser reads every other column. */
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'campaign_confirmations' and column_name <> 'snapshot';
  revoke select on table public.campaign_confirmations from anon, authenticated;
  execute format('grant select (%s) on table public.campaign_confirmations to authenticated', cols);
end $$;

/* The retired Supabase `content` bucket (every upload has gone to S3 since
   2026-09-28) takes no writes; its one file stays where it is. */
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'content_team_write') then
    drop policy content_team_write on storage.objects;
  end if;
end $$;

-- END OF SECURITY LOWS G ----------------------------------------------------

select public.functions_tidy();
