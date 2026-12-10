-- KEY TRIES (2026-12-10): one count of wrong link keys and codes, asked by
-- every signed-out read or act that takes one
--
-- WHY (whole-portal security audit of 10 Dec, group E lows; QR approved):
-- several signed-out pages and one console act took a key or code without
-- counting the ones that matched nothing.
--
-- WHAT:
--   * `key_tries` (RLS on, no policy, no grant) and `key_try(scope, found,
--     subject)` (internal): the caller's row (`request_ip()`), and a
--     record's own row where a subject is named, are taken under a row lock
--     before anything is answered, so tries sent at once are counted in
--     turn. `key_tries_max` misses within `key_tries_minutes` lock the
--     caller (or the record) for that many minutes, then four times as long,
--     then a day where it is locked again within a day; while locked even a
--     right key is answered `locked` with its minutes. A row is let go a day
--     after its last try and lock. Both figures are Settings, Portal,
--     Sign-in and devices (`app_settings_set`).
--   * Through it: the supplier form, the details form, the quotation link
--     (every signed-out quotation call), the candidate page, its documents
--     and its voice screening, the client's review, selection and script
--     links and their previews, a creator's code (`creator_code_try`, which
--     keeps its own five tries and its steps), a document's and a
--     quotation's signing code (each compared with its newest code alone)
--     and the client delete code
--     (counted per colleague, each wrong code filed).
--   * A candidate's page answers `not_found` for every refusal before its
--     key is matched.
--   * The quotation check keeps the hour's count for every refused input.
--   * A master code reset waits for an unlock under way, so no unlock made
--     with the old code outlives it.
--
-- ORDER: pages first (each says `locked` in words it already has), then
-- this file, then the edge functions `portal-login`, `voice-start` and `hiring-mail` (each
-- passes its caller's address). An old open tab meets `locked` as its
-- general refusal until it reloads. Nothing is half written. Safe to run
-- twice.
--
-- ROLLBACK: restate every function below from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql),
-- then:
--   drop function if exists public.key_try(text, boolean, text);
--   drop table if exists public.key_tries;
--   delete from public.app_settings where key in ('key_tries_max', 'key_tries_minutes');

-- KEY TRIES -----------------------------------------------------------------

create table if not exists public.key_tries (
  scope        text not null,
  item         text not null default '',
  ip           text not null default '',
  fails        integer not null default 0,
  last_at      timestamptz not null default now(),
  locked_until timestamptz,
  strikes      integer not null default 0,
  struck_until timestamptz,
  primary key (scope, item, ip)
);
alter table public.key_tries enable row level security;
revoke all on public.key_tries from public, anon, authenticated;
create index if not exists key_tries_last_at on public.key_tries (last_at);
comment on column public.key_tries.ip is 'The caller''s address (request_ip()); empty on a record''s own row. Let go a day after its last try.';

insert into public.app_settings (key, from_date, value)
select 'key_tries_max', date '2023-08-14', 5
 where not exists (select 1 from public.app_settings s where s.key = 'key_tries_max');
insert into public.app_settings (key, from_date, value)
select 'key_tries_minutes', date '2023-08-14', 15
 where not exists (select 1 from public.app_settings s where s.key = 'key_tries_minutes');

/* One count of the keys and codes a caller tries (KEY TRIES, 2026-12-10):
   asked once a lookup has run and before anything is answered. Answers 0
   where the answer may be given, else the minutes the lock has left. */
create or replace function public.key_try(p_scope text, p_found boolean, p_subject text default null)
returns integer
language plpgsql volatile security definer set search_path = public as $$
declare
  v_ip   text := coalesce(nullif(public.request_ip(), ''), 'none');
  v_sub  text := coalesce(p_subject, '');
  v_day  date := (now() at time zone public.agency_tz())::date;
  v_max  integer := public.app_setting_must('key_tries_max', v_day)::integer;
  v_min  integer := public.app_setting_must('key_tries_minutes', v_day)::integer;
  a public.key_tries%rowtype;
  b public.key_tries%rowtype;
  v_left integer := 0;
begin
  -- Rows a day past their last try and lock are let go.
  delete from public.key_tries k
   where k.ctid in (select x.ctid from public.key_tries x
                     where x.last_at < now() - interval '1 day'
                       and coalesce(x.struck_until, x.last_at) < now() - interval '1 day' limit 50);
  insert into public.key_tries (scope, item, ip) values (p_scope, v_sub, v_ip)
  on conflict (scope, item, ip) do nothing;
  select * into a from public.key_tries k
   where k.scope = p_scope and k.item = v_sub and k.ip = v_ip for update;
  if p_subject is not null then
    insert into public.key_tries (scope, item, ip) values (p_scope, v_sub, '')
    on conflict (scope, item, ip) do nothing;
    select * into b from public.key_tries k
     where k.scope = p_scope and k.item = v_sub and k.ip = '' for update;
  end if;
  if a.locked_until > now() then
    return greatest(1, ceil(extract(epoch from a.locked_until - now()) / 60))::integer;
  end if;
  if b.locked_until > now() then
    return greatest(1, ceil(extract(epoch from b.locked_until - now()) / 60))::integer;
  end if;
  if p_found then
    -- A right code starts a record's counts again; a key found never does.
    if p_subject is not null and (a.fails > 0 or b.fails > 0) then
      update public.key_tries k set fails = 0, last_at = now()
       where k.scope = p_scope and k.item = v_sub and k.ip in (v_ip, '');
    end if;
    return 0;
  end if;
  for i in 1 .. case when p_subject is null then 1 else 2 end loop
    if i = 2 then a := b; end if;
    a.fails := case when a.locked_until is not null or a.last_at < now() - make_interval(mins => v_min)
                    then 1 else a.fails + 1 end;
    if a.fails >= v_max then
      a.strikes := case when a.struck_until > now() - interval '24 hours' then a.strikes + 1 else 1 end;
      a.locked_until := now() + case a.strikes when 1 then make_interval(mins => v_min)
                                               when 2 then make_interval(mins => v_min * 4)
                                               else interval '24 hours' end;
      a.struck_until := a.locked_until;
      v_left := greatest(v_left, ceil(extract(epoch from a.locked_until - now()) / 60)::integer);
    else
      a.locked_until := null;
    end if;
    update public.key_tries k
       set fails = a.fails, last_at = now(), locked_until = a.locked_until,
           strikes = a.strikes, struck_until = a.struck_until
     where k.scope = a.scope and k.item = a.item and k.ip = a.ip;
  end loop;
  return v_left;
end $$;
revoke all on function public.key_try(text, boolean, text) from public, anon, authenticated;
grant execute on function public.key_try(text, boolean, text) to service_role;
create or replace function public.creator_code_try(p_code text, out o_creator uuid, out o_locked integer)
language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_lock integer;
begin
  if v_code !~ '^[A-Z0-9]{8}$' then return; end if;
  select k.id into o_creator from public.creators k where k.access_code = v_code;
  -- Nothing is answered before the try is counted under the caller's lock
  -- (KEY TRIES, 2026-12-10).
  v_lock := public.key_try('creator', o_creator is not null);
  if v_lock > 0 then
    o_creator := null;
    o_locked := v_lock;
  end if;
end $$;

