-- BUKKU LINKS OFFERED (2026-12-10): a record links only the Bukku contact or invoice the portal offered it,
-- and a supplier that is also a client is sent with the client's permission
--
-- WHY (whole-portal security audit of 10 Dec, medium): the database stored
-- whatever Bukku contact or invoice id a link named, trusting bukku-sync to
-- have checked it; and a supplier that is also a client shares the client's
-- Bukku contact, yet was linked and sent under the Suppliers permission alone.
--
-- WHAT:
--   * bukku_may: a supplier that is also a client is acted on (sent, linked,
--     unlinked) only by a colleague who may act on that client's Bukku link
--     too, Clients: Billing at Work and the client in scope; reading it is
--     unchanged. Every Bukku act asks this one check, so the band is not
--     drawn where the send would be refused.
--   * bukku_offers: what bukku-sync offered a colleague for one record (a
--     contact for a client, supplier, entity, creator or colleague; an
--     invoice for a campaign), written by the service role alone after its
--     own checks, good for ten minutes. Closed to every page.
--   * bukku_linked, bukku_link_only, bukku_send_sent: a contact is stored for
--     a record only where it is the record's own already, the colleague sees
--     every client, or bukku-sync offered it; else `not-offered`, nothing written.
--   * campaign_invoice_take: an invoice is stored for a campaign only where
--     bukku-sync offered that invoice, under that number, for that campaign.
--
-- ORDER: bukku-sync first (it offers before it links, a call the old database
-- does not hold, and a refused offer changes nothing there), then this file.
-- No page changes. Between the two an open tab meets nothing new; with this
-- file before the function a colleague who does not see every client would
-- meet `not-offered` on Link and Send until the function deploys.
-- Safe to run twice.
--
-- ROLLBACK: run the five functions' previous definitions (bukku_may and
-- bukku_linked, bukku_link_only from A COLLEAGUE IN BUKKU; bukku_send_sent
-- from its own band; campaign_invoice_take from CAMPAIGN INVOICE FROM BUKKU),
-- then:
--   drop function if exists public.bukku_contact_offered(text, uuid, bigint);
--   drop function if exists public.bukku_offered(text, uuid, bigint, text);
--   drop function if exists public.bukku_offer(uuid, text, uuid, bigint, text);
--   drop table if exists public.bukku_offers;

create table if not exists public.bukku_offers (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('client', 'supplier', 'entity', 'creator', 'member', 'campaign-invoice')),
  record_id uuid not null,
  ref bigint not null check (ref > 0),
  code text,
  made_at timestamptz not null default now()
);
comment on column public.bukku_offers.record_id is 'A client, supplier, entity, creator, colleague or campaign by kind: polymorphic, no foreign key.';
comment on column public.bukku_offers.ref is 'The Bukku contact or invoice id bukku-sync offered.';
comment on column public.bukku_offers.code is 'The Bukku invoice number offered with it; none for a contact.';
create index if not exists bukku_offers_find on public.bukku_offers (user_id, kind, record_id, ref);
alter table public.bukku_offers enable row level security;
revoke all on table public.bukku_offers from public, anon, authenticated;
revoke all on sequence public.bukku_offers_id_seq from public, anon, authenticated;

