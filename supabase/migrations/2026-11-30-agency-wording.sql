-- ===========================================================================
-- AGENCY WORDING (2026-11-30)
-- ===========================================================================
-- WHY: the user, 30 Nov: nothing in the portal names the agency in code or
-- in stored wording; every company detail is read from the agency profile
-- or filled by a field, so a new company's copy holds no trace of the one
-- it was built from, and this agency's own emails and pages read exactly
-- as before (restructure releases 7, 8, 12 to 17 finished; docs/MAP.md §G).
-- WHAT:
--   * The agency's fields, one list (`agency_field_keys`): {agency},
--     {agency legal name}, {agency registration no}, {agency tax no},
--     {agency address}, {agency phone}, {agency email} (the General
--     mailbox), {agency website}, {agency portal}, {agency link domain},
--     {agency short domain}, each the profile's value (`agency_fields`).
--     `agency_fill` fills them in words (`agency_fill_json` inside a jsonb);
--     `agency_unfill` turns the profile's values back into them, the
--     longest first, the trading name only as a whole word. A mailbox
--     other than the General one reads as its name at {agency website}.
--   * The wording tables (every email family, Documents' types, the Health
--     agreement, the client feedback questions, the welcome kit, the rate
--     card's words and versions, a service's detail and note, the client
--     checklists) keep fields, never the values: their rows are turned
--     once (each old text kept in `agency_wording_before`, for the
--     rollback), and a trigger (`agency_fields`) turns any value typed
--     later on save, so a page that shows the filled words saves them back
--     as fields.
--   * Filled where they are read: the senders (supplier_email_fill,
--     creator_mail_fill, template_values, feedback, quotation request, the
--     code email, an invoice's legal and disclaimer lines, the creator
--     notice's address), a copy made from them (a client's checklist, a
--     signed quotation's cover words), the personnel form's labels; the
--     pages fill what they read (js/api.js), the edge functions what they
--     send (_shared/agency.ts). An editor reads the words filled, as it
--     always did (but the template store and release 12's email families,
--     which showed the fields already); the Health agreement's and the
--     feedback questions' saves turn them back before they compare, so an
--     unchanged save stays unchanged. Every mail family and the AI prompts take
--     the fields (`template_fields`).
--   * The five wakes read the project's address from Vault (`project_url`,
--     as the mail queue and s3-sweep do), never typed.
-- NOT CHANGED: internal names no person reads: the session settings
--   (`adspace.sm_fn` and the rest, 35 functions) and the relayed headers
--   (`x-adspace-relay` and the rest: nine edge functions, the links
--   Worker); a rename needs a two-step deploy.
-- ORDER: the pages (js/api.js) and the edge functions (hiring-mail,
--   voice-tool, brand-analysis, _shared/agency.ts) first, then this file,
--   then the prompts' and voice sets' new versions (tests repository).
--   An old open tab reads the fields unfilled where it draws a wording
--   table's words read after this file (a refresh fills them).
-- ROLLBACK (as the table owner):
--   drop trigger agency_fields on each table below; then, for each row of
--   agency_wording_before, set its table's column back to `old` where the
--   row's key matches (the block at the foot of this file, commented);
--   restate the functions below from their earlier bands; drop the
--   agency_* functions and project_url(). Safe to run twice.

-- AGENCY WORDING ------------------------------------------------------------

/* Each field and the profile's key it reads ('email' is the General
   mailbox, as agency() reads it). */
create or replace function public.agency_field_keys() returns jsonb
language sql immutable set search_path = public as $$
  select '{"agency": "trading_name", "agency legal name": "legal_name", "agency registration no": "reg_no",
           "agency tax no": "tax_no", "agency address": "address", "agency phone": "phone", "agency email": "email",
           "agency website": "website", "agency portal": "portal_domain", "agency link domain": "link_domain",
           "agency short domain": "short_domain"}'::jsonb $$;
revoke all on function public.agency_field_keys() from public, anon, authenticated;

create or replace function public.agency_field_names() returns text[]
language sql immutable set search_path = public as $$
  select array(select k from jsonb_object_keys(public.agency_field_keys()) k order by k) $$;
revoke all on function public.agency_field_names() from public, anon, authenticated;

/* The fields with the profile's values; a key the profile leaves blank is
   left out, so its field stays as typed. */
create or replace function public.agency_fields() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(f.key, v.value), '{}'::jsonb)
    from jsonb_each_text(public.agency_field_keys()) f
    cross join lateral (select nullif(btrim(coalesce(public.agency(f.value), '')), '') as value) v
   where v.value is not null $$;
revoke all on function public.agency_fields() from public, anon, authenticated;

/* A value as it stands inside a jsonb's text. */
create or replace function public.agency_json_text(p_value text) returns text
language sql immutable set search_path = public as $$
  select substr(to_json(p_value)::text, 2, length(to_json(p_value)::text) - 2) $$;
revoke all on function public.agency_json_text(text) from public, anon, authenticated;

create or replace function public.agency_fill(p_text text, p_json boolean default false) returns text
language plpgsql stable set search_path = public as $$
declare
  v jsonb;
  k text;
  t text := p_text;
begin
  if t is null or position('{' in t) = 0 then return t; end if;
  v := public.agency_fields();
  for k in select jsonb_object_keys(v) loop
    t := regexp_replace(t, '\{\s*' || replace(k, ' ', '\s+') || '\s*\}',
                        replace(case when p_json then public.agency_json_text(v ->> k) else v ->> k end, E'\\', E'\\\\'), 'gi');
  end loop;
  return t;
end $$;
revoke all on function public.agency_fill(text, boolean) from public, anon, authenticated;

create or replace function public.agency_fill_json(p_value jsonb) returns jsonb
language sql stable set search_path = public as $$
  select case when p_value is null then null else public.agency_fill(p_value::text, true)::jsonb end $$;
revoke all on function public.agency_fill_json(jsonb) from public, anon, authenticated;

/* The profile's values back into their fields, the longest value first (a
   mailbox before its domain, the legal name before the trading name); the
   trading name and every value only where no letter or digit touches it. */
create or replace function public.agency_unfill(p_text text, p_json boolean default false) returns text
language plpgsql stable set search_path = public as $$
declare
  r record;
  t text := p_text;
  x text;
