-- SECURITY MEDIUMS D (2026-12-10): HR, Documents and Services fixes from the
-- whole-portal security audit of 10 Dec 2026
--
-- WHY (QR's go, 10 Dec): the audit's medium findings for HR, Documents and
-- Services, closed at their cause.
--
-- WHAT:
--   * A quotation is signed only at the figures the signer's page showed:
--     the code is issued for them and bound to them (`quote_sign_codes.figures`,
--     `quote_figures`, `quote_website_read` `figures`); a change of figures
--     voids every unused code (`quote_sign_codes_void`) and the finish
--     refuses `changed`, said on /quote/, which reads the new figures.
--   * A document's signing email in Messages' Email log is read as its own
--     document is (its family's register, its client in scope); one filed
--     without its document needs HR's register too (`mail_log`; rows filed
--     before are given their document where one alone holds the serial).
--   * An HR letter takes a colleague's NRIC from Personnel only for a
--     colleague who may reveal it there, filed as a reveal; anyone else
--     types it (`doc_template_issue`, `doc_member_nric`).
--   * An offer's or a contract's signed copy is read and removed only by HR:
--     its new uploads carry the hr- prefix, and any copy a document named,
--     now or in its history, is refused to Hiring at Edit
--     (`hiring_file_ok`, `hiring_doc_mark`).
--
-- ORDER: pages first (js/quote.js, js/hiring.js), then this file, then the
-- doc-sign edge function (files the document id with its email). An old
-- /quote/ tab sends no figures: its code is still bound to the figures at
-- issue, and a revision meanwhile is refused as `changed` (read as its
-- general line until reload). An old Hiring tab's scan, named without the
-- prefix, is still accepted and is covered by the document's own path.
-- Nothing is half written at any step. Safe to run twice.
--
-- ROLLBACK: restore the 8 restated functions from supabase/schema.sql as it
-- stood before this release (git show <the commit before this release>:supabase/schema.sql),
-- then:
--   drop trigger if exists quote_sign_codes_void on public.quotations;
--   drop function if exists public.quote_sign_codes_void();
--   drop function if exists public.quote_figures(jsonb, jsonb, date);
--   alter table public.quote_sign_codes drop column if exists figures;

-- SECURITY MEDIUMS D --------------------------------------------------------

alter table public.quote_sign_codes add column if not exists figures text;
comment on column public.quote_sign_codes.figures is 'derived: the stamp of the figures the code was issued for (quote_figures).';

/* The figures a quotation's link shows (its lines, totals and valid
   until) as one stamp: a signing code is issued for and finished at the
   same stamp (SECURITY MEDIUMS D, 2026-12-10). */
create or replace function public.quote_figures(p_lines jsonb, p_totals jsonb, p_valid date)
returns text
language sql immutable set search_path = public, extensions as $$
  select encode(digest(coalesce(p_lines::text, '') || '|' || coalesce(p_totals::text, '') || '|' || coalesce(p_valid::text, ''), 'sha256'), 'hex')
$$;
revoke all on function public.quote_figures(jsonb, jsonb, date) from public, anon, authenticated;

create or replace function public.quote_website_read(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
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
revoke all on function public.quote_website_read(text) from public;
grant execute on function public.quote_website_read(text) to anon, authenticated;

create or replace function public.quote_sign_code(p_key text, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o   jsonb := public.quote_sign_open(p_key);
  q   public.quotations;
  pl  jsonb := coalesce(p_payload, '{}'::jsonb);
  c1  jsonb; c2 jsonb; c3 jsonb;
  v_code text;
  v_id uuid;
  v_ip text := nullif(public.request_ip(), '');
  v_dev text := public.seal_device(pl->>'device');
  v_fig text;
begin
  if o ? 'error' then return o; end if;
  select * into q from public.quotations where id = (o->>'id')::uuid for update;
  -- Read again once the row is held: a colleague's Mark signed, Cancel or
  -- revision meanwhile is seen (audit 2026-11-04).
  o := public.quote_sign_open(p_key);
  if o ? 'error' then return o; end if;
  if (o->>'id')::uuid is distinct from q.id then return jsonb_build_object('error', 'not-found'); end if;
  /* A code is issued only for the figures the signer's page shows, and is
     bound to them (SECURITY MEDIUMS D, 2026-12-10). */
  v_fig := public.quote_figures(q.lines, q.totals, q.valid_until);
  if pl ? 'figures' and (pl->>'figures') is distinct from v_fig then return jsonb_build_object('error', 'changed'); end if;
  c1 := public.quote_sign_company(pl->'company'); if c1 ? 'error' then return c1; end if;
  c2 := public.quote_sign_contact(pl->'contact'); if c2 ? 'error' then return c2; end if;
  c3 := public.quote_sign_signer(pl->'signer', pl->'signature'); if c3 ? 'error' then return c3; end if;
  if coalesce(pl->>'agree', '') <> 'true' then return jsonb_build_object('error', 'bad-agree'); end if;
  if (select count(*) from public.quote_sign_codes s
       where s.quotation_id = q.id and s.created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'too-many');
  end if;
  -- And ten an hour from one address, across every quotation (audit
  -- 2026-11-15): the address is kept an hour at most, let go at the next
  -- request after it.
  update public.quote_sign_codes s set caller_ip = null
   where s.caller_ip is not null and s.created_at < now() - interval '1 hour';
  if v_ip is not null and (select count(*) from public.quote_sign_codes s
       where s.caller_ip = v_ip and s.created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too-many');
  end if;
  v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.quote_sign_codes (quotation_id, code_hash, email, payload, expires_at, caller_ip, figures)
  values (q.id, crypt(v_code, gen_salt('bf', 6)), c2->'contact'->>'email',
          jsonb_build_object('company', c1->'company', 'contact', c2->'contact', 'signer', c3->'signer', 'signature', c3->'signature',
                             'device', v_dev),
          now() + interval '15 minutes', v_ip, v_fig)
  returning id into v_id;
  /* The code step of the signed document's record (SIGNED DOCUMENT SEAL):
     the email it went to and whether Contacts holds it. */
  insert into public.signing_steps (doc_kind, doc_id, step, email, in_contacts, ip, device)
  values ('quotation', q.id, 'code', c2->'contact'->>'email',
          exists (select 1 from public.client_contacts k
                   where k.client_id = q.client_id and k.archived_at is null
                     and lower(btrim(coalesce(k.email, ''))) = lower(btrim(coalesce(c2->'contact'->>'email', ''))))
          or lower(btrim(coalesce(q.contact->>'email', ''))) = lower(btrim(coalesce(c2->'contact'->>'email', ''))),
          v_ip, v_dev);
  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code, 'email', c2->'contact'->>'email', 'ref', q.ref,
    'name', btrim(coalesce(c2->'contact'->>'salutation', '') || ' ' || (c2->'contact'->>'name')));
end $$;
revoke all on function public.quote_sign_code(text, jsonb) from public, anon, authenticated;
grant execute on function public.quote_sign_code(text, jsonb) to service_role;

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
  if regexp_replace(coalesce(p_code, ''), '\s+', '', 'g') !~ '^[0-9]{6}$'
     or crypt(regexp_replace(p_code, '\s+', '', 'g'), s.code_hash) <> s.code_hash then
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
revoke all on function public.quote_sign_finish(text, text) from public;
grant execute on function public.quote_sign_finish(text, text) to anon, authenticated;

/* A quotation whose figures change voids every signing code not yet used
   (SECURITY MEDIUMS D, 2026-12-10). */
create or replace function public.quote_sign_codes_void()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.lines is distinct from old.lines or new.totals is distinct from old.totals
     or new.valid_until is distinct from old.valid_until then
    update public.quote_sign_codes s set used_at = now()
     where s.quotation_id = new.id and s.used_at is null;
  end if;
  return null;
end $$;
revoke all on function public.quote_sign_codes_void() from public, anon, authenticated;
drop trigger if exists quote_sign_codes_void on public.quotations;
create trigger quote_sign_codes_void after update on public.quotations
  for each row execute function public.quote_sign_codes_void();

/* A document's signing email filed before its document id was kept: its
   id from the serial, where one document alone holds it. */
update public.system_emails e set ref_id = (select d.id from public.documents d where d.serial = e.reference)
 where e.kind in ('doc_sign_request', 'doc_sign_copy') and e.ref_id is null and e.reference is not null
   and (select count(*) from public.documents d where d.serial = e.reference) = 1;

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
                       -- A Christmas thank-you (XMAS2026, filed without its address).
                       when e.kind = 'xmas_thanks' then v_team
                       -- A payment's link and receipt (PAYMENTS AT /POS, 2026-12-04).
                       when e.kind in ('pos_link', 'pos_receipt') then public.allowed('clients.billing', 'view')
                            and (e.client_id is null or public.client_seen(e.client_id, 'view'))
                       -- A colleague's reminder (TEAM EMAIL REMINDERS, 2026-12-05).
                       when e.kind in ('team_digest', 'team_urgent') then v_team
                       -- A document's request to sign and its signed copy (DOCUMENT
                       -- TEMPLATE SIGNING, 2026-12-05): at Documents, a client's in scope.
                       -- Read as its own document is read: its family's register
                       -- and, for a client's, the client in scope; one filed
                       -- without its document at HR's register too (SECURITY
                       -- MEDIUMS D, 2026-12-10).
                       when e.kind in ('doc_sign_request', 'doc_sign_copy') then
                            case when e.ref_id is not null then exists (select 1 from public.documents dd
                                   where dd.id = e.ref_id and public.register_may(dd.family, 'view')
                                     and (dd.client_id is null or public.client_seen(dd.client_id, 'view')))
                                 else public.register_may('hr', 'view')
                                   and public.register_may(case when e.client_id is null then 'other' else 'client' end, 'view')
                                   and (e.client_id is null or public.client_seen(e.client_id, 'view')) end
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

create or replace function public.doc_template_issue(p_template uuid, p_client uuid, p_values jsonb,
  p_subject text, p_issued_at date, p_signatory jsonb, p_idem text,
  p_fields jsonb default null, p_email text default null, p_drafted_at timestamptz default null,
  p_member uuid default null, p_share boolean default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  t      public.doc_templates;
  w      public.templates;
  cl     public.clients;
  sg     public.team_members;
  v_old  public.documents;
  v_day  date := coalesce(p_issued_at, (now() at time zone public.agency_tz())::date);
  v_fam  text;
  v_ref  text;
  v_vals jsonb;
  v_sub  text := btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  v_f    jsonb;
  v_miss text;
  v_out  jsonb := '{}'::jsonb;
  v_part text;
  v_id   uuid;
  v_signer text := btrim(coalesce(p_signatory ->> 'name', ''));
  v_desig text := btrim(coalesce(p_signatory ->> 'designation', ''));
  v_sid  uuid;
  v_own  jsonb := '{}'::jsonb;
  v_x    jsonb;
  v_v    jsonb;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_chop text := '';
  ty     public.doc_types;
  mb     public.team_members;
  v_ser  jsonb;
  v_rc   jsonb;
  v_nric text := '';
  v_att  text := '';
  v_shared boolean := false;
  v_shown boolean := false;
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  select * into t from public.doc_templates x where x.id = p_template;
  if t.id is null or t.removed_at is not null then return jsonb_build_object('error', 'no-template'); end if;
  /* Who can use it is the template's; it is filed where that access
     reads it: an HR template under HR, a Clients one under its client. */
  if not public.allowed(t.use_section, t.use_level) then return jsonb_build_object('error', 'denied'); end if;
  if t.use_section = 'clients.documents' and p_client is null then return jsonb_build_object('error', 'no-client'); end if;
  /* A template that upgrades a document type (LETTERS ON TEMPLATES,
     2026-12-05) is that type's letter: a client letter names its client, an
     HR letter its colleague, each numbered as the type always was. Any HR
     document may name the colleague it is for. */
  if t.type_id is not null then
    select * into ty from public.doc_types x where x.id = t.type_id;
    if ty.id is null then return jsonb_build_object('error', 'no-type'); end if;
    if ty.family = 'client' and p_client is null then return jsonb_build_object('error', 'no-client'); end if;
    if ty.family = 'hr' and p_member is null then return jsonb_build_object('error', 'no-member'); end if;
  end if;
  v_fam := case when t.use_section = 'register.hr' then 'hr' when p_client is null then 'other' else 'client' end;
  if p_member is not null and v_fam = 'hr' then
    select * into mb from public.team_members m where m.id = p_member;
    if mb.id is null then return jsonb_build_object('error', 'no-member'); end if;
  end if;
  /* An HR document naming its colleague carries their NRIC after the
     Employee ID: typed at issue, else Personnel's; kept in the document
     alone. 12 digits are written 900101-01-1234; a passport number stands
     as typed. */
  if mb.id is not null then
    v_nric := upper(regexp_replace(coalesce(case when jsonb_typeof(p_values) = 'object' then p_values ->> 'nric' end, ''), '\s', '', 'g'));
    /* Personnel's own value only for a colleague who may reveal it there,
       filed as Personnel files a reveal (SECURITY MEDIUMS D, 2026-12-10);
       anyone else types it. */
    if v_nric = '' and public.ops_granted('team.personnel', 'work') then
      select upper(regexp_replace(coalesce(r.data ->> 'nric', ''), '\s', '', 'g')) into v_nric
        from public.personnel_records r where r.team_member_id = mb.id;
      v_nric := coalesce(v_nric, '');
      v_shown := v_nric <> '';
    end if;
    if v_nric = '' then return jsonb_build_object('error', 'no-nric'); end if;
    if v_nric ~ '^\d{6}-?\d{2}-?\d{4}$' then
      v_nric := regexp_replace(v_nric, '^(\d{6})-?(\d{2})-?(\d{4})$', '\1-\2-\3');
    elsif v_nric !~ '^[A-Z][A-Z0-9]{5,14}$' then
      return jsonb_build_object('error', 'bad-nric');
    end if;
  end if;
  if not public.register_may(v_fam, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not public.doc_day_ok(v_day) then return jsonb_build_object('error', 'bad-date'); end if;
  if length(v_sub) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if p_client is not null then
    select * into cl from public.clients c where c.id = p_client;
    if cl.id is null then return jsonb_build_object('error', 'no-client'); end if;
  end if;
  if v_email <> '' and (length(v_email) > 254 or v_email !~ '^[^@\s<>"'']+@[a-z0-9-]+(\.[a-z0-9-]+)+$') then
    return jsonb_build_object('error', 'bad-email');
  end if;
  /* The template's own signer where it names one; else the one chosen. */
  if t.signed and t.signer_id is not null then
    select * into sg from public.team_members m where m.id = t.signer_id;
    if sg.id is null or not sg.active then return jsonb_build_object('error', 'no-signatory'); end if;
    v_signer := sg.name; v_desig := coalesce(sg.designation, ''); v_sid := sg.id;
  elsif v_signer <> '' then
    select m.id into v_sid from public.team_members m where m.active and m.name = v_signer order by m.created_at limit 1;
  end if;
  if v_signer <> '' and not public.issuer_name_ok(v_signer) then return jsonb_build_object('error', 'issuer-name', 'name', v_signer); end if;
  if t.signed and v_signer = '' then return jsonb_build_object('error', 'no-signatory'); end if;
  if t.company_chop then
    v_chop := coalesce(public.agency('chop_url'), '');
    if v_chop = '' then return jsonb_build_object('error', 'no-chop'); end if;
  end if;

  if coalesce(btrim(p_idem), '') <> '' then
    select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
    if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial,
      'shared', v_old.shared_at is not null); end if;
  end if;

  select * into w from public.templates x
   where x.key = t.tpl_key and x.language = t.language and x.status = 'live'
   order by (x.effective_from <= v_day) desc, case when x.effective_from <= v_day then x.effective_from end desc nulls last,
            case when x.effective_from <= v_day then x.version end desc nulls last, x.effective_from, x.version
   limit 1;
  if w.id is null then return jsonb_build_object('error', 'no-template'); end if;

  /* The fields asked at issue: each its own words, a list read as words. */
  for v_x in select e from jsonb_array_elements(t.issue_fields) e loop
    v_v := case when jsonb_typeof(p_fields) = 'object' then p_fields -> (v_x ->> 'name') end;
    if v_x ->> 'type' = 'list' then
      if v_v is not null and jsonb_typeof(v_v) <> 'array' then return jsonb_build_object('error', 'bad-fields'); end if;
      if v_v is not null and (jsonb_array_length(v_v) > 20
         or exists (select 1 from jsonb_array_elements_text(v_v) i where length(btrim(i)) > 80)) then
        return jsonb_build_object('error', 'too-long');
      end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', public.doc_list_words(coalesce(v_v, '[]'::jsonb), t.language));
    elsif v_x ->> 'type' = 'date' then
      /* A date picked at issue, written as the letter writes a date. */
      if v_v is not null and (jsonb_typeof(v_v) <> 'string' or (btrim(v_v #>> '{}') <> '' and btrim(v_v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$')) then
        return jsonb_build_object('error', 'bad-fields');
      end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', case when coalesce(btrim(v_v #>> '{}'), '') = '' then ''
        when t.language = 'zh' then to_char((v_v #>> '{}')::date, 'YYYY"年"FMMM"月"FMDD"日"')
        else to_char((v_v #>> '{}')::date, 'FMDD FMMonth YYYY') end);
    elsif v_x ->> 'type' = 'paragraph' then
      /* A passage typed at issue: its own paragraphs kept. */
      if v_v is not null and jsonb_typeof(v_v) <> 'string' then return jsonb_build_object('error', 'bad-fields'); end if;
      if length(btrim(coalesce(v_v #>> '{}', ''))) > 6000 then return jsonb_build_object('error', 'too-long'); end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name',
        btrim(regexp_replace(replace(coalesce(v_v #>> '{}', ''), E'\r', ''), E'\n{3,}', E'\n\n', 'g')));
    else
      if v_v is not null and jsonb_typeof(v_v) <> 'string' then return jsonb_build_object('error', 'bad-fields'); end if;
      if length(btrim(coalesce(v_v #>> '{}', ''))) > 400 then return jsonb_build_object('error', 'too-long'); end if;
      v_own := v_own || jsonb_build_object(v_x ->> 'name', btrim(regexp_replace(coalesce(v_v #>> '{}', ''), '\s+', ' ', 'g')));
    end if;
  end loop;

  if t.type_id is not null then
    v_ser := public.doc_type_serial(ty.id, p_client, mb.id, null, v_day);
    if v_ser ? 'error' then return v_ser; end if;
    v_ref := v_ser ->> 'serial';
  else
    v_ref := public.doc_series_ref(t.series, v_day);
  end if;
  if v_ref is null then return jsonb_build_object('error', 'no-serial'); end if;
  -- The page's values for the recipient, the signer and the date; the
  -- reference, the subject and the agency's fields are the database's.
  v_vals := public.agency_fields()
    || coalesce((select jsonb_object_agg(public.template_norm(k), left(btrim(v), 400))
                   from jsonb_each_text(case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end) e(k, v)
                  where public.template_norm(k) in ('date', 'recipient name', 'attention', 'company', 'address')), '{}'::jsonb)
    || case when mb.id is not null then jsonb_build_object('name', mb.name, 'first name', split_part(btrim(mb.name), ' ', 1),
         'role', coalesce(mb.designation, '')) else '{}'::jsonb end
    || case when v_nric <> '' then jsonb_build_object('nric', v_nric) else '{}'::jsonb end
    || v_own
    || jsonb_build_object('reference', v_ref, 'subject', v_sub, 'signer name', v_signer, 'signer title', v_desig);
  /* Dear Ms Aina Rahman, where the letter names whom it is for; else Dear
     Sir/Madam, as a business letter writes it. */
  v_att := coalesce(v_vals ->> 'attention', '');
  v_vals := v_vals || jsonb_build_object('greeting', case
    when t.language = 'zh' then case when v_att <> '' then '尊敬的' || v_att || '：' else '尊敬的先生/女士：' end
    else case when v_att <> '' then 'Dear ' || v_att || ',' else 'Dear Sir/Madam,' end end);
  foreach v_part in array array['to', 'attn', 'address', 'date', 'title', 'body', 'closing'] loop
    v_f := public.template_fill(case
      when v_part in ('to', 'attn', 'address') and t.format = 'letter' and not t.recipient then ''
      -- A letter to no one by name leaves its Attn line out (Dear Sir/Madam,).
      when v_part = 'attn' and v_att = '' and btrim(t.attention_line) = '{attention}' then ''
      when v_part = 'to' then t.to_line when v_part = 'attn' then t.attention_line
      when v_part = 'address' then t.address_line when v_part = 'date' then t.date_line when v_part = 'title' then w.subject
      when v_part = 'closing' then t.closing_line else w.body end, v_vals);
    v_miss := v_f -> 'missing' ->> 0;
    if v_miss is not null then return jsonb_build_object('error', 'missing-field', 'field', v_miss); end if;
    v_out := v_out || jsonb_build_object(v_part, v_f ->> 'text');
  end loop;

  /* An HR letter to a colleague is addressed as every HR letter is: the
     name, the role and the Employee ID. */
  v_rc := case when mb.id is not null then jsonb_build_object('name', mb.name, 'role', coalesce(mb.designation, ''),
            'staff_code', coalesce(mb.staff_code, ''), 'date', v_out ->> 'date')
            || case when v_nric <> '' then jsonb_build_object('ic', v_nric) else '{}'::jsonb end
          else jsonb_build_object('name', v_out ->> 'to', 'attn', v_out ->> 'attn', 'address', v_out ->> 'address', 'date', v_out ->> 'date') end;
  insert into public.documents
    (type_id, family, kind, serial, client_id, member_id, issued_at, title, salutation, closing, recipient, body, languages,
     signatory, signed, source, issued_by, idem_key, template_id, template_version)
  values
    (ty.id, v_fam, t.name, v_ref, case when ty.family = 'hr' then null else p_client end, mb.id, v_day, v_out ->> 'title', '',
     coalesce(v_out ->> 'closing', ''),
     v_rc || case when v_email <> '' then jsonb_build_object('email', v_email) else '{}'::jsonb end,
     jsonb_build_object(t.language, v_out ->> 'body', 'template',
       jsonb_build_object('format', t.format, 'internal', t.internal, 'subject', v_sub, 'recipient', t.recipient,
         'client_signs', t.client_signs, 'sign_how', t.sign_how, 'client_chop', t.client_chop,
         'company_chop', t.company_chop, 'chop_url', nullif(v_chop, ''), 'sealed', t.sealed,
         'company', case when p_client is not null then coalesce(nullif(cl.legal_name, ''), cl.name) else nullif(v_out ->> 'to', '') end,
         'fields', v_own)),
     array[t.language],
     case when v_signer <> '' then jsonb_build_object('name', v_signer, 'designation', v_desig)
       || case when v_sid is not null then jsonb_build_object('id', v_sid) else '{}'::jsonb end end,
     t.signed, 'portal', me.name, nullif(btrim(p_idem), ''), t.id, w.version)
  returning id into v_id;
  if v_shown then
    insert into public.activity_log (actor, actor_id, action, subject, member_id, detail)
    values (me.name, me.id, 'team.revealed', mb.name, mb.id,
            public.agency_fill(public.personnel_fields() -> 'nric' ->> 1) || ' shown');
  end if;
  insert into public.document_signing (document_id, drafted_at, issued_at)
  values (v_id, case when p_drafted_at between now() - interval '1 day' and now() then p_drafted_at else now() end, now());
  update public.doc_templates x set last_used_at = now() where x.id = t.id;
  /* Shared with the colleague it names in the same transaction as the
     issue, as `document_share` shares it: a lost answer leaves nothing
     half done, and a repeat says whether it is shared. */
  if mb.id is not null and coalesce(p_share, false) and public.register_may('hr', 'work') then
    update public.documents set shared_at = now(), shared_by = me.name where id = v_id;
    insert into public.ops_notifications (team_member_id, kind, title, body, dedupe_key)
    values (mb.id, 'hr.letter', 'A letter was issued to you', t.name, 'hr.letter:' || v_id::text)
    on conflict (dedupe_key) do nothing;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'register.edited', 'HR', 'Shared with the colleague: ' || t.name);
    v_shared := true;
  end if;
  /* An HR document is filed under HR with its kind alone, as every HR
     letter is: the Activity record is read by more people than HR is. */
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'document.issued', case when v_fam = 'hr' then 'HR' else coalesce(cl.name, 'Documents') end,
          case when v_fam = 'hr' then t.name else v_ref || ' · ' || t.name end);
  return jsonb_build_object('ok', true, 'id', v_id, 'serial', v_ref, 'shared', v_shared);
exception
  when unique_violation then
    if coalesce(btrim(p_idem), '') <> '' then
      select * into v_old from public.documents d where d.idem_key = btrim(p_idem) limit 1;
      if v_old.id is not null then return jsonb_build_object('ok', true, 'repeat', true, 'id', v_old.id, 'serial', v_old.serial,
      'shared', v_old.shared_at is not null); end if;
    end if;
    return jsonb_build_object('error', 'serial-taken');
end $$;
revoke all on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.doc_template_issue(uuid, uuid, jsonb, text, date, jsonb, text, jsonb, text, timestamptz, uuid, boolean) to authenticated;

create or replace function public.doc_member_nric(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v text; v_join date; v_may boolean := public.ops_granted('team.personnel', 'work');
begin
  if (public.ops_me()).id is null or not public.register_may('hr', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  select btrim(coalesce(r.data ->> 'nric', '')), r.join_date into v, v_join
    from public.personnel_records r where r.team_member_id = p_member;
  /* Held only where the issue would use it: Personnel's value goes into a
     letter only for a colleague who may reveal it (SECURITY MEDIUMS D,
     2026-12-10). */
  return jsonb_build_object('ok', true, 'held', v_may and coalesce(v, '') <> '',
    'ends', case when v_may and char_length(coalesce(v, '')) > 4 then right(v, 4) else '' end,
    'join_date', v_join);
end $$;
revoke all on function public.doc_member_nric(uuid) from public, anon;
grant execute on function public.doc_member_nric(uuid) to authenticated;

create or replace function public.hiring_file_ok(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  v_role text;
begin
  begin
    v_id := split_part(coalesce(p_name, ''), '/', 1)::uuid;
  exception when others then return false;
  end;
  v_role := public.hiring_role(v_id);
  if v_role is null then
    return not coalesce(p_write, false) and public.register_may('hr', 'view')
       and exists (select 1 from public.hiring_docs x
                    where x.candidate_id = v_id and x.seal_path = p_name and x.confirmed_at is not null);
  end if;
  /* HR every file; Hiring at Edit every file but an offer's or a
     contract's (2026-12-07), its signed copy under the hr- prefix or named
     by the document now or in its history (SECURITY MEDIUMS D,
     2026-12-10); the Owner and the Interviewer read the CV alone
     (2026-11-29). */
  if v_role = 'admin' then
    return public.hiring_hr()
        or (p_name not like v_id::text || '/sealed-%'
            and p_name not like v_id::text || '/hr-%'
            and not exists (select 1 from public.hiring_docs x
                             where x.candidate_id = v_id
                               and (p_name in (x.seal_path, x.stamp_path, x.signed ->> 'path')
                                    or exists (select 1 from jsonb_array_elements(coalesce(x.history, '[]'::jsonb)) h
                                                where jsonb_typeof(h) = 'object' and h -> 'signed' ->> 'path' = p_name))));
  end if;
  return not coalesce(p_write, false)
     and exists (select 1 from public.hiring_candidates c where c.id = v_id and c.cv_path = p_name);
end $$;
revoke all on function public.hiring_file_ok(text, boolean) from public, anon;
grant execute on function public.hiring_file_ok(text, boolean) to authenticated;

create or replace function public.hiring_doc_mark(p_doc uuid, p_route text, p_on date, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  d public.hiring_docs; v_role text;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  select * into d from public.hiring_docs where id = p_doc for update;
  if d.id is null then return jsonb_build_object('error', 'gone'); end if;
  v_role := public.hiring_role_hr(d.candidate_id);
  if v_role is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_role <> 'admin' then return jsonb_build_object('error', 'denied'); end if;
  if d.state not in ('sent', 'withdrawn') then return jsonb_build_object('error', 'not-sent'); end if;
  if coalesce(p_route, '') not in ('scan', 'paper') then return jsonb_build_object('error', 'bad-request'); end if;
  if p_on is null or p_on > v_today or p_on < (d.sent_at at time zone public.agency_tz())::date then return jsonb_build_object('error', 'bad-date'); end if;
  if coalesce(p_path, '') !~ ('^' || d.candidate_id::text || '/(hr-)?[0-9]{10,16}-[A-Za-z0-9._ -]{1,120}\.pdf$') then
    return jsonb_build_object('error', 'bad-file');
  end if;
  update public.hiring_docs set state = 'signed', signed_at = now(), answered_at = now(),
    signed = jsonb_build_object('via', p_route, 'on', p_on, 'path', p_path, 'record', jsonb_build_object('by', me.name, 'at', now())),
    updated_at = now()
   where id = d.id;
  update public.hiring_candidates set last_step_at = now(), updated_at = now() where id = d.candidate_id;
  perform public.hiring_log(d.candidate_id, 'candidate.document', d.serial || case p_route when 'scan' then ' signed by scan' else ' signed on paper' end ||
    ' on ' || public.register_day(p_on));
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.hiring_doc_mark(uuid, text, date, text) to authenticated;

-- END OF SECURITY MEDIUMS D ------------------------------------------------
select public.functions_tidy();
