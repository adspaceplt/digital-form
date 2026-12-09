-- EVERY RECORD HAS ITS MENU (2026-12-09): a way to change or remove what a
-- person added, where there was none
--
-- WHY (QR, 2026-12-08: "everything a person creates has its own ⋯ with Edit
-- and Remove or Delete"; "3b ok", 2026-12-09): the sweep of LINKS STAY ON THE
-- RECORD found four records with no way to change or remove them.
--
-- WHAT:
--   * `client_brands.removed_at`, `removed_by`. `client_brand_remove(p_id,
--     p_restore)`: Reports: White label at Work; a removed brand leaves the
--     client record and is no longer offered for a report (`client_brands_list`
--     sends it inactive, `removed` true), its reports keep it; Undo brings it
--     back. `client_brand_delete(p_id, p_name)`: White label at Manage, the
--     name typed back (a `delete_kinds` row, so Work files a request);
--     refused `in-use` (with the count) while a report names
--     the brand; its Meta accounts go with it (`meta_links` cascade).
--     `client_brand_save` brings back a removed brand of the name added again
--     rather than refusing it as taken.
--   * `team_notice_edit(p_id, p_title, p_body)`: Team: Notices at Work; a live
--     notice's title and message, in every bell that holds it; refused
--     `withdrawn` once withdrawn. No new push.
--   * `perf_commission_edit(p_token, p_id, p_payload)`: the rules
--     `perf_commission_add` holds (the unlock, Work, never one's own), on a
--     standing entry; filed `commission_edited`, which `perf_commissions`
--     now lists with the others.
--   * `pos_payments.removed_at`, `removed_by`. `pos_remove(p_id, p_restore)`:
--     Clients: Billing at Work; a cancelled or expired link leaves the list
--     (`pos_list`), Undo brings it back; `pos_check` refuses every act on a
--     removed link (`state`).
--
-- ORDER: this file, then the pages. An open tab served before never calls
-- the new functions; it keeps reading `client_brands_list` (a removed brand
-- reads as inactive there) and `pos_list` (a removed link is not sent).
-- The pages before this file would meet "not available yet" on the new acts
-- alone.
--
-- PRE-CHECK (md5(prosrc) of the five functions restated, read before):
--   client_brands_list, client_brand_save, perf_commissions, pos_list,
--   pos_check.
--
-- ROLLBACK: run the five restated functions from their earlier sections of
-- supabase/schema.sql (as they stood at main 8d7c089) again, then
--   drop function if exists public.client_brand_remove(uuid, boolean);
--   delete from public.delete_kinds where kind = 'rpc:client_brand_delete';
--   drop function if exists public.client_brand_delete(uuid, text);
--   drop function if exists public.team_notice_edit(uuid, text, text);
--   drop function if exists public.perf_commission_edit(text, uuid, jsonb);
--   drop function if exists public.pos_remove(uuid, boolean);
--   update public.client_brands set removed_at = null, removed_by = null;
--   update public.pos_payments set removed_at = null, removed_by = null;
-- (the columns may stay).
-- Safe to run twice.

alter table public.client_brands add column if not exists removed_at timestamptz;
alter table public.client_brands add column if not exists removed_by uuid references public.team_members(id) on delete set null;
alter table public.pos_payments add column if not exists removed_at timestamptz;
alter table public.pos_payments add column if not exists removed_by uuid references public.team_members(id) on delete set null;

create or replace function public.client_brands_list(p_client uuid)
returns jsonb
language plpgsql security definer stable set search_path = public as $$
begin
  if not (public.allowed('reports', 'view') or public.allowed('clients', 'view')) then
    return jsonb_build_object('error', 'denied');
  end if;
  if not public.client_seen(p_client, 'view') then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('brands', coalesce((
    select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'active', b.active and b.removed_at is null,
                                        'logo', b.logo, 'removed', b.removed_at is not null)
                     order by b.active desc, lower(b.name))
      from public.client_brands b where b.client_id = p_client), '[]'::jsonb));
end $$;
revoke all on function public.client_brands_list(uuid) from public, anon;
grant execute on function public.client_brands_list(uuid) to authenticated;