begin
  if t is null or t = '' then return t; end if;
  for r in select f.key, f.value from jsonb_each_text(public.agency_fields()) f
            where length(f.value) >= 3 order by length(f.value) desc, f.key loop
    x := case when p_json then public.agency_json_text(r.value) else r.value end;
    t := regexp_replace(t, '(?<![A-Za-z0-9])' || regexp_replace(x, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '(?![A-Za-z0-9])',
                        '{' || r.key || '}', 'g');
  end loop;
  return t;
end $$;
revoke all on function public.agency_unfill(text, boolean) from public, anon, authenticated;

create or replace function public.agency_unfill_json(p_value jsonb) returns jsonb
language sql stable set search_path = public as $$
  select case when p_value is null then null else public.agency_unfill(p_value::text, true)::jsonb end $$;
revoke all on function public.agency_unfill_json(jsonb) from public, anon, authenticated;

/* A wording table's columns keep the fields: any profile value written is
   turned into its field before the row is kept. The arguments are the
   columns, text or jsonb. */
create or replace function public.agency_wording_fields()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := to_jsonb(new);
  p jsonb := '{}'::jsonb;
  v jsonb;
  u jsonb;
  i int := 0;
begin
  while i < tg_nargs loop
    v := n -> tg_argv[i];
    if v is not null and jsonb_typeof(v) <> 'null' then
      u := case when jsonb_typeof(v) = 'string' then to_jsonb(public.agency_unfill(v #>> '{}'))
                else public.agency_unfill_json(v) end;
      if u is distinct from v then p := p || jsonb_build_object(tg_argv[i], u); end if;
    end if;
    i := i + 1;
  end loop;
  if p <> '{}'::jsonb then new := jsonb_populate_record(new, p); end if;
  return new;
end $$;
revoke all on function public.agency_wording_fields() from public, anon, authenticated;

/* The project's own address, from Vault (`project_url`), as the mail queue
   and s3-sweep read it; null where Vault or the secret is missing. */
create or replace function public.project_url() returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if to_regclass('vault.decrypted_secrets') is null then return null; end if;
  execute 'select v.decrypted_secret from vault.decrypted_secrets v where v.name = $1' into v using 'project_url';
  return nullif(rtrim(btrim(coalesce(v, '')), '/'), '');
end $$;
revoke all on function public.project_url() from public, anon, authenticated;

/* Each old text, kept once for the rollback. */
create table if not exists public.agency_wording_before (
  tbl     text not null,
  row_key text not null,
  col     text not null,
  old     text not null,
  kept_at timestamptz not null default now(),
  primary key (tbl, row_key, col)
);
alter table public.agency_wording_before enable row level security;
revoke all on public.agency_wording_before from public, anon, authenticated;

/* The wording tables: each row turned once, its old text kept; then the
   trigger on each. */
do $aw$
declare
  r record;
  c text;
  v_type text;
  v_fn text;
begin
  for r in select * from (values
      ('client_email_templates', 'x.kind', array['subject', 'body']),
      ('feedback_email_templates', $k$x.kind || '/' || x.lang$k$, array['subject', 'body', 'button']),
      ('hiring_email_templates', 'x.kind', array['subject', 'body']),
      ('creator_email_templates', 'x.purpose', array['subject', 'body', 'to_email']),
      ('code_email_template', 'x.id', array['subject', 'body', 'foot']),
      ('quote_email_templates', $k$x.kind || '/' || x.lang$k$, array['subject', 'body', 'button']),
      ('supplier_email_templates', 'x.purpose', array['subject', 'body']),
      ('email_templates', 'x.id', array['subject', 'body']),
      ('invoice_email_template', 'x.id', array['subject_one', 'subject_many', 'body', 'legal', 'disclaimer']),
      ('invoice_send_template', 'x.id', array['subject_one', 'subject_many', 'body', 'legal', 'disclaimer']),
      ('doc_types', 'x.id', array['title', 'salutation', 'closing', 'body_en', 'body_zh', 'body_ms', 'fields', 'schedule']),
      ('health_wordings', 'x.version', array['care', 'terms']),
      ('feedback_questions', $k$x.kind || '/' || x.key$k$, array['text_en', 'text_zh', 'low_en', 'low_zh', 'high_en', 'high_zh']),
      ('welcome_kit', 'x.id', array['sections']),
      ('rate_card_text', 'x.key', array['label', 'value']),
      ('rate_card_versions', 'x.id', array['note', 'snapshot', 'published_by']),
      ('services', 'x.slug', array['note', 'detail']),
      ('checklist_templates', 'x.kind', array['template'])) v(t, k, cols) loop
    if to_regclass('public.' || r.t) is null then continue; end if;
    foreach c in array r.cols loop
      select x.data_type into v_type from information_schema.columns x
       where x.table_schema = 'public' and x.table_name = r.t and x.column_name = c;
      if v_type is null then continue; end if;
      v_fn := case when v_type = 'jsonb' then 'public.agency_unfill_json' else 'public.agency_unfill' end;
      execute format('insert into public.agency_wording_before (tbl, row_key, col, old)
                      select %L, (%s)::text, %L, x.%I::text from public.%I x
                       where x.%I is not null and x.%I is distinct from %s(x.%I)
                      on conflict (tbl, row_key, col) do nothing', r.t, r.k, c, c, r.t, c, c, v_fn, c);
      execute format('update public.%I x set %I = %s(x.%I) where x.%I is distinct from %s(x.%I)', r.t, c, v_fn, c, c, v_fn, c);
    end loop;
    execute format('drop trigger if exists agency_fields on public.%I', r.t);
    execute format('create trigger agency_fields before insert or update on public.%I for each row execute function public.agency_wording_fields(%s)',
                   r.t, (select string_agg(quote_literal(y), ', ') from unnest(r.cols) y
                          where exists (select 1 from information_schema.columns z
                                         where z.table_schema = 'public' and z.table_name = r.t and z.column_name = y)));
  end loop;
end $aw$;

create or replace function public.supplier_email_fill(p_text text, p_values jsonb)
returns text
language plpgsql stable set search_path = public as $$
declare
  t text := coalesce(p_text, '');
  k text;
  v jsonb := public.agency_fields() || coalesce(p_values, '{}'::jsonb);
begin
  for k in select jsonb_object_keys(v) loop
    if coalesce(v->>k, '') <> '' then
      t := regexp_replace(t, '\{\s*' || replace(k, ' ', '\s+') || '\s*\}',
                          replace(v->>k, E'\\', E'\\\\'), 'gi');
    end if;
  end loop;
  return t;
end $$;
revoke all on function public.supplier_email_fill(text, jsonb) from public, anon, authenticated;

create or replace function public.creator_mail_fill(p_text text, p_vals jsonb)
returns text
language plpgsql stable set search_path = public as $$
declare
  v_out text := coalesce(p_text, '');
  v_k text;
  v jsonb := public.agency_fields() || coalesce(p_vals, '{}'::jsonb);
begin
  for v_k in select jsonb_object_keys(v) loop
    v_out := regexp_replace(v_out, '\{\s*' || v_k || '\s*\}', replace(coalesce(v->>v_k, ''), '\', '\\'), 'gi');
  end loop;
  return v_out;
end $$;
revoke all on function public.creator_mail_fill(text, jsonb) from public, anon, authenticated;

create or replace function public.template_values(p_kind text, p_record uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_c public.clients;
  v_su public.suppliers;
  v_out jsonb := '{}'::jsonb;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if 'sender name' = any (coalesce(public.template_fields(p_kind), '{}'::text[])) then
    v_out := v_out || jsonb_build_object('sender name', me.name);
  end if;
  if 'agency' = any (coalesce(public.template_fields(p_kind), '{}'::text[])) then
    v_out := v_out || public.agency_fields();
  end if;
  if p_record is null then return v_out; end if;
  if p_kind = 'client' then
    if not public.allowed('clients', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into v_c from public.clients x where x.id = p_record;
    if v_c.id is null or not public.client_seen(v_c.id, 'view') then return jsonb_build_object('error', 'not-found'); end if;
    v_out := v_out || jsonb_build_object('client name', v_c.name, 'company name',
      coalesce(case when public.allowed('clients.billing', 'view') then nullif(btrim(v_c.legal_name), '') end, v_c.name));
    if public.allowed('clients.contacts', 'view') then
      v_out := v_out || jsonb_strip_nulls(jsonb_build_object('contact name',
        (select k.name from public.client_contacts k
          where k.client_id = v_c.id and k.is_primary and k.archived_at is null limit 1)));
    end if;
  elsif p_kind = 'supplier' then
    if not public.allowed('suppliers', 'view') then return jsonb_build_object('error', 'denied'); end if;
    select * into v_su from public.suppliers x where x.id = p_record;
    if v_su.id is null then return jsonb_build_object('error', 'not-found'); end if;
    v_out := v_out || jsonb_strip_nulls(jsonb_build_object('supplier name', v_su.name, 'supplier id', v_su.code,
      'contact name', nullif(btrim(v_su.contact_name), ''), 'payment term', v_su.payment_term, 'currency', v_su.currency));
  else
    return jsonb_build_object('error', 'no-record');
  end if;
  return v_out;
end $$;
revoke all on function public.template_values(text, uuid) from public, anon, authenticated;

create or replace function public.template_fields(p_kind text) returns text[]
language sql immutable set search_path = public as $$
  select case p_kind
    when 'supplier' then array['contact name', 'supplier name', 'supplier id', 'payment term', 'currency',
      'document title', 'document reference', 'document date', 'reply by', 'sender name'] || public.agency_field_names()
    when 'client' then array['contact name', 'client name', 'company name', 'document title', 'document reference',
      'document date', 'valid until', 'sender name'] || public.agency_field_names()
    when 'free' then array['contact name', 'company name', 'client name', 'supplier name', 'sender name'] || public.agency_field_names()
    when 'invoice' then array['contact name', 'client', 'invoice no', 'count', 'total', 'sign off', 'invoices'] || public.agency_field_names()
    when 'creator-details' then array['creator name', 'creator id', 'reference', 'payee', 'method', 'account ending',
      'review link', 'date', 'chinese date', 'changes'] || public.agency_field_names()
    when 'creator-booking' then array['creator name', 'creator id', 'job reference', 'campaign', 'posted date', 'pay by',
      'payee', 'method', 'account ending', 'amount', 'bill number', 'review link'] || public.agency_field_names()
    when 'meeting' then array['meeting', 'date', 'time', 'month', 'channel', 'link']
    when 'code' then array['name', 'code', 'minutes', 'purpose'] || public.agency_field_names()
    when 'candidate' then array['candidate name', 'position', 'interview length', 'where', 'times', 'reply by', 'note',
      'time', 'previous time', 'new time', 'place', 'google meet notice', 'decision date', 'months', 'document', 'reference',
      'document reference', 'requested action', 'purpose', 'reason', 'document date', 'contact', 'sign-off', 'button'] || public.agency_field_names()
    when 'feedback' then array['contact name', 'client name', 'link'] || public.agency_field_names()
    when 'quote' then array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] || public.agency_field_names()
    when 'hr-document' then array['agency name', 'position', 'duties', 'start', 'end', 'place', 'probation', 'salary',
      'salary in words', 'probation salary', 'probation salary in words', 'reply days']
    when 'consent' then array['agency', 'agency legal name', 'months', 'date']
    when 'guide' then array['verification link']
    when 'performance' then array[]::text[]
    when 'ad-report' then array['short link address']
    when 'letter' then array['name', 'company', 'months', 'total', 'date', 'number']
    when 'quotation-terms' then array['agency', 'document reference', 'document date', 'prepared for', 'days', 'days in words',
      'valid until', 'amount', 'items', 'prepay percent', 'credit fee percent', 'service terms link', 'rate card version',
      'minimum term', 'minimum term in words', 'currency', 'ad budget', 'credit fee', 'company name']
    when 'ai-prompt' then array['brand', 'handle', 'what', 'ai.report-draft.avoid'] || public.agency_field_names()
  end $$;
revoke all on function public.template_fields(text) from public, anon, authenticated;

create or replace function public.feedback_mail_begin(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_t   public.feedback_email_templates;
  v_zh  boolean;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if coalesce(public.app_setting('client_email_on', (now() at time zone public.agency_tz())::date), 0) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  if p_kind in ('quick', 'review')
     and (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again);
  if r ? 'error' then return r; end if;
  select * into v_cl from public.clients c where c.id = p_client;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  -- Every email in English, whatever the contact's language (the user, 2026-11-28).
  v_zh := false;
  select * into v_t from public.feedback_email_templates x
   where x.kind = p_kind and x.lang = case when v_zh then 'zh' else 'en' end;
  v_s := public.agency_fill(v_t.subject);
  v_b := public.agency_fill(v_t.body);
  v_btn := public.agency_fill(v_t.button);
  foreach v_k in array array['contact name', 'client name', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(v_ct.salutation, v_ct.name)
      when 'client name' then v_cl.name
      else 'https://' || public.agency('portal_domain') || '/feedback/?k=' || (r->>'key') end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  update public.feedback_requests q set mail_status = 'sending' where q.id = (r->>'id')::uuid;
  return r || jsonb_build_object('subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'lang', case when v_zh then 'zh' else 'en' end);
end $$;
revoke all on function public.feedback_mail_begin(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_mail_begin(uuid, text, boolean) to authenticated;

create or replace function public.feedback_wa_copy(p_client uuid, p_kind text, p_again boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  r     jsonb;
  v_cl  public.clients;
  v_ct  public.client_contacts;
  v_t   public.feedback_email_templates;
  v_zh  boolean;
  v_url text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
begin
  if me.id is null or not public.allowed('clients', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('whatsapp') then return jsonb_build_object('error', 'send-off'); end if;
  if p_kind in ('quick', 'review')
     and (select count(*) from public.feedback_email_templates x where x.kind = p_kind) < 2 then
    return jsonb_build_object('error', 'not-found');
  end if;
  r := public.feedback_request(p_client, p_kind, p_again, 'whatsapp');
  if r ? 'error' then return r; end if;
  select * into v_cl from public.clients c where c.id = p_client;
  select * into v_ct from public.client_contacts k
   where k.id = (select q.contact_id from public.feedback_requests q where q.id = (r->>'id')::uuid);
  v_zh := coalesce(v_ct.lang, 'en') = 'zh';
  select * into v_t from public.feedback_email_templates x
   where x.kind = p_kind and x.lang = case when v_zh then 'zh' else 'en' end;
  v_url := 'https://' || public.agency('portal_domain') || '/feedback/?k=' || (r->>'key');
  v_b := public.agency_fill(v_t.body);
  v_btn := public.agency_fill(v_t.button);
  foreach v_k in array array['contact name', 'client name', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(v_ct.salutation, v_ct.name)
      when 'client name' then v_cl.name else v_url end;
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  -- The email's button is the link's words here; a message already
  -- holding the link keeps it where it was written.
  if position(v_url in v_b) = 0 then
    v_b := btrim(v_b) || E'\n\n' || btrim(v_btn) || case when v_zh then '：' else ': ' end || v_url;
  end if;
  return r || jsonb_build_object('text', v_b, 'lang', case when v_zh then 'zh' else 'en' end);
end $$;
revoke all on function public.feedback_wa_copy(uuid, text, boolean) from public, anon;
grant execute on function public.feedback_wa_copy(uuid, text, boolean) to authenticated;

create or replace function public.quote_details_mail_begin(p_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  q     public.quotations;
  v_ds  text;
  v_zh  boolean;
  v_t   public.quote_email_templates;
  v_s   text;
  v_b   text;
  v_btn text;
  v_k   text;
  v_v   text;
  v_to  text;
  v_ct  uuid;
  v_id  uuid;
  v_f   text[];
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.send_ok('email') then return jsonb_build_object('error', 'send-off'); end if;
  if coalesce(public.app_setting('client_email_on', (now() at time zone public.agency_tz())::date), 0) <> 1 then
    return jsonb_build_object('error', 'email-off');
  end if;
  select * into q from public.quotations x where x.id = p_id;
  if q.id is null or q.source <> 'website' or q.removed_at is not null
     or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  v_ds := public.quote_details_state(q);
  if v_ds not in ('asked', 'late') or q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  if q.no_contact_at is not null then return jsonb_build_object('error', 'no-contact'); end if;
  v_to := lower(btrim(coalesce(q.contact->>'email', '')));
  if not (v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then return jsonb_build_object('error', 'no-email'); end if;
  -- Every email in English, whatever the prospect's language (the user, 2026-11-28).
  v_zh := false;
  select * into v_t from public.quote_email_templates x where x.kind = 'details' and x.lang = case when v_zh then 'zh' else 'en' end;
  if v_t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  v_f := array(select jsonb_array_elements_text(q.details_ask->'fields'));
  v_s := public.agency_fill(v_t.subject); v_b := public.agency_fill(v_t.body); v_btn := public.agency_fill(v_t.button);
  foreach v_k in array array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(q.contact->>'salutation', q.contact->>'name')
      when 'brand' then coalesce(q.contact->>'brand', q.brand) when 'reference' then q.ref
      when 'details' then public.quote_details_lines(v_f, q.details_ask->>'note', v_zh)
      when 'reply by' then public.quote_day_word((q.details_due at time zone public.agency_tz())::date, v_zh)
      else 'https://' || public.agency('portal_domain') || '/quote/?q=' || q.access_key end;
    v_s := regexp_replace(v_s, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_b := regexp_replace(v_b, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
    v_btn := regexp_replace(v_btn, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  select k.id into v_ct from public.client_contacts k
   where k.client_id = q.client_id and k.archived_at is null and lower(btrim(coalesce(k.email, ''))) = v_to
   order by k.is_primary desc, k.created_at limit 1;
  insert into public.client_emails (client_id, kind, ref_id, reference, contact_id, to_email, reply_to, subject, body, sent_by)
  values (q.client_id, 'details', q.id, q.ref, v_ct, v_to, public.mail_sender('clients')->>'reply_to', left(v_s, 200), v_b, me.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to_email', v_to,
    'to_name', public.contact_named(q.contact->>'salutation', q.contact->>'name'),
    'subject', left(v_s, 200), 'body', v_b, 'button', v_btn, 'key', q.access_key);
end $$;
revoke all on function public.quote_details_mail_begin(uuid) from public, anon;
grant execute on function public.quote_details_mail_begin(uuid) to authenticated;

create or replace function public.quotation_details_ask(p_id uuid, p_fields text[], p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  q      public.quotations;
  v_f    text[];
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[ \t]+', ' ', 'g')), '');
  v_due  timestamptz;
  v_zh   boolean;
  v_t    public.quote_email_templates;
  v_link text;
  v_body text;
  v_k    text;
  v_v    text;
begin
  if me.id is null or not public.allowed('clients.quotes', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into q from public.quotations x where x.id = p_id for update;
  if q.id is null or not public.client_scope_ok('client', q.client_id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if q.source <> 'website' or q.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if q.released_at is not null then return jsonb_build_object('error', 'sent'); end if;
  if q.status = 'not_proceeding' then return jsonb_build_object('error', 'closed'); end if;
  select coalesce(array_agg(distinct x), '{}') into v_f from unnest(coalesce(p_fields, '{}')) x;
  if exists (select 1 from unnest(v_f) x where x not in ('registration', 'industry', 'online', 'commence')) then
    return jsonb_build_object('error', 'bad-fields');
  end if;
  v_f := array(select x from unnest(array['registration', 'industry', 'online', 'commence']) x where x = any(v_f));
  if v_note is not null and (length(v_note) > 500 or v_note ~* public.quote_link_like()) then return jsonb_build_object('error', 'bad-note'); end if;
  if cardinality(v_f) = 0 and v_note is null then return jsonb_build_object('error', 'bad-fields'); end if;
  v_due := public.ops_add_business_days(now(),
    coalesce(public.app_setting('quote_details_days', (now() at time zone public.agency_tz())::date), 3)::int);
  update public.quotations x
     set details_ask = jsonb_build_object('fields', to_jsonb(v_f), 'note', v_note),
         details_asked_at = now(), details_asked_by = me.name, details_due = v_due, details_at = null, details = null
   where x.id = q.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.quotation', q.brand, q.ref || ' · Details asked: ' ||
          replace(substr(public.quote_details_lines(v_f, v_note, false), 3), E'\n• ', ', ') ||
          ' · Reply by ' || public.register_day((v_due at time zone public.agency_tz())::date));
  -- The same words as the email, for WhatsApp by hand.
  v_zh := coalesce(q.contact->>'lang', 'en') = 'zh';
  select * into v_t from public.quote_email_templates x where x.kind = 'details' and x.lang = case when v_zh then 'zh' else 'en' end;
  v_link := 'https://' || public.agency('portal_domain') || '/quote/?q=' || q.access_key;
  v_body := coalesce(public.agency_fill(v_t.body), '');
  foreach v_k in array array['contact name', 'brand', 'reference', 'details', 'reply by', 'link'] loop
    v_v := case v_k when 'contact name' then public.contact_named(q.contact->>'salutation', q.contact->>'name')
      when 'brand' then coalesce(q.contact->>'brand', q.brand) when 'reference' then q.ref
      when 'details' then public.quote_details_lines(v_f, v_note, v_zh)
      when 'reply by' then public.quote_day_word((v_due at time zone public.agency_tz())::date, v_zh)
      else v_link end;
    v_body := regexp_replace(v_body, '\{\s*' || v_k || '\s*\}', replace(coalesce(v_v, ''), '\', '\\'), 'gi');
  end loop;
  return jsonb_build_object('ok', true, 'due', v_due, 'key', q.access_key, 'text', v_body || E'\n\n' || v_link);
end $$;
revoke all on function public.quotation_details_ask(uuid, text[], text) from public, anon;
grant execute on function public.quotation_details_ask(uuid, text[], text) to authenticated;

create or replace function public.code_email_template_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('subject', public.agency_fill(t.subject), 'body', public.agency_fill(t.body), 'foot', public.agency_fill(t.foot)) from public.code_email_template t where t.id = 1 $$;
revoke all on function public.code_email_template_read() from public, anon, authenticated;
grant execute on function public.code_email_template_read() to service_role;

create or replace function public.creator_mail_queue(p_purpose text, p_req uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  t   public.creator_email_templates;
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
  select * into r from public.creator_pay_requests x where x.id = p_req;
  select * into c from public.creators x where x.id = r.creator_id;
  -- Details changed goes to the email on file, the set it replaced.
  select * into w from public.creator_pay_requests x where x.id = r.prior_id;
  v_to := lower(btrim(coalesce(case when p_purpose = 'review' then public.agency_fill(t.to_email)
                                    when p_purpose = 'changed' then w.email else r.email end, '')));
  v_day := (r.created_at at time zone public.agency_tz())::date;
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  v_sub := t.subject;
  v_body := t.body;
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

create or replace function public.invoice_mail_begin(p_purpose text, p_actor uuid, p_client uuid, p_contact bigint, p_name text,
  p_email text, p_invoices jsonb, p_cc boolean, p_subject text, p_body text, p_again boolean, p_to text, p_ccs text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members;
  t      public.invoice_email_template;
  v_tpl  public.invoice_send_template;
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
  hours := coalesce(public.app_setting('wa_repeat_hours', (now() at time zone public.agency_tz())::date), 24);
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
  if p_purpose = 'invoice' then
    select * into v_tpl from public.invoice_send_template x where x.id = 1;
    t.subject_one := v_tpl.subject_one; t.subject_many := v_tpl.subject_many; t.body := v_tpl.body;
    t.legal := v_tpl.legal; t.disclaimer := v_tpl.disclaimer;
  else
    select * into t from public.invoice_email_template x where x.id = 1;
  end if;
  v_s := btrim(regexp_replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_subject, '')), ''),
           case when v_n = 1 then t.subject_one else t.subject_many end), v_vals), '\s+', ' ', 'g'));
  v_b := btrim(replace(public.supplier_email_fill(coalesce(nullif(btrim(coalesce(p_body, '')), ''), t.body), v_vals), E'\r', ''));
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if v_b !~* '\{\s*invoices\s*\}' then return jsonb_build_object('error', 'no-invoices'); end if;
  insert into public.invoice_emails (client_id, bukku_contact, client_name, invoices, to_email, cc_email, subject, body, sent_by, purpose)
  values (p_client, p_contact, v_co, p_invoices, v_to, nullif(v_cc, ''), v_s, v_b, me.id, p_purpose)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'to', v_to, 'cc', nullif(v_cc, ''),
    'cc_list', coalesce(to_jsonb(string_to_array(nullif(v_cc, ''), ', ')), '[]'::jsonb), 'subject', v_s, 'body', v_b,
    'legal', public.agency_fill(t.legal), 'disclaimer', public.agency_fill(t.disclaimer));
end $$;
revoke all on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) from public, anon, authenticated;
grant execute on function public.invoice_mail_begin(text, uuid, uuid, bigint, text, text, jsonb, boolean, text, text, boolean, text, text[]) to service_role;

create or replace function public.checklist_template(p_kind text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select public.agency_fill_json(c.template) from public.checklist_templates c where c.kind = p_kind
$$;
revoke all on function public.checklist_template(text) from public, anon, authenticated;

create or replace function public.quotation_words_at_signing()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.signed_at is not null and new.signed_at is distinct from old.signed_at then
    new.signed_words := coalesce(new.signed_words, '{}'::jsonb) - 'cover' || jsonb_build_object('cover',
      (select public.agency_fill_json(jsonb_build_object('title', d.title, 'salutation', d.salutation, 'closing', d.closing, 'body_en', d.body_en))
         from public.doc_types d where d.id = 'quote_cover'));
  end if;
  return new;
end $$;
revoke all on function public.quotation_words_at_signing() from public, anon, authenticated;

create or replace function public.personnel_fields()
returns jsonb
language sql immutable set search_path = public as $$
  select '{"full_name":["t:100","Full Name as per NRIC",1],"other_name":["t:60","Other name or Chinese name",0],"gender":["e:Male|Female","Gender",1],"birth_date":["d","Date of birth",1],"nationality":["t:60","Nationality",1],"nric":["t:20","NRIC Number",0],"old_ic":["t:15","Old IC Number",0],"passport":["t:20","Passport Number",0],"passport_expiry":["d","Passport expiry date",0],"immigration_no":["t:25","Immigration Number",0],"permit_expiry":["d","Working Permit expiry date",0],"race":["e:Malay|Chinese|Indian","Race",0],"religion":["e:Islam|Buddhist|Hindu|Christian","Religion",0],"disabled":["b","Person with disability",0],"address1":["t:120","Address line 1",1],"address2":["t:120","Address line 2",0],"postcode":["t:10","Postal code",1],"city":["t:50","City",1],"state":["e:Johor|Kedah|Kelantan|Malacca|Negeri Sembilan|Others|Pahang|Penang|Perak|Perlis|Sabah|Sarawak|Selangor|Terengganu|Wilayah Persekutuan Kuala Lumpur|Wilayah Persekutuan Labuan|Wilayah Persekutuan Putrajaya","State",1],"country":["t:60","Country",1],"email":["t:120","Email",1],"mobile":["t:25","Mobile or WhatsApp",1],"marital":["e:Single|Married|Divorced|Widowed","Marital status",1],"spouse_name":["t:60","Spouse name",0],"spouse_working":["b","Spouse working",0],"spouse_ic":["t:20","Spouse NRIC Number",0],"spouse_tax":["t:20","Spouse Income Tax Number",0],"spouse_phone":["t:25","Spouse mobile",0],"spouse_disabled":["b","Spouse with disability",0],"children_relief":["i:0:30","Children claimed for tax relief",0],"kin_name":["t:60","Name as per NRIC",1],"kin_relation":["e:Spouse|Child|Parent|Sibling","Relationship",1],"kin_mobile":["t:25","Mobile or WhatsApp",1],"kin_address1":["t:120","Address line 1",0],"kin_address2":["t:120","Address line 2",0],"kin_postcode":["t:10","Postal code",0],"kin_city":["t:50","City",0],"kin_state":["t:50","State",0],"kin_country":["t:60","Country",0],"bank":["t:150","Bank",1],"bank_account":["t:30","Account number",1],"bank_holder":["t:60","Account holder name",1],"epf_no":["t:20","EPF Number",0],"socso_no":["t:12","SOCSO Number",0],"tax_no":["t:20","Income Tax Number",0],"edu_primary_school":["t:100","Primary: school",0],"edu_primary_from":["y","Primary: from",0],"edu_primary_to":["y","Primary: to",0],"edu_primary_qual":["t:100","Primary: highest qualification",0],"edu_primary_results":["t:60","Primary: results",0],"edu_secondary_school":["t:100","Secondary: school",0],"edu_secondary_from":["y","Secondary: from",0],"edu_secondary_to":["y","Secondary: to",0],"edu_secondary_qual":["t:100","Secondary: highest qualification",0],"edu_secondary_results":["t:60","Secondary: results",0],"edu_college_school":["t:100","College or Pre-U: school",0],"edu_college_from":["y","College or Pre-U: from",0],"edu_college_to":["y","College or Pre-U: to",0],"edu_college_qual":["t:100","College or Pre-U: highest qualification",0],"edu_college_results":["t:60","College or Pre-U: results",0],"edu_university_school":["t:100","University: school",0],"edu_university_from":["y","University: from",0],"edu_university_to":["y","University: to",0],"edu_university_qual":["t:100","University: highest qualification",0],"edu_university_results":["t:60","University: results",0],"edu_professional_school":["t:100","Professional: school",0],"edu_professional_from":["y","Professional: from",0],"edu_professional_to":["y","Professional: to",0],"edu_professional_qual":["t:100","Professional: highest qualification",0],"edu_professional_results":["t:60","Professional: results",0],"training_1_course":["t:100","Training 1: type of course",0],"training_1_institution":["t:100","Training 1: institution",0],"training_1_qual":["t:100","Training 1: qualification",0],"training_1_year":["y","Training 1: year",0],"training_2_course":["t:100","Training 2: type of course",0],"training_2_institution":["t:100","Training 2: institution",0],"training_2_qual":["t:100","Training 2: qualification",0],"training_2_year":["y","Training 2: year",0],"training_3_course":["t:100","Training 3: type of course",0],"training_3_institution":["t:100","Training 3: institution",0],"training_3_qual":["t:100","Training 3: qualification",0],"training_3_year":["y","Training 3: year",0],"lang_en_spoken":["e:Excellent|Good|Fair|Poor","English: spoken",0],"lang_en_written":["e:Excellent|Good|Fair|Poor","English: written",0],"lang_zh_spoken":["e:Excellent|Good|Fair|Poor","Chinese: spoken",0],"lang_zh_written":["e:Excellent|Good|Fair|Poor","Chinese: written",0],"lang_ms_spoken":["e:Excellent|Good|Fair|Poor","Malay: spoken",0],"lang_ms_written":["e:Excellent|Good|Fair|Poor","Malay: written",0],"lang_other":["t:30","Other language",0],"lang_other_spoken":["e:Excellent|Good|Fair|Poor","Other language: spoken",0],"lang_other_written":["e:Excellent|Good|Fair|Poor","Other language: written",0],"typing":["e:Fast|Normal|Slow","Typing",0],"software":["m:Word|Excel|PowerPoint|Outlook","Software",0],"other_skills":["t:300","Other skills",0],"job_1_company":["t:100","Employment 1: company",0],"job_1_nature":["t:100","Employment 1: nature of business",0],"job_1_location":["t:60","Employment 1: location",0],"job_1_position":["t:60","Employment 1: position",0],"job_1_from":["mo","Employment 1: from",0],"job_1_to":["mo","Employment 1: to",0],"job_1_notes":["t:500","Employment 1: notes and reason for leaving",0],"job_2_company":["t:100","Employment 2: company",0],"job_2_nature":["t:100","Employment 2: nature of business",0],"job_2_location":["t:60","Employment 2: location",0],"job_2_position":["t:60","Employment 2: position",0],"job_2_from":["mo","Employment 2: from",0],"job_2_to":["mo","Employment 2: to",0],"job_2_notes":["t:500","Employment 2: notes and reason for leaving",0],"job_3_company":["t:100","Employment 3: company",0],"job_3_nature":["t:100","Employment 3: nature of business",0],"job_3_location":["t:60","Employment 3: location",0],"job_3_position":["t:60","Employment 3: position",0],"job_3_from":["mo","Employment 3: from",0],"job_3_to":["mo","Employment 3: to",0],"job_3_notes":["t:500","Employment 3: notes and reason for leaving",0],"heard":["e:Newspaper ads|Friends or relatives|Websites|Career fair","How they learned about {agency}",0],"applied_before":["b","Applied to {agency} before",0],"relative":["b","Relative or friend at {agency}",0],"relative_name":["t:100","Relative or friend: name and relationship",0],"convicted":["b","Convicted of a criminal offence",0],"conviction_note":["t:500","Conviction details",0],"licence":["b","Driving licence",0],"transport":["t:60","Transport to work",0],"ref_1_name":["t:60","Reference 1: name",0],"ref_1_title":["t:60","Reference 1: title",0],"ref_1_company":["t:100","Reference 1: company",0],"ref_1_address":["t:150","Reference 1: short address",0],"ref_1_phone":["t:25","Reference 1: contact number",0],"ref_2_name":["t:60","Reference 2: name",0],"ref_2_title":["t:60","Reference 2: title",0],"ref_2_company":["t:100","Reference 2: company",0],"ref_2_address":["t:150","Reference 2: short address",0],"ref_2_phone":["t:25","Reference 2: contact number",0]}'::jsonb
$$;
revoke all on function public.personnel_fields() from public, anon, authenticated;

create or replace function public.personnel_changed(p_old jsonb, p_new jsonb)
returns text
language sql stable set search_path = public as $$
  select string_agg(public.agency_fill(f.spec ->> 1), ', ' order by f.k)
    from jsonb_each(public.personnel_fields()) f(k, spec)
   where (coalesce(p_old, '{}'::jsonb) -> f.k) is distinct from (coalesce(p_new, '{}'::jsonb) -> f.k)
$$;
revoke all on function public.personnel_changed(jsonb, jsonb) from public, anon, authenticated;

create or replace function public.personnel_revealed(p_member uuid, p_field text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members; t public.team_members; g jsonb; v_label text; v_line text;
begin
  if p_member is null then
    g := public.mine_gate('personnel');
    if g is not null then return g; end if;
    me := public.ops_me();
    t := me;
  else
    if not public.ops_granted('team.personnel', 'work') then return jsonb_build_object('error', 'denied'); end if;
    me := public.ops_me();
    select * into t from public.team_members x where x.id = p_member;
    if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_field is null or not (p_field = any (public.personnel_hidden())) then
    return jsonb_build_object('error', 'bad-field');
  end if;
  v_label := public.agency_fill(public.personnel_fields() -> p_field ->> 1);
  v_line := v_label || ' shown';
  if not exists (select 1 from public.activity_log a
                  where a.action = 'team.revealed' and a.actor_id = me.id and a.member_id = t.id and a.detail = v_line
                    and a.created_at > now() - interval '1 minute') then
    insert into public.activity_log (actor, actor_id, action, subject, member_id, detail)
    values (me.name, me.id, 'team.revealed', t.name, t.id, v_line);
  end if;
  -- The value itself, answered only here, each time filed above.
  return jsonb_build_object('ok', true,
    'value', (select r.data ->> p_field from public.personnel_records r where r.team_member_id = t.id));
end $$;
revoke all on function public.personnel_revealed(uuid, text) from public, anon;
grant execute on function public.personnel_revealed(uuid, text) to authenticated;

create or replace function public.sm_report_snapshot(p_id uuid, p_final boolean default false)
returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare
  r public.sm_reports;
  c public.clients;
begin
  if not public.allowed('reports', 'view') and not public.allowed('clients', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into r from public.sm_reports where id = p_id;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(r.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  -- Somebody who reads Clients but not Reports reads the finished report
  -- only: once it is confirmed, never while it is being prepared.
  if not public.allowed('reports', 'view') and r.status not in ('confirmed', 'published') then
    return jsonb_build_object('error', 'denied');
  end if;
  select * into c from public.clients where id = r.client_id;
  return jsonb_build_object(
    'report', jsonb_build_object(
      -- A white-label report names the brand it covers, with no client logo.
      'id', r.id, 'kind', r.kind, 'title', r.title, 'client_name', coalesce(r.brand_name, c.name),
      'client_logo_url', case when r.brand_name is null then c.logo_url end,
      'market', to_jsonb(c) ->> 'market', 'bill_market', public.client_bill_market(to_jsonb(c) ->> 'market', (to_jsonb(c) ->> 'bill_sgd')::boolean), 'lang', r.lang,
      'period_start', r.period_start, 'period_end', r.period_end,
      'headline', r.headline, 'intro', r.intro, 'insights', r.insights, 'rank_metric', r.rank_metric,
      'first_month', r.first_month, 'ads_totals', r.ads_totals,
      'status', case when p_final then 'final' else r.status end,
      'version_no', r.version_no, 'generated_at', now(),
      'prepared_by_name', (select name from public.team_members where id = r.submitted_by),
      -- The white-label client's wide logo while it is still ticked and the
      -- report's brand takes it (2026-10-07); else the agency's own mark.
      'partner', (select jsonb_build_object('name', l.name, 'logo', l.report_logo)
                    from public.clients l where l.id = r.label_client and l.white_label
                     and coalesce((select b.logo from public.client_brands b where b.id = r.brand_id), 'partner') = 'partner'),
      -- The Next Batch page (2026-11-13): the suggestions added to the
      -- commentary, while its switch is on; nothing else of them.
      'next_batch', case when r.kind = 'ads' and r.next_batch_print and jsonb_typeof(r.next_batch -> 'items') = 'array' then
          (select jsonb_agg(jsonb_build_object('kind', i ->> 'kind', 'ad', i ->> 'ad', 'title', i ->> 'title',
                    'plan', i ->> 'plan', 'why', i ->> 'why', 'points', coalesce(i -> 'points', '[]'::jsonb)) order by e.n)
             from jsonb_array_elements(r.next_batch -> 'items') with ordinality e(i, n)
            where jsonb_typeof(i) = 'object' and coalesce(i ->> 'added', 'false') = 'true') end),
    'platforms', coalesce((select jsonb_agg(to_jsonb(p) - 'created_at' order by p.position, p.created_at)
                  from public.sm_report_platforms p where p.report_id = r.id), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg((to_jsonb(q) - 'created_at' - 'thumb_data') || jsonb_build_object('thumb_url', q.thumb_data)
                  order by q.posted_on nulls last, q.position, q.created_at)
                  from public.sm_report_posts q where q.report_id = r.id), '[]'::jsonb),
    'ads', coalesce((select jsonb_agg((to_jsonb(a) - 'created_at' - 'thumb_data') || jsonb_build_object('thumb_url', a.thumb_data)
                  order by a.position, a.created_at)
                  from public.sm_report_ads a where a.report_id = r.id), '[]'::jsonb));
end $$;
grant execute on function public.sm_report_snapshot(uuid, boolean) to authenticated;

create or replace function public.wa_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  -- once a transaction: the one wake, sent after the commit, finds every row
  if current_setting('adspace.wa_kicked', true) = '1' then return; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using public.project_url() || '/functions/v1/wa-send', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
  perform set_config('adspace.wa_kicked', '1', true);
exception when others then
  return;
end $$;
revoke all on function public.wa_kick() from public, anon, authenticated;

create or replace function public.push_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  -- once a transaction: the one wake, sent after the commit, finds every row
  if current_setting('adspace.push_kicked', true) = '1' then return; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using public.project_url() || '/functions/v1/push-send', '{}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
  perform set_config('adspace.push_kicked', '1', true);
exception when others then
  return;
end $$;
revoke all on function public.push_kick() from public, anon, authenticated;

create or replace function public.bukku_nightly_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 150000)'
    using public.project_url() || '/functions/v1/bukku-sync', '{"action":"nightly"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  return;
end $$;
revoke all on function public.bukku_nightly_kick() from public, anon, authenticated;

create or replace function public.creator_mail_kick()
returns void
language plpgsql security definer set search_path = public as $$
begin
  -- once a transaction: the one wake, sent after the commit, finds every row
  if current_setting('adspace.creator_mail_kicked', true) = '1' then return; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using public.project_url() || '/functions/v1/creator-mail', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
  perform set_config('adspace.creator_mail_kicked', '1', true);
exception when others then
  return;
end $$;
revoke all on function public.creator_mail_kick() from public, anon, authenticated;

create or replace function public.hiring_mail_kick()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using public.project_url() || '/functions/v1/hiring-mail', '{"action":"drain"}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-adspace-wake',
            coalesce((select s.value from public.app_secrets s where s.key = 'wake_secret'), ''));
exception when others then
  return;
end $$;
revoke all on function public.hiring_mail_kick() from public, anon, authenticated;

/* An editor reads the words filled (js/api.js); a save turns them back
   into their fields before it is compared, so a save that changed nothing
   is still nothing (a new Health agreement asks everyone to agree again). */

create or replace function public.health_wording_save(p_version int, p_care text[], p_terms text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_w public.health_wordings;
  v_care jsonb;
  v_terms jsonb;
  v_next int;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('health_wordings'));
  select * into v_w from public.health_wordings w where w.version = public.health_wording_now();
  if p_version is null or v_w.version is distinct from p_version then
    return jsonb_build_object('error', 'stale', 'version', v_w.version, 'care', v_w.care, 'terms', v_w.terms);
  end if;
  select coalesce(jsonb_agg(btrim(x.l) order by x.o), '[]'::jsonb) into v_care
    from unnest(coalesce(p_care, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  select coalesce(jsonb_agg(btrim(x.l) order by x.o), '[]'::jsonb) into v_terms
    from unnest(coalesce(p_terms, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  if jsonb_array_length(v_care) not between 1 and 4 then return jsonb_build_object('error', 'bad-care'); end if;
  if jsonb_array_length(v_terms) not between 1 and 10 then return jsonb_build_object('error', 'bad-terms'); end if;
  if exists (select 1 from jsonb_array_elements_text(v_care || v_terms) x (l) where length(x.l) > 600) then
    return jsonb_build_object('error', 'too-long');
  end if;
  v_care := public.agency_unfill_json(v_care);
  v_terms := public.agency_unfill_json(v_terms);
  if v_care = v_w.care and v_terms = v_w.terms then
    return jsonb_build_object('ok', true, 'version', v_w.version, 'unchanged', true);
  end if;
  v_next := v_w.version + 1;
  insert into public.health_wordings (version, care, terms, made_at) values (v_next, v_care, v_terms, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Health agreement', 'Version ' || v_next || '. Every colleague will be asked to agree again.');
  return jsonb_build_object('ok', true, 'version', v_next);
end $$;
revoke all on function public.health_wording_save(int, text[], text[]) from public, anon;
grant execute on function public.health_wording_save(int, text[], text[]) to authenticated;

create or replace function public.feedback_questions_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_r jsonb;
  v_q public.feedback_questions;
  v_n int := 0;
  v_f text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return jsonb_build_object('error', 'bad-rows');
  end if;
  for v_r in select x from jsonb_array_elements(p_rows) x loop
    select * into v_q from public.feedback_questions q where q.kind = v_r ->> 'kind' and q.key = v_r ->> 'key';
    if v_q.key is null then return jsonb_build_object('error', 'not-found'); end if;
    foreach v_f in array array['text_en', 'text_zh'] loop
      if btrim(coalesce(v_r ->> v_f, '')) = '' then
        return jsonb_build_object('error', 'empty', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
      end if;
      if length(btrim(v_r ->> v_f)) > 300 then
        return jsonb_build_object('error', 'too-long', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
      end if;
    end loop;
    if v_q.about_manager and (position('{name}' in v_r ->> 'text_en') = 0 or position('{name}' in v_r ->> 'text_zh') = 0) then
      return jsonb_build_object('error', 'no-name', 'kind', v_q.kind, 'key', v_q.key);
    end if;
    if v_q.type = 'scale' then
      foreach v_f in array array['low_en', 'low_zh', 'high_en', 'high_zh'] loop
        if btrim(coalesce(v_r ->> v_f, '')) = '' then
          return jsonb_build_object('error', 'empty', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
        end if;
        if length(btrim(v_r ->> v_f)) > 60 then
          return jsonb_build_object('error', 'too-long', 'kind', v_q.kind, 'key', v_q.key, 'field', v_f);
        end if;
      end loop;
    end if;
  end loop;
  for v_r in select public.agency_unfill_json(x) from jsonb_array_elements(p_rows) x loop
    update public.feedback_questions q
       set text_en = btrim(v_r ->> 'text_en'), text_zh = btrim(v_r ->> 'text_zh'),
           low_en = case when q.type = 'scale' then btrim(v_r ->> 'low_en') else q.low_en end,
           low_zh = case when q.type = 'scale' then btrim(v_r ->> 'low_zh') else q.low_zh end,
           high_en = case when q.type = 'scale' then btrim(v_r ->> 'high_en') else q.high_en end,
           high_zh = case when q.type = 'scale' then btrim(v_r ->> 'high_zh') else q.high_zh end
     where q.kind = v_r ->> 'kind' and q.key = v_r ->> 'key'
       and (q.text_en, q.text_zh, q.low_en, q.low_zh, q.high_en, q.high_zh) is distinct from
           (btrim(v_r ->> 'text_en'), btrim(v_r ->> 'text_zh'),
            case when q.type = 'scale' then btrim(v_r ->> 'low_en') else q.low_en end,
            case when q.type = 'scale' then btrim(v_r ->> 'low_zh') else q.low_zh end,
            case when q.type = 'scale' then btrim(v_r ->> 'high_en') else q.high_en end,
            case when q.type = 'scale' then btrim(v_r ->> 'high_zh') else q.high_zh end);
    if found then v_n := v_n + 1; end if;
  end loop;
  if v_n > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Client feedback questions',
      v_n || case when v_n = 1 then ' question' else ' questions' end || ' changed');
  end if;
  return jsonb_build_object('ok', true, 'changed', v_n);
end $$;
revoke all on function public.feedback_questions_save(jsonb) from public, anon;
grant execute on function public.feedback_questions_save(jsonb) to authenticated;

/* The email families an editor now reads filled (feedback, quotation
   request, the code email, candidates): the stored words are read filled
   before they are compared and filed, so an unchanged save is still
   nothing and a change names the words as the editor showed them; what is
   written keeps its fields (the trigger). */

create or replace function public.feedback_email_template_save(p_kind text, p_lang text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  t     public.feedback_email_templates;
  v_s   text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b   text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_btn text := btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g'));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'feedback');
  if v_bad is not null then return v_bad; end if;
  select * into t from public.feedback_email_templates x where x.kind = p_kind and x.lang = p_lang for update;
  t.subject := public.agency_fill(t.subject); t.body := public.agency_fill(t.body); t.button := public.agency_fill(t.button);
  if t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.button is distinct from v_btn then moved := moved || ('Button: ' || t.button || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.feedback_email_templates x set subject = v_s, body = v_b, button = v_btn, updated_at = now(), updated_by = me.id
   where x.kind = t.kind and x.lang = t.lang;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          (case t.kind when 'quick' then 'Service rating' else 'Performance review' end)
          || ' (' || case t.lang when 'zh' then '中文' else 'English' end || ') · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.feedback_email_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.feedback_email_template_save(text, text, text, text, text) to authenticated;

create or replace function public.quote_email_template_save(p_kind text, p_lang text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  t     public.quote_email_templates;
  v_s   text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b   text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_btn text := btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g'));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'quote');
  if v_bad is not null then return v_bad; end if;
  select * into t from public.quote_email_templates x where x.kind = p_kind and x.lang = p_lang for update;
  t.subject := public.agency_fill(t.subject); t.body := public.agency_fill(t.body); t.button := public.agency_fill(t.button);
  if t.kind is null then return jsonb_build_object('error', 'not-found'); end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.button is distinct from v_btn then moved := moved || ('Button: ' || t.button || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.quote_email_templates x set subject = v_s, body = v_b, button = v_btn, updated_at = now(), updated_by = me.id
   where x.kind = t.kind and x.lang = t.lang;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          'Ask for details (' || case t.lang when 'zh' then '中文' else 'English' end || ') · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.quote_email_template_save(text, text, text, text, text) from public, anon;
grant execute on function public.quote_email_template_save(text, text, text, text, text) to authenticated;

create or replace function public.code_email_template_save(p_subject text, p_body text, p_foot text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  t   public.code_email_template;
  v_s text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_b text := btrim(replace(coalesce(p_body, ''), E'\r', ''));
  v_f text := btrim(replace(coalesce(p_foot, ''), E'\r', ''));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_f) > 1000 then return jsonb_build_object('error', 'foot-long'); end if;
  if v_s ~* '\{\s*code\s*\}' then return jsonb_build_object('error', 'code-in-subject'); end if;
  if v_b !~* '\{\s*code\s*\}' then return jsonb_build_object('error', 'no-code'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_f, 'code');
  if v_bad is not null then return v_bad; end if;
  select * into t from public.code_email_template where id = 1 for update;
  t.subject := public.agency_fill(t.subject); t.body := public.agency_fill(t.body); t.foot := public.agency_fill(t.foot);
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if t.foot is distinct from v_f then moved := moved || 'Fine print'::text; end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  update public.code_email_template set subject = v_s, body = v_b, foot = v_f, updated_at = now(), updated_by = me.id where id = 1;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates', 'Verification code · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.code_email_template_save(text, text, text) from public, anon;
grant execute on function public.code_email_template_save(text, text, text) to authenticated;

create or replace function public.hiring_email_templates_save(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  x       jsonb;
  t       public.hiring_email_templates;
  v_bad   jsonb;
  v_moved text[] := '{}';
  v_word  text;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- Every row is checked before any is written: a refusal saves none
  -- (review 2026-11-24: rows before it stood saved and unrecorded).
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind' for update;
    if t.kind is null then return jsonb_build_object('error', 'bad-request'); end if;
    if length(btrim(coalesce(x->>'subject', ''))) < 3 or length(x->>'subject') > 200 then
      return jsonb_build_object('error', 'bad-subject', 'kind', t.kind);
    end if;
    if length(btrim(coalesce(x->>'body', ''))) < 10 or length(x->>'body') > 5000 then
      return jsonb_build_object('error', 'bad-body', 'kind', t.kind);
    end if;
    v_bad := public.template_check(coalesce(x->>'subject', '') || ' ' || coalesce(x->>'body', ''), 'candidate');
    if v_bad is not null then return v_bad || jsonb_build_object('kind', t.kind); end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into t from public.hiring_email_templates y where y.kind = x->>'kind';
    t.subject := public.agency_fill(t.subject); t.body := public.agency_fill(t.body);
    if (t.on_send, t.subject, t.body) is distinct from
       (coalesce((x->>'on')::boolean, true), btrim(x->>'subject'), btrim(x->>'body')) then
      v_word := case t.kind when 'invite' then 'Interview invitation' when 'confirm' then 'Interview confirmed'
        when 'rescheduled' then 'Interview time changed'
        when 'cancelled' then 'Interview cancelled' when 'held' then 'Thank you for your interview'
        when 'moved' then 'Decision date changed' when 'pool' then 'Talent pool' when 'not' then 'Application unsuccessful'
        when 'missed' then 'Interview missed'
        when 'doc' then 'Employment document' when 'doc_again' then 'Employment document sent again'
        when 'confirmed' then 'Document confirmed' when 'screen' then 'Voice screening invitation'
        when 'screen_reminder' then 'Voice screening reminder' when 'screen_expired' then 'Voice screening closed'
        else 'Document expired' end;
      v_moved := v_moved || (v_word ||
        case when t.on_send is distinct from coalesce((x->>'on')::boolean, true)
             then ': ' || case when t.on_send then 'Sent → Not sent' else 'Not sent → Sent' end
             else ': wording changed' end);
      update public.hiring_email_templates y set on_send = coalesce((x->>'on')::boolean, true), subject = btrim(x->>'subject'),
        body = btrim(x->>'body'), updated_at = now(), updated_by = me.id where y.kind = t.kind;
    end if;
  end loop;
  if cardinality(v_moved) > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'team.changed', 'Candidate emails', array_to_string(v_moved, ' · '));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hiring_email_templates_save(jsonb) from public, anon;
grant execute on function public.hiring_email_templates_save(jsonb) to authenticated;

-- The rollback's restore, after the triggers are dropped (as the owner):
-- do $rb$
-- declare b record; v_key text;
-- begin
--   for b in select * from public.agency_wording_before loop
--     v_key := case b.tbl when 'feedback_email_templates' then $k$x.kind || '/' || x.lang$k$
--                         when 'quote_email_templates' then $k$x.kind || '/' || x.lang$k$
--                         when 'feedback_questions' then $k$x.kind || '/' || x.key$k$
--                         when 'creator_email_templates' then 'x.purpose' when 'supplier_email_templates' then 'x.purpose'
--                         when 'health_wordings' then 'x.version' when 'rate_card_text' then 'x.key'
--                         when 'services' then 'x.slug' else (case when b.tbl in ('client_email_templates', 'hiring_email_templates', 'checklist_templates') then 'x.kind' else 'x.id' end) end;
--     execute format('update public.%I x set %I = %L::%s where (%s)::text = %L', b.tbl, b.col, b.old,
--       (select y.data_type from information_schema.columns y where y.table_schema = 'public' and y.table_name = b.tbl and y.column_name = b.col),
--       v_key, b.row_key);
--   end loop;
-- end $rb$;

-- END OF AGENCY WORDING -----------------------------------------------------

select public.functions_tidy();
