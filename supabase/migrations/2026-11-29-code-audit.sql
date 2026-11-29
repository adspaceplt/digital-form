-- ===========================================================================
-- CODE AUDIT OF 29 NOVEMBER (2026-11-29)
-- ===========================================================================
-- WHY: the code audit of 2026-11-29 (findings 1, 9, 10, 11 and 16, approved
-- by the user the same day).
-- WHAT CHANGES
--   * `activity_log_stamp`: a colleague's own insert is filed under their
--     own id (`ops_me()`), never an id the page wrote.
--   * `link_hit`: counts a visit only when the links Worker sends it with
--     the relay secret (`ip_relay_secret`, the Worker's IP_RELAY_SECRET);
--     any other caller is answered nothing and counts nothing.
--   * `push_subscribe`: a device's new keys are written on its own row for
--     this target alone.
--   * `agency_tz()`: stable, not immutable (the profile's zone can change).
--   * `hiring_retention`: answers the candidates it deleted.
--   * `mail_retention`: an email's queued name is cleared 12 months on, once
--     it left the queue.
-- ORDER: the links Worker (relaying `link_hit`), then this file. A Worker
--   not yet relaying is answered nothing: visits go uncounted, nothing else.
--   Safe to run twice.
-- ROLLBACK: each function from its last definition before this banner in
--   `schema.sql` (agency_tz back to immutable).
-- ===========================================================================

create or replace function public.activity_log_stamp()
returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    new.actor := coalesce(nullif(lower(auth.jwt() ->> 'email'), ''), 'unknown');
    -- A colleague files a line under their own id alone (audit 2026-11-29, 1).
    new.actor_id := (public.ops_me()).id;
    new.created_at := now();
    -- A line's facts are a function's alone (QUOTATION LINK ACTIVITY).
    new.meta := null;
  end if;
  return new;
end $$;
revoke all on function public.activity_log_stamp() from public, anon, authenticated;
create or replace trigger activity_log_stamp before insert on public.activity_log
  for each row execute function public.activity_log_stamp();

create or replace function public.link_hit(p_slug text, p_qr text default null)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_code text := lower(btrim(coalesce(p_qr, '')));
  v_day  date := (now() at time zone public.agency_tz())::date;
  h json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
begin
  -- Counted only as the links Worker sends it, beside the relay secret
  -- (audit 2026-11-29, 9); nothing of the visitor is sent.
  if nullif(h ->> 'x-adspace-relay', '') is null
     or h ->> 'x-adspace-relay' is distinct from (select s.value from public.app_secrets s where s.key = 'ip_relay_secret') then
    return;
  end if;
  if not exists (select 1 from public.links l where l.slug = v_slug and l.active) then return; end if;
  if v_code <> '' and not exists (
       select 1 from public.link_qrs q where q.code = v_code and q.slug = v_slug and q.active) then
    return;
  end if;
  insert into public.link_clicks (slug, code, day, n) values (v_slug, v_code, v_day, 1)
  on conflict (slug, code, day) do update set n = public.link_clicks.n + 1;
  /* Kept three years, as the Activity record. */
  delete from public.link_clicks c where c.slug = v_slug and c.day < (v_day - interval '3 years')::date;
end $$;
revoke all on function public.link_hit(text, text) from public;
grant execute on function public.link_hit(text, text) to anon, authenticated;

create or replace function public.push_subscribe(
  p_audience text, p_ref text, p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'en')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_target uuid;
  v_lang   text := case when p_lang = 'zh' then 'zh' else 'en' end;
  v_lock   integer;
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
  insert into public.push_subscriptions
    (endpoint, p256dh, auth, audience, team_member_id, campaign_id, creator_id, lang)
  values (p_endpoint, p_p256dh, p_auth, p_audience,
          case when p_audience = 'team' then v_target end,
          case when p_audience = 'client' then v_target end,
          case when p_audience = 'creator' then v_target end, v_lang)
  on conflict (endpoint, target) do update
     set lang = excluded.lang, seen_at = now();
  -- Only this target's row: another link's never takes these keys (audit 2026-11-29, 10).
  update public.push_subscriptions s set p256dh = p_p256dh, auth = p_auth
   where s.endpoint = p_endpoint and s.target = v_target and (s.p256dh <> p_p256dh or s.auth <> p_auth);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.push_subscribe(text, text, text, text, text, text) from public;
grant execute on function public.push_subscribe(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.agency_tz()
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text;
begin
  select a.value into v from public.agency_profile a where a.key = 'time_zone';
  if coalesce(v, '') = '' then
    raise exception 'agency_profile: no time_zone' using errcode = 'no_data_found';
  end if;
  return v;
end $$;
revoke all on function public.agency_tz() from public, anon;
grant execute on function public.agency_tz() to authenticated, service_role;

create or replace function public.hiring_retention()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_days int := coalesce(public.app_setting('hiring_link_days', v_today)::int, 30);
  v_keep int := coalesce(public.app_setting('hiring_keep_months', v_today)::int, 12);
  v_n int;
  v_ids uuid[];
begin
  select coalesce(array_agg(c.id), '{}') into v_ids from public.hiring_candidates c
   where c.stage <> 'hired' and (
         (c.stage = 'pool' and c.pool_consent = 'yes' and c.pool_until < now())
      or (c.stage = 'pool' and c.pool_consent = 'asked' and c.outcome_at + make_interval(days => v_days) < now())
      or (c.stage = 'closed' and coalesce(c.outcome_at, c.updated_at) + make_interval(months => v_keep) < now())
      or (c.removed_at is not null and c.removed_at + make_interval(months => v_keep) < now()));
  -- Their offer's and contract's signing steps go with them (RETENTION AND
  -- JOBS HELD): the steps name the document, never the candidate, so the
  -- cascade never reached them.
  delete from public.signing_steps g
   where g.doc_kind = 'hiring_doc'
     and g.doc_id in (select d.id from public.hiring_docs d where d.candidate_id = any(v_ids));
  -- The candidates deleted, never the files filed (audit 2026-11-29, 16).
  with gone as (
    delete from public.hiring_candidates c
     where c.id = any(v_ids)
    returning c.cv_path),
  filed as (
    insert into public.hiring_files_gone (path) select g.cv_path from gone g where g.cv_path is not null
    on conflict (path) do nothing)
  select count(*) into v_n from gone;
  return v_n;
end $$;
revoke all on function public.hiring_retention() from public, anon, authenticated;

create or replace function public.mail_retention()
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  n integer := 0;
  k integer;
begin
  update public.team_emails x set to_email = '', to_name = null, cc_email = null, reply_to = null, body = ''
   where x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.client_emails x set to_email = '', cc_email = null, reply_to = null, body = ''
   where x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.supplier_emails x set to_email = '', cc_email = null, body = ''
   where x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.invoice_emails x set to_email = '', cc_email = null, body = ''
   where x.created_at < now() - interval '12 months' and x.status <> 'sending' and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.creator_emails x set to_email = '', body = ''
   where x.created_at < now() - interval '12 months' and x.status not in ('queued', 'sending') and (x.to_email <> '' or x.body <> '');
  get diagnostics k = row_count; n := n + k;
  update public.system_emails x set to_email = '', to_name = null, body = null
   where x.created_at < now() - interval '12 months' and (x.to_email <> '' or x.body is not null);
  get diagnostics k = row_count; n := n + k;
  -- The queue's name for whom an email went, once it left the queue (audit
  -- 2026-11-29, 16): its message is emptied as it closes.
  update public.mail_queue x set to_name = null
   where x.created_at < now() - interval '12 months' and x.status not in ('queued', 'sending') and x.to_name is not null;
  get diagnostics k = row_count; n := n + k;
  -- A signing code's details: an unused one 30 days after it expired, a
  -- used one a year on (the signature itself is kept on its quotation).
  update public.quote_sign_codes x set email = '', payload = '{}'::jsonb
   where (x.email <> '' or x.payload <> '{}'::jsonb)
     and ((x.used_at is null and x.expires_at < now() - interval '30 days') or x.used_at < now() - interval '12 months');
  get diagnostics k = row_count; n := n + k;
  -- An address an email filed in the Activity record before 2026-11-04,
  -- deleted on the email's own clock (audit 2026-11-04): the senders' own
  -- lines alone (emailed to …), never a contact or supplier edit's from
  -- and to, which the record keeps its three years (audit 2026-11-04, 4).
  update public.activity_log x
     set detail = regexp_replace(x.detail, '[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+', '(address deleted)', 'g')
   where x.action in ('email.sent', 'client.edited', 'supplier.edited') and x.created_at < now() - interval '12 months'
     and (x.action = 'email.sent' or x.detail ~ '(^| )(not )?emailed(, not confirmed,| \(not confirmed\))? to ')
     and x.detail ~ '[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
revoke all on function public.mail_retention() from public, anon, authenticated;

-- END OF CODE AUDIT OF 29 NOVEMBER -----------------------------------------

select public.functions_tidy();