create or replace function public.client_brand_save(p_id uuid, p_client uuid, p_name text, p_active boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  b public.client_brands;
  v_client text;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if not public.client_seen(p_client, 'view') then return jsonb_build_object('error', 'denied'); end if;
  select c.name into v_client from public.clients c where c.id = p_client;
  if v_client is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_name is null or char_length(v_name) > 120 then return jsonb_build_object('error', 'bad-name'); end if;
  select * into b from public.client_brands x where x.client_id = p_client and lower(btrim(x.name)) = lower(v_name)
     and x.id is distinct from p_id for update;
  if b.id is not null and (b.removed_at is null or p_id is not null) then
    return jsonb_build_object('error', 'taken');
  end if;
  if b.id is not null then
    update public.client_brands set removed_at = null, removed_by = null, name = v_name, active = coalesce(p_active, true),
           updated_at = now() where id = b.id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.brand', v_client, 'White label brand restored: ' || v_name);
    return jsonb_build_object('ok', true, 'id', b.id);
  end if;
  if p_id is null then
    insert into public.client_brands (client_id, name, active) values (p_client, v_name, coalesce(p_active, true))
    returning id into v_id;
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'client.brand', v_client, 'White label brand added: ' || v_name);
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  select * into b from public.client_brands where id = p_id and client_id = p_client and removed_at is null for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if b.name = v_name and b.active = coalesce(p_active, b.active) then return jsonb_build_object('ok', true, 'id', b.id); end if;
  update public.client_brands set name = v_name, active = coalesce(p_active, b.active), updated_at = now() where id = p_id;
  if b.name <> v_name then
    perform set_config('adspace.sm_fn', 'on', true);
    update public.sm_reports set brand_name = v_name where brand_id = p_id and status <> 'published';
    perform set_config('adspace.sm_fn', 'off', true);
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client, concat_ws(' · ',
    case when b.name <> v_name then 'White label brand: ' || b.name || ' → ' || v_name end,
    case when b.active <> coalesce(p_active, b.active)
         then 'White label brand ' || v_name || (case when p_active then ': inactive → active' else ': active → inactive' end) end));
  return jsonb_build_object('ok', true, 'id', b.id);