create or replace function public.share_link_preview(p_kind text, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid;
  v_lock integer;
  v_out  jsonb;
begin
  if p_kind = 'creator' then
    if coalesce(p_key, '') !~ '^[A-Za-z0-9]{8}$' then return '{}'::jsonb; end if;
    select t.o_creator, t.o_locked into v_id, v_lock from public.creator_code_try(p_key) t;
    if v_id is null then return '{}'::jsonb; end if;
    select case when count(*) = 1 then jsonb_strip_nulls(jsonb_build_object('brand', min(c.name), 'title', nullif(btrim(min(k.title)), ''))) end
      into v_out
      from public.creators cr
      join public.campaign_options o on o.creator_id = cr.id
       and o.state in ('confirmed', 'pending_visit', 'pending_draft', 'submitted', 'reviewing', 'changes', 'scheduled', 'posted')
      join public.campaigns k on k.id = o.campaign_id
      join public.clients c on c.id = k.client_id
     where cr.id = v_id and cr.active;
    return coalesce(v_out, '{}'::jsonb);
  end if;
  select case p_kind
    when 'which' then (
      select case
        when exists (select 1 from public.campaigns k where k.access_token = p_key) then jsonb_build_object('kind', 'campaign')
        when exists (select 1 from public.clients c where c.script_key = p_key) then jsonb_build_object('kind', 'script')
      end
       where p_key ~ '^[A-Za-z0-9_-]{6,64}$')
    when 'script' then (
      select jsonb_strip_nulls(jsonb_build_object('brand', c.name))
        from public.clients c
       where p_key ~ '^[A-Za-z0-9_-]{6,64}$'
         and c.script_key = p_key and c.active
         and exists (select 1 from public.video_scripts s where s.client_id = c.id and s.status = 'shared')
       limit 1)
    when 'campaign' then (
      select jsonb_strip_nulls(jsonb_build_object('brand', c.name, 'title', nullif(btrim(k.title), '')))
        from public.campaigns k
        join public.clients c on c.id = k.client_id
       where p_key ~ '^[A-Za-z0-9_-]{6,64}$'
         and k.access_token = p_key
         and coalesce(k.passcode, '') = '' and k.state <> 'draft'
         and coalesce(c.stage, '') <> 'past'
       limit 1)
  end into v_out;
  -- A key tried here is counted as on its own page (KEY TRIES, 2026-12-10).
  if p_kind in ('which', 'script', 'campaign') then
    v_lock := public.key_try('preview', v_out is not null or exists (select 1 from public.campaigns k where k.access_token = p_key)
                                          or exists (select 1 from public.clients c where c.script_key = p_key));
    if v_lock > 0 then return '{}'::jsonb; end if;
  end if;
  return coalesce(v_out, '{}'::jsonb);
end $$;

create or replace function public.review_link_preview(p_key text, p_set text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_out jsonb;
begin
  select jsonb_strip_nulls(jsonb_build_object(
      'brand', c.name,
      'set', (select b.title
                from public.batches b
               where b.client_id = c.id and b.published
                 and p_set ~ '^[0-9a-f]{8}$'
                 and left(b.id::text, 8) = p_set
               order by b.created_at desc
               limit 1)))
    into v_out
    from public.clients c
   where p_key ~ '^[A-Za-z0-9_-]{6,64}$'
     and c.access_token = p_key and c.active
     and not c.review_hidden and c.passcode is null
   limit 1;
  -- Counted as the review link's own page counts it (KEY TRIES, 2026-12-10).
  if public.key_try('preview', exists (select 1 from public.clients c where c.access_token = p_key)) > 0 then
    return '{}'::jsonb;
  end if;
  return coalesce(v_out, '{}'::jsonb);
end $$;

create or replace function public.supplier_form_read(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  f public.supplier_forms;
  s public.suppliers;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into f from public.supplier_forms x where x.access_key = p_key and x.voided_at is null;
  v_lock := public.key_try('supplier-form', f.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if f.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if f.submitted_at is not null then return jsonb_build_object('error', 'submitted', 'request_ref', f.request_ref); end if;
  if f.expires_at <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.suppliers x where x.id = f.supplier_id;
  if f.purpose = 'update' then
    return jsonb_build_object('ok', true, 'name', s.name, 'code', s.code, 'expires_at', f.expires_at, 'purpose', 'update',
      'current', jsonb_strip_nulls(jsonb_build_object(
        'kind', s.kind, 'name', s.name, 'brn', s.brn, 'tin', s.tin, 'sst_no', s.sst_no, 'phone', s.phone,
        'address', s.address, 'contact_name', s.contact_name, 'designation', s.designation, 'email', s.email,
        'mobile', s.mobile, 'payment_term', s.payment_term, 'currency', s.currency, 'finance_email', s.finance_email)),
      'bank_held', s.bank_account is not null, 'nric_held', s.nric is not null);
  end if;
  return jsonb_build_object('ok', true, 'name', s.name, 'code', s.code, 'expires_at', f.expires_at, 'purpose', 'details');
end $$;

create or replace function public.supplier_form_submit(p_key text, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  f public.supplier_forms;
  s public.suppliers;
  v jsonb;
  a jsonb := coalesce(p_answers, '{}'::jsonb);
  v_ref text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into f from public.supplier_forms x where x.access_key = p_key and x.voided_at is null for update;
  v_lock := public.key_try('supplier-form', f.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if f.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if f.submitted_at is not null then return jsonb_build_object('error', 'submitted'); end if;
  if f.expires_at <= now() then return jsonb_build_object('error', 'expired'); end if;
  if coalesce(a->>'authorise', '') <> 'true' then return jsonb_build_object('error', 'bad-authorise'); end if;
  select * into s from public.suppliers x where x.id = f.supplier_id;
  /* An update keeps the NRIC and the bank details held where left blank. */
  if f.purpose = 'update' then
    if btrim(coalesce(a->>'bank_account', '')) = '' and s.bank_account is not null then
      a := a || jsonb_build_object('payee_name', s.payee_name, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
                                   'swift', s.swift, 'bank_address', s.bank_address);
    end if;
    if btrim(coalesce(a->>'nric', '')) = '' and s.nric is not null then
      a := a || jsonb_build_object('nric', s.nric);
    end if;
  end if;
  v := public.supplier_values_check(a, true);
  if v ? 'error' then return v; end if;
  update public.supplier_forms x set submitted_at = now(), answers = jsonb_strip_nulls(v) where x.id = f.id
  returning x.request_ref into v_ref;
  insert into public.activity_log (actor, action, subject, detail)
  values ('Supplier form', 'supplier.edited', coalesce(s.name, v->>'name'), s.code || ' · ' ||
          case when f.purpose = 'update' then 'Details update received on the update link' else 'Details received on the details form' end ||
          coalesce(' from ' || nullif(btrim(v->>'contact_name'), ''), '') || coalesce(' · ' || v_ref, ''));
  insert into public.ops_notifications (team_member_id, kind, title, body, supplier_id, dedupe_key)
  select m.id, 'supplier.details',
         case when f.purpose = 'update' then 'Supplier details update received · ' else 'Supplier details received · ' end || coalesce(s.name, v->>'name'),
         'From ' || (v->>'contact_name') || '. Review them on the supplier.',
         s.id, 'supplier.details:' || f.id || ':' || m.id
    from public.team_members m
   where m.active
     and (m.is_admin or m.role = 'admin'
          or public.level_rank(m.access ->> 'suppliers') >= 2)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('ok', true, 'request_ref', v_ref);
end $$;

create or replace function public.client_details_read(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  v_f  public.client_detail_forms;
  v_cl public.clients;
  m    public.team_members;
  v_k  public.client_contacts;
  v_c  jsonb;
  v_q  jsonb;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into v_f from public.client_detail_forms f where f.access_key = p_key and f.voided_at is null;
  v_lock := public.key_try('details-form', v_f.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if v_f.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if v_f.submitted_at is not null then return jsonb_build_object('error', 'submitted', 'request_ref', v_f.request_ref); end if;
  if v_f.expires_at <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into v_cl from public.clients c where c.id = v_f.client_id;
  if v_cl.stage = 'past' then return jsonb_build_object('error', 'not_found'); end if;
  -- The billing details form is a quotation's step: Sales by alone
  -- (CLIENT REPRESENTATIVE, 2026-11-27).
  select * into m from public.team_members x where x.id = public.client_rep(v_cl.id, 'sales');
  -- What the agency holds, for the client to check (DETAILS FORM PREFILL,
  -- 2026-12-07): the billing contact, else the primary contact; a number
  -- kept as a WhatsApp username is no phone. One contact, read by its id
  -- (THE BILLING CONTACT IS ONE CONTACT, 2026-12-10).
  select * into v_k from public.client_contacts k
   where k.id = v_cl.bill_contact_id and k.client_id = v_cl.id and k.archived_at is null;
  if v_k.id is null then
    select * into v_k from public.client_contacts k
     where k.client_id = v_cl.id and k.is_primary and k.archived_at is null limit 1;
  end if;
  if v_k.id is not null then
    v_c := jsonb_build_object('salutation', v_k.salutation, 'name', v_k.name, 'email', v_k.email,
      'phone', coalesce(nullif(btrim(coalesce(v_k.phone, '')), ''),
                        case when btrim(coalesce(v_k.whatsapp, '')) ~ '^\+?[0-9][0-9 -]{6,}$' then btrim(v_k.whatsapp) end));
  end if;
  v_c := coalesce(v_c, '{}'::jsonb);
  select q.contact into v_q from public.quotations q
   where q.client_id = v_cl.id and q.source = 'website' and q.removed_at is null and q.contact is not null
   order by q.issued_at desc limit 1;
  v_q := coalesce(v_q, '{}'::jsonb);
  -- The market picks the registration's shape: a Singapore client's UEN
  -- or BRN, every other client's 12-digit BRN (ONE BRN RULE, 2026-11-28).
  return jsonb_build_object('ok', true, 'brand', v_cl.name, 'expires_at', v_f.expires_at,
    'market', case when v_cl.market = 'SG' then 'SG' else 'MY' end,
    'rep', case when m.id is null then null else jsonb_build_object('name', m.name, 'title', nullif(btrim(coalesce(m.designation, '')), ''),
             'whatsapp', case when coalesce(m.card_on, true) and coalesce(m.card_mobile, true) then nullif(public.wa_number(m.mobile), '') end) end,
    'prefill', jsonb_strip_nulls(jsonb_build_object(
      'legal_name', coalesce(nullif(btrim(coalesce(v_cl.legal_name, '')), ''), nullif(btrim(coalesce(v_q->>'legal', '')), '')),
      'company_no', coalesce(nullif(btrim(coalesce(v_cl.company_no, '')), ''), nullif(btrim(coalesce(v_q->>'brn', '')), '')),
      'company_no_old', nullif(btrim(coalesce(v_cl.company_no_old, '')), ''),
      'tin', nullif(btrim(coalesce(v_cl.tin, '')), ''),
      'sst_no', nullif(btrim(coalesce(v_cl.sst_no, '')), ''),
      'billing_address', nullif(btrim(coalesce(v_cl.billing_address, '')), ''),
      'finance_email', nullif(btrim(coalesce(v_cl.finance_email, '')), ''),
      'contact_salutation', coalesce(nullif(btrim(coalesce(v_c->>'salutation', '')), ''), nullif(btrim(coalesce(v_q->>'salutation', '')), '')),
      'contact_name', coalesce(nullif(btrim(coalesce(v_c->>'name', '')), ''), nullif(btrim(coalesce(v_q->>'name', '')), '')),
      'contact_phone', coalesce(nullif(btrim(coalesce(v_c->>'phone', '')), ''), nullif(btrim(coalesce(v_q->>'whatsapp', '')), '')),
      'contact_email', coalesce(nullif(btrim(coalesce(v_c->>'email', '')), ''), nullif(btrim(coalesce(v_q->>'email', '')), '')))));
end $$;

create or replace function public.client_details_submit(p_key text, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  v_f    public.client_detail_forms;
  v_cl   public.clients;
  a      jsonb := coalesce(p_answers, '{}'::jsonb);
  t      text;
  v_name text := upper(btrim(regexp_replace(coalesce(a->>'legal_name', ''), '\s+', ' ', 'g')));
  v_brn  text := upper(regexp_replace(coalesce(a->>'company_no', ''), '\s+', '', 'g'));
  v_old  text := nullif(upper(regexp_replace(coalesce(a->>'company_no_old', ''), '\s+', '', 'g')), '');
  v_tin  text := nullif(upper(regexp_replace(coalesce(a->>'tin', ''), '\s+', '', 'g')), '');
  v_sst  text := nullif(upper(regexp_replace(coalesce(a->>'sst_no', ''), '\s+', '', 'g')), '');
  v_addr text := btrim(coalesce(a->>'billing_address', ''));
  v_fin  text := nullif(lower(btrim(coalesce(a->>'finance_email', ''))), '');
  v_sal  text := nullif(btrim(coalesce(a->>'contact_salutation', '')), '');
  v_cn   text := btrim(regexp_replace(coalesce(a->>'contact_name', ''), '\s+', ' ', 'g'));
  v_cp   text := btrim(coalesce(a->>'contact_phone', ''));
  v_ce   text := lower(btrim(coalesce(a->>'contact_email', '')));
  v_ref  text;
  v_mk   text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into v_f from public.client_detail_forms f where f.access_key = p_key and f.voided_at is null for update;
  v_lock := public.key_try('details-form', v_f.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if v_f.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if v_f.submitted_at is not null then return jsonb_build_object('error', 'submitted'); end if;
  if v_f.expires_at <= now() then return jsonb_build_object('error', 'expired'); end if;
  if exists (select 1 from public.clients c where c.id = v_f.client_id and c.stage = 'past') then
    return jsonb_build_object('error', 'not_found');
  end if;
  if length(v_name) < 2 or length(v_name) > 160 then return jsonb_build_object('error', 'bad-legal_name'); end if;
  select c.market into v_mk from public.clients c where c.id = v_f.client_id;
  if public.brn_check(v_brn, case when v_mk = 'SG' then 'SG' else 'MY' end, null) is not null then
    return jsonb_build_object('error', 'bad-company_no');
  end if;
  if v_old is not null and v_old !~ '^[A-Z0-9-]{4,20}$' then return jsonb_build_object('error', 'bad-company_no_old'); end if;
  if v_tin is not null and v_tin !~ '^[A-Z0-9-]{6,20}$' then return jsonb_build_object('error', 'bad-tin'); end if;
  if v_sst is not null and v_sst !~ '^[A-Z0-9-]{6,25}$' then return jsonb_build_object('error', 'bad-sst_no'); end if;
  if length(v_addr) < 10 or length(v_addr) > 400 then return jsonb_build_object('error', 'bad-billing_address'); end if;
  if v_fin is not null and (v_fin !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_fin) > 160) then
    return jsonb_build_object('error', 'bad-finance_email');
  end if;
  if v_sal is not null and v_sal not in ('Mr', 'Ms', 'Mrs', 'Mdm', 'Dr', 'Prof', 'Dato''', 'Datin', 'Datuk',
      'Dato'' Sri', 'Datin Sri', 'Tan Sri', 'Puan Sri', 'Tun', 'Tuan', 'Puan', 'Encik', 'Cik') then
    return jsonb_build_object('error', 'bad-contact_salutation');
  end if;
  if length(v_cn) < 2 or length(v_cn) > 80 then return jsonb_build_object('error', 'bad-contact_name'); end if;
  t := regexp_replace(v_cp, '[^0-9]', '', 'g');
  if length(t) < 8 or length(t) > 15 or length(v_cp) > 30 then return jsonb_build_object('error', 'bad-contact_phone'); end if;
  if v_ce !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_ce) > 160 then return jsonb_build_object('error', 'bad-contact_email'); end if;

  update public.client_detail_forms f
     set submitted_at = now(),
         answers = jsonb_strip_nulls(jsonb_build_object(
           'legal_name', v_name, 'company_no', v_brn, 'company_no_old', v_old, 'tin', v_tin, 'sst_no', v_sst,
           'billing_address', v_addr, 'finance_email', v_fin, 'contact_salutation', v_sal,
           'contact_name', v_cn, 'contact_phone', v_cp, 'contact_email', v_ce))
   where f.id = v_f.id
  returning f.request_ref into v_ref;
  select * into v_cl from public.clients c where c.id = v_f.client_id;
  insert into public.activity_log (actor, action, subject, detail)
  values ('Details form', 'client.edited', v_cl.name,
          'Billing details received on the details form from ' || coalesce(v_sal || ' ', '') || v_cn || coalesce(' · ' || v_ref, ''));
  insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
  select m.id, 'client.details', 'Billing details received · ' || v_cl.name,
         'From ' || coalesce(v_sal || ' ', '') || v_cn || '. Review them on the client''s Billing.',
         v_cl.id, 'client.details:' || v_f.id || ':' || m.id
    from public.team_members m
   where m.active and m.removed_at is null
     and (m.is_admin or m.role = 'admin'
          or (public.allowed_of(m.id, 'clients.billing', 'work')
              -- held to the colleague's own client scope, as client_row_seen holds a reader (audit S7)
              and (v_cl.stage not in ('lead', 'contacted', 'proposal', 'past')
                   or public.level_rank(coalesce(m.access ->> case when v_cl.stage = 'past' then 'clients.past' else 'clients.leads' end,
                                                 m.access ->> 'clients')) >= 1)
              and (coalesce(m.client_scope, 'all') <> 'own'
                   or (nullif(btrim(coalesce(v_cl.owner, '')), '') is null and v_cl.stage in ('lead', 'contacted', 'proposal'))
                   or v_cl.owner_id = m.id
                   or v_cl.sales_by = m.id)))
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('ok', true, 'request_ref', v_ref);
end $$;

create or replace function public.delete_client(p_client uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  want text;
  who  text := auth.jwt() ->> 'email';
  cl   public.clients%rowtype;
  me   public.team_members%rowtype;
  v_lock integer;
begin
  if who is null then
    raise exception 'Not signed in';
  end if;
  /* The team's alone, at Clients Full Access: a client's login holds no team
     row, and hiding the menu item is not access control. */
  if not public.is_team() or not public.allowed('clients', 'manage') then
    raise exception 'Not allowed';
  end if;

  select value into want from public.app_secrets where key = 'delete_code';

  -- No code set: the interface asks for the client's name instead, and has
  -- already checked it. Nothing more to enforce here.
  if want is not null and want <> '' then
    -- Counted per colleague before anything is answered, each wrong code
    -- filed (KEY TRIES, 2026-12-10).
    v_lock := public.key_try('delete-code', p_code is not null and p_code = want, auth.uid()::text);
    if p_code is null or p_code <> want then
      select * into me from public.team_members where auth_user_id = auth.uid() and active limit 1;
      select * into cl from public.clients where id = p_client;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(me.name, who), 'client.delete_refused', coalesce(cl.name, 'Clients'), 'Incorrect delete code');
    end if;
    if v_lock > 0 then
      return 'locked';
    end if;
    if p_code is null or p_code <> want then
      return 'wrong-code';
    end if;
  end if;

  select * into cl from public.clients where id = p_client;
  if cl.id is null then
    return 'not-found';
  end if;
  if exists (select 1 from public.quotations q where q.client_id = p_client and q.signed_at is not null) then
    return 'has-signed';
  end if;
  delete from public.clients where id = p_client;
  if not found then
    return 'not-found';
  end if;
  /* Filed here, in the same transaction, never by the page after the answer
     (audit R1, 2026-10-10): a reply lost on the way left no record. */
  select * into me from public.team_members where auth_user_id = auth.uid() and active limit 1;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, who), 'client.deleted', cl.name, coalesce(cl.client_code, ''));
  return 'deleted';
end $$;

create or replace function public.activity_section(p_action text)
returns text
language sql immutable parallel safe as $$
  select case
    when action in ('assistant.campaign', 'campaign.bulk', 'campaign.closed', 'campaign.confirmed',
                    'campaign.created', 'campaign.dates', 'campaign.deleted', 'campaign.edited',
                    'campaign.file_added', 'campaign.file_deleted', 'campaign.file_hidden',
                    'campaign.file_shown', 'campaign.qc',
                    'campaign.invoice', 'campaign.invoice_file',
                    'campaign.invoice_removed', 'campaign.keyed', 'campaign.locked',
                    'campaign.offered', 'campaign.opened', 'campaign.rate', 'campaign.rated',
                    'campaign.reinstated', 'campaign.replaced', 'campaign.results', 'campaign.review',
                    'campaign.stage', 'campaign.submitted', 'campaign.task_linked',
                    'campaign.task_unlinked', 'campaign.unbooked',
                    'campaign.unkeyed', 'campaign.unoffered', 'campaign.whatsapp', 'campaign.withdrawn', 'creator.added',
                    'creator.code', 'creator.links', 'creator.links_restored',
                    'creator.links_self', 'creator.off', 'creator.on', 'creator.removed',
                    'creator.updated') then 'campaigns'
    when action in ('assistant.call', 'assistant.client', 'assistant.followup', 'client.action_done', 'client.action_reopened', 'client.added',
                    'client.billing', 'client.brand', 'client.delete_refused', 'client.deleted', 'client.edited',
                    'client.quotation', 'client.review_on', 'client.service', 'client.service_changed',
                    'client.service_deleted', 'client.service_removed', 'client.service_restored', 'client.stage', 'client.touch',
                    'client.touch_deleted', 'client.touch_edited', 'client.touch_removed',
                    'client.touch_restored', 'client.work_order', 'contact.added', 'contact.deleted',
                    'contact.edited', 'contact.portal_invite', 'contact.portal_off',
                    'contact.portal_on', 'contact.primary', 'contact.removed',
                    'contact.restored',
                    'request.added', 'request.changed', 'request.deleted', 'request.raised',
                    'quotation.changes', 'quotation.declined', 'quotation.opened', 'quotation.requested',
                    'quotation.signed', 'quotation.withdrawn',
                    'request.reinstated', 'request.replied', 'request.withdrawn',
                    'service.override') then 'clients'
    when action in ('assistant.whatsapp', 'wa.sent', 'wa.template', 'email.sent') then 'whatsapp'
    when action in ('assistant.report', 'report.ai_drafted', 'report.ai_failed', 'report.audited', 'report.confirmed',
                    'report.created', 'report.deleted', 'report.published',
                    'report.reassigned', 'report.returned', 'report.revised', 'report.saved',
                    'report.submitted', 'report.unpublished', 'report.version_deleted') then 'reports'
    when action in ('qr.created', 'qr.restored', 'qr.revoked', 'shortlink.created',
                    'shortlink.deleted', 'shortlink.imported', 'shortlink.updated') then 'links'
    when action in ('assistant.checklist', 'assistant.extension', 'assistant.meeting', 'assistant.schedule', 'assistant.stage',
                    'assistant.taken', 'assistant.task', 'ops.deleted', 'ops.month_deleted', 'ops.numbering',
                    'ops.trip_closed') then 'ops'
    when action in ('document.deleted', 'document.issued', 'document.reissued',
                    'document.restored', 'document.signed', 'document.superseded',
                    'document.unsigned', 'document.verified', 'document.voided',
                    'document.template', 'document.sealed', 'document.sent', 'register.added', 'register.edited') then 'register'
    when action in ('supplier.added', 'supplier.approved', 'supplier.deleted', 'supplier.edited') then 'suppliers'
    when action in ('assistant.set', 'client.drive', 'client.handles', 'client.profile',
                    'client.removed', 'drive.imported', 'link.reset', 'post.added',
                    'post.combined', 'post.deleted', 'post.edited', 'post.restored', 'post.split',
                    'reapproval.requested',
                    'review.approved', 'review.changes', 'review.removed',
                    'review.unconfirmed',
                    'set.created', 'set.deleted', 'set.month', 'set.published', 'set.renamed',
                    'set.task_linked', 'set.task_unlinked',
                    'set.withdrawn') then 'review'
    when action in ('script.approved', 'script.changes', 'script.created', 'script.deleted',
                    'script.link', 'script.saved', 'script.shared', 'script.shot',
                    'script.unshared') then 'scripts'
    when action in ('handbook.added', 'handbook.archived', 'handbook.deleted',
                    'handbook.edited', 'handbook.restored', 'handbook.version') then 'handbook'
    when action in ('service.added', 'service.changed', 'service.deleted',
                    'service.off', 'service.on', 'service.published') then 'services'
    when action in ('team.added', 'team.changed', 'team.edited', 'team.group_added',
                    'team.group_changed', 'team.group_removed', 'team.invited', 'team.revealed',
                    'asset.acknowledged', 'asset.added', 'asset.assigned', 'asset.deleted', 'asset.edited',
                    'asset.file', 'asset.returned', 'asset.type', 'asset.undone',
                    'asset.reported', 'asset.report_edited', 'asset.report_deleted', 'asset.recommended', 'asset.decided',
                    'asset.reverted', 'asset.accepted', 'asset.disputed', 'asset.paid', 'asset.deducted', 'asset.repair',
                    'asset.repaired', 'asset.disposed', 'asset.check',
                    'asset.loaned', 'asset.loan_returned', 'asset.loan_undone') then 'team'
    else 'other'
  end
  from (select p_action as action) t
$$;

create or replace function public.quote_change_open(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w public.quotations;
  q public.quotations;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if w.status = 'not_proceeding' or q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'unsent'); end if;
  if q.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if q.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'expired'); end if;
  return jsonb_build_object('id', q.id);
end $$;

create or replace function public.quote_sign_open(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  o jsonb := public.quote_change_open(p_key);
begin
  if o ? 'error' then return o; end if;
  if exists (select 1 from public.quotations x where x.id = (o->>'id')::uuid and x.change_requested_at is not null) then
    return jsonb_build_object('error', 'changes');
  end if;
  return o;
end $$;

create or replace function public.quote_website_preview(p_key text, p_sel jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  o jsonb := public.quote_change_open(p_key);
  q public.quotations;
  c jsonb;
  v_snap jsonb;
  v_fx numeric;
  v_sel jsonb;
  v_p jsonb;
  v_set jsonb;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid;
  if q.selection ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  c := public.quote_change_snap(q);
  if c is null then return jsonb_build_object('error', 'no-card'); end if;
  v_fx := (c->>'fx')::numeric;
  if v_fx = 0 then return jsonb_build_object('error', 'no-fx'); end if;
  v_snap := c->'snap';
  v_set := coalesce(v_snap->'settings', '{}'::jsonb);
  v_sel := public.quote_change_sel(q.selection, p_sel, v_snap);
  if v_sel ? 'error' then return v_sel; end if;
  v_p := public.quote_fx_out(public.quote_compose(v_snap, v_sel, q.source <> 'website'), v_fx);
  if v_p ? 'error' then return jsonb_build_object('error', v_p->>'error'); end if;
  return jsonb_build_object(
    'selection', v_sel,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('slug', l->>'slug', 'kind', l->>'kind', 'basis', l->>'basis',
        'label', l->>'label', 'qty', (l->>'qty')::numeric, 'months', l->'months', 'sst', coalesce(l->'sst', l->'tax_pct'),
        'amount', coalesce((l->>'amount')::numeric, round((l->>'qty')::numeric * (l->>'rate')::numeric, 2))) order by n)
      from jsonb_array_elements(v_p->'lines') with ordinality x(l, n)), '[]'::jsonb),
    'on_request', coalesce(v_p->'on_request', '[]'::jsonb),
    'extra_rates', coalesce(v_p->'extra_rates', '{}'::jsonb),
    'totals', jsonb_build_object('term', v_p->'totals'->'term', 'term_pct', v_p->'totals'->'term_pct',
      'sst_pct', v_p->'totals'->'sst_pct', 'budget', v_p->'totals'->'budget', 'month', v_p->'totals'->'month',
      'once', v_p->'totals'->'once', 'term_rows', v_p->'totals'->'term_rows',
      'currency', q.totals->'currency', 'fx', q.totals->'fx', 'layout', q.totals->'layout',
      'ads', q.totals->'ads', 'ads_total', q.totals->'ads_total'),
    'card', jsonb_build_object(
      'plans', coalesce((select jsonb_object_agg(s->>'slug', (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'plan' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '{}'::jsonb),
      'platforms', coalesce((select jsonb_object_agg(public.post_platform_key(s->'spec'->>'platform'), (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'platform' and s->>'rate' is not null and coalesce((s->>'active')::boolean, true)), '{}'::jsonb),
      'files', coalesce((select jsonb_agg(jsonb_build_object('slug', s->>'slug', 'name', s->>'name', 'rate', (s->>'rate')::numeric)
                            order by (s->>'rate')::numeric) from jsonb_array_elements(v_snap->'services') s
                          where s->'spec'->>'role' = 'addon' and public.quote_web_once_ok(s) and s->>'rate' is not null
                            and coalesce((s->>'active')::boolean, true)), '[]'::jsonb),
      'terms', (select jsonb_agg(jsonb_build_object('months', m, 'pct', public.quote_term_pct(v_set, m)) order by m)
                  from (select distinct m from unnest(public.quote_web_terms() || coalesce((q.selection->>'term')::int, 12)) m where m > 1) t)),
    'change', case when q.change_requested_at is not null then q.change_request || jsonb_build_object('at', q.change_requested_at, 'reply_due', q.reply_due) end,
    'version', c->>'version');
end $$;

create or replace function public.quote_website_read(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w  public.quotations;
  q  public.quotations;
  c  public.clients;
  m  public.team_members;
  pm public.team_members;
  pc public.client_contacts;
  d  public.client_documents;
  f  public.client_detail_forms;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_stage text;
  v_portal boolean := false;
  v_billed boolean;
  v_own boolean;
  v_unsent boolean;
  v_held boolean;
  v_ds   text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  -- Any quotation with a link: a website quotation, or a team's once
  -- `quotation_link` made one (QUOTATION SIGNING).
  select * into w from public.quotations x
   where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  -- Details asked of the prospect (QUOTE DETAILS ASKED, 2026-11-27).
  v_ds := public.quote_details_state(q);
  -- A website quotation the team has not sent holds back its price at every
  -- stage, Not proceeding included (audit 2026-10-30).
  v_unsent := q.source = 'website' and q.released_at is null;
  select * into c from public.clients x where x.id = w.client_id;
  -- The representative a quotation names: the client's Sales by alone, never
  -- a stand-in (CLIENT REPRESENTATIVE, 2026-11-27).
  select * into m from public.team_members x where x.id = public.client_rep(c.id, 'sales');
  -- Prepared by: the colleague who made the revision shown; a website
  -- quotation's, the person in charge.
  select * into pm from public.team_members x where x.id = public.quote_sign_member(q.made_by_id);
  if pm.id is null and q.source = 'website' then pm := m; end if;
  -- The letter that stands on the quotation's lines, the latest first.
  select dd.* into d from public.client_documents dd
   where dd.kind = 'offer' and dd.voided_at is null and dd.superseded_by is null
     and exists (select 1 from public.client_document_services ds
                   join public.client_services s on s.id = ds.service_id
                  where ds.document_id = dd.id and s.quotation_id = q.id)
   order by dd.created_at desc limit 1;
  -- The client's details form is offered only on the website quotation
  -- that made the lead: a later website quotation that matched an existing
  -- lead's email and number never opens that lead's form (2026-10-26, audit).
  v_own := w.source = 'website' and c.created_at >= w.issued_at - interval '1 minute'
           and not exists (select 1 from public.quotations o
                            where o.client_id = c.id and o.issued_at < w.issued_at and o.id <> w.id);
  -- A website quotation that found a client the team already serves
  -- (WEBSITE QUOTATION FINDS ITS CLIENT, 2026-11-25) says nothing of that
  -- client while the team has not sent it: no representative, no
  -- preparer, the market read from the number typed.
  v_held := v_unsent and not v_own and coalesce(c.stage, '') not in ('lead', 'contacted', 'proposal');
  if v_held then m := null; pm := null; end if;
  v_billed := coalesce(btrim(c.legal_name), '') <> '' and coalesce(btrim(c.company_no), '') <> ''
              and coalesce(btrim(c.billing_address), '') <> '';

  if d.id is not null then
    if d.verified_at is not null and c.stage = 'active' then
      v_stage := 'welcome';
      select exists (select 1 from public.client_contacts k
                      where k.client_id = c.id and k.archived_at is null and k.portal_access
                        and lower(btrim(k.email)) = lower(btrim(coalesce(w.contact->>'email', '')))) into v_portal;
    elsif d.signed_at is not null then v_stage := 'signed';
    else v_stage := 'letter';
    end if;
  elsif w.status = 'not_proceeding' or q.status = 'not_proceeding' then
    v_stage := 'closed';
  elsif q.source = 'website' and q.released_at is null and v_ds = 'closed' then
    -- Not answered past the close days: closed as Not quoted, worked out.
    v_stage := 'closed';
  elsif q.source = 'website' and q.released_at is null and v_ds in ('asked', 'late') then
    -- The team asked for details: the link opens the fields asked alone.
    v_stage := 'details';
  elsif q.source = 'website' and q.released_at is null then
    -- Being reviewed: nothing priced leaves the database (2026-10-29).
    v_stage := 'review';
  elsif q.signed_at is not null then
    -- Signed on the link or on paper: accepted, then welcome once reviewed
    -- and Active (QUOTATION SIGNING).
    if q.reviewed_at is not null and c.stage = 'active' then
      v_stage := 'welcome';
      select exists (select 1 from public.client_contacts k
                      where k.client_id = c.id and k.archived_at is null and k.portal_access
                        and lower(btrim(k.email)) = lower(btrim(coalesce(q.signed->'contact'->>'email', w.contact->>'email', '')))) into v_portal;
    else v_stage := 'accepted';
    end if;
  elsif q.valid_until < v_today then
    v_stage := 'expired';
  elsif not v_billed and v_own then
    select * into f from public.client_detail_forms x
     where x.client_id = c.id and x.voided_at is null
     order by x.created_at desc limit 1;
    if f.id is not null and f.submitted_at is not null and f.used_at is null then v_stage := 'billing_sent';
    elsif f.id is not null and f.submitted_at is null and f.expires_at > now() then v_stage := 'billing';
    end if;
  elsif v_billed and w.proceed_at is not null and w.source = 'website' then
    v_stage := 'billing_sent';
  end if;
  if v_stage is null then
    v_stage := case when w.proceed_at is not null then 'ready' else 'quote' end;
  end if;
  -- The record's details prefill only its own link: a website quotation
  -- that matched an existing lead never reads that lead's billing or
  -- primary contact, and a closed or expired link prefills nothing
  -- (audit 2026-11-04).
  if q.signed_at is null and (w.source <> 'website' or v_own) then
    select * into pc from public.client_contacts x
     where x.client_id = c.id and x.archived_at is null and x.is_primary
     order by x.created_at limit 1;
  end if;

  return jsonb_build_object(
    'ref', q.ref, 'first_ref', w.ref, 'revised', q.id <> w.id,
    'brand', coalesce(w.contact->>'brand', w.brand), 'version', case when q.source <> 'website' or q.released_at is not null then q.version end,
    'issued_at', q.issued_at,
    'valid_until', case when not v_unsent then q.valid_until end,
    'lines', case when not v_unsent then q.lines end,
    'totals', case when not v_unsent then q.totals end,
    -- The figures shown, as the signing code and its finish compare them
    -- (SECURITY MEDIUMS D, 2026-12-10).
    'figures', case when not v_unsent then public.quote_figures(q.lines, q.totals, q.valid_until) end,
    'reply_due', case when v_stage = 'review' then q.reply_due end,
    'details_at', case when v_stage = 'review' then q.details_at end,
    'ask', case when v_stage = 'details' then jsonb_build_object(
      'fields', q.details_ask->'fields', 'note', q.details_ask->>'note', 'due', q.details_due,
      'known', public.quote_details_known(q.contact, array(select jsonb_array_elements_text(q.details_ask->'fields')))) end,
    'selection', w.selection, 'attention', coalesce(w.contact->>'name', pc.name),
    'stage', v_stage,
    'status', case when d.id is not null then 'offer' else q.status end,
    'details_key', case when v_stage = 'billing' then f.access_key end,
    'portal', v_portal,
    'proceed_at', w.proceed_at, 'proceed_due', w.proceed_due,
    'rep', case when m.id is null then null else jsonb_build_object('name', m.name, 'title', nullif(btrim(coalesce(m.designation, '')), ''),
             'whatsapp', case when coalesce(m.card_on, true) and coalesce(m.card_mobile, true) then nullif(public.wa_number(m.mobile), '') end) end,
    'market', case when v_held then case when w.contact->>'whatsapp' like '+65%' then 'SG' else 'MY' end
                   when c.market = 'SG' then 'SG' else 'MY' end,
    'today', v_today,
    -- A Singapore client billed in RM: the S$ rate on its day of issue, so
    -- each total reads its S$ beside it (AD SPEND FIGURES, 2026-11-27).
    'fx_sgd', case when not v_unsent and not v_held and c.market = 'SG' and coalesce(q.totals->>'currency', '') <> 'SGD'
                   then nullif(public.app_setting('fx_sgd', (q.issued_at at time zone public.agency_tz())::date), 0) end,
    'signed', case when q.signed_at is not null then jsonb_build_object('at', q.signed_at, 'via', q.signed->>'via',
                'signer', q.signed->'signer', 'signature', q.signed->'signature', 'company', q.signed->'company',
                'contact', q.signed->'contact', 'record', case when q.signed->>'via' = 'online' then q.signed->'record' end) end,
    'prepared', case when pm.id is not null then jsonb_build_object('name', pm.name, 'title', nullif(btrim(coalesce(pm.designation, '')), ''))
                     when not v_held and nullif(btrim(coalesce(q.made_by, '')), '') is not null then jsonb_build_object('name', q.made_by, 'title', null) end,
    'reviewed', case when q.reviewed_at is not null then jsonb_build_object('name', q.reviewed_by, 'title', q.reviewed_role, 'at', q.reviewed_at) end,
    'prefill', case when q.signed_at is null and not v_unsent and v_stage not in ('closed', 'expired') then jsonb_build_object(
      'company', case when w.source <> 'website' or v_own then
                   jsonb_build_object('legal_name', coalesce(c.legal_name, ''), 'company_no', coalesce(c.company_no, ''),
                                      'billing_address', coalesce(c.billing_address, ''), 'sst_no', coalesce(c.sst_no, ''), 'tin', coalesce(c.tin, ''))
                 else jsonb_build_object('legal_name', '', 'company_no', '', 'billing_address', '', 'sst_no', '', 'tin', '') end,
      'contact', case when pc.id is not null then jsonb_build_object('salutation', coalesce(pc.salutation, ''), 'name', coalesce(pc.name, ''),
                                                                    'phone', coalesce(nullif(btrim(pc.phone), ''), case when btrim(coalesce(pc.whatsapp, '')) !~ '^@' then btrim(pc.whatsapp) end, ''),
                                                                     'email', coalesce(pc.email, ''))
                      else jsonb_build_object('salutation', coalesce(w.contact->>'salutation', ''), 'name', coalesce(w.contact->>'name', ''),
                                              'phone', coalesce(w.contact->>'whatsapp', ''), 'email', coalesce(w.contact->>'email', '')) end) end);
end $$;

create or replace function public.quote_proceed(p_key text, p_start text, p_decider text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w  public.quotations;
  q  public.quotations;
  v_due timestamptz;
  v_words text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into w from public.quotations x
   where x.access_key = p_key and x.source = 'website' and x.removed_at is null for update;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if w.proceed_at is not null then
    return jsonb_build_object('ok', true, 'again', true, 'at', w.proceed_at, 'due', w.proceed_due);
  end if;
  -- What the prospect sees is the latest revision: its validity and its
  -- state decide (2026-10-26, audit).
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if w.status = 'not_proceeding' or q.status = 'not_proceeding' then return jsonb_build_object('error', 'not-proceeding'); end if;
  if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'not-sent'); end if;
  if coalesce(p_start, '') not in ('month', 'quarter') or coalesce(p_decider, '') not in ('yes', 'others') then
    return jsonb_build_object('error', 'bad-answer');
  end if;
  if q.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'expired'); end if;
  v_due := public.quote_reply_by(now());
  v_words := public.quote_proceed_words(p_start, p_decider);
  update public.quotations
     set proceed_at = now(), proceed_due = v_due, proceed_start = p_start, proceed_decider = p_decider
   where id = w.id;
  insert into public.activity_log (actor, action, subject, detail)
  values ('Quotation portal', 'client.quotation', w.brand,
          w.ref || ' · Ready to proceed on the Quotation portal' ||
          coalesce(' by ' || nullif(btrim(w.contact->>'name'), ''), '') || ' · ' || v_words);
  perform public.quote_tell(w.client_id, 'quote.proceed', 'Ready to proceed · ' || w.brand,
    w.ref || coalesce(' · ' || nullif(btrim(w.contact->>'name'), ''), '') || ' · ' || v_words || ' · contact by ' ||
      public.register_day((v_due at time zone public.agency_tz())::date) || ', ' ||
      lower(to_char(v_due at time zone public.agency_tz(), 'FMHH12:MIam')),
    w.id::text);
  return jsonb_build_object('ok', true, 'at', now(), 'due', v_due);
end $$;

create or replace function public.quote_decline(p_key text, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w public.quotations;
  q public.quotations;
  c public.clients;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  if char_length(coalesce(v_reason, '')) > 300 then return jsonb_build_object('error', 'too-long'); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id) for update;
  if q.id is null or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if q.declined_at is not null then return jsonb_build_object('ok', true, 'again', true); end if;
  if q.signed_at is not null then return jsonb_build_object('error', 'signed'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.source = 'website' and q.released_at is null then return jsonb_build_object('error', 'unsent'); end if;
  if q.valid_until < (now() at time zone public.agency_tz())::date then return jsonb_build_object('error', 'expired'); end if;
  update public.quotations set status = 'not_proceeding', declined_at = now(), decline_reason = v_reason where id = q.id;
  insert into public.signing_steps (doc_kind, doc_id, step, ip, country)
  values ('quotation', q.id, 'declined', nullif(public.request_ip(), ''), nullif(public.request_country(), ''));
  perform public.quote_activity(q, 'quotation.declined', q.ref || coalesce(' · ' || v_reason, ''), q.contact);
  select * into c from public.clients where id = q.client_id;
  if public.quote_sign_member(q.made_by_id) is null and public.quote_sign_member(c.owner_id) is null then
    perform public.quote_tell(q.client_id, 'quote.declined', 'Quotation declined · ' || q.brand,
      q.ref || coalesce(' · ' || v_reason, ''), q.id::text || ':declined');
  else
    perform public.quote_sign_tell(array[public.quote_sign_member(q.made_by_id), public.quote_sign_member(c.owner_id)],
      'quote.declined', 'Quotation declined · ' || q.brand, q.ref || coalesce(' · ' || v_reason, ''),
      q.client_id, q.id::text || ':declined');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quote_details_submit(p_key text, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w   public.quotations;
  q   public.quotations;
  v_f text[];
  v   jsonb;
  v_ds text;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  if public.page_covered('quote') then return jsonb_build_object('error', 'unavailable'); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id) for update;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  v_ds := public.quote_details_state(q);
  if v_ds = 'received' then return jsonb_build_object('error', 'received'); end if;
  if q.status = 'not_proceeding' or v_ds not in ('asked', 'late') then return jsonb_build_object('error', 'closed'); end if;
  v_f := array(select jsonb_array_elements_text(q.details_ask->'fields'));
  v := public.quote_intake_check(coalesce(p_answers, '{}'::jsonb), v_f);
  if v ? 'error' then return v; end if;
  update public.quotations x
     set details = v, details_at = now(), contact = x.contact || v, reply_due = public.quote_reply_by(now())
   where x.id = q.id
  returning * into q;
  perform public.quote_details_apply(q.id, v);
  insert into public.activity_log (actor, action, subject, detail)
  values ('Quotation portal', 'client.quotation', q.brand, q.ref || ' · Details received from ' ||
          coalesce(public.contact_named(q.contact->>'salutation', q.contact->>'name'), 'the prospect'));
  perform public.quote_tell(q.client_id, 'quote.details', 'Details received · ' || coalesce(q.contact->>'brand', q.brand),
    q.ref || ' · ' || coalesce(q.contact->>'name', '') || ' · Send by ' ||
      public.quote_day_word((q.reply_due at time zone public.agency_tz())::date, false),
    q.id::text || ':' || extract(epoch from q.details_at)::bigint::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.quote_opened(p_key text, p_device text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w public.quotations;
  q public.quotations;
  v_ip  text := nullif(public.request_ip(), '');
  v_dev text := public.seal_device(p_device);
  v_team boolean := false;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  if public.is_team() then return jsonb_build_object('ok', true, 'kept', false); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if q.id is null or (q.source = 'website' and q.released_at is null) then
    return jsonb_build_object('ok', true, 'kept', false);
  end if;
  -- An opening from where a colleague copied this quotation's link in the
  -- last 30 days is the team's own, never the client's.
  v_team := v_ip is not null and exists (select 1 from public.quotation_link_copies c
              where c.quotation_id in (w.id, q.id) and c.ip = v_ip and c.at > now() - interval '30 days');
  -- A team's quotation reaches the client the first time its own link is
  -- opened by anyone but a colleague: it is sent out then, once. The
  -- quotation the key belongs to, never a revision still being made, nor
  -- one not proceeding.
  if w.source = 'console' and w.sent_out_at is null and w.status <> 'not_proceeding' and not v_team then
    update public.quotations set sent_out_at = now() where id = w.id and sent_out_at is null;
  end if;
  -- The confirmed revision the link shows is sent out with it, so its
  -- prices freeze and the stage reaches Proposal sent (review J5).
  if q.id <> w.id and q.source = 'console' and q.confirmed_at is not null and q.sent_out_at is null
     and q.status <> 'not_proceeding' and not v_team then
    update public.quotations set sent_out_at = now() where id = q.id and sent_out_at is null;
  end if;
  if exists (select 1 from public.signing_steps s
              where s.doc_kind = 'quotation' and s.doc_id = q.id and s.step = 'opened'
                and s.at > now() - interval '6 hours'
                and s.ip is not distinct from v_ip and s.device is not distinct from v_dev)
     or (select count(*) from public.signing_steps s
          where s.doc_kind = 'quotation' and s.doc_id = q.id and s.step = 'opened') >= 100 then
    return jsonb_build_object('ok', true, 'kept', false);
  end if;
  insert into public.signing_steps (doc_kind, doc_id, step, ip, country, device)
  values ('quotation', q.id, 'opened', v_ip, nullif(public.request_country(), ''), v_dev);
  -- The same opening, kept once, is the Activity record's line.
  perform public.quote_activity(q, 'quotation.opened', q.ref || case when v_team then ' · Opened by the team' else '' end, q.contact);
  return jsonb_build_object('ok', true, 'kept', true);
end $$;

create or replace function public.quote_seal_state(p_key text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  w public.quotations;
  q public.quotations;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into w from public.quotations x where x.access_key = p_key and x.removed_at is null;
  v_lock := public.key_try('quote', w.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if w.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into q from public.quotations x where x.id = public.quote_shown(w.id);
  if q.id is null then return jsonb_build_object('confirmed', false); end if;
  /* Declined by the client, or withdrawn after signing (QUOTATION WAYS OUT). */
  if q.reviewed_at is null then
    return jsonb_build_object('confirmed', false, 'declined', q.declined_at is not null, 'declined_at', q.declined_at);
  end if;
  return jsonb_build_object('confirmed', true, 'id', q.id, 'confirmed_at', q.reviewed_at, 'sealed', q.seal_key is not null,
    'withdrawn', q.withdrawn_at is not null, 'withdrawn_on', q.withdrawn_on);
end $$;

create or replace function public.quote_preflight(p_sel jsonb, p_seen jsonb default null, p_key text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_chk jsonb;
  o     jsonb;
  q     public.quotations;
  c     jsonb;
  v_fx  numeric;
  v_sel jsonb;
  v_p   jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  if not public.quote_throttle() then return jsonb_build_object('error', 'limit'); end if;
  -- A bad input is refused inside its own block, so the hour's count the
  -- throttle took stands (review J15: the function-wide handler undid it).
  begin
  if jsonb_typeof(p_sel) is distinct from 'object' then return jsonb_build_object('error', 'bad-selection'); end if;
  if p_key is null then
    v_chk := public.quote_web_check(p_sel, case when jsonb_typeof(p_seen) = 'object' then p_seen->>'version' end);
    return jsonb_build_object('ok', jsonb_array_length(v_chk->'changes') = 0, 'changes', v_chk->'changes', 'version', v_chk->'version');
  end if;
  -- A sent quotation's changed selection, as quote_change_request reads it.
  o := public.quote_change_open(p_key);
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid;
  if q.selection ? 'brands' then return jsonb_build_object('error', 'brands'); end if;
  c := public.quote_change_snap(q);
  v_fx := (c->>'fx')::numeric;
  if c is null or v_fx = 0 then return jsonb_build_object('error', 'no-card'); end if;
  v_sel := public.quote_change_sel(q.selection, p_sel, c->'snap');
  if v_sel ? 'error' then
    v_out := v_out || jsonb_build_object('kind', case v_sel->>'error' when 'bad-plan' then 'plan' when 'bad-extra' then 'extra'
                                                   when 'bad-once' then 'once' when 'bad-term' then 'term' else 'selection' end);
  else
    v_p := public.quote_fx_out(public.quote_compose(c->'snap', v_sel, q.source <> 'website'), v_fx);
    if v_p ? 'error' then
      v_out := v_out || jsonb_build_object('kind', 'selection');
    elsif jsonb_typeof(p_seen) = 'object'
          and (coalesce((p_seen->>'month')::numeric, -1) is distinct from coalesce((v_p->'totals'->'month'->>'incl')::numeric, -1)
               or coalesce((p_seen->>'once')::numeric, -1) is distinct from coalesce((v_p->'totals'->'once'->>'incl')::numeric, -1)) then
      v_out := v_out || jsonb_build_object('kind', 'price');
    end if;
  end if;
  return jsonb_build_object('ok', jsonb_array_length(v_out) = 0, 'changes', v_out);
  -- Every refused input keeps the hour's count (KEY TRIES, 2026-12-10).
  exception when data_exception then
    return jsonb_build_object('error', 'bad-selection');
  end;
end $$;

create or replace function public.doc_sign_finish(p_key text, p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.doc_sign_open(p_key);
  g   public.document_signing;
  d   public.documents;
  n   public.document_sign_codes;
  s   public.document_sign_codes;
  h   json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_at timestamptz := now();
  v_c text := regexp_replace(coalesce(p_code, ''), '\s+', '', 'g');
  v_lock integer;
begin
  if o ? 'error' then return o; end if;
  select * into g from public.document_signing x where x.document_id = (o ->> 'id')::uuid for update;
  o := public.doc_sign_open(p_key);
  if o ? 'error' then return o; end if;
  select * into d from public.documents x where x.id = g.document_id;
  select * into n from public.document_sign_codes x where x.document_id = d.id and x.used_at is null
   order by x.created_at desc limit 1 for update;
  if n.id is null then return jsonb_build_object('error', 'no-code'); end if;
  if n.expires_at <= now() then return jsonb_build_object('error', 'code-expired'); end if;
  if n.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  -- The newest code alone is compared, and every try is counted against the
  -- document as well as the code, so a new code adds no tries (KEY TRIES,
  -- 2026-12-10).
  if v_c ~ '^[0-9]{6}$' and crypt(v_c, n.code_hash) = n.code_hash then s := n; end if;
  v_lock := public.key_try('sign-code', s.id is not null, d.id::text);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if s.id is null then
    update public.document_sign_codes x set tries = x.tries + 1 where x.id = n.id;
    return jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - n.tries));
  end if;
  update public.document_sign_codes x set used_at = v_at where x.id = s.id;
  update public.document_signing x
     set signed_at = v_at, updated_at = now(),
         signed = jsonb_build_object('via', 'online', 'signer', s.payload -> 'signer', 'signature', s.payload -> 'signature',
           'record', jsonb_build_object('at', v_at, 'email', s.email, 'ip', nullif(public.request_ip(), ''),
             'country', nullif(public.request_country(), ''), 'agent', left(coalesce(h ->> 'user-agent', ''), 300),
             'device', s.payload ->> 'device'))
   where x.document_id = d.id;
  insert into public.signing_steps (doc_kind, doc_id, step, email, ip, country, device)
  values ('document', d.id, 'signed', s.email, nullif(public.request_ip(), ''), nullif(public.request_country(), ''), s.payload ->> 'device');
  insert into public.activity_log (actor, action, subject, detail)
  values ('Signing page', 'document.signed', coalesce((select c.name from public.clients c where c.id = d.client_id), 'Documents'),
    d.serial || ' · signed online by ' || (s.payload -> 'signer' ->> 'name'));
  return jsonb_build_object('ok', true, 'at', v_at);
end $$;

create or replace function public.quote_sign_finish(p_key text, p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.quote_sign_open(p_key);
  q   public.quotations;
  s   public.quote_sign_codes;
  c   public.clients;
  h   json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_at timestamptz := now();
  v_fig text;
  v_ok boolean;
  v_lock integer;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid for update;
  -- Read again once the row is held: a colleague's Mark signed, Cancel or
  -- revision meanwhile is seen (audit 2026-11-04).
  o := public.quote_sign_open(p_key);
  if o ? 'error' then return o; end if;
  if (o->>'id')::uuid is distinct from q.id then return jsonb_build_object('error', 'not-found'); end if;
  select * into s from public.quote_sign_codes x
   where x.quotation_id = q.id and x.used_at is null
   order by x.created_at desc limit 1 for update;
  /* Signed only at the figures the code was issued for: a quotation
     revised since asks for a new code at its new figures (SECURITY
     MEDIUMS D, 2026-12-10). */
  v_fig := public.quote_figures(q.lines, q.totals, q.valid_until);
  if s.id is null then
    if exists (select 1 from public.quote_sign_codes x
                where x.quotation_id = q.id and x.created_at > now() - interval '15 minutes'
                  and x.figures is distinct from v_fig) then
      return jsonb_build_object('error', 'changed');
    end if;
    return jsonb_build_object('error', 'no-code');
  end if;
  if s.figures is distinct from v_fig then
    update public.quote_sign_codes set used_at = now() where id = s.id;
    return jsonb_build_object('error', 'changed');
  end if;
  if s.expires_at <= now() then return jsonb_build_object('error', 'code-expired'); end if;
  if s.tries >= 5 then return jsonb_build_object('error', 'locked'); end if;
  v_ok := regexp_replace(coalesce(p_code, ''), '\s+', '', 'g') ~ '^[0-9]{6}$'
          and crypt(regexp_replace(p_code, '\s+', '', 'g'), s.code_hash) = s.code_hash;
  -- Every try is counted against the quotation as well as the code, so a
  -- new code adds no tries (KEY TRIES, 2026-12-10).
  v_lock := public.key_try('sign-code', v_ok, q.id::text);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if not v_ok then
    update public.quote_sign_codes set tries = tries + 1 where id = s.id;
    return jsonb_build_object('error', 'wrong', 'left', greatest(0, 4 - s.tries));
  end if;
  update public.quote_sign_codes set used_at = v_at where id = s.id;
  update public.quotations
     set signed_at = v_at,
         signed = jsonb_build_object('via', 'online') || (s.payload - 'device') || jsonb_build_object('record', jsonb_build_object(
           'at', v_at, 'email', s.email,
           'in_contacts', exists (select 1 from public.client_contacts k
                                   where k.client_id = q.client_id and k.archived_at is null
                                     and lower(btrim(coalesce(k.email, ''))) = lower(btrim(coalesce(s.email, ''))))
                          or lower(btrim(coalesce(q.contact->>'email', ''))) = lower(btrim(coalesce(s.email, ''))),
           'ip', nullif(public.request_ip(), ''), 'country', nullif(public.request_country(), ''),
           'agent', left(coalesce(h ->> 'user-agent', ''), 300),
           -- The device as the signer's browser reported it with the code.
           'device', s.payload->>'device',
           'fingerprint', upper(left(encode(digest(q.ref || q.lines::text || q.totals::text || s.payload::text || v_at::text, 'sha256'), 'hex'), 16)))),
         returned_at = null, return_note = null, returned_by = null
   where id = q.id;
  select * into c from public.clients where id = q.client_id;
  perform public.quote_activity(q, 'quotation.signed',
    q.ref || ' · ' || (s.payload->'signer'->>'name') || ' for ' || (s.payload->'company'->>'legal_name'),
    jsonb_build_object('name', s.payload->'signer'->>'name', 'email', s.email));
  -- Who prepared it and the person in charge are told; where neither is
  -- here (a website lead nobody has taken), the team who work leads.
  if public.quote_sign_member(q.made_by_id) is null and public.quote_sign_member(c.owner_id) is null then
    perform public.quote_tell(q.client_id, 'quote.signed', 'Quotation signed · ' || q.brand,
      q.ref || ' · ' || (s.payload->'signer'->>'name') || ' for ' || (s.payload->'company'->>'legal_name') || ' · check and submit',
      q.id::text || ':' || v_at::text);
  else
    perform public.quote_sign_tell(array[public.quote_sign_member(q.made_by_id), public.quote_sign_member(c.owner_id)],
      'quote.signed', 'Quotation signed · ' || q.brand,
      q.ref || ' · ' || (s.payload->'signer'->>'name') || ' for ' || (s.payload->'company'->>'legal_name') || ' · check and submit',
      q.client_id, q.id::text || ':' || v_at::text);
  end if;
  return jsonb_build_object('ok', true, 'at', v_at);
end $$;

create or replace function public.careers_read(p_key text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  v_contact text := public.mail_sender('careers')->>'reply_to';
  c public.hiring_candidates;
  i public.hiring_interviews;
  m public.hiring_interviews;
  v_state text;
  v_missed jsonb;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'contact', v_contact); end if;
  if c.id is null then return jsonb_build_object('error', 'not_found', 'contact', v_contact); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() and not (c.stage = 'pool' and c.pool_consent = 'yes') then
    return jsonb_build_object('error', 'expired', 'contact', v_contact);
  end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state <> 'replaced'
   order by invited_at desc limit 1;
  v_state := case when i.id is null then null else public.hiring_interview_state(i) end;
  /* Interview missed (2026-11-26): its time, while no later interview has
     been confirmed and the candidate is still in the running, or where it
     closed the application. */
  select * into m from public.hiring_interviews where candidate_id = c.id and state = 'missed'
   order by invited_at desc limit 1;
  v_missed := case when m.id is not null
      and not exists (select 1 from public.hiring_interviews j where j.candidate_id = c.id and j.invited_at > m.invited_at and j.state = 'confirmed')
      and ((c.stage in ('new', 'invited', 'interview') and c.outcome is null) or public.hiring_closed_missed(c.id) = m.id)
    then jsonb_strip_nulls(jsonb_build_object('at', m.slots[m.picked], 'closed', case when c.outcome = 'not' then true end)) end;
  return jsonb_strip_nulls(jsonb_build_object('missed', v_missed,
    /* The voice screening at New (VOICE SCREENING, release 2). */
    'screen', public.careers_screen_of(c.id))) || jsonb_build_object('ok', true, 'contact', v_contact, 'name', c.name, 'position', c.position, 'stage',
    case when c.stage = 'new' or (c.stage = 'pool' and c.outcome is null) then 'received' else c.stage end, 'received_at', c.created_at,
    'request_ref', c.request_ref,
    'pool_declined', case when c.outcome = 'pool' and c.pool_consent = 'no' then true end,
    'pool', case when c.stage = 'pool' and c.outcome = 'pool' then jsonb_strip_nulls(jsonb_build_object('consent', c.pool_consent,
      'until', c.pool_until, 'months', public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int)) end,
    'interview', case when i.id is null or c.stage in ('pool', 'closed') or i.state = 'missed' then null
      /* Cancelled: the state alone, never its time or link (2026-11-20). */
      when i.state = 'cancelled' then case when c.stage in ('new', 'invited', 'interview') and c.outcome is null
        then jsonb_build_object('state', 'cancelled') end
      /* A time chosen, not yet confirmed: the time, its length and online or
         at the office alone, never the note or a link (2026-11-22). */
      when v_state = 'picked' then jsonb_strip_nulls(jsonb_build_object('state', v_state, 'minutes', i.minutes, 'mode', i.mode,
        'at', i.slots[i.picked]))
      else jsonb_strip_nulls(jsonb_build_object(
      'state', v_state, 'slots', case when v_state = 'invited' then to_jsonb(i.slots) end, 'minutes', i.minutes,
      'mode', i.mode, 'note', i.note, 'at', case when i.picked is not null then i.slots[i.picked] end,
      'reply_by', case when v_state = 'invited' then i.reply_by end,
      'link', case when i.state = 'confirmed' and i.held_at is null then i.meeting_link end,
      /* Moved by the team (2026-11-22): the time it held before, while the
         interview is confirmed and not yet held. */
      'was', case when i.state = 'confirmed' and i.held_at is null then i.moved_from end,
      'held', case when i.held_at is not null then true end,
      'decide_by', case when i.held_at is not null and c.outcome is null then c.decide_by end,
      /* Past it with no decision: the careers mailbox to contact (2026-11-20). */
      'contact', case when i.held_at is not null and c.outcome is null and c.decide_by <= now() then v_contact end)) end,
    'docs', case when c.stage in ('offer', 'hired') then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', d.id, 'kind', d.kind,
        'serial', d.serial, 'state', case when d.state = 'sent' and d.reply_by <= now() then 'expired' else d.state end,
        'sent_at', d.sent_at, 'reply_by', d.reply_by, 'signed_at', d.signed_at)) order by d.sent_at)
      from public.hiring_docs d where d.candidate_id = c.id and d.state in ('sent', 'signed', 'confirmed', 'declined')), '[]'::jsonb) end);
end $$;

create or replace function public.careers_doc_of(p_key text, p_doc uuid)
returns public.hiring_docs language plpgsql volatile security definer set search_path = public as $$
declare c public.hiring_candidates; d public.hiring_docs;
  v_lock integer;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' or p_doc is null then return null; end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null;
  -- Counted as the candidate's page counts it; a lock answers nothing (KEY
  -- TRIES, 2026-12-10).
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return null; end if;
  if c.id is null or c.last_step_at + make_interval(days => v_days) <= now() then return null; end if;
  select * into d from public.hiring_docs where id = p_doc and candidate_id = c.id and state in ('sent', 'signed', 'confirmed', 'declined');
  return d;
end $$;

create or replace function public.careers_doc_read(p_key text, p_doc uuid, p_view text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare d public.hiring_docs := public.careers_doc_of(p_key, p_doc);
begin
  if d.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if (public.careers_doc_view(d.id, p_view)).id is null then return jsonb_build_object('error', 'code-needed'); end if;
  return public.careers_doc_json(d);
end $$;

create or replace function public.careers_none(p_key text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  c public.hiring_candidates;
  i public.hiring_interviews;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  -- Every refusal before the key is matched reads not_found (KEY TRIES).
  if char_length(coalesce(p_note, '')) > 300 then return jsonb_build_object('error', 'too-long'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  -- A decision taken closes the choice (review 2026-11-24).
  if c.stage not in ('new', 'invited', 'interview') then return jsonb_build_object('error', 'not-open'); end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state = 'invited'
   order by invited_at desc limit 1 for update;
  if i.id is null then return jsonb_build_object('error', 'not-open'); end if;
  if i.reply_by <= now() then return jsonb_build_object('error', 'reply-passed'); end if;
  update public.hiring_interviews set state = 'none', candidate_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now() where id = i.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.interview', 'New times requested');
  perform public.hiring_tell(c.id, 'hiring.none', 'A candidate requested new interview times',
    c.position || '. Send new times from the candidate''s Interview tab.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.careers_pick(p_key text, p_slot int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  c public.hiring_candidates;
  i public.hiring_interviews;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  -- A decision taken closes the choice (review 2026-11-24).
  if c.stage not in ('new', 'invited', 'interview') then return jsonb_build_object('error', 'not-open'); end if;
  select * into i from public.hiring_interviews where candidate_id = c.id and state = 'invited'
   order by invited_at desc limit 1 for update;
  if i.id is null then return jsonb_build_object('error', 'not-open'); end if;
  if i.reply_by <= now() then return jsonb_build_object('error', 'reply-passed'); end if;
  if p_slot is null or p_slot < 1 or p_slot > cardinality(i.slots) then return jsonb_build_object('error', 'bad-slot'); end if;
  if i.slots[p_slot] < now() then return jsonb_build_object('error', 'slot-past'); end if;
  update public.hiring_interviews set state = 'picked', picked = p_slot, picked_at = now(), updated_at = now() where id = i.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = c.id;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.interview', 'Time chosen: ' || public.hiring_when(i.slots[p_slot]));
  perform public.hiring_tell(c.id, 'hiring.picked', 'A candidate chose an interview time',
    c.position || ' · ' || public.hiring_when(i.slots[p_slot]) || '. Approve it to send the confirmation.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.careers_pool(p_key text, p_yes boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  c public.hiring_candidates;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_months int := public.app_setting_must('hiring_pool_months', (now() at time zone public.agency_tz())::date)::int;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into c from public.hiring_candidates where link_key = p_key and removed_at is null for update;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if p_yes is null then return jsonb_build_object('error', 'not-open'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  if c.stage <> 'pool' or c.pool_consent is distinct from 'asked' then return jsonb_build_object('error', 'not-open'); end if;
  if p_yes then
    update public.hiring_candidates set pool_consent = 'yes', pool_until = now() + make_interval(months => v_months),
      last_step_at = now(), updated_at = now() where id = c.id;
  else
    update public.hiring_candidates set pool_consent = 'no', stage = 'closed', last_step_at = now(), updated_at = now() where id = c.id;
  end if;
  insert into public.hiring_events (candidate_id, actor, action, detail)
  values (c.id, 'Candidate page', 'candidate.decided', case when p_yes then 'Agreed to the talent pool' else 'Declined the talent pool' end);
  perform public.hiring_tell(c.id, 'hiring.pool', case when p_yes then 'A candidate agreed to the talent pool' else 'A candidate declined the talent pool' end,
    c.position || '.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_lock integer;
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_limit int; v_cap int; v_agent text; v_rec boolean := public.voice_recording_live(); v_warm uuid;
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  if p_choice = 'begin' then
    select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
     order by x.sent_at desc limit 1 for update;
    if s.id is null or not public.voice_candidate_live(c) or s.state <> 'written' or public.voice_screen_state(s) <> 'written' then
      return jsonb_build_object('error', 'not-open');
    end if;
    if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
      return jsonb_build_object('error', 'answered');
    end if;
    if s.written_started_at is null then
      update public.hiring_screens
         set written_started_at = now(), written_limit_s = public.app_setting_must('voice_written_minutes', null)::int * 60, updated_at = now()
       where id = s.id returning * into s;
    end if;
    select x.body::jsonb into v_set from public.templates x where x.id = s.template_id;
    return jsonb_build_object('ok', true, 'mode', 'written', 'ends_at', s.written_started_at + make_interval(secs => s.written_limit_s),
      'questions', (select jsonb_agg(q ->> 'q' order by o) from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)));
  end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state in ('sent', 'calling', 'declined') for update;
  if s.id is null or not public.voice_candidate_live(c) or public.voice_screen_state(s) = 'expired' then return jsonb_build_object('error', 'not-open'); end if;
  select * into t from public.templates x where x.id = s.template_id;
  v_set := t.body::jsonb;
  /* Declined the recording (release 3): the screening cannot start
     without it, and it is never a way to written answers; the candidate
     may come back and consent until its Complete by. HR decides. */
  if p_choice = 'decline' then
    if s.state = 'calling' or not public.voice_recording_live() then return jsonb_build_object('error', 'bad-choice'); end if;
    if s.state = 'sent' then
      update public.hiring_screens set state = 'declined', declined_at = now(), updated_at = now() where id = s.id;
      insert into public.hiring_events (candidate_id, actor, action, detail)
      values (c.id, 'System', 'voice.declined', 'Voice screening recording consent declined');
    end if;
    return jsonb_build_object('ok', true, 'mode', 'declined', 'screen', s.id);
  end if;
  if p_choice = 'written' then
    if s.state = 'declined' then return jsonb_build_object('error', 'need-consent'); end if;
    /* Once the interviewer has asked a question, the screening is
       answered by voice alone (the user, 10 Dec 2026). */
    if s.asked_at is not null or exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'voice') then
      return jsonb_build_object('error', 'asked');
    end if;
    /* The declaration alone, its time; never a detail (PDPA). */
    if not coalesce(p_health, false) then return jsonb_build_object('error', 'need-declaration'); end if;
    /* A call the page left still files its result (voice_hook). */
    update public.hiring_screens set state = 'written', health_at = now(), written_at = now(),
           prev_token_hash = coalesce(token_hash, prev_token_hash), token_hash = null, updated_at = now()
     where id = s.id;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.written', 'Voice screening moved to written answers');
    return jsonb_build_object('ok', true, 'mode', 'written', 'screen', s.id);
  end if;
  /* A technical fault asks the candidate to try voice again (release 3):
     never written answers by itself. */
  if p_choice = 'no-mic' then
    perform public.voice_trouble(s.id, 'no-mic');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'no-mic');
  end if;
  if p_choice is null or p_choice not in ('voice', 'voice-record') then return jsonb_build_object('error', 'bad-choice'); end if;
  /* Recording live (consent version 4): the call starts only from a page
     that showed it (`voice-record`); a page that showed the earlier
     consent reads the page again (`consent-changed`). */
  if v_rec and p_choice <> 'voice-record' then return jsonb_build_object('error', 'consent-changed'); end if;
  if not coalesce(p_consent, false) then return jsonb_build_object('error', 'need-consent'); end if;
  /* A screening's calls stop at its `call_cap`, so one link never uses up
     the month's minutes (security audit, 10 Dec 2026). */
  if s.calls >= s.call_cap then return jsonb_build_object('error', 'tries-used'); end if;
  if s.state = 'calling' then
    if s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then
      return jsonb_build_object('error', 'calling');
    end if;
    /* The call dropped and the page reconnects: a drop, its token kept
       until the next call replaces it. */
    update public.hiring_screens set state = 'sent', drops = drops + 1, updated_at = now() where id = s.id returning * into s;
    insert into public.hiring_events (candidate_id, actor, action, detail)
    values (c.id, 'System', 'voice.dropped', 'Voice screening call ended early');
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'bad-token'); end if;
  select a.agent_id into v_agent from public.voice_agents a where a.active;
  if public.app_setting_must('voice_on', null) <> 1 or v_agent is null then
    perform public.voice_trouble(s.id, 'off');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'off');
  end if;
  /* The warm-up the call uses (kept from the first call), its allowance
     added to the set's answering time: the warm-up never takes the
     candidate's time to answer. */
  v_warm := coalesce(s.warmup_id, (public.template_in_force('voice.warmup', 'en', (now() at time zone public.agency_tz())::date)).id);
  v_limit := ((v_set ->> 'limit')::int + public.voice_warmup_minutes(v_warm)) * 60;
  v_cap := (public.app_setting_must('voice_month_minutes', null) * 60)::int;
  if public.voice_month_seconds() + v_limit > v_cap then
    perform public.voice_trouble(s.id, 'cap');
    return jsonb_build_object('ok', true, 'mode', 'retry', 'screen', s.id, 'why', 'cap');
  end if;
  /* The token before it is kept, so a reconnected call's result is still
     filed (voice_hook). */
  update public.hiring_screens
     set state = 'calling', calls = calls + 1, consent_at = now(), call_started_at = now(), limit_s = v_limit, trouble = null,
         warmup_id = v_warm,
         recording_consent_at = case when v_rec then now() else recording_consent_at end,
         prev_token_hash = coalesce(token_hash, prev_token_hash),
         token_hash = encode(digest(p_token, 'sha256'), 'hex'), updated_at = now()
   where id = s.id;
  /* The set's words reach the agent through voice-tool's get_screening,
     never the browser: the agent takes no client override. */
  /* The page's two nudges (2026-12-01): Wrap up at and Close at, seconds
     left of the call's limit. */
  return jsonb_build_object('ok', true, 'mode', 'voice', 'screen', s.id, 'agent', v_agent, 'limit_s', v_limit,
    'wrap_s', public.app_setting_must('voice_wrap_s', null)::int, 'close_s', public.app_setting_must('voice_close_s', null)::int);
end $$;

create or replace function public.voice_answer(p_key text, p_answers jsonb, p_at_limit boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_lock integer;
  c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; k int; v text;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_limit boolean := coalesce(p_at_limit, false);
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
  v_lock := public.key_try('careers', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if c.last_step_at + make_interval(days => v_days) <= now() then return jsonb_build_object('error', 'expired'); end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state = 'written'
   order by x.sent_at desc limit 1 for update;
  if s.id is null or not public.voice_candidate_live(c) then return jsonb_build_object('error', 'not-open'); end if;
  if exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then
    return jsonb_build_object('error', 'answered');
  end if;
  if s.written_started_at is null then return jsonb_build_object('error', 'not-started'); end if;
  /* The limit and two minutes' grace for the page's last send. */
  if now() > s.written_started_at + make_interval(secs => s.written_limit_s + 120) then return jsonb_build_object('error', 'late'); end if;
  if v_limit and now() < s.written_started_at + make_interval(secs => s.written_limit_s - 120) then
    return jsonb_build_object('error', 'bad-request');
  end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) <> n then
    return jsonb_build_object('error', 'bad-request');
  end if;
  for k in 0 .. n - 1 loop
    if jsonb_typeof(p_answers -> k) is distinct from 'string' then return jsonb_build_object('error', 'bad-request'); end if;
    v := btrim(p_answers ->> k);
    if v = '' and not v_limit then return jsonb_build_object('error', 'empty', 'position', k + 1); end if;
    if char_length(v) > 2000 then return jsonb_build_object('error', 'too-long', 'position', k + 1); end if;
  end loop;
  for k in 0 .. n - 1 loop
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, k + 1, v_set -> 'questions' -> k ->> 'q', nullif(btrim(p_answers ->> k), ''), null, 'written')
    on conflict (screen_id, position) do update
      set question = excluded.question, answer = excluded.answer, rating = null, source = 'written', updated_at = now();
  end loop;
  update public.hiring_screens set written_at_limit = v_limit, updated_at = now() where id = s.id;
  perform public.hiring_log(c.id, 'voice.answered', case when v_limit then 'Written answers submitted at the time limit' else 'Written answers received' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.get_review_feed(p_token text, p_passcode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock integer;
  v_client public.clients%rowtype;
begin
  select * into v_client
  from public.clients
  where access_token = p_token and active and not review_hidden;

  v_lock := public.key_try('review', v_client.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;

  if v_client.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;

  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4); a passcode asked for names nobody (item 6).
  case public.link_passcode('review', v_client.access_token, v_client.passcode, p_passcode)
    when 'locked' then return public.link_locked('review', v_client.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode_required');
    else null;
  end case;

  return jsonb_build_object(
    'client', jsonb_build_object(
      'name', v_client.name,
      'logo_url', v_client.logo_url,
      'handles', jsonb_build_object(
        'instagram', v_client.handle_ig,
        'facebook',  v_client.handle_fb,
        'tiktok',    v_client.handle_tiktok,
        'xhs',       v_client.handle_xhs)),
    'batches', coalesce((
      select jsonb_agg(batch order by batch->>'created_at' desc)
      from (
        select jsonb_build_object(
          'id',         b.id,
          'title',      b.title,
          'note',       b.note,
          'created_at', b.created_at,
          'period',     b.period,
          'posts', coalesce((
            select jsonb_agg(post order by (post->>'position')::int)
            from (
              select jsonb_build_object(
                'id',         p.id,
                'platform',   p.platform,
                'format',     p.format,
                'handle',     p.handle,
                'caption',    p.caption,
                'caption_zh', p.caption_zh,
                'title',      p.title,
                'media',      p.media,
                'cover_for',  p.cover_for,
                'position',   p.position,
                'round',      p.round,
                'version',    p.content_version,
                'reset_note', case
                  when p.review_reset_at is not null then p.review_reset_note end,
                /* The decision standing on the round on show: never one about
                   a round the client no longer sees, never one taken back. */
                'review',     (
                  select jsonb_build_object(
                    'decision',   r.decision,
                    'note',       r.note,
                    'reviewer',   case when r.source = 'team' then null else r.reviewer end,
                    'created_at', r.created_at,
                    'by_team',    (r.source = 'team'),
                    'suggested',  (r.suggested_caption is not null or r.suggested_caption_zh is not null),
                    /* The client's own edit, so Edit request reopens it. */
                    'suggested_caption',    r.suggested_caption,
                    'suggested_caption_zh', r.suggested_caption_zh)
                  from public.reviews r
                  where r.post_id = p.id and r.round = p.round and r.undone_at is null
                    and (p.review_reset_at is null or r.created_at > p.review_reset_at)
                  order by r.created_at desc
                  limit 1),
                /* What the client asked of the round before, so a revision
                   says what it answers. Words only: the earlier file and copy
                   stay with the team. */
                'asked',      case when p.round > 1 then (
                  select jsonb_build_object(
                    'note',       r.note,
                    'reviewer',   case when r.source = 'team' then null else r.reviewer end,
                    'by_team',    r.source = 'team',
                    'created_at', r.created_at,
                    'suggested',  (r.suggested_caption is not null or r.suggested_caption_zh is not null))
                  from public.reviews r
                  where r.post_id = p.id and r.round = p.round - 1 and r.decision = 'changes'
                    and r.undone_at is null
                  order by r.created_at desc
                  limit 1) end
              ) as post
              from public.posts p
              where p.batch_id = b.id
            ) posts
          ), '[]'::jsonb)
        ) as batch
        from public.batches b
        where b.client_id = v_client.id and b.published
      ) batches
    ), '[]'::jsonb)
  ) || jsonb_build_object('lang', public.client_lang(v_client.id));
end $$;

create or replace function public.get_campaign(p_token text, p_passcode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock integer;
  c campaigns%rowtype;
  cl clients%rowtype;
  billable boolean;
begin
  select * into c from campaigns where access_token = p_token;
  v_lock := public.key_try('selection', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into cl from clients where id = c.client_id;
  -- A past client's links close (second audit, item 5): answered as a key
  -- nobody knows, so the page says the link is not recognised. A completed
  -- campaign stays readable for its results, read only (the user,
  -- 2026-10-18: a client moved to Past before reading them lost the link);
  -- every write on the link still refuses a Past client.
  if cl.stage = 'past' and c.state <> 'completed' then
    return jsonb_build_object('error', 'not-found');
  end if;

  -- An invoice belongs to an accepted booking. Until the client has chosen and
  -- the team has confirmed at least one creator, the number and the PDF stay
  -- off the client's page, and reverting the last confirmation takes them off
  -- it again. The gate is here rather than on the page so nothing the client
  -- can open carries what it should not show.
  select exists (
    select 1 from campaign_options o
     where o.campaign_id = c.id
       and o.state in ('confirmed', 'pending_visit', 'pending_draft', 'submitted',
                       'reviewing', 'changes', 'scheduled', 'posted', 'completed')
  ) into billable;

  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4); a passcode asked for names nobody (item 6).
  case public.link_passcode('selection', c.access_token, c.passcode, p_passcode)
    when 'locked' then return public.link_locked('selection', c.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode');
    else null;
  end case;

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'title', c.title, 'title_zh', c.title_zh,
      'purpose', c.purpose, 'purpose_zh', c.purpose_zh, 'slots', c.slots,
      -- A Past client's completed campaign offers nothing to choose.
      'backups_open', coalesce(c.backups_open, false) and cl.stage <> 'past',
      'selection_closed', c.selection_closed_at is not null or cl.stage = 'past',
      'deadline', c.deadline, 'state', c.state, 'deliverable', c.deliverable,
      'push_format', c.push_format, 'brief', c.brief, 'brief_zh', c.brief_zh,
      'invoice_no', case when billable then c.invoice_no end,
      'invoice_url', case when billable then c.invoice_url end,
      /* The client's last confirmation: who, when, and the creators it
         named, so a page opened again says the selection was confirmed and
         asks again only once the picks differ (2026-10-14). */
      'confirmed', (
        select jsonb_build_object('person', k.person, 'at', k.created_at,
                 'selected', coalesce((select jsonb_agg(x->>'id') from jsonb_array_elements(coalesce(k.snapshot, '[]'::jsonb)) x
                                        where x->>'as' = 'shortlisted'), '[]'::jsonb))
          from campaign_confirmations k
         where k.campaign_id = c.id and k.kind = 'client'
         order by k.created_at desc limit 1)),
    -- Currency and tax travel with the campaign, because the client's page
    -- prints both and must not assume Malaysia.
    'client', jsonb_build_object('name', cl.name, 'logo_url', cl.logo_url,
      'market', coalesce(cl.market, 'MY'), 'bill_market', public.client_bill_market(cl.market, cl.bill_sgd), 'sst_applies', coalesce(cl.sst_applies, true)),
    /* A draft reaches the client when the team releases it, and not a moment
       before. `submitted` is the team's own step, so it is reported as
       `pending_draft`: the client is not asked to approve something they
       cannot open, and does not learn that a round exists. A `changes` the
       team raised is the same round going back to the creator, so it is
       withheld the same way; a `changes` the client raised is their own and
       is reported as it is. The mapping is here and not on the page, because
       what a client may not see is withheld by this function. */
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', cr.name,
        'rate', o.rate, 'platforms', (select string_agg(cop.platform, ', ' order by cop.position) from public.campaign_option_platforms cop where cop.option_id = o.id), 'state', s.shown,
        'is_replacement', o.is_replacement, 'added_at', o.added_at,
        -- Production. Present once a creator is locked; null before that, so
        -- the page can tell "not started" from "nothing to say".
        'visit_date', o.visit_date, 'visit_time', o.visit_time,
        'visit_location', o.visit_location, 'visit_pic', o.visit_pic,
        'visit_pic_phone', o.visit_pic_phone, 'tracking_no', o.tracking_no,
        'draft_url', case when s.released then o.draft_url end,
        /* The client's own rounds: a round the team sent back, or a request
           taken back, is not one the client made (2026-09-27). */
        'revision_round', (select count(*) from public.option_reviews r
                            where r.option_id = o.id and r.source = 'client'
                              and r.decision = 'changes' and r.undone_at is null)::int + 1,
        'planned_publish', o.planned_publish,
        /* What the creator uploaded, once it has been released: the round
           the team last released (`released_round`, stamped at release), so
           a creator's next round, uploaded after the client asked for
           changes, stays with the team until it is released in its turn
           (audit S5, 2026-10-10). A file hidden after the client's approval
           is never sent (audit S6). */
        'files', case when s.released then coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', d.id, 'url', d.url, 'name', d.name, 'kind', d.kind,
              'bytes', d.bytes) order by d.uploaded_at)
            from campaign_deliverables d
            where d.option_id = o.id and d.removed_at is null and d.hidden_at is null
              and d.round = coalesce(o.released_round,
                            (select max(d2.round) from campaign_deliverables d2
                              where d2.option_id = o.id and d2.removed_at is null))
          ), '[]'::jsonb) else '[]'::jsonb end,
        -- The caption is part of what is being approved, so it travels with
        -- the files and is withheld with them.
        'caption', case when s.released then o.draft_caption end,
        'profiles', coalesce((
          select jsonb_agg(jsonb_build_object('platform', p.platform, 'url', p.url))
          from creator_profiles p where p.creator_id = cr.id), '[]'::jsonb),
        -- One row per platform posted on, so two placements stay two numbers.
        'posts', coalesce((
          select jsonb_agg(jsonb_build_object(
            'platform', pp.platform, 'post_url', pp.post_url,
            'published_at', pp.published_at, 'window_days', pp.window_days,
            'impressions', pp.impressions, 'engagements', pp.engagements,
            'views', pp.views, 'measured_at', pp.measured_at) order by pp.platform)
          from option_posts pp where pp.option_id = o.id), '[]'::jsonb),
        /* What was last decided, so the card can say who approved it and
           when rather than jumping to the next step with nothing to show for
           the decision. The client's own decisions, and an approval the team
           gave on the client's behalf (`by_team`, read "Proceeded by"); a
           team send-back stays withheld. Withheld with the draft it is about. */
        'review', case when s.released then (
            select jsonb_build_object('decision', r.decision, 'reviewer', r.reviewer,
                                      'note', case when r.source = 'client' then r.note end,
                                      'at', r.created_at, 'by_team', r.source = 'team')
            from option_reviews r where r.option_id = o.id
              and (r.source = 'client' or r.decision = 'approved') and r.undone_at is null
            order by r.created_at desc limit 1) end)
        order by o.position, o.added_at)
      from campaign_options o
      join creators cr on cr.id = o.creator_id
      cross join lateral (
        select sh.shown,
               sh.shown in ('reviewing', 'changes', 'scheduled', 'posted', 'completed')
                 as released
        from (select case
                       when o.state = 'submitted' then 'pending_draft'
                       when o.state = 'changes'
                            and coalesce(o.changes_by, 'client') = 'team' then 'pending_draft'
                       else o.state
                     end as shown) sh
      ) s
      where o.campaign_id = c.id and o.state <> 'replaced'), '[]'::jsonb)
  ) || jsonb_build_object('lang', public.client_lang(cl.id));
end $$;

create or replace function public.review_draft(
  p_token text, p_option uuid, p_decision text, p_note text default null,
  p_reviewer text default null, p_passcode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock integer;
  c campaigns%rowtype;
  o campaign_options%rowtype;
  n integer;
begin
  select * into c from campaigns where access_token = p_token;
  v_lock := public.key_try('selection', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- A past client's link acts on nothing, as it reads nothing (second
  -- audit, item 7): answered as a key nobody knows, before the passcode.
  if exists (select 1 from public.clients cl where cl.id = c.client_id and cl.stage = 'past') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4).
  case public.link_passcode('selection', c.access_token, c.passcode, p_passcode)
    when 'locked' then return public.link_locked('selection', c.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode');
    else null;
  end case;
  if p_decision not in ('approved', 'changes') then
    return jsonb_build_object('error', 'bad-decision');
  end if;
  -- What a client types is held to a length (audit 2026-10-18, item 12).
  if length(coalesce(p_reviewer, '')) > 80 or length(coalesce(p_note, '')) > 2000 then
    return jsonb_build_object('error', 'too-long');
  end if;
  -- A decision names who made it, and a request for changes says what
  -- (REQUIRED FIELDS, 2026-11-22), as confirm_selection_with does.
  if coalesce(btrim(p_reviewer), '') = '' then
    return jsonb_build_object('error', 'name-required');
  end if;
  if p_decision = 'changes' and coalesce(btrim(p_note), '') = '' then
    return jsonb_build_object('error', 'note-required');
  end if;

  -- The booking is held while it is ruled on, so two decisions at once
  -- are taken one after the other (audit 2026-10-29, 2).
  select * into o from campaign_options
   where id = p_option and campaign_id = c.id
   for update;
  if not found then return jsonb_build_object('error', 'not-found'); end if;

  /* Only a draft that is with the client can be ruled on: Reviewing, as
     the selection page draws the decision. A draft already sent back for
     changes is with the creator, so a page left open from before can no
     longer approve it unrevised (audit 2026-10-29, 2; the team's send-back
     too, audit B, 2026-10-17). */
  if o.state <> 'reviewing' then
    return jsonb_build_object('error', 'not-reviewing');
  end if;

  n := coalesce(o.revision_round, 0);

  insert into option_reviews (option_id, round, decision, note, reviewer)
  values (p_option, greatest(n, 1), p_decision, nullif(trim(coalesce(p_note, '')), ''), p_reviewer);

  if p_decision = 'approved' then
    update campaign_options set state = 'scheduled' where id = p_option;
  else
    update campaign_options
       set state = 'changes', revision_round = greatest(n, 1) + 1,
           changes_by = 'client'
     where id = p_option;
  end if;

  /* The client's decision is the one event on a campaign that nobody on the
     team witnesses, and it was the only one the activity record never held:
     a draft went to Reviewing and appeared as Scheduled with nothing in
     between saying who had said yes. The reviewer's own name is the actor,
     because a person decided it. */
  insert into activity_log (actor, action, subject, detail)
  select coalesce(nullif(trim(coalesce(p_reviewer, '')), ''), 'Client'),
         'campaign.review', c.title,
         cr.name || ' · ' ||
         case when p_decision = 'approved' then 'Approved' else 'Changes requested' end ||
         coalesce(': ' || nullif(trim(coalesce(p_note, '')), ''), '')
    from creators cr where cr.id = o.creator_id;

  return jsonb_build_object('ok', true, 'decision', p_decision);
end $$;

create or replace function public.save_selection(
  p_token text, p_selected uuid[], p_backup uuid[], p_passcode text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock integer;
  c campaigns%rowtype;
  n integer;
  v_booked integer;
begin
  select * into c from campaigns where access_token = p_token;
  v_lock := public.key_try('selection', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- A past client's link acts on nothing, as it reads nothing (second
  -- audit, item 7): answered as a key nobody knows, before the passcode.
  if exists (select 1 from public.clients cl where cl.id = c.client_id and cl.stage = 'past') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4).
  case public.link_passcode('selection', c.access_token, c.passcode, p_passcode)
    when 'locked' then return public.link_locked('selection', c.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode');
    else null;
  end case;

  n := coalesce(array_length(p_selected, 1), 0);
  /* Closed once the slots were full, until the team reopens it; backups
     alone may still be named where the team opened them. */
  if c.selection_closed_at is not null and not (coalesce(c.backups_open, false) and n = 0) then
    return jsonb_build_object('error', 'closed');
  end if;
  -- The slots left are the slots less the creators already booked, as
  -- confirm_selection_with counts them: a selection reopened for one free
  -- slot never shortlists three.
  v_booked := public.campaign_booked(c.id);
  if n > 0 and n > c.slots - v_booked then
    return jsonb_build_object('error', 'over-slots', 'slots', c.slots, 'booked', v_booked);
  end if;

  -- Anything already confirmed or further along is the team's to change.
  update campaign_options set state = 'option'
   where campaign_id = c.id and state in ('shortlisted', 'backup');

  if n > 0 then
    update campaign_options set state = 'shortlisted'
     where campaign_id = c.id and id = any(p_selected) and state = 'option';
  end if;
  -- Only where the team opened them: the page hides the control, and this is
  -- what makes that a fact rather than a courtesy.
  if coalesce(c.backups_open, false) and coalesce(array_length(p_backup, 1), 0) > 0 then
    update campaign_options set state = 'backup'
     where campaign_id = c.id and id = any(p_backup) and state = 'option';
  end if;

  return jsonb_build_object('ok', true, 'selected', n);
end $$;

create or replace function public.confirm_selection_with(
  p_token text, p_person text, p_passcode text, p_selected uuid[], p_backup uuid[],
  p_seen jsonb, p_idem text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock integer;
  c      campaigns%rowtype;
  v_sel  uuid[];
  v_bak  uuid[];
  v_all  uuid[];
  v_idem text := left(nullif(btrim(coalesce(p_idem, '')), ''), 64);
  v_now  jsonb;
  v_snap jsonb;
  n      integer;
  v_booked integer;
begin
  select * into c from campaigns where access_token = p_token for update;
  v_lock := public.key_try('selection', c.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;
  if c.id is null then return jsonb_build_object('error', 'not-found'); end if;
  -- A past client's link acts on nothing, as it reads nothing (second
  -- audit, item 7): answered as a key nobody knows, before the passcode.
  if exists (select 1 from public.clients cl where cl.id = c.client_id and cl.stage = 'past') then
    return jsonb_build_object('error', 'not-found');
  end if;
  -- Wrong passcodes lock out the caller who typed them, said as a lock
  -- (second audit, item 4).
  case public.link_passcode('selection', c.access_token, c.passcode, p_passcode)
    when 'locked' then return public.link_locked('selection', c.access_token);
    when 'wrong' then return jsonb_build_object('error', 'passcode');
    else null;
  end case;
  if coalesce(trim(p_person), '') = '' then
    return jsonb_build_object('error', 'name-required');
  end if;
  -- What a client types is held to a length (audit 2026-10-18, item 12).
  if length(btrim(p_person)) > 80 then return jsonb_build_object('error', 'too-long'); end if;
  -- The same press again: the first answer stands and nothing is filed twice.
  if v_idem is not null and exists (select 1 from campaign_confirmations k
                                     where k.campaign_id = c.id and k.idem = v_idem) then
    return jsonb_build_object('ok', true, 'again', true);
  end if;

  v_sel := array(select distinct x from unnest(coalesce(p_selected, '{}'::uuid[])) x where x is not null);
  v_bak := case when coalesce(c.backups_open, false)
                then array(select distinct x from unnest(coalesce(p_backup, '{}'::uuid[])) x
                            where x is not null and not (x = any (v_sel)))
                else '{}'::uuid[] end;
  v_all := v_sel || v_bak;
  n := cardinality(v_sel);

  if c.selection_closed_at is not null and not (coalesce(c.backups_open, false) and n = 0) then
    return jsonb_build_object('error', 'closed');
  end if;
  if cardinality(v_all) = 0 then return jsonb_build_object('error', 'empty'); end if;
  -- The slots left are the slots less the creators already booked: a
  -- selection reopened for four of ten never books sixteen.
  v_booked := public.campaign_booked(c.id);
  if n > 0 and n > c.slots - v_booked then
    return jsonb_build_object('error', 'over-slots', 'slots', c.slots, 'booked', v_booked);
  end if;
  -- Every creator named is still on the campaign and open to choose.
  if (select count(*) from campaign_options o
       where o.id = any (v_all) and o.campaign_id = c.id
         and o.state in ('option', 'shortlisted', 'backup')) <> cardinality(v_all) then
    return jsonb_build_object('error', 'stale');
  end if;
  -- The prices the client read are the prices now.
  select jsonb_object_agg(o.id::text, o.rate) into v_now
    from campaign_options o where o.id = any (v_all);
  if exists (select 1 from campaign_options o
              where o.id = any (v_all)
                and coalesce(p_seen -> (o.id::text), 'null'::jsonb)
                    is distinct from coalesce(to_jsonb(o.rate), 'null'::jsonb)) then
    return jsonb_build_object('error', 'prices', 'rates', v_now);
  end if;

  update campaign_options set state = 'option'
   where campaign_id = c.id and state in ('shortlisted', 'backup');
  if n > 0 then
    update campaign_options set state = 'shortlisted'
     where campaign_id = c.id and id = any (v_sel) and state = 'option';
  end if;
  if cardinality(v_bak) > 0 then
    update campaign_options set state = 'backup'
     where campaign_id = c.id and id = any (v_bak) and state = 'option';
  end if;

  select jsonb_agg(jsonb_build_object('id', o.id, 'creator', cr.name, 'rate', o.rate, 'as', o.state)
                   order by o.position, o.added_at)
    into v_snap
    from campaign_options o join creators cr on cr.id = o.creator_id
   where o.id = any (v_all);
  insert into campaign_confirmations (campaign_id, kind, person, source, idem, snapshot)
  values (c.id, 'client', trim(p_person), 'portal', v_idem, coalesce(v_snap, '[]'::jsonb));

  insert into public.activity_log (actor, action, subject, detail)
  values (trim(p_person), 'campaign.confirmed', c.title,
          case when n > 0 then n::text || ' creator' || case when n = 1 then '' else 's' end || ' confirmed'
               else cardinality(v_bak)::text || ' backup' || case when cardinality(v_bak) = 1 then '' else 's' end || ' confirmed' end);

  return jsonb_build_object('ok', true, 'selected', n);
end $$;

create or replace function public.submit_review(
  p_token      text,
  p_post_id    uuid,
  p_decision   text,
  p_note       text default null,
  p_reviewer   text default null,
  p_passcode   text default null,
  p_caption    text default null,
  p_caption_zh text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_id uuid;
  v_stored    text;
  v_post      public.posts%rowtype;
  v_cap       text;
  v_cap_zh    text;
  v_lock      integer;
begin
  if p_decision not in ('approved', 'changes') then
    return jsonb_build_object('error', 'bad_decision');
  end if;

  select c.id, c.passcode into v_client_id, v_stored
  from public.clients c
  where c.access_token = p_token
    and c.active
    and not c.review_hidden;

  v_lock := public.key_try('review', v_client_id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;

  if v_client_id is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  -- The passcode as the link's own page asks it: counted per caller, and a
  -- caller locked out stays out here too (audit 2026-10-18, item 13).
  case public.link_passcode('review', p_token, v_stored, p_passcode)
    when 'locked' then return public.link_locked('review', p_token);
    when 'wrong' then return jsonb_build_object('error', 'not_found');
    else null;
  end case;
  -- What a client types is held to a length (audit 2026-10-18, item 12).
  if length(coalesce(p_reviewer, '')) > 80 or length(coalesce(p_note, '')) > 2000
     or length(coalesce(p_caption, '')) > 5000 or length(coalesce(p_caption_zh, '')) > 5000 then
    return jsonb_build_object('error', 'too_long');
  end if;
  -- A decision names who made it (REQUIRED FIELDS, 2026-11-22): a blank
  -- name is refused, never filed as Client.
  if coalesce(btrim(p_reviewer), '') = '' then
    return jsonb_build_object('error', 'name_required');
  end if;

  -- the post must belong to a published batch of this client
  select p.* into v_post
  from public.posts p
  join public.batches b on b.id = p.batch_id
  where p.id = p_post_id and b.client_id = v_client_id and b.published;

  if v_post.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;

  /* A suggested copy is kept only where it differs from the copy on show,
     and only on a request for changes. */
  if p_decision = 'changes' then
    v_cap    := case when p_caption is not null
                      and p_caption is distinct from coalesce(v_post.caption, '') then p_caption end;
    v_cap_zh := case when p_caption_zh is not null
                      and p_caption_zh is distinct from coalesce(v_post.caption_zh, '') then p_caption_zh end;
  end if;

  if p_decision = 'changes' and coalesce(btrim(p_note), '') = ''
     and v_cap is null and v_cap_zh is null then
    return jsonb_build_object('error', 'note_required');
  end if;

  insert into public.reviews (post_id, decision, note, reviewer, suggested_caption, suggested_caption_zh)
  values (p_post_id, p_decision, nullif(btrim(p_note), ''), nullif(btrim(p_reviewer), ''), v_cap, v_cap_zh);

  /* The activity record is the portal's account of what was decided and by
     whom, and it held only what the team did. A client approving a post is
     the decision the whole section exists to collect, and it left nothing
     anybody could produce later: the verdict sat in `reviews` alone, which
     no screen reads as a history. The reviewer's own typed name is the
     actor, because a person decided it. */
  insert into public.activity_log (actor, action, subject, detail)
  select coalesce(nullif(btrim(coalesce(p_reviewer, '')), ''), 'Client'),
         case when p_decision = 'approved' then 'review.approved' else 'review.changes' end,
         c.name,
         b.title || ' · ' || coalesce(nullif(p.platform, ''), 'post') ||
         case when p.round > 1 then ' · revision ' || p.round else '' end ||
         coalesce(' · ' || nullif(btrim(coalesce(p_note, '')), ''), '') ||
         case when v_cap is not null or v_cap_zh is not null then ' · caption edited' else '' end
    from public.posts p
    join public.batches b on b.id = p.batch_id
    join public.clients c on c.id = b.client_id
   where p.id = p_post_id;

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_review_seen(
  p_token      text,
  p_post_id    uuid,
  p_decision   text,
  p_version    integer,
  p_note       text default null,
  p_reviewer   text default null,
  p_passcode   text default null,
  p_caption    text default null,
  p_caption_zh text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post   public.posts%rowtype;
  v_res    jsonb;
  v_stored text;
  v_lock   integer;
  v_hit    boolean;
begin
  -- The link first, as submit_review asks it, so a post id alone says nothing;
  -- the passcode through link_passcode, counted per caller (audit
  -- 2026-10-18, item 13).
  select c.passcode into v_stored
    from public.posts p
    join public.batches b on b.id = p.batch_id
    join public.clients c on c.id = b.client_id
   where p.id = p_post_id and b.published
     and c.access_token = p_token and c.active and not c.review_hidden;
  v_hit := found;
  v_lock := public.key_try('review', v_hit);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock, 'key', true); end if;
  if not v_hit then
    return jsonb_build_object('error', 'not_found');
  end if;
  case public.link_passcode('review', p_token, v_stored, p_passcode)
    when 'locked' then return public.link_locked('review', p_token);
    when 'wrong' then return jsonb_build_object('error', 'not_found');
    else null;
  end case;
  select * into v_post from public.posts where id = p_post_id for update;
  if p_version is null or p_version is distinct from v_post.content_version then
    return jsonb_build_object('error', 'changed', 'version', v_post.content_version);
  end if;
  v_res := public.submit_review(p_token, p_post_id, p_decision, p_note, p_reviewer,
                                p_passcode, p_caption, p_caption_zh);
  if coalesce((v_res ->> 'ok')::boolean, false) then
    update public.reviews r
       set seen = jsonb_build_object('version', v_post.content_version, 'round', v_post.round,
                                     'title', v_post.title, 'caption', v_post.caption,
                                     'caption_zh', v_post.caption_zh, 'media', v_post.media)
     where r.post_id = p_post_id and r.created_at = now() and r.seen is null;
  end if;
  return v_res;
end $$;

create or replace function public.get_scripts(p_token text)
returns jsonb
language plpgsql security definer volatile set search_path = public as $$
declare
  v_lock integer;
  v_cl public.clients;
begin
  select * into v_cl from public.clients c
   where c.script_key = p_token and p_token is not null and c.active;
  v_lock := public.key_try('script', v_cl.id is not null);
  if v_lock > 0 then return jsonb_build_object('error', 'locked', 'minutes', v_lock); end if;
  if v_cl.id is null then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object(
    'client', jsonb_build_object('name', v_cl.name, 'logo_url', v_cl.logo_url),
    'scripts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'code', s.code, 'period', s.period, 'kind', s.kind,
               'title', s.title, 'reference_url', s.reference_url, 'platform', s.platform,
               'language', s.language, 'shoot_on', s.shoot_on, 'shoot_time', s.shoot_time,
               'venue', s.venue, 'duration_minutes', s.duration_minutes, 'cast_names', s.cast_names,
               'aspect', s.aspect, 'length_seconds', s.length_seconds, 'plan', s.plan,
               'context', s.context, 'vo', s.vo, 'remarks', s.remarks,
               'shared_at', s.shared_at, 'updated_at', s.updated_at,
               'scenes', coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'position', sc.position,
                                                     'visual', sc.visual, 'line', sc.line,
                                                     't_from', sc.t_from, 't_to', sc.t_to,
                                                     'shot_size', sc.shot_size, 'angle', sc.angle,
                                                     'camera_move', sc.camera_move, 'on_screen', sc.on_screen,
                                                     'sound', sc.sound,
                                                     -- the scene's picture: the small copies and the
                                                     -- drawing, never the stored file or who added it
                                                     'photo_thumb', sc.photo_thumb, 'ai_thumb', sc.ai_thumb,
                                                     'ai_frame', sc.ai_frame)
                                                     order by sc.position)
                                     from public.video_script_scenes sc where sc.script_id = s.id), '[]'::jsonb))
             order by s.period desc, s.seq)
        from public.video_scripts s
       where s.client_id = v_cl.id and s.status = 'shared'), '[]'::jsonb),
    'lang', public.client_lang(v_cl.id));
end $$;

create or replace function public.perf_unlock(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.team_members; h text; a public.perf_attempts; tok text; f integer;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.ops_granted('team.performance', 'view') then return jsonb_build_object('error', 'denied'); end if;
  -- Held while the unlock is made, so a reset waits and ends it (KEY TRIES,
  -- 2026-12-10).
  select value into h from public.app_secrets where key = 'perf_code' for share;
  if coalesce(h, '') = '' then return jsonb_build_object('error', 'no-code'); end if;
  /* The member's row taken first, so wrong codes sent at once are counted
     one after another, never all as the first (audit 2026-11-15). */
  insert into public.perf_attempts (team_member_id, failures) values (m.id, 0)
  on conflict (team_member_id) do nothing;
  select * into a from public.perf_attempts where team_member_id = m.id for update;
  if a.locked_until > now() then
    return jsonb_build_object('error', 'locked', 'until', a.locked_until);
  end if;
  if crypt(coalesce(p_code, ''), h) <> h then
    f := case when a.locked_until is not null then 1 else coalesce(a.failures, 0) + 1 end;
    insert into public.perf_attempts (team_member_id, failures, locked_until)
    values (m.id, f, case when f >= 5 then now() + interval '15 minutes' end)
    on conflict (team_member_id) do update
      set failures = excluded.failures, locked_until = excluded.locked_until;
    perform public.perf_log(null, null, 'unlock_failed', jsonb_build_object('failures', f));
    if f >= 5 then
      return jsonb_build_object('error', 'locked', 'until', now() + interval '15 minutes');
    end if;
    return jsonb_build_object('error', 'wrong-code', 'left', 5 - f);
  end if;
  delete from public.perf_attempts where team_member_id = m.id;
  delete from public.perf_unlocks where expires_at < now();
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.perf_unlocks (token_hash, team_member_id, expires_at)
  values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), m.id, now() + interval '15 minutes');
  perform public.perf_log(null, null, 'unlocked', '{}'::jsonb);
  return jsonb_build_object('token', tok, 'expires_at', now() + interval '15 minutes');
end $$;

create or replace function public.personnel_unlock(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.team_members; h text; a public.perf_attempts; tok text; f integer;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.ops_granted('team.personnel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- Held while the unlock is made, so a reset waits and ends it (KEY TRIES,
  -- 2026-12-10).
  select value into h from public.app_secrets where key = 'perf_code' for share;
  if coalesce(h, '') = '' then return jsonb_build_object('error', 'no-code'); end if;
  insert into public.perf_attempts (team_member_id, failures) values (m.id, 0)
  on conflict (team_member_id) do nothing;
  select * into a from public.perf_attempts where team_member_id = m.id for update;
  if a.locked_until > now() then
    return jsonb_build_object('error', 'locked', 'until', a.locked_until);
  end if;
  if crypt(coalesce(p_code, ''), h) <> h then
    f := case when a.locked_until is not null then 1 else coalesce(a.failures, 0) + 1 end;
    update public.perf_attempts set failures = f,
           locked_until = case when f >= 5 then now() + interval '15 minutes' end
     where team_member_id = m.id;
    perform public.perf_log(null, null, 'unlock_failed', jsonb_build_object('failures', f));
    if f >= 5 then
      return jsonb_build_object('error', 'locked', 'until', now() + interval '15 minutes');
    end if;
    return jsonb_build_object('error', 'wrong-code', 'left', 5 - f);
  end if;
  update public.perf_attempts set failures = 0, locked_until = null where team_member_id = m.id;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.perf_unlocks (token_hash, team_member_id, expires_at)
  values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), m.id, now() + interval '15 minutes');
  perform public.perf_log(null, null, 'unlocked', '{}'::jsonb);
  return jsonb_build_object('token', tok, 'expires_at', now() + interval '15 minutes');
