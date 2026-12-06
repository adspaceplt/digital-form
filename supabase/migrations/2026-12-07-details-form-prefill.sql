-- ===========================================================================
-- DETAILS FORM PREFILL (2026-12-07)
-- ===========================================================================
-- WHY: QR, 7 Dec (option A, the approved mockup): the client's billing
-- details form opens with every field the agency already holds filled in,
-- the billing contact included, so the client checks and submits rather
-- than types it all again. A field nothing holds stays empty.
-- LAYERS (DESIGN.md §7): identity (the client, its billing contact by
-- `bill_contact_id`, its primary contact, its website quotation, each by
-- its id); no new table, column or word.
-- WHAT IT CHANGES
--   * `client_details_read(p_key)` (restated) answers `prefill`: from the
--     client, `legal_name`, `company_no`, `company_no_old`, `tin`, `sst_no`,
--     `billing_address`, `finance_email`; the contact's `contact_salutation`,
--     `contact_name`, `contact_phone`, `contact_email` from the billing
--     contact (`bill_contact_id`'s live row, else the client's own
--     `bill_contact`, `bill_contact_phone`, `bill_contact_email`), else the
--     primary contact (live). A field still empty takes the client's latest
--     website quotation's (`quotations.source = 'website'`, its `contact`:
--     `legal`, `brn`, `salutation`, `name`, `whatsapp`, `email`). An empty
--     value is left out. Every refusal stands before it, as before: a
--     voided, submitted, expired or Past client's key answers no prefill.
--   The form still never writes the record: the answers wait on Billing.
-- SAFE TO RUN TWICE: create or replace only.
-- ORDER: this file, then the pages. An open tab served before ignores
-- `prefill` and opens empty, as it did.
-- ROLLBACK: run `client_details_read` from ONE BRN RULE
-- (2026-11-28-one-brn-rule.sql) again, then `select public.functions_tidy();`.
-- ===========================================================================

-- DETAILS FORM PREFILL -------------------------------------------------------

create or replace function public.client_details_read(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_f  public.client_detail_forms;
  v_cl public.clients;
  m    public.team_members;
  v_k  public.client_contacts;
  v_c  jsonb;
  v_q  jsonb;
begin
  if coalesce(p_key, '') !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into v_f from public.client_detail_forms f where f.access_key = p_key and f.voided_at is null;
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
  -- kept as a WhatsApp username is no phone.
  select * into v_k from public.client_contacts k
   where k.id = v_cl.bill_contact_id and k.client_id = v_cl.id and k.archived_at is null;
  if v_k.id is null and nullif(btrim(coalesce(v_cl.bill_contact, '') || coalesce(v_cl.bill_contact_phone, '') ||
       coalesce(v_cl.bill_contact_email, '')), '') is not null then
    v_c := jsonb_build_object('name', v_cl.bill_contact, 'phone', v_cl.bill_contact_phone, 'email', v_cl.bill_contact_email);
  else
    if v_k.id is null then
      select * into v_k from public.client_contacts k
       where k.client_id = v_cl.id and k.is_primary and k.archived_at is null limit 1;
    end if;
    if v_k.id is not null then
      v_c := jsonb_build_object('salutation', v_k.salutation, 'name', v_k.name, 'email', v_k.email,
        'phone', coalesce(nullif(btrim(coalesce(v_k.phone, '')), ''),
                          case when btrim(coalesce(v_k.whatsapp, '')) ~ '^\+?[0-9][0-9 -]{6,}$' then btrim(v_k.whatsapp) end));
    end if;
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
revoke all on function public.client_details_read(text) from public;
grant execute on function public.client_details_read(text) to anon, authenticated;

select public.functions_tidy();