end $$;
revoke all on function public.client_brand_save(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.client_brand_save(uuid, uuid, text, boolean) to authenticated;

create or replace function public.client_brand_remove(p_id uuid, p_restore boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  b public.client_brands;
  v_client text;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select * into b from public.client_brands where id = p_id for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(b.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if (b.removed_at is not null) = not coalesce(p_restore, false) then return jsonb_build_object('ok', true); end if;
  if coalesce(p_restore, false) and exists (select 1 from public.client_brands x where x.client_id = b.client_id
       and x.id <> b.id and x.removed_at is null and lower(btrim(x.name)) = lower(btrim(b.name))) then
    return jsonb_build_object('error', 'taken');
  end if;
  select c.name into v_client from public.clients c where c.id = b.client_id;
  if coalesce(p_restore, false) then
    update public.client_brands set removed_at = null, removed_by = null, updated_at = now() where id = p_id;
  else
    update public.client_brands set removed_at = now(), removed_by = me.id, updated_at = now() where id = p_id;
  end if;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client,
    'White label brand ' || case when coalesce(p_restore, false) then 'restored: ' else 'removed: ' end || b.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.client_brand_remove(uuid, boolean) from public, anon;
grant execute on function public.client_brand_remove(uuid, boolean) to authenticated;

create or replace function public.client_brand_delete(p_id uuid, p_name text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  b public.client_brands;
  v_client text;
  n int;
begin
  if me.id is null or not public.ops_granted('reports.whitelabel', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into b from public.client_brands where id = p_id for update;
  if b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.client_seen(b.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(b.name)) then return jsonb_build_object('error', 'mismatch'); end if;
  select count(*) into n from public.sm_reports r where r.brand_id = b.id;
  if n > 0 then return jsonb_build_object('error', 'in-use', 'reports', n); end if;
  select c.name into v_client from public.clients c where c.id = b.client_id;
  delete from public.client_brands where id = b.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'client.brand', v_client, 'White label brand deleted: ' || b.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.client_brand_delete(uuid, text) from public, anon;
grant execute on function public.client_brand_delete(uuid, text) to authenticated;

insert into public.delete_kinds (kind, section, id_arg, word, label_table, label_key, label_col) values
  ('rpc:client_brand_delete', 'reports.whitelabel', 'p_id', 'White label brand', 'client_brands', 'id', 'name')
on conflict (kind) do nothing;

create or replace function public.team_notice_edit(p_id uuid, p_title text, p_body text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v public.team_notices;
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if me.id is null or not public.ops_granted('team.notice', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_title = '' or length(v_title) > 120 then return jsonb_build_object('error', 'bad-title'); end if;
  if v_body is not null and length(v_body) > 1000 then return jsonb_build_object('error', 'bad-body'); end if;
  select * into v from public.team_notices tn where tn.id = p_id for update;
  if v.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v.withdrawn_at is not null then return jsonb_build_object('error', 'withdrawn'); end if;
  if v.title = v_title and v.body is not distinct from v_body then return jsonb_build_object('ok', true); end if;
  update public.team_notices tn set title = v_title, body = v_body where tn.id = p_id;
  update public.ops_notifications o set title = v_title, body = v_body where o.notice_id = p_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Notices', 'Edited: ' || v_title);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_notice_edit(uuid, text, text) from public, anon;
grant execute on function public.team_notice_edit(uuid, text, text) to authenticated;

create or replace function public.perf_commission_edit(p_token text, p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_err text; v_me public.team_members; v_mem uuid; v_cl uuid; v_mon date; v_np numeric; v_pct numeric;
  v_row public.perf_commissions;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  select * into v_row from public.perf_commissions where id = p_id and removed_at is null for update;
  if v_row.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_row.team_member_id = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  begin v_mem := (p_payload ->> 'team_member_id')::uuid; exception when others then v_mem := null; end;
  if v_mem is null or not (v_mem = v_row.team_member_id or public.team_choosable(v_mem)) then
    return jsonb_build_object('error', 'bad-member');
  end if;
  if v_mem = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  if coalesce(p_payload ->> 'client_id', '') <> '' then
    begin v_cl := (p_payload ->> 'client_id')::uuid; exception when others then v_cl := null; end;
    if v_cl is null or not exists (select 1 from public.clients where id = v_cl) then
      return jsonb_build_object('error', 'bad-client');
    end if;
  end if;
  if coalesce(btrim(p_payload ->> 'description'), '') = '' then return jsonb_build_object('error', 'description-needed'); end if;
  begin v_mon := (p_payload ->> 'month')::date; exception when others then v_mon := null; end;
  if v_mon is null or extract(day from v_mon) <> 1 or v_mon < date '2026-06-01'
     or v_mon > date_trunc('month', public.perf_today())::date then
    return jsonb_build_object('error', 'bad-month');
  end if;
  if coalesce(jsonb_typeof(p_payload -> 'net_profit'), '') <> 'number' then return jsonb_build_object('error', 'bad-amount'); end if;
  v_np := (p_payload ->> 'net_profit')::numeric;
  if v_np < 0 or round(v_np, 2) <> v_np or v_np >= 1e12 then return jsonb_build_object('error', 'bad-amount'); end if;
  if coalesce(jsonb_typeof(p_payload -> 'pct'), '') <> 'number' then return jsonb_build_object('error', 'bad-pct'); end if;
  v_pct := (p_payload ->> 'pct')::numeric;
  if v_pct <= 0 or v_pct > 100 or round(v_pct, 2) <> v_pct then return jsonb_build_object('error', 'bad-pct'); end if;
  if v_row.team_member_id = v_mem and v_row.client_id is not distinct from v_cl
     and v_row.description = btrim(p_payload ->> 'description') and v_row.month = v_mon
     and v_row.net_profit = v_np and v_row.pct = v_pct then
    return public.perf_commission_json(v_row);
  end if;
  update public.perf_commissions set team_member_id = v_mem, client_id = v_cl, description = btrim(p_payload ->> 'description'),
         month = v_mon, net_profit = v_np, pct = v_pct
   where id = p_id returning * into v_row;
  perform public.perf_log(null, v_mem, 'commission_edited', jsonb_build_object('commission', v_row.id,
    'month', v_mon, 'net_profit', v_np, 'pct', v_pct));
  return public.perf_commission_json(v_row);
end $$;
revoke all on function public.perf_commission_edit(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.perf_commission_edit(text, uuid, jsonb) to authenticated;

create or replace function public.perf_commissions(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_err text; v_me public.team_members;
begin
  v_err := public.perf_check(p_token, 'view');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(public.perf_commission_json(c) order by c.month desc, c.created_at desc)
                        from public.perf_commissions c
                       where c.removed_at is null and c.team_member_id <> v_me.id), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', cl.id, 'name', cl.name, 'client_code', cl.client_code)
                                          order by cl.name)
                           from public.clients cl
                          where cl.stage in ('active', 'paused', 'past')), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'staff_code', t.staff_code)
                                          order by t.name)
                           from public.team_members t where t.active and t.id <> v_me.id), '[]'::jsonb),
    'events', public.perf_reward_events(array['commission_added', 'commission_edited', 'commission_removed', 'commission_restored'], null));
end $$;
revoke all on function public.perf_commissions(text) from public, anon, authenticated;
grant execute on function public.perf_commissions(text) to authenticated;

create or replace function public.pos_check(p_id uuid, p_act text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
  st text;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  st := public.pos_state(x);
  if x.removed_at is not null
     or (p_act in ('cancel', 'email') and st <> 'waiting')
     or (p_act = 'reopen' and st <> 'cancelled')
     or (p_act = 'receipt' and st <> 'paid')
     or (p_act = 'retry' and not (st = 'paid' and x.bukku_state in ('failed', 'pending')))
     or p_act not in ('cancel', 'email', 'reopen', 'retry', 'receipt') then
    return jsonb_build_object('error', 'state', 'payment', public.pos_row(x));
  end if;
  return jsonb_build_object('ok', true, 'me', me.id, 'me_name', me.name, 'hitpay', x.hitpay_id,
    'payment', public.pos_row(x), 'methods', to_jsonb(x.methods), 'email', x.payer_email,
    'hand', public.send_ok('email'));
end $$;
revoke all on function public.pos_check(uuid, text) from public, anon;
grant execute on function public.pos_check(uuid, text) to authenticated;

create or replace function public.pos_list(p_range text, p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_day  timestamptz := date_trunc('day', now() at time zone public.agency_tz()) at time zone public.agency_tz();
  v_from timestamptz;
  v_q    text := lower(btrim(coalesce(p_q, '')));
  v_all  boolean := public.client_scope_free('view');
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  v_from := case coalesce(p_range, 'today')
    when 'today' then v_day
    when 'week' then date_trunc('week', now() at time zone public.agency_tz()) at time zone public.agency_tz()
    else '-infinity'::timestamptz end;
  return jsonb_build_object('ok', true, 'me', me.id,
    'figures', (select jsonb_build_object(
        'collected', coalesce(sum(x.amount) filter (where x.status = 'paid' and x.paid_at >= v_day), 0),
        'waiting', coalesce(sum(x.amount) filter (where public.pos_state(x) = 'waiting'), 0),
        'waiting_n', count(*) filter (where public.pos_state(x) = 'waiting'),
        'paid_n', count(*) filter (where x.status = 'paid' and x.paid_at >= v_day))
      from public.pos_payments x
      where x.status <> 'creating' and x.removed_at is null
        and (v_all or x.client_id is null or public.client_seen(x.client_id, 'view'))),
    'rows', coalesce((select jsonb_agg(public.pos_row(r) order by r.created_at desc) from (
      select x.* from public.pos_payments x
       where x.status <> 'creating' and x.removed_at is null and x.created_at >= v_from
         and (v_all or x.client_id is null or public.client_seen(x.client_id, 'view'))
         and (v_q = '' or lower(concat_ws(' ', x.ref, x.client_name, x.payer_name, x.payer_email, x.invoice_no, x.created_by_name)) like '%' || v_q || '%')
       order by x.created_at desc limit 500) r), '[]'::jsonb));
end $$;
revoke all on function public.pos_list(text, text) from public, anon;
grant execute on function public.pos_list(text, text) to authenticated;

create or replace function public.pos_remove(p_id uuid, p_restore boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
  st text;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id and status <> 'creating' for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if x.client_id is not null and not public.client_seen(x.client_id, 'view') then return jsonb_build_object('error', 'denied'); end if;
  st := public.pos_state(x);
  if coalesce(p_restore, false) then
    if x.removed_at is null then return jsonb_build_object('ok', true, 'payment', public.pos_row(x)); end if;
    update public.pos_payments set removed_at = null, removed_by = null where id = p_id returning * into x;
  else
    if x.removed_at is not null then return jsonb_build_object('ok', true); end if;
    if st not in ('cancelled', 'expired') then return jsonb_build_object('error', 'state', 'payment', public.pos_row(x)); end if;
    update public.pos_payments set removed_at = now(), removed_by = me.id where id = p_id returning * into x;
  end if;
  insert into public.activity_log (actor, action, subject, detail, client_id)
  values (me.name, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          'Payment link ' || x.ref || case when coalesce(p_restore, false) then ' restored' else ' removed' end, x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_remove(uuid, boolean) from public, anon;
grant execute on function public.pos_remove(uuid, boolean) to authenticated;

-- END OF EVERY RECORD HAS ITS MENU

select public.functions_tidy();
