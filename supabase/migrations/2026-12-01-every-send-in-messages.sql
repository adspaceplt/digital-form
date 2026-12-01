-- ===========================================================================
-- EVERY SEND IN MESSAGES (2026-12-01)
-- ===========================================================================
-- WHY: the user, 1 Dec 2026: "All outgoing WhatsApp and all outgoing emails
-- should be added into Messages … I cannot have ghost emails or ghost
-- messages sent out without anyone of us knowing, which is dangerous, since
-- mostly client-facing." The audit of every send path (docs/rules/messages.md,
-- Every send and its log) found two kinds outside Messages: the sign-in codes
-- Supabase's own mail sends when a page asks for one (the console's and the
-- client portal's sign-in, My records' lock, an HR form's download), and the
-- messages a colleague copies to paste into WhatsApp by hand (a feedback
-- request, Ask for details, the billing details form, a meeting's message,
-- Morning watch's suggestion, the Assistant's meeting message).
--
-- WHAT IT CHANGES
--   * `system_emails` takes the kind `auth_code`: a sign-in code, an email
--     change's confirmation or a verification code Supabase sent, filed by
--     `auth_users_mail_note()`, a trigger on `auth.users` as each of their
--     sent times moves (never the code; an invitation is invite-member's
--     own row). Who it went to is read from the colleague or client contact
--     the account is; a contact's row names its client.
--   * `wa_copies`: one row a message copied for WhatsApp (RLS on, no policy,
--     no grant), each link a foreign key (client, contact, quotation,
--     feedback request, the colleague), written by `wa_copy_note(p)` as the
--     colleague after the copy: Copied, by whom, to whom, what, when. Two
--     hundred a colleague a day (`too-many`); a client out of the caller's
--     scope refused (`denied`).
--   * `wa_messages(p_month)` reads them beside the sent messages as
--     `copied` (`by_hand`, the words in `body`), each at its record's
--     access: a client's in scope, a prospect's quotation at Clients:
--     Quotations View, one with neither the copier's own or at Messages
--     Full Access; `counts.copied` the month's.
--   * `mail_log(p_month)` reads `auth_code`: a colleague's at Team View, a
--     client contact's at Clients: Contacts View on a client in scope.
--   * `mail_retention()` empties a copy's words and whom it was for after
--     12 months, as an email's.
--
-- ORDER: this file, then the pages (an older page reads a copied row as
-- Sent with no template and files no copy: the call it does not make). No
-- edge function changes. Safe to run twice.
-- ROLLBACK: `drop trigger if exists auth_users_mail_note on auth.users;
-- drop function public.auth_users_mail_note(); drop function
-- public.wa_copy_note(jsonb); drop table public.wa_copies;` then run
-- `wa_messages`, `mail_log` and `mail_retention` again from their previous
-- bands, and `delete from public.system_emails where kind = 'auth_code'`
-- before putting the kind check back without it.
-- ===========================================================================

do $$
begin
  if to_regclass('public.system_emails') is not null then
    alter table public.system_emails drop constraint if exists system_emails_kind_check;
    alter table public.system_emails add constraint system_emails_kind_check
      check (kind in ('hiring_invite', 'hiring_confirm', 'hiring_pool', 'hiring_not', 'hiring_doc',
                      'hiring_code', 'invite_team', 'invite_client', 'hiring_held', 'hiring_moved',
                      'hiring_confirmed', 'hiring_cancelled', 'hiring_expired', 'hiring_rescheduled', 'hiring_missed',
                      'hiring_screen', 'hiring_screen_reminder', 'hiring_screen_expired', 'auth_code'));
  end if;
end $$;

/* A code Supabase's own mail sent (EVERY SEND IN MESSAGES, 2026-12-01):
   filed as the account's sent time moves, in the same transaction, so a
   send Supabase could not make files nothing. Never the code. An
   invitation is filed by invite-member, which asked for it. A row that
   cannot be filed never stops the sign-in. */
create or replace function public.auth_users_mail_note()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n      jsonb := to_jsonb(new);
  o      jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_mail text := lower(btrim(coalesce(new.email, '')));
  v_what text;
  v_team public.team_members;
  v_k    public.client_contacts;
begin
  if v_mail = '' then return new; end if;
  if n ->> 'invited_at' is not null
     and (n ->> 'invited_at' is distinct from o ->> 'invited_at' or (n ->> 'invited_at')::timestamptz > now() - interval '1 minute') then
    return new;
  end if;
  v_what := case
    when n ->> 'recovery_sent_at' is not null and n ->> 'recovery_sent_at' is distinct from o ->> 'recovery_sent_at' then 'Sign-in code'
    when n ->> 'confirmation_sent_at' is not null and n ->> 'confirmation_sent_at' is distinct from o ->> 'confirmation_sent_at' then 'Sign-in code'
    when n ->> 'email_change_sent_at' is not null and n ->> 'email_change_sent_at' is distinct from o ->> 'email_change_sent_at' then 'Email change confirmation'
    when n ->> 'reauthentication_sent_at' is not null and n ->> 'reauthentication_sent_at' is distinct from o ->> 'reauthentication_sent_at' then 'Verification code'
  end;
  if v_what is null then return new; end if;
  select t.* into v_team from public.team_members t
   where t.auth_user_id = new.id or (t.auth_user_id is null and lower(btrim(t.email)) = v_mail)
   order by (t.auth_user_id = new.id) desc nulls last, t.active desc nulls last limit 1;
  if v_team.id is null then
    select k.* into v_k from public.client_contacts k
     where k.archived_at is null and (k.auth_user_id = new.id or lower(btrim(k.email)) = v_mail)
     order by (k.auth_user_id = new.id) desc nulls last limit 1;
  end if;
  insert into public.system_emails (kind, client_id, to_email, to_name, subject, status, sent_at)
  values ('auth_code', v_k.client_id, v_mail,
          coalesce(v_team.name, nullif(btrim(coalesce(v_k.salutation, '') || ' ' || coalesce(v_k.name, '')), '')),
          v_what, 'sent', now());
  return new;