end $$;

create or replace function public.hiring_unlock(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.team_members; h text; a public.perf_attempts; tok text; f integer;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  -- Held while the unlock is made, so a reset waits and ends it (KEY TRIES,
  -- 2026-12-10).
  select value into h from public.app_secrets where key = 'perf_code' for share;
  if coalesce(h, '') = '' then return jsonb_build_object('error', 'no-code'); end if;
  insert into public.perf_attempts (team_member_id, failures) values (m.id, 0)
  on conflict (team_member_id) do nothing;
  select * into a from public.perf_attempts where team_member_id = m.id for update;
  if a.locked_until > now() then
    return jsonb_build_object('error', 'locked', 'until', a.locked_until);
  end if;
  if crypt(coalesce(p_code, ''), h) <> h then
    f := case when a.locked_until is not null then 1 else coalesce(a.failures, 0) + 1 end;
    update public.perf_attempts set failures = f,
           locked_until = case when f >= 5 then now() + interval '15 minutes' end
     where team_member_id = m.id;
    perform public.perf_log(null, null, 'unlock_failed', jsonb_build_object('failures', f));
    if f >= 5 then
      return jsonb_build_object('error', 'locked', 'until', now() + interval '15 minutes');
    end if;
    return jsonb_build_object('error', 'wrong-code', 'left', 5 - f);
  end if;
  update public.perf_attempts set failures = 0, locked_until = null where team_member_id = m.id;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.perf_unlocks (token_hash, team_member_id, expires_at)
  values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), m.id, now() + interval '15 minutes');
  perform public.perf_log(null, null, 'unlocked', '{}'::jsonb);
  return jsonb_build_object('token', tok, 'expires_at', now() + interval '15 minutes');