create or replace function public.bukku_offer(p_user uuid, p_kind text, p_id uuid, p_ref bigint, p_code text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_user is null or p_id is null or coalesce(p_ref, 0) <= 0
     or p_kind not in ('client', 'supplier', 'entity', 'creator', 'member', 'campaign-invoice') then
    return;
  end if;
  delete from public.bukku_offers o where o.made_at < now() - interval '1 day';
  insert into public.bukku_offers (user_id, kind, record_id, ref, code)
  values (p_user, p_kind, p_id, p_ref, nullif(left(btrim(coalesce(p_code, '')), 60), ''));
end $$;
revoke all on function public.bukku_offer(uuid, text, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.bukku_offer(uuid, text, uuid, bigint, text) to service_role;

create or replace function public.bukku_offered(p_kind text, p_id uuid, p_ref bigint, p_code text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.bukku_offers o
     where o.user_id = auth.uid() and o.kind = p_kind and o.record_id = p_id and o.ref = p_ref
       and (p_code is null or o.code = nullif(left(btrim(p_code), 60), ''))
       and o.made_at > now() - interval '10 minutes')
$$;
revoke all on function public.bukku_offered(text, uuid, bigint, text) from public, anon, authenticated;

create or replace function public.bukku_contact_offered(p_kind text, p_id uuid, p_contact bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bukku_links l where l.kind = p_kind and l.record_id = p_id and l.contact_id = p_contact)
      or (public.allowed('clients.billing', 'view') and public.client_scope_free('view'))
      or public.bukku_offered(p_kind, p_id, p_contact)
$$;
revoke all on function public.bukku_contact_offered(text, uuid, bigint) from public, anon, authenticated;

create or replace function public.bukku_may(p_kind text, p_id uuid, p_level text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null then return false; end if;
  if p_kind = 'client' then
    return public.allowed('clients.billing', p_level) and public.client_seen(p_id, 'view');
  elsif p_kind = 'supplier' then
    -- A supplier that is also a client shares the client's contact: acting on
    -- it needs the client's own Bukku permission too.
    return public.allowed('suppliers', p_level)
       and (p_level = 'view' or coalesce((select public.bukku_may('client', s.client_id, p_level)
              from public.suppliers s where s.id = p_id and s.client_id is not null), true));
  elsif p_kind = 'creator' then
    -- A creator is read at the Creators List; it is sent at Creator payment details.
    return public.allowed('campaigns.creators', 'view')
       and (p_level = 'view' or public.ops_granted('campaigns.pay', 'work'));
  elsif p_kind = 'member' then
    -- A colleague is a Bukku employee at Personnel, once the link can be kept.
    return public.ops_granted('team.personnel', 'manage') and public.bukku_member_ready()
       and exists (select 1 from public.team_members m where m.id = p_id and m.erased_at is null and not coalesce(m.system, false));
  elsif p_kind = 'entity' then
    return public.allowed('clients.billing', p_level)
       and exists (select 1 from public.client_entities ce
                    where ce.entity_id = p_id and public.client_seen(ce.client_id, 'view'));
  end if;
  return false;
end $$;
revoke all on function public.bukku_may(text, uuid, text) from public, anon, authenticated;

create or replace function public.bukku_linked(p_kind text, p_id uuid, p_contact bigint, p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); v_name text; v_code text; v_client uuid;
begin
  if not public.bukku_may(p_kind, p_id, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-contact'); end if;
  if p_kind = 'client' then
    select x.name, x.client_code into v_name, v_code from public.clients x where x.id = p_id;
  elsif p_kind = 'entity' then
    v_name := public.bukku_record_name('entity', p_id);
  elsif p_kind = 'member' then
    select x.name, x.staff_code into v_name, v_code from public.team_members x where x.id = p_id;
  elsif p_kind = 'creator' then
    select coalesce(x.name, x.creator_code), x.creator_code into v_name, v_code from public.creators x where x.id = p_id;
  else
    select coalesce(x.name, x.code), x.code, x.client_id into v_name, v_code, v_client from public.suppliers x where x.id = p_id;
  end if;
  if v_name is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.bukku_contact_taken(p_kind, p_id, p_contact) then return jsonb_build_object('error', 'taken'); end if;
  if not public.bukku_contact_offered(p_kind, p_id, p_contact) then return jsonb_build_object('error', 'not-offered'); end if;
  insert into public.bukku_links (kind, record_id, contact_id, code, sent_at, sent_by, sent_hash)
  values (p_kind, p_id, p_contact, left(p_code, 40), now(), me.id, public.bukku_print(p_kind, p_id))
  on conflict (kind, record_id) do update set contact_id = excluded.contact_id, code = excluded.code,
    sent_at = now(), sent_by = excluded.sent_by, sent_hash = excluded.sent_hash;
  /* One contact for a supplier that is also a client. */
  if v_client is not null then
    insert into public.bukku_links (kind, record_id, contact_id, code, sent_at, sent_by, sent_hash)
    values ('client', v_client, p_contact, left(p_code, 40), now(), me.id, null)
    on conflict (kind, record_id) do update set contact_id = excluded.contact_id, code = excluded.code;
  end if;
  if p_kind = 'entity' then
    perform public.bukku_file_entity(p_id, me.name, 'Sent to Bukku · ' || coalesce(p_code, p_contact::text));
  else
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, case p_kind when 'client' then 'client.edited' when 'creator' then 'creator.updated' when 'member' then 'team.edited' else 'supplier.edited' end, v_name,
            coalesce(v_code || ' · ', '') || 'Sent to Bukku · ' || coalesce(p_code, p_contact::text));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.bukku_linked(text, uuid, bigint, text) from public, anon;
grant execute on function public.bukku_linked(text, uuid, bigint, text) to authenticated;

create or replace function public.bukku_link_only(p_kind text, p_id uuid, p_contact bigint, p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me(); v_name text; v_code text; v_client uuid;
begin
  if not public.bukku_may(p_kind, p_id, 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_contact is null or p_contact <= 0 then return jsonb_build_object('error', 'bad-contact'); end if;
  if p_kind = 'client' then
    select x.name, x.client_code into v_name, v_code from public.clients x where x.id = p_id;
  elsif p_kind = 'entity' then
    v_name := public.bukku_record_name('entity', p_id);
  elsif p_kind = 'member' then
    select x.name, x.staff_code into v_name, v_code from public.team_members x where x.id = p_id;
  elsif p_kind = 'creator' then
    select coalesce(x.name, x.creator_code), x.creator_code into v_name, v_code from public.creators x where x.id = p_id;
  else
    select coalesce(x.name, x.code), x.code, x.client_id into v_name, v_code, v_client from public.suppliers x where x.id = p_id;
  end if;
  if v_name is null then return jsonb_build_object('error', 'not-found'); end if;
  if public.bukku_contact_taken(p_kind, p_id, p_contact) then return jsonb_build_object('error', 'taken'); end if;
  if not public.bukku_contact_offered(p_kind, p_id, p_contact) then return jsonb_build_object('error', 'not-offered'); end if;
  insert into public.bukku_links (kind, record_id, contact_id, code, sent_at, sent_by, sent_hash)
  values (p_kind, p_id, p_contact, left(p_code, 40), now(), me.id, public.bukku_print(p_kind, p_id))
  on conflict (kind, record_id) do update set contact_id = excluded.contact_id, code = excluded.code,
    sent_at = now(), sent_by = excluded.sent_by, sent_hash = excluded.sent_hash;
  /* One contact for a supplier that is also a client. */
  if v_client is not null then
    insert into public.bukku_links (kind, record_id, contact_id, code, sent_at, sent_by, sent_hash)
    values ('client', v_client, p_contact, left(p_code, 40), now(), me.id, null)
    on conflict (kind, record_id) do update set contact_id = excluded.contact_id, code = excluded.code;
  end if;
  if p_kind = 'entity' then
    perform public.bukku_file_entity(p_id, me.name, 'Linked to Bukku, nothing sent · ' || coalesce(p_code, p_contact::text));
  else
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, case p_kind when 'client' then 'client.edited' when 'creator' then 'creator.updated' when 'member' then 'team.edited' else 'supplier.edited' end, v_name,
            coalesce(v_code || ' · ', '') || 'Linked to Bukku, nothing sent · ' || coalesce(p_code, p_contact::text));
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.bukku_link_only(text, uuid, bigint, text) from public, anon;
grant execute on function public.bukku_link_only(text, uuid, bigint, text) to authenticated;

create or replace function public.bukku_send_sent(p_kind text, p_id uuid, p_code text, p_contact bigint)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me public.team_members := public.ops_me();
begin
  if not public.module_on('bukku') then return jsonb_build_object('error', 'module-off'); end if;
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if p_contact is not null and not public.bukku_contact_offered(p_kind, p_id, p_contact) then
    return jsonb_build_object('error', 'not-offered');
  end if;
  update public.bukku_send_claims c
     set sent_code = coalesce(left(nullif(btrim(coalesce(p_code, '')), ''), 40), c.sent_code),
         made_contact = coalesce(p_contact, c.made_contact)
   where c.kind = p_kind and c.record_id = p_id and c.claimed_by = me.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.bukku_send_sent(text, uuid, text, bigint) from public, anon;
grant execute on function public.bukku_send_sent(text, uuid, text, bigint) to authenticated;

create or replace function public.campaign_invoice_take(p_campaign uuid, p_bukku bigint, p_number text, p_linked boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  m public.campaigns;
  v_num text := nullif(left(btrim(coalesce(p_number, '')), 60), '');
begin
  if me.id is null or not public.allowed('campaigns.finance', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into m from public.campaigns x where x.id = p_campaign for update;
  if m.id is null or not public.client_scope_ok('campaign', m.id, 'work') then return jsonb_build_object('error', 'not-found'); end if;
  if v_num is null or coalesce(p_bukku, 0) <= 0 then
    -- a press that made nothing lets go of the caller's own hold alone
    update public.campaigns x set invoice_claimed_at = null, invoice_claimed_by = null
     where x.id = m.id and x.invoice_claimed_by = me.id;
    return jsonb_build_object('ok', true);
  end if;
  -- An invoice is the campaign's only as bukku-sync offered it: that id, under that number.
  if not public.bukku_offered('campaign-invoice', m.id, p_bukku, v_num) then return jsonb_build_object('error', 'not-offered'); end if;
  if m.bukku_invoice_id is not null and m.bukku_invoice_id <> p_bukku then return jsonb_build_object('error', 'invoiced', 'number', m.invoice_no); end if;
  update public.campaigns x set bukku_invoice_id = p_bukku, invoice_no = v_num, invoice_claimed_at = null, invoice_claimed_by = null
   where x.id = m.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'campaign.invoice', m.title, 'Invoice ' || v_num ||
          case when p_linked then ' linked from Bukku' else ' created in Bukku as a draft' end);
  return jsonb_build_object('ok', true, 'number', v_num);
end $$;
revoke all on function public.campaign_invoice_take(uuid, bigint, text, boolean) from public, anon;
grant execute on function public.campaign_invoice_take(uuid, bigint, text, boolean) to authenticated;

-- END OF BUKKU LINKS OFFERED --------------------------------------------------
select public.functions_tidy();
