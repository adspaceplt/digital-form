-- ===========================================================================
-- POS PAYMENT METHODS — /pos offers only the ways to pay HitPay takes
-- (2026-12-06)
-- ===========================================================================
-- WHY (QR, 6 Dec, a live fault relayed by the coordinator): New payment sent
-- card to HitPay, which refused the whole link (422, "The selected payment
-- method (card) is unavailable for your account"), and the colleague read
-- only "HitPay did not create the link." HitPay's API lists no business's
-- payment methods, so the ways to pay are a list the admin keeps.
-- LAYERS (DESIGN.md §7): business chain (one setting beside Payments
-- deposited to); no new table or word in the database.
-- WHAT IT CHANGES
--   * `bukku_settings.pay_methods`: the ways to pay switched on, of fpx,
--     duitnow and card; none set is all three, as before this file.
--   * `pos_methods_on()` (a helper), `pos_methods()` for the team (New
--     payment's ticks, the Settings row), `pos_methods_set(p_methods)` at
--     Business settings Work, filed `team.changed` under Bukku.
--   * `pos_method_refused(p_method)`, the service role's: a way to pay
--     HitPay refused is switched off, filed, so it is never sent again
--     until an admin switches it back on.
--   * `pos_open` refuses a way to pay switched off, `method-off` with it.
-- ORDER: this file, then pay-create, then the pages. A page from before
--   ticks all three and meets `method-off` naming the one off; pay-create
--   from before reads the refusal as it did.
-- ROLLBACK: run `pos_open` from 2026-12-04-pos-payments.sql; drop the four
--   functions; alter table public.bukku_settings drop column if exists
--   pay_methods. Safe to run twice.
-- ===========================================================================

-- POS PAYMENT METHODS ------------------------------------------------------------

alter table public.bukku_settings add column if not exists pay_methods text[];
alter table public.bukku_settings drop constraint if exists bukku_settings_pay_methods_check;
alter table public.bukku_settings add constraint bukku_settings_pay_methods_check
  check (pay_methods is null or pay_methods <@ array['fpx', 'duitnow', 'card']);

/* The ways to pay switched on: Settings' list, all three where none is set. */
create or replace function public.pos_methods_on()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select s.pay_methods from public.bukku_settings s where s.id = 1), array['fpx', 'duitnow', 'card'])
$$;
revoke all on function public.pos_methods_on() from public, anon, authenticated;
grant execute on function public.pos_methods_on() to service_role;

create or replace function public.pos_methods()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_team() then jsonb_build_object('methods', to_jsonb(public.pos_methods_on())) else '{}'::jsonb end
$$;
revoke all on function public.pos_methods() from public, anon;
grant execute on function public.pos_methods() to authenticated;