end $$;

create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'feedback_reuse_minutes', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct', 'key_tries_max', 'key_tries_minutes',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days',
    'voice_wrap_s', 'voice_close_s',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'watch_client_wait_before_post_days', 'leave_notice_days',
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default', 'asset_loan_days',
    'asset_pay_wear', 'asset_pay_accident', 'asset_pay_negligence', 'asset_pay_loss', 'asset_decide_two', 'asset_dispute_days',
    'asset_deduct_months', 'asset_deduct_max', 'asset_check_month', 'asset_check_days',
    'cash_recurring_months', 'cash_risk_days', 'cash_risk_late_pct', 'cash_risk_top'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'feedback_reuse_minutes' and (v_v < 0 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'key_tries_max' and (v_v < 3 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'key_tries_minutes' and (v_v < 5 or v_v > 1440 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'voice_remind_days' and (v_v < 1 or v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wrap_s' and (v_v < 15 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_close_s' and (v_v < 5 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_client_wait_before_post_days' and (v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_at' and (v_v < 600 or v_v > 1100 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 30)))
       or (v_k = 'team_mail_urgent_hours' and (v_v < 1 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_default' and v_v not in (0, 1, 2))
       or (v_k = 'asset_loan_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k like 'asset\_pay\_%' and (v_v < 0 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'asset_dispute_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_max' and (v_v < 0 or v_v > 10000))
       or (v_k = 'asset_check_month' and (v_v < 0 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'asset_check_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'leave_notice_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_recurring_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_days' and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_late_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_top' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  /* A voice call closes after it wraps up: Close at fewer seconds left than
     Wrap up at, as the two stand on the From day. */
  if (p_values ? 'voice_wrap_s' or p_values ? 'voice_close_s')
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting_must('voice_close_s', p_from))
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting_must('voice_wrap_s', p_from)) then
    return jsonb_build_object('error', 'bad-value', 'key', case when p_values ? 'voice_close_s' then 'voice_close_s' else 'voice_wrap_s' end);
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then public.agency('tax_label') when 'term_1_3' then 'Term discount, under 3 months' when 'term_4_5' then 'Term discount, 3 to 5 months'
        when 'term_6_11' then 'Term discount, 6 to 11 months' when 'term_12_23' then 'Term discount, 12 to 17 months' when 'term_18_23' then 'Term discount, 18 to 23 months' when 'term_24' then 'Term discount, 24 months'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'feedback_reuse_minutes' then 'Same feedback request by email within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'key_tries_max' then 'Invalid links and codes, locked after' when 'key_tries_minutes' then 'Invalid links and codes, locked for'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in ' || public.agency('currency') when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Time to complete voice screening'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'voice_wrap_s' then 'Call wrap-up starts at' when 'voice_close_s' then 'Call ends at'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        when 'watch_client_wait_before_post_days' then 'Morning watch, post waiting on the client'
        when 'team_mail_on' then 'Team email reminders' when 'team_mail_at' then 'Team email reminders time'
        when 'team_mail_urgent_hours' then 'Urgent team email after' when 'team_mail_default' then 'Team email reminders default'
        when 'asset_loan_days' then 'Loans overdue after'
        when 'asset_pay_wear' then 'Colleague pays for fair wear' when 'asset_pay_accident' then 'Colleague pays for an accident'
        when 'asset_pay_negligence' then 'Colleague pays for negligence' when 'asset_pay_loss' then 'Colleague pays for a loss'
        when 'asset_decide_two' then 'HR recommends before an admin decides' when 'asset_dispute_days' then 'Dispute window'
        when 'asset_deduct_months' then 'Salary deduction, maximum months' when 'asset_deduct_max' then 'Salary deduction, maximum per month'
        when 'asset_check_month' then 'Yearly check month' when 'asset_check_days' then 'Yearly check, days to answer'
        when 'leave_notice_days' then 'Leave notice'
        when 'cash_recurring_months' then 'Cash flow: recurring after' when 'cash_risk_days' then 'Cash flow: high risk from average days late'
        when 'cash_risk_late_pct' then 'Cash flow: high risk from share of invoices paid late' when 'cash_risk_top' then 'Cash flow: high-risk payers highlighted'
        else 'Report due' end;
      v_pre := case when v_k in ('fx_sgd', 'asset_deduct_max') then public.agency('currency_sign') || ' ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then public.agency('currency_sign') || ' ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days', 'asset_loan_days', 'asset_dispute_days', 'asset_check_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k = 'watch_client_wait_before_post_days' then ' working days before the post date'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k = 'key_tries_max' then ' invalid links or codes'
        when v_k = 'key_tries_minutes' then ' minutes'
        when v_k in ('voice_wrap_s', 'voice_close_s') then ' seconds left'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k = 'asset_deduct_months' then ' months'
        when v_k = 'cash_recurring_months' then ' months in a row'
        when v_k = 'cash_risk_days' then ' days'
        when v_k = 'cash_risk_top' then ' payers'
        when v_k = 'asset_check_month' then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_default' then case when v_v = 1 then 'On' when v_v = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at', 'team_mail_at', 'team_mail_default') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;

-- END OF KEY TRIES -----------------------------------------------------------
select public.functions_tidy();