exception when others then
  raise warning 'sign-in email not filed: %', sqlerrm;
  return new;
end $$;
revoke all on function public.auth_users_mail_note() from public, anon, authenticated;
drop trigger if exists auth_users_mail_note on auth.users;
create trigger auth_users_mail_note
  after insert or update on auth.users
  for each row execute function public.auth_users_mail_note();

-- A message a colleague copied to send on WhatsApp by hand.
create table if not exists public.wa_copies (
  id           uuid primary key default gen_random_uuid(),
  purpose      text not null check (purpose in ('feedback', 'details', 'details_form', 'meeting', 'suggested')),
  client_id    uuid references public.clients(id) on delete set null,
  contact_id   uuid references public.client_contacts(id) on delete set null,
  quotation_id uuid references public.quotations(id) on delete set null,
  feedback_id  uuid references public.feedback_requests(id) on delete set null,
  to_name      text,
  body         text not null default '',
  created_by   uuid references public.team_members(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists wa_copies_created_idx on public.wa_copies (created_at);
create index if not exists wa_copies_by_idx on public.wa_copies (created_by, created_at);
alter table public.wa_copies enable row level security;
revoke all on public.wa_copies from public, anon, authenticated;

/* Filed by the page after the copy (`ADspaceAdmin.waCopy`): the colleague
   is the caller, the client the record's own (a contact's, a quotation's,
   a feedback request's), refused outside the caller's scope. */
create or replace function public.wa_copy_note(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me        public.team_members := public.ops_me();
  v_purpose text := coalesce(p ->> 'purpose', '');
  v_text    text := left(btrim(coalesce(p ->> 'text', '')), 4000);
  v_client  uuid;
  v_contact uuid;
  v_quote   uuid;
  v_fb      uuid;
  v_other   uuid;
  v_name    text := left(nullif(btrim(coalesce(p ->> 'to_name', '')), ''), 200);
  k         public.client_contacts;
  v_id      uuid;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if v_purpose not in ('feedback', 'details', 'details_form', 'meeting', 'suggested') or v_text = '' then
    return jsonb_build_object('error', 'bad-request');
  end if;
  begin
    v_client := nullif(p ->> 'client', '')::uuid;
    v_contact := nullif(p ->> 'contact', '')::uuid;
    v_quote := nullif(p ->> 'quotation', '')::uuid;
    v_fb := nullif(p ->> 'feedback', '')::uuid;
  exception when invalid_text_representation then
    return jsonb_build_object('error', 'bad-request');
  end;
  if v_fb is not null then
    select f.client_id, coalesce(v_contact, f.contact_id) into v_other, v_contact from public.feedback_requests f where f.id = v_fb;
    if not found then return jsonb_build_object('error', 'not-found'); end if;
    if v_client is not null and v_client <> v_other then return jsonb_build_object('error', 'bad-request'); end if;
    v_client := v_other;
  end if;
  if v_quote is not null then
    select q.client_id into v_other from public.quotations q where q.id = v_quote;
    if not found then return jsonb_build_object('error', 'not-found'); end if;
    if v_other is not null and v_client is not null and v_client <> v_other then return jsonb_build_object('error', 'bad-request'); end if;
    v_client := coalesce(v_other, v_client);
    if v_client is null and not public.allowed('clients.quotes', 'view') then return jsonb_build_object('error', 'denied'); end if;
  end if;
  if v_contact is not null then
    select * into k from public.client_contacts c where c.id = v_contact;
    if k.id is null then return jsonb_build_object('error', 'not-found'); end if;
    if v_client is not null and v_client <> k.client_id then return jsonb_build_object('error', 'bad-request'); end if;
    v_client := k.client_id;
    v_name := coalesce(nullif(btrim(coalesce(k.salutation, '') || ' ' || coalesce(k.name, '')), ''), v_name);
  end if;
  if v_client is not null and not public.client_seen(v_client, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if (select count(*) from public.wa_copies w where w.created_by = me.id and w.created_at > now() - interval '1 day') >= 200 then
    return jsonb_build_object('error', 'too-many');
  end if;
  insert into public.wa_copies (purpose, client_id, contact_id, quotation_id, feedback_id, to_name, body, created_by)
  values (v_purpose, v_client, v_contact, v_quote, v_fb, v_name, v_text, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.wa_copy_note(jsonb) from public, anon;
grant execute on function public.wa_copy_note(jsonb) to authenticated;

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
                 true, w.body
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
                   from public.feedback_email_templates ft where ft.kind = q.kind and ft.lang = 'en')),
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
revoke all on function public.mail_log(date) from public, anon;
grant execute on function public.mail_log(date) to authenticated;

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
  -- A message copied for WhatsApp: its words and whom it was for
  -- (EVERY SEND IN MESSAGES, 2026-12-01).
  update public.wa_copies x set body = '', to_name = null
   where x.created_at < now() - interval '12 months' and (x.body <> '' or x.to_name is not null);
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

-- END OF EVERY SEND IN MESSAGES ---------------------------------------------

select public.functions_tidy();