/* Settings › Accounting › Payment methods: the ways to pay switched on. */
create or replace function public.pos_methods_set(p_methods text[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_was text[] := public.pos_methods_on();
  v_new text[];
  v_w   jsonb := '{"fpx": "FPX", "duitnow": "DuitNow QR", "card": "Card and Apple Pay"}'::jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_new from unnest(coalesce(p_methods, '{}')) m;
  if cardinality(v_new) = 0 then return jsonb_build_object('error', 'bad-methods'); end if;
  if not (v_new <@ array['fpx', 'duitnow', 'card']) then return jsonb_build_object('error', 'bad-request'); end if;
  if v_new @> v_was and v_was @> v_new then return jsonb_build_object('ok', true); end if;
  insert into public.bukku_settings (id, pay_methods, set_by, set_at) values (1, v_new, me.id, now())
  on conflict (id) do update set pay_methods = excluded.pay_methods, set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Bukku', 'Payment methods: '
    || (select string_agg(v_w ->> m, ', ' order by m) from unnest(v_was) m) || ' → '
    || (select string_agg(v_w ->> m, ', ' order by m) from unnest(v_new) m));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_methods_set(text[]) from public, anon;
grant execute on function public.pos_methods_set(text[]) to authenticated;

/* HitPay refused a way to pay (pay-create, the service role's): switched
   off until an admin switches it on again in Settings. */
create or replace function public.pos_method_refused(p_method text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_was text[] := public.pos_methods_on();
  v_w   jsonb := '{"fpx": "FPX", "duitnow": "DuitNow QR", "card": "Card and Apple Pay"}'::jsonb;
begin
  if not (p_method = any (v_was)) then return jsonb_build_object('ok', true); end if;
  insert into public.bukku_settings (id, pay_methods, set_at) values (1, array_remove(v_was, p_method), now())
  on conflict (id) do update set pay_methods = excluded.pay_methods, set_at = excluded.set_at;
  insert into public.activity_log (actor, action, subject, detail)
  values ('HitPay', 'team.changed', 'Bukku', 'Payment methods: ' || (v_w ->> p_method) || ' turned off. HitPay did not accept it.');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_method_refused(text) from public, anon, authenticated;
grant execute on function public.pos_method_refused(text) to service_role;

create or replace function public.pos_open(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_mode  text := coalesce(p ->> 'mode', '');
  v_amt   numeric;
  v_cli   uuid;
  v_cname text;
  v_pname text := nullif(btrim(coalesce(p ->> 'name', '')), '');
  v_mail  text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  v_hours int;
  v_meth  text[];
  v_off   text;
  v_doc   public.bukku_docs;
  v_ref   text;
  v_id    uuid;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if v_mode not in ('invoice', 'custom') then return jsonb_build_object('error', 'bad-request'); end if;
  if v_pname is not null and length(v_pname) > 80 then return jsonb_build_object('error', 'too-long'); end if;
  if v_mail is not null and (length(v_mail) > 200 or v_mail !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$') then
    return jsonb_build_object('error', 'bad-email');
  end if;
  begin v_hours := (p ->> 'hours')::int; exception when others then v_hours := null; end;
  if v_hours is null or v_hours not in (24, 168, 720) then return jsonb_build_object('error', 'bad-expiry'); end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_meth
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'methods') = 'array' then p -> 'methods' else '[]'::jsonb end) m;
  if cardinality(v_meth) = 0 or not (v_meth <@ array['fpx', 'duitnow', 'card']) then
    return jsonb_build_object('error', 'bad-methods');
  end if;
  /* Only a way to pay switched on in Settings (HitPay refused the rest). */
  select m into v_off from unnest(v_meth) m where not (m = any (public.pos_methods_on())) order by m limit 1;
  if v_off is not null then return jsonb_build_object('error', 'method-off', 'method', v_off); end if;

  if v_mode = 'invoice' then
    begin
      select * into v_doc from public.bukku_docs d
       where d.kind = 'invoice' and d.doc_id = (p ->> 'invoice')::bigint;
    exception when others then v_doc := null;
    end;
    if v_doc.doc_id is null or v_doc.gone or v_doc.balance <= 0 then return jsonb_build_object('error', 'not-open'); end if;
    if upper(v_doc.currency) <> 'MYR' then return jsonb_build_object('error', 'currency'); end if;
    select b.record_id into v_cli from public.bukku_links b where b.kind = 'client' and b.contact_id = v_doc.contact_id limit 1;
    if v_cli is not null and not public.client_seen(v_cli, 'view') then return jsonb_build_object('error', 'denied'); end if;
    if v_cli is null and not public.client_scope_free('view') then return jsonb_build_object('error', 'denied'); end if;
    if exists (select 1 from public.pos_payments x where x.invoice_doc_id = v_doc.doc_id
                 and public.pos_state(x) in ('creating', 'waiting', 'paid')
                 and not (x.status = 'creating' and x.created_at < now() - interval '10 minutes')) then
      return jsonb_build_object('error', 'busy');
    end if;
    v_amt := v_doc.balance;
    v_cname := coalesce((select c.name from public.clients c where c.id = v_cli), v_doc.contact_name);
  else
    begin v_amt := round((p ->> 'amount')::numeric, 2); exception when others then v_amt := null; end;
    if v_amt is null or v_amt <> (p ->> 'amount')::numeric or v_amt < 1 or v_amt > 999999.99 then
      return jsonb_build_object('error', 'bad-amount');
    end if;
    if nullif(p ->> 'client', '') is not null then
      begin v_cli := (p ->> 'client')::uuid; exception when others then return jsonb_build_object('error', 'bad-request'); end;
      select c.name into v_cname from public.clients c where c.id = v_cli;
      if v_cname is null then return jsonb_build_object('error', 'not-found'); end if;
      if not public.client_seen(v_cli, 'view') then return jsonb_build_object('error', 'denied'); end if;
    end if;
  end if;

  v_ref := public.pos_ref_take();
  if v_ref is null then return jsonb_build_object('error', 'not-set-up'); end if;
  insert into public.pos_payments (ref, amount, currency, methods, client_id, client_name, payer_name, payer_email,
                                   invoice_doc_id, invoice_no, bukku_contact, hours, created_by, created_by_name)
  values (v_ref, v_amt, 'MYR', v_meth, v_cli, v_cname, v_pname, v_mail,
          v_doc.doc_id, v_doc.number, v_doc.contact_id, v_hours, me.id, me.name)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'ref', v_ref, 'amount', v_amt, 'currency', 'MYR',
    'methods', to_jsonb(v_meth), 'hours', v_hours, 'name', coalesce(v_pname, v_cname), 'email', v_mail,
    'invoice_no', v_doc.number, 'by', me.id);
end $$;
revoke all on function public.pos_open(jsonb) from public, anon;
grant execute on function public.pos_open(jsonb) to authenticated;

-- END OF POS PAYMENT METHODS -----------------------------------------------------
select public.functions_tidy();
