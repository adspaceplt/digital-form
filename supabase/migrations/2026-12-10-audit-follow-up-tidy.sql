-- ===========================================================================
-- AUDIT FOLLOW-UP TIDY (2026-12-10)
-- ===========================================================================
-- WHY (QR, 10 Dec 2026; the security audit's follow-up pass, its last small
-- items): what this file now guarantees.
--   1. The query statistics Postgres keeps (`extensions.pg_stat_statements`
--      and `pg_stat_statements_info`) are read by the database's own roles
--      alone, never by a page's role (`anon`, `authenticated`). No page,
--      edge function or function reads them.
--   2. A website quotation (`quote_website_create`) is held to five a day
--      from one connection, as it already was to five a day for one
--      contact; the count is kept on that connection's `quote_hits` row
--      (one row an address, let go a day after its last hour, as before)
--      and taken only once a quotation is made. Refused as `limit`, the
--      words /quote/ already says.
--   3. Database tidy: the access release's one-off snapshot table
--      (`_snap_can_20261210`, read by nothing; its values are in the
--      nightly backup of 9 Dec) is dropped; `departments` keeps one unique
--      index on its id, its primary key, the four foreign keys to it bound
--      to that key; `bukku_links_gone` has a primary key (`id`).
--
-- ORDER: this file alone; no page or edge function ships with it. An open
-- /quote/ tab meets `limit` in the words it has. Safe to run twice.
--
-- ROLLBACK:
--   1. grant select on extensions.pg_stat_statements, extensions.pg_stat_statements_info to public;
--   2. `quote_website_create` from 2026-12-10-security-lows-f.sql; then
--      alter table public.quote_hits drop column if exists made_on, drop column if exists made;
--   3. alter table public.bukku_links_gone drop constraint if exists bukku_links_gone_pkey, drop column if exists id;
--      alter table public.departments add constraint departments_id_key unique (id);
--      (the snapshot is not brought back; its rows are in the backup of 9 Dec).
-- ===========================================================================

-- AUDIT FOLLOW-UP TIDY ------------------------------------------------------

-- 1. Query statistics: the database's own roles alone.
do $$ begin
  if to_regclass('extensions.pg_stat_statements') is not null then
    revoke select on extensions.pg_stat_statements from public, anon, authenticated;
  end if;
  if to_regclass('extensions.pg_stat_statements_info') is not null then
    revoke select on extensions.pg_stat_statements_info from public, anon, authenticated;
  end if;
end $$;

-- 2. A connection's website quotations in the agency's day.
alter table public.quote_hits add column if not exists made_on date;
alter table public.quote_hits add column if not exists made int not null default 0;
comment on column public.quote_hits.made is 'Website quotations made from this address on made_on (the agency''s day); let go with the row.';

