-- ===========================================================================
-- THE BILLING CONTACT IS ONE CONTACT (audit 2, release 12b; QR, 2026-12-08)
-- ===========================================================================
-- WHY: one id, others link to it (DESIGN.md §7 layer 1). `clients` kept the
-- billing contact twice: `bill_contact_id` (the contact, since 2026-10-13)
-- and the text it superseded, `bill_contact`, `bill_contact_email` and
-- `bill_contact_phone`, which nothing has written since and which no longer
-- matched the linked contact where both stood. Only the details form's
-- prefill still read the text, where no contact was linked.
--
-- WHAT IT CHANGES
--   * A client holding a billing contact's name in the text with no linked
--     contact keeps that person as a contact of its own (role Billing, not
--     primary, not linked, so who is billed does not move: the main contact
--     stays billed where none is chosen, as every page reads it today).
--     One client on 2026-12-10.
--   * `client_billing(uuid[])` answers no `bill_contact`,
--     `bill_contact_email` or `bill_contact_phone` (a changed return: the old
--     one is dropped first). Pages read the contact by `bill_contact_id`.
--   * `client_details_read(text)` prefills the billing contact from the
--     linked contact, else the primary, else the website quotation; the text
--     fallback goes.
--   * The three columns are dropped.
--
-- ORDER: the pages first (they stop asking for the three columns; a page
-- served before this file asks `client_billing` for them by name only
-- through `select('*')`, so an old open tab reads the rows without them);
-- then this file. Safe to run twice.
-- ROLLBACK: `alter table public.clients add column if not exists
--   bill_contact text, add column if not exists bill_contact_email text, add
--   column if not exists bill_contact_phone text;` then run `client_billing`
--   from MONEY BEHIND BILLING in schema.sql's history
--   (git show HEAD~1:supabase/schema.sql) and `client_details_read` from
--   2026-12-07-details-prefill.sql, then `select public.functions_tidy();`.
--   The values dropped are not restored: the one name moved stays a contact.
-- ===========================================================================

-- THE BILLING CONTACT IS ONE CONTACT -----------------------------------------

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'clients' and column_name = 'bill_contact') then
    execute $q$
      insert into public.client_contacts (client_id, name, role, email, phone)
      select c.id, btrim(c.bill_contact), 'Billing',
             nullif(btrim(coalesce(c.bill_contact_email, '')), ''),
             nullif(btrim(coalesce(c.bill_contact_phone, '')), '')
        from public.clients c
       where c.bill_contact_id is null
         and nullif(btrim(coalesce(c.bill_contact, '')), '') is not null
         and not exists (select 1 from public.client_contacts k
                          where k.client_id = c.id
                            and lower(btrim(k.name)) = lower(btrim(c.bill_contact)))
    $q$;
  end if;
end $$;

-- Dropped first while it still answers the typed copies: a changed return
-- cannot be replaced in place.
do $$
begin
  if exists (select 1 from pg_proc p
              where p.oid = to_regprocedure('public.client_billing(uuid[])')
                and pg_get_function_result(p.oid) like '%bill_contact_email%') then
    drop function public.client_billing(uuid[]);
  end if;
end $$;
create or replace function public.client_billing(p_ids uuid[] default null)
returns table (id uuid, legal_name text, company_no text, company_no_old text, tin text,
               sst_no text, bill_contact_id uuid, finance_email text, billing_address text,
               billing_missing text[])
language sql stable security definer set search_path = public as $$
  select c.id,
         case when p.bill or p.docs then c.legal_name end,
         case when p.bill then c.company_no end,
         case when p.bill then c.company_no_old end,
         case when p.bill then c.tin end,
         case when p.bill then c.sst_no end,
         case when p.bill then c.bill_contact_id end,
         case when p.bill then c.finance_email end,
         case when p.bill or p.docs then c.billing_address end,
         array_remove(array[
           case when coalesce(btrim(c.legal_name), '') = '' then 'legal_name' end,
           case when coalesce(btrim(c.company_no), '') = '' then 'company_no' end,
           case when not exists (select 1 from public.client_contacts k
                                  where k.client_id = c.id and k.archived_at is null
                                    and (k.id = c.bill_contact_id or k.is_primary))
                then 'bill_contact_id' end,
           case when coalesce(btrim(c.billing_address), '') = '' then 'billing_address' end], null)
    from public.clients c,
         (select public.allowed('clients.billing', 'view') as bill,
                 public.register_may('client', 'work') as docs,
                 public.allowed('clients', 'view') as cv) p
   where (p.bill or p.docs or p.cv)
     and (p_ids is null or c.id = any(p_ids))
     and public.client_seen(c.id, 'view')
$$;
revoke all on function public.client_billing(uuid[]) from public, anon;
grant execute on function public.client_billing(uuid[]) to authenticated;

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
revoke all on function public.client_details_read(text) from public;
grant execute on function public.client_details_read(text) to anon, authenticated;

alter table public.clients drop column if exists bill_contact,
  drop column if exists bill_contact_email,
  drop column if exists bill_contact_phone;

-- END OF THE BILLING CONTACT IS ONE CONTACT ----------------------------------

select public.functions_tidy();