create or replace function public.quote_website_create(p_sel jsonb, p_contact jsonb, p_idem text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_name  text := btrim(regexp_replace(coalesce(p_contact->>'name', ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_contact->>'email', '')));
  v_wa    text := public.quote_website_number(p_contact->>'whatsapp');
  v_brand text := btrim(regexp_replace(coalesce(p_contact->>'brand', ''), '\s+', ' ', 'g'));
  v_ind   text;
  v_lang  text := case when p_contact->>'lang' = 'zh' then 'zh' else 'en' end;
  v_sal   text := nullif(btrim(coalesce(p_contact->>'salutation', '')), '');
  v_start text;
  v_on    date;
  v_reg   jsonb;
  v_cm    text := nullif(btrim(replace(coalesce(p_contact->>'comments', ''), E'\r', '')), '');
  v_key   text;
  v_match jsonb;
  v_hold  boolean := false;
  v_col   text;
  v_lead  public.clients;
  v_idem  text := nullif(btrim(coalesce(p_idem, '')), '');
  v_sel   jsonb;
  v_q     public.quotations;
  v_c     public.clients;
  v_base  text;
  v_slug  text;
  v_n     int := 1;
  v_r     jsonb;
  v_new   boolean := false;
  v_known boolean := false;
  v_hits  int;
  v_pic   uuid;
  v_chk   jsonb;
  v_ip    text := coalesce(nullif(public.request_ip(), ''), 'none');
  v_day   date := (now() at time zone public.agency_tz())::date;
begin
  if v_idem is null or length(v_idem) > 80 then return jsonb_build_object('error', 'bad-request'); end if;
  -- The quotation portal covered (Page availability) makes nothing.
  if public.page_covered('quote') then return jsonb_build_object('error', 'unavailable'); end if;
  select * into v_q from public.quotations q
   where q.idem = v_idem and q.source = 'website' and lower(q.contact->>'email') = v_email;
  if v_q.id is not null then
    return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key, 'again', true);
  end if;
  if length(v_name) < 2 or length(v_name) > 80 then return jsonb_build_object('error', 'bad-name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 160 then return jsonb_build_object('error', 'bad-email'); end if;
  if v_wa !~ '^(60(1[0-9]{8,9}|7[0-9]{7,8})|65[0-9]{8})$' then return jsonb_build_object('error', 'bad-whatsapp'); end if;
  if length(v_brand) < 2 or length(v_brand) > 120 then return jsonb_build_object('error', 'bad-brand'); end if;
  -- A name or brand is never a web address: both go into the WhatsApp the
  -- prospect is sent from the agency's number (2026-10-26, audit).
  if v_name ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-name'); end if;
  if v_brand ~* public.quote_link_like() then return jsonb_build_object('error', 'bad-brand'); end if;
  if v_sal is not null and v_sal not in ('Mr', 'Ms', 'Mrs', 'Mdm', 'Dr', 'Prof', 'Dato''', 'Datin', 'Datuk',
      'Dato'' Sri', 'Datin Sri', 'Tan Sri', 'Puan Sri', 'Tun', 'Tuan', 'Puan', 'Encik', 'Cik') then
    return jsonb_build_object('error', 'bad-salutation');
  end if;
  -- The intake (QUOTE INTAKE, 2026-11-27): Registering as, the Business
  -- Registration No. and registered name, the industry, a website or a
  -- social media account and Planned commencement, each required, checked
  -- as details sent later are (`quote_intake_check`).
  v_reg := public.quote_intake_check(p_contact, array['registration', 'industry', 'online', 'commence']);
  if v_reg ? 'error' then return v_reg; end if;
  v_ind := v_reg->>'industry';
  v_start := v_reg->>'commence';
  v_on := (v_reg->>'commence_on')::date;
  if v_cm is not null and length(v_cm) > 1000 then return jsonb_build_object('error', 'bad-comments'); end if;
  if coalesce((p_contact->>'consent')::boolean, false) is not true then return jsonb_build_object('error', 'consent'); end if;
  -- What changed since the page read the card, as the preflight asks it
  -- (QUOTATION PREFLIGHT, 2026-11-25): nothing is written while any stands.
  v_chk := public.quote_web_check(p_sel, case when jsonb_typeof(p_sel) = 'object' then p_sel->>'seen' end);
  if v_chk->'changes' @> '[{"kind": "off"}]'::jsonb then return jsonb_build_object('error', 'no-card'); end if;
  if jsonb_array_length(v_chk->'changes') > 0 then
    return jsonb_build_object('error', 'changed', 'changes', v_chk->'changes');
  end if;
  -- What the price reads, and nothing else (QUOTE WEBSITE CHOICES, 2026-11-24).
  v_sel := public.quote_website_sel(p_sel, coalesce(public.quote_card()->'snapshot', '{}'::jsonb));
  if v_sel ? 'error' then return v_sel; end if;

  -- Two posts at once are counted one after the other.
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || least(v_email, v_wa), 0));
  perform pg_advisory_xact_lock(hashtextextended('quote-web:' || greatest(v_email, v_wa), 0));
  if (select count(*) from public.quotations q
       where q.source = 'website' and q.issued_at > now() - interval '1 day'
         and (lower(q.contact->>'email') = v_email or q.contact->>'whatsapp' = '+' || v_wa)) >= 5 then
    return jsonb_build_object('error', 'limit');
  end if;
  -- One connection's quotations in the agency's day are held to the same
  -- five, whatever contact it types (AUDIT FOLLOW-UP TIDY); counted one
  -- after the other, and only once a quotation is made.
  perform pg_advisory_xact_lock(hashtextextended('quote-web-ip:' || v_ip, 0));
  if exists (select 1 from public.quote_hits h where h.ip = v_ip and h.made_on = v_day and h.made >= 5) then
    return jsonb_build_object('error', 'limit');
  end if;

  -- Who this is (QUOTE INTAKE, 2026-11-27; never said on the page): the
  -- Business Registration No. first, then a contact holding both the email
  -- and the number. The same brand is that record (a lead while Lead,
  -- Contacted or Proposal sent, else the client served); another brand is
  -- a new lead the team sees as Matches existing client. The registration
  -- typed for a record kept is held for Use details, never written over
  -- Billing. Never the company or brand name alone, and never a guess.
  v_key := public.quote_brand_key(v_brand);
  -- The record is joined only where one of its contacts holds the same
  -- email and number too; the registration and brand alone mark it as
  -- matching (SECURITY LOWS F).
  select c.* into v_c from public.clients c
    join public.client_entities ce on ce.client_id = c.id
    join public.billing_entities e on e.id = ce.entity_id
   where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     and public.quote_brand_key(c.name) = v_key
     and exists (select 1 from public.client_contacts k
                  where k.client_id = c.id and k.archived_at is null and lower(k.email) = v_email
                    and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone)))
   order by (c.stage in ('lead', 'contacted', 'proposal')) desc, c.created_at desc limit 1;
  if v_c.id is null then
    select jsonb_build_object('client', c.id, 'name', c.name, 'entity', e.id, 'by', 'brn') into v_match
      from public.clients c
      join public.client_entities ce on ce.client_id = c.id
      join public.billing_entities e on e.id = ce.entity_id
     where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn'
     order by (c.stage = 'active') desc, ce.is_main desc, c.created_at desc limit 1;
  end if;
  -- A number some entity holds is never written to a new lead's Billing.
  v_hold := v_c.id is not null or v_match is not null
    or exists (select 1 from public.billing_entities e where regexp_replace(coalesce(e.company_no, ''), '\D', '', 'g') = v_reg->>'brn');
  if v_c.id is null and v_match is null then
    -- A lead this person already is (the same contact holds both).
    select c.* into v_lead from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
     order by c.created_at desc limit 1;
    if v_lead.id is not null then
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  -- Else a client the team already serves, at any other stage (Active,
  -- Paused, Past; WEBSITE QUOTATION FINDS ITS CLIENT, 2026-11-25): one of
  -- its contacts holds both; two such clients pick neither.
  if v_c.id is null and v_match is null then
    select count(distinct c.id) into v_hits from public.clients c
      join public.client_contacts k on k.client_id = c.id
     where c.stage not in ('lead', 'contacted', 'proposal')
       and k.archived_at is null
       and lower(k.email) = v_email
       and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone));
    if v_hits = 1 then
      select c.* into v_lead from public.clients c
        join public.client_contacts k on k.client_id = c.id
       where c.stage not in ('lead', 'contacted', 'proposal')
         and k.archived_at is null
         and lower(k.email) = v_email
         and v_wa in (public.quote_website_number(k.whatsapp), public.quote_website_number(k.phone))
       limit 1;
      if public.quote_brand_key(v_lead.name) = v_key then v_c := v_lead;
      else v_match := jsonb_build_object('client', v_lead.id, 'name', v_lead.name, 'by', 'contact');
      end if;
    end if;
  end if;
  v_known := v_c.id is not null and v_c.stage not in ('lead', 'contacted', 'proposal');
  if v_c.id is null then
    v_base := btrim(regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'), '-');
    if v_base = '' then v_base := 'client'; end if;
    v_slug := v_base;
    while exists (select 1 from public.clients c where lower(c.slug) = v_slug) loop
      v_n := v_n + 1; v_slug := v_base || '-' || v_n;
    end loop;
    v_col := case v_reg->>'platform' when 'instagram' then 'ig' when 'facebook' then 'fb'
               when 'tiktok' then 'tiktok' when 'xhs' then 'xhs' end;
    insert into public.clients (name, access_token, stage, industry, source, market, slug, deal_note, commence,
                                website, handle_ig, handle_fb, handle_tiktok, handle_xhs)
    values (v_brand, public.new_link_key(), 'lead', v_ind, 'website',
            case when v_wa like '65%' then 'SG' else 'MY' end, v_slug,
            coalesce(v_cm, 'Quotation requested on the Quotation portal.'), v_start, v_reg->>'website',
            case when v_col = 'ig' then v_reg->>'handle' end, case when v_col = 'fb' then v_reg->>'handle' end,
            case when v_col = 'tiktok' then v_reg->>'handle' end, case when v_col = 'xhs' then v_reg->>'handle' end)
    returning * into v_c;
    -- A new lead's Billing takes the registration typed, unless some
    -- entity already holds the number (then held for Use details below).
    if not v_hold then
      update public.clients x set legal_name = v_reg->>'legal', company_no = v_reg->>'brn' where x.id = v_c.id;
    end if;
    -- The number typed is the contact's phone, and its WhatsApp as the
    -- console stores one with no username (`waStore`): the number itself.
    insert into public.client_contacts (client_id, salutation, name, email, phone, whatsapp, lang, is_primary)
    values (v_c.id, v_sal, v_name, v_email, '+' || v_wa, '+' || v_wa, v_lang, true);
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.added', v_c.name, 'Website · ' || coalesce(v_sal || ' ', '') || v_name);
    v_new := true;
  end if;

  v_r := public.quotation_make(v_c.id, v_sel, v_idem, 'website', null,
    jsonb_strip_nulls(jsonb_build_object('salutation', v_sal, 'name', v_name, 'email', v_email,
      'whatsapp', '+' || v_wa, 'lang', v_lang, 'brand', v_brand) || v_reg ||
      jsonb_strip_nulls(jsonb_build_object('comments', v_cm))));
  if v_r ? 'error' then
    if v_new then raise exception using message = 'quote:' || (v_r->>'error'); end if;
    return v_r;
  end if;
  select * into v_q from public.quotations where id = (v_r->>'id')::uuid;
  -- The version checked is the version priced: a card published between
  -- the two undoes the whole request.
  if v_q.version is distinct from v_chk->>'version' then raise exception using message = 'quote:changed'; end if;
  -- A lead asking again says when it plans to start now, once its
  -- quotation is made (a refused one changes nothing). A client already
  -- served keeps its record as the team keeps it.
  if not v_new and not v_known and v_start is not null and v_c.commence is distinct from v_start then
    update public.clients set commence = v_start where id = v_c.id;
    insert into public.activity_log (actor, action, subject, detail)
    values ('Quotation portal', 'client.edited', v_c.name, 'Planned commencement: ' ||
      coalesce(public.quote_commence_word(v_c.commence), 'not set') || ' → ' || public.quote_commence_word(v_start));
  end if;
  -- The price waits for the team (the user, 2026-10-29: "the price
  -- shouldnt send out straight"): the quotation is owed a reply by working
  -- days, the team is told to review it, and the prospect is sent nothing
  -- until a colleague sends it (`quotation_send`).
  update public.quotations set reply_due = public.quote_reply_by(now()), commence_on = v_on, match = v_match where id = v_q.id
   returning * into v_q;
  if v_hold then perform public.quote_reg_hold(v_c.id, v_q.id, v_reg); end if;
  if v_known then
    -- A client already served: its person in charge is told, else the
    -- managers who hold leads at Full Access (as `quote_proceed_remind`).
    select m.id into v_pic from public.team_members m
     where m.id = v_c.owner_id and m.active and not coalesce(m.system, false) and m.removed_at is null;
    insert into public.ops_notifications (team_member_id, kind, title, body, client_id, dedupe_key)
    select m.id, 'quote.website', 'Quotation to review · ' || v_c.name,
    v_q.ref || ' · ' || coalesce(public.agency('currency_sign') || ' ' ||
      to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
      || coalesce(' · Preferred start date ' || public.register_day(v_on),
                  ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
      || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
      || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
      || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
      lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
           v_c.id, 'quote.website:' || v_q.id || ':' || m.id
      from public.team_members m
     where m.active and not coalesce(m.system, false)
       and (m.id = v_pic
            or (v_pic is null and (m.is_admin or m.role = 'admin'
                or public.level_rank(coalesce(m.access ->> 'clients.leads', m.access ->> 'clients')) >= 3)))
    on conflict (dedupe_key) do nothing;
  else
    perform public.quote_tell(v_c.id, 'quote.website', 'Quotation to review · ' || v_c.name,
      v_q.ref || ' · ' || coalesce(public.agency('currency_sign') || ' ' ||
        to_char((v_q.totals->'month'->>'incl')::numeric, 'FM999,999,990.00') || ' per month incl. SST', 'one-time') || ' · ' || v_name
        || coalesce(' · Preferred start date ' || public.register_day(v_on),
                    ' · Starts ' || lower(public.quote_commence_word(v_start)), '')
        || coalesce(' · Matches existing client ' || (v_match->>'name'), '')
        || ' · Send by ' || public.register_day((v_q.reply_due at time zone public.agency_tz())::date)
        || ' (' || trim(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMDay')) || '), ' ||
        lower(to_char(v_q.reply_due at time zone public.agency_tz(), 'FMHH12:MIam')),
      v_q.id::text);
  end if;
  insert into public.quote_hits as h (ip, hour, n, made_on, made)
  values (v_ip, date_trunc('hour', now() at time zone public.agency_tz()), 0, v_day, 1)
  on conflict (ip) do update
     set made = case when h.made_on = v_day then h.made + 1 else 1 end, made_on = v_day,
         n = case when h.hour < excluded.hour then 0 else h.n end, hour = greatest(h.hour, excluded.hour);
  return jsonb_build_object('ok', true, 'ref', v_q.ref, 'key', v_q.access_key);
exception when raise_exception then
  if sqlerrm = 'quote:changed' then
    return jsonb_build_object('error', 'changed', 'changes', jsonb_build_array(jsonb_build_object('kind', 'version')));
  end if;
  if sqlerrm like 'quote:%' then return jsonb_build_object('error', substr(sqlerrm, 7)); end if;
  raise;
end $$;revoke all on function public.quote_website_create(jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.quote_website_create(jsonb, jsonb, text) to service_role;

-- 3a. The access release's snapshot, read by nothing.
drop table if exists public._snap_can_20261210;

-- 3b. One unique index on a department's id: the foreign keys bound to the
-- duplicate are dropped, the duplicate goes, and each is made again on the
-- primary key, as it stood.
do $$
declare
  r   record;
  v_t text[] := '{}';
  v_n text[] := '{}';
  v_d text[] := '{}';
begin
  if exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
              where c.conname = 'departments_pkey' and c.conrelid = 'public.departments'::regclass and a.attname = 'id')
     and exists (select 1 from pg_constraint where conname = 'departments_id_key' and conrelid = 'public.departments'::regclass) then
    for r in select (select format('%I.%I', n.nspname, cl.relname) from pg_class cl join pg_namespace n on n.oid = cl.relnamespace where cl.oid = c.conrelid) as t, c.conname, pg_get_constraintdef(c.oid) as def
               from pg_constraint c
              where c.confrelid = 'public.departments'::regclass and c.conindid = 'public.departments_id_key'::regclass loop
      v_t := v_t || r.t; v_n := v_n || r.conname::text; v_d := v_d || r.def;
      execute format('alter table %s drop constraint %I', r.t, r.conname);
    end loop;
    alter table public.departments drop constraint departments_id_key;
    for i in 1 .. coalesce(array_length(v_t, 1), 0) loop
      execute format('alter table %s add constraint %I %s', v_t[i], v_n[i], v_d[i]);
    end loop;
  end if;
end $$;

-- 3c. A primary key on the links let go.
alter table public.bukku_links_gone add column if not exists id uuid not null default gen_random_uuid();
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.bukku_links_gone'::regclass and contype = 'p') then
    alter table public.bukku_links_gone add constraint bukku_links_gone_pkey primary key (id);
  end if;
end $$;

-- END OF AUDIT FOLLOW-UP TIDY -----------------------------------------------

select public.functions_tidy();
