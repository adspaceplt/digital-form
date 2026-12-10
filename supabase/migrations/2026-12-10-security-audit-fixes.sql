-- SECURITY AUDIT 10 DEC (2026-12-10): seven fixes from the audit of 10 Dec
--
-- WHY (QR's go, 10 Dec): an audit of the releases since 24 Nov found two
-- medium and five low findings, all reachable only by a signed-in colleague
-- or by a candidate holding their own link. QR approved fixing every one.
--
-- WHAT:
--   * Assets: a damage report is recommended, decided and paid, and its
--     deduction lines ticked, only by someone other than the colleague it is
--     about (`own-report`: asset_report_recommend, asset_report_decide,
--     asset_report_pay, asset_deduction_done).
--   * Assets: a colleague's own report takes only files they added to that
--     asset themselves, on no report, repair or disposal yet
--     (`bad-file`: asset_report_mine).
--   * /pos: a link naming no client is read or acted on only by a colleague
--     who sees every client, as pos_open asks at its making (`pos_seen`:
--     pos_cancel, pos_get, pos_payer_email, pos_check, pos_list,
--     pos_remove).
--   * Voice screening: a screening's calls stop at its own cap
--     (`hiring_screens.call_cap`, 6; `tries-used`: voice_start); a
--     question once served (`hiring_screens.asked_at`, stamped by
--     voice_tool's next_question) closes written answers (`asked`:
--     voice_start); the candidate's page reads both (careers_screen_of
--     `asked`, `used`) and draws neither act the database would refuse.
--
-- ORDER: pages first (js/voice.js and js/assets.js say the new refusals),
-- then this file. An old open tab meets each refusal as its page's general
-- "Not saved" line until it reloads; nothing is half written. No edge
-- function changes. Safe to run twice.
--
-- ROLLBACK: restore the 14 functions from supabase/schema.sql as it stood
-- before this release (git show <the commit before this release>:supabase/schema.sql),
-- then:
--   drop function if exists public.pos_seen(uuid);
--   alter table public.hiring_screens drop constraint if exists hiring_screens_call_cap_check;
--   alter table public.hiring_screens drop column if exists call_cap;
--   alter table public.hiring_screens drop column if exists asked_at;

alter table public.hiring_screens add column if not exists asked_at timestamptz;
alter table public.hiring_screens add column if not exists call_cap int not null default 6;
alter table public.hiring_screens drop constraint if exists hiring_screens_call_cap_check;
alter table public.hiring_screens add constraint hiring_screens_call_cap_check check (call_cap between 1 and 50);
comment on column public.hiring_screens.asked_at is 'When the interviewer first served a question; from then no written answers.';
comment on column public.hiring_screens.call_cap is 'The calls this screening may start at most (voice_start tries-used).';

create or replace function public.asset_report_recommend(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  r public.asset_reports;
  c jsonb;
  a public.assets;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* A report is settled by someone other than the colleague it is about
     (security audit, 10 Dec 2026). */
  if r.member_id = me.id then return jsonb_build_object('error', 'own-report'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set rec_outcome = c->>'outcome', rec_cause = c->>'cause', rec_cost = (c->>'cost')::numeric, rec_pct = (c->>'pct')::numeric,
         rec_amount = (c->>'amount')::numeric, rec_how = c->>'how', rec_months = (c->>'months')::int, rec_note = c->>'note',
         rec_by = me.name, rec_by_id = me.id, rec_at = now(), updated_at = now()
   where id = r.id;
  select * into a from public.assets x where x.id = r.asset_id;
  perform public.asset_staff_tell('manage', 'asset.recommended', 'Decide: ' || a.name, r.ref || ' · HR recommends · ' || r.member_name,
    'https://' || public.agency('portal_domain') || '/admin/?s=team&tab=assets&report=' || r.id::text,
    'asset.recommended:' || r.id::text || ':' || extract(epoch from now())::bigint::text, me.id);
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.reported:' || r.id::text || '%' or dedupe_key like 'asset.disputed:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.recommended', r.ref, public.asset_decision_word(c));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_recommend(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_report_recommend(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.asset_report_decide(p_id uuid, p_values jsonb, p_expected timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  c jsonb;
  a public.assets;
  v_days int := public.app_setting_must('asset_dispute_days', null)::int;
begin
  if me.id is null or not public.allowed('team.assets', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* A report is settled by someone other than the colleague it is about
     (security audit, 10 Dec 2026). */
  if r.member_id = me.id then return jsonb_build_object('error', 'own-report'); end if;
  if p_expected is not null and r.updated_at is distinct from p_expected then
    return jsonb_build_object('error', 'stale', 'row', public.asset_report_json(r, true));
  end if;
  if r.decided_at is not null then return jsonb_build_object('error', 'decided'); end if;
  if public.app_setting_must('asset_decide_two', null) = 1 and r.rec_at is null then
    return jsonb_build_object('error', 'not-recommended');
  end if;
  c := public.asset_decision_check(r, p_values);
  if c ? 'error' then return c; end if;
  update public.asset_reports
     set outcome = c->>'outcome', cause = c->>'cause', cost = (c->>'cost')::numeric, pct = (c->>'pct')::numeric,
         amount = (c->>'amount')::numeric, how = c->>'how', months = (c->>'months')::int, note = c->>'note',
         decided_by = me.name, decided_by_id = me.id, decided_at = now(), window_days = v_days, updated_at = now()
   where id = r.id returning * into r;
  select * into a from public.assets x where x.id = r.asset_id;
  if r.member_id is not null then
    insert into public.ops_notifications (team_member_id, kind, title, body, link, dedupe_key)
    values (r.member_id, 'asset.decided', 'Decision: ' || a.name,
            case when r.amount > 0 then 'You pay ' || public.agency('currency_sign') || ' ' || to_char(r.amount, 'FM999,999,990.00') || '. Accept or dispute by ' ||
                   public.register_day(v_today + v_days) || '.'
                 else public.asset_decision_word(c) || '.' end,
            'https://' || public.agency('portal_domain') || '/admin/?s=mine&view=assets', 'asset.decided:' || r.id::text || ':' || extract(epoch from r.decided_at)::bigint::text)
    on conflict (dedupe_key) do nothing;
  end if;
  update public.ops_notifications set read_at = coalesce(read_at, now())
   where dedupe_key like 'asset.recommended:' || r.id::text || '%' or dedupe_key like 'asset.reported:' || r.id::text || '%';
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.decided', r.ref, public.asset_decision_word(c) ||
          case when r.rec_at is null then '' when (r.outcome, r.cause, r.cost, r.pct, r.amount, r.how, r.months) is not distinct from
            (r.rec_outcome, r.rec_cause, r.rec_cost, r.rec_pct, r.rec_amount, r.rec_how, r.rec_months) then ', as HR recommended' else ', changed from HR''s recommendation' end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_decide(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.asset_report_decide(uuid, jsonb, timestamptz) to authenticated;

create or replace function public.asset_report_pay(p_id uuid, p_amount numeric, p_on date, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  r public.asset_reports;
  v jsonb;
  p public.asset_payments;
  v_left numeric;
  v_adj jsonb := '[]'::jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  x record;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into r from public.asset_reports y where y.id = p_id for update;
  if r.id is null then return jsonb_build_object('error', 'not-found'); end if;
  /* A report is settled by someone other than the colleague it is about
     (security audit, 10 Dec 2026). */
  if r.member_id = me.id then return jsonb_build_object('error', 'own-report'); end if;
  v := public.asset_report_json(r, false);
  if r.decided_at is null or coalesce(r.amount, 0) = 0 then return jsonb_build_object('error', 'not-decided'); end if;
  if r.accepted_at is null then return jsonb_build_object('error', 'not-accepted'); end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount or p_amount > (v->>'owed')::numeric then
    return jsonb_build_object('error', 'bad-amount', 'owed', (v->>'owed')::numeric);
  end if;
  if p_on is null or p_on > v_today or p_on < (r.decided_at at time zone public.agency_tz())::date - 30 then return jsonb_build_object('error', 'bad-date'); end if;
  if char_length(coalesce(v_note, '')) > 500 then return jsonb_build_object('error', 'too-long', 'field', 'note', 'max', 500); end if;
  v_left := p_amount;
  for x in select * from public.asset_payments y where y.report_id = r.id and y.kind = 'salary' and y.done_at is null
            order by y.month desc for update loop
    exit when v_left <= 0;
    v_adj := v_adj || jsonb_build_array(jsonb_build_object('id', x.id, 'month', x.month, 'n', x.n, 'of_n', x.of_n, 'amount', x.amount));
    if x.amount <= v_left then
      delete from public.asset_payments where id = x.id;
      v_left := v_left - x.amount;
    else
      update public.asset_payments set amount = x.amount - v_left where id = x.id;
      v_left := 0;
    end if;
  end loop;
  insert into public.asset_payments (report_id, member_id, kind, amount, paid_on, note, adjusted, done_at, done_by, done_by_id)
  values (r.id, r.member_id, 'payment', p_amount, p_on, v_note, v_adj, now(), me.name, me.id)
  returning * into p;
  update public.asset_reports set updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.paid', r.ref, 'Payment of ' || public.agency('currency_sign') || ' ' || to_char(p_amount, 'FM999,999,990.00') || ' recorded');
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;
revoke all on function public.asset_report_pay(uuid, numeric, date, text) from public, anon;
grant execute on function public.asset_report_pay(uuid, numeric, date, text) to authenticated;

create or replace function public.asset_deduction_done(p_ids uuid[], p_done boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  n int;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then return jsonb_build_object('error', 'bad-request'); end if;
  /* A colleague never ticks the lines of a report about themselves. */
  if exists (select 1 from public.asset_payments y join public.asset_reports r on r.id = y.report_id
              where y.id = any(p_ids) and r.member_id = me.id) then
    return jsonb_build_object('error', 'own-report');
  end if;
  update public.asset_payments
     set done_at = case when p_done then now() end, done_by = case when p_done then me.name end, done_by_id = case when p_done then me.id end
   where id = any(p_ids) and kind = 'salary' and (done_at is not null) is distinct from coalesce(p_done, false);
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (me.name, 'asset.deducted', 'Deductions', n || case when n = 1 then ' line' else ' lines' end ||
            case when p_done then ' marked as deducted' else ' unmarked' end);
  end if;
  return jsonb_build_object('ok', true, 'changed', n);
end $$;
revoke all on function public.asset_deduction_done(uuid[], boolean) from public, anon;
grant execute on function public.asset_deduction_done(uuid[], boolean) to authenticated;

create or replace function public.asset_report_mine(p_asset uuid, p_kind text, p_on date, p_what text, p_files uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  v_hold uuid;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select h.id into v_hold from public.asset_assignments h where h.asset_id = p_asset and h.member_id = me.id and h.returned_on is null;
  if v_hold is null and not exists (select 1 from public.asset_loans l where l.asset_id = p_asset and l.out_to = me.id and l.back_at is null) then
    return jsonb_build_object('error', 'not-held');
  end if;
  /* Only files the colleague added to this asset themselves, on no report,
     repair or disposal yet (security audit, 10 Dec 2026). */
  if exists (select 1 from unnest(coalesce(p_files, '{}'::uuid[])) as w (fid)
              where not exists (select 1 from public.asset_files f
                                 where f.id = w.fid and f.asset_id = p_asset and f.made_by_id = me.id and f.removed_at is null
                                   and f.report_id is null and f.repair_id is null and f.disposal_id is null)) then
    return jsonb_build_object('error', 'bad-file');
  end if;
  return public.asset_report_make(me, p_asset, me.id, p_kind, p_on, p_what, p_files, v_hold);
end $$;
revoke all on function public.asset_report_mine(uuid, text, date, text, uuid[]) from public, anon;
grant execute on function public.asset_report_mine(uuid, text, date, text, uuid[]) to authenticated;

/* A /pos link in the caller's client scope: a client's link where the
   client is seen, a link naming no client only where every client is
   (security audit, 10 Dec 2026; pos_open asks the same at creation). */
create or replace function public.pos_seen(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_client is null then public.client_scope_free('view') else public.client_seen(p_client, 'view') end
$$;
revoke all on function public.pos_seen(uuid) from public, anon, authenticated;

create or replace function public.pos_cancel(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.pos_seen(x.client_id) then return jsonb_build_object('error', 'denied'); end if;
  if public.pos_state(x) <> 'waiting' then return jsonb_build_object('error', 'state', 'payment', public.pos_row(x)); end if;
  update public.pos_payments set status = 'cancelled', cancelled_at = now(), cancelled_by = me.id, url = null
   where id = p_id returning * into x;
  insert into public.activity_log (actor, actor_id, action, subject, detail, client_id)
  values (me.name, me.id, 'client.billing', coalesce(x.client_name, x.payer_name, 'Walk-in'),
          'Payment link ' || x.ref || ' cancelled', x.client_id);
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_cancel(uuid) from public, anon;
grant execute on function public.pos_cancel(uuid) to authenticated;

create or replace function public.pos_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  x public.pos_payments;
begin
  if not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into x from public.pos_payments where id = p_id and status <> 'creating';
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.pos_seen(x.client_id) then return jsonb_build_object('error', 'denied'); end if;
  return jsonb_build_object('ok', true, 'payment', public.pos_row(x));
end $$;
revoke all on function public.pos_get(uuid) from public, anon;
grant execute on function public.pos_get(uuid) to authenticated;

create or replace function public.pos_payer_email(p_id uuid, p_email text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  x  public.pos_payments;
  v  text := lower(btrim(coalesce(p_email, '')));
begin
  if me.id is null or not public.pos_may('work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v) > 200 or v !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$' then return jsonb_build_object('error', 'bad-email'); end if;
  select * into x from public.pos_payments where id = p_id for update;
  if x.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if not public.pos_seen(x.client_id) then return jsonb_build_object('error', 'denied'); end if;
  if public.pos_state(x) not in ('waiting', 'paid') then return jsonb_build_object('error', 'state'); end if;
  update public.pos_payments set payer_email = v where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pos_payer_email(uuid, text) from public, anon;
grant execute on function public.pos_payer_email(uuid, text) to authenticated;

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
  if not public.pos_seen(x.client_id) then return jsonb_build_object('error', 'denied'); end if;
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
  if not public.pos_seen(x.client_id) then return jsonb_build_object('error', 'denied'); end if;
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
        and (v_all or (x.client_id is not null and public.client_seen(x.client_id, 'view')))),
    'rows', coalesce((select jsonb_agg(public.pos_row(r) order by r.created_at desc) from (
      select x.* from public.pos_payments x
       where x.status <> 'creating' and x.removed_at is null and x.created_at >= v_from
         and (v_all or (x.client_id is not null and public.client_seen(x.client_id, 'view')))
         and (v_q = '' or lower(concat_ws(' ', x.ref, x.client_name, x.payer_name, x.payer_email, x.invoice_no, x.created_by_name)) like '%' || v_q || '%')
       order by x.created_at desc limit 500) r), '[]'::jsonb));
end $$;
revoke all on function public.pos_list(text, text) from public, anon;
grant execute on function public.pos_list(text, text) to authenticated;

create or replace function public.voice_start(p_key text, p_choice text, p_consent boolean default false,
                                              p_health boolean default false, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  c public.hiring_candidates; s public.hiring_screens; t public.templates; v_set jsonb;
  v_days int := public.app_setting_must('hiring_link_days', (now() at time zone public.agency_tz())::date)::int;
  v_limit int; v_cap int; v_agent text; v_rec boolean := public.voice_recording_live(); v_warm uuid;
begin
  if p_key is null or p_key !~ '^[a-z0-9]{8}$' then return jsonb_build_object('error', 'not-found'); end if;
  select * into c from public.hiring_candidates x where x.link_key = p_key and x.removed_at is null;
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
revoke all on function public.voice_start(text, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.voice_start(text, text, boolean, boolean, text) to service_role;

create or replace function public.voice_tool(p_token text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare s public.hiring_screens; v_set jsonb; n int; v_pos int; q jsonb; v_note text; v_rate int; v_warm jsonb; v_role text; v_wrap int;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then return jsonb_build_object('error', 'not-open'); end if;
  select * into s from public.hiring_screens x
   where x.token_hash = encode(digest(p_token, 'sha256'), 'hex') and x.state = 'calling' for update;
  if s.id is null then return jsonb_build_object('error', 'not-open'); end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  if p_action = 'get_screening' then
    /* The warm-up first: its steps and words, the role the candidate
       applied for (its title alone, from their application) in place of
       {position}, and its own minutes beside the answering time. */
    select t.body::jsonb into v_warm from public.templates t where t.id = s.warmup_id;
    select c.position into v_role from public.hiring_candidates c where c.id = s.candidate_id;
    return jsonb_build_object('ok', true,
      'warmup', case when v_warm is not null then jsonb_build_object(
        'steps', public.voice_warmup_fill(v_warm ->> 'steps', v_role),
        'words', public.voice_warmup_fill(v_warm ->> 'words', v_role),
        'minutes', (v_warm ->> 'minutes')::int) end,
      'opening', v_set ->> 'opening', 'rules', v_set ->> 'rules',
      'tone', nullif(v_set ->> 'tone', ''), 'of', n, 'limit_minutes', (v_set ->> 'limit')::int);
  elsif p_action = 'next_question' then
    select coalesce(max(a.position), 0) + 1 into v_pos from public.hiring_screen_answers a where a.screen_id = s.id;
    if v_pos > n then return jsonb_build_object('ok', true, 'done', true, 'of', n); end if;
    /* Time nearly up (2026-12-01): from Wrap up at seconds before the call's
       limit, counted from the call's start on the server's clock, no
       further question; each one left is recorded as not reached. */
    v_wrap := public.app_setting_must('voice_wrap_s', null)::int;
    if s.call_started_at is not null
       and now() >= s.call_started_at + make_interval(secs => greatest(coalesce(s.limit_s, 600) - v_wrap, 0)) then
      insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
      select s.id, x.o::int, x.q ->> 'q', null, null, 'unreached'
        from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)
       where x.o >= v_pos
      on conflict (screen_id, position) do nothing;
      return jsonb_build_object('ok', true, 'done', true, 'wrap', true, 'of', n);
    end if;
    /* A question served: from now the screening is answered by voice alone. */
    update public.hiring_screens set asked_at = coalesce(asked_at, now()) where id = s.id;
    q := v_set -> 'questions' -> (v_pos - 1);
    return jsonb_build_object('ok', true, 'done', false, 'position', v_pos, 'of', n,
      'question', q ->> 'q', 'follow_up', nullif(q ->> 'follow', ''), 'guidance', nullif(q ->> 'good', ''));
  elsif p_action = 'record_answer' then
    v_pos := case when jsonb_typeof(p_args -> 'position') = 'number' then (p_args ->> 'position')::numeric::int end;
    if v_pos is null or v_pos not between 1 and n then return jsonb_build_object('error', 'bad-position'); end if;
    v_note := left(btrim(coalesce(p_args ->> 'note', '')), 4000);
    v_rate := case when jsonb_typeof(p_args -> 'rating') = 'number' and (p_args ->> 'rating')::numeric between 1 and 5
                   then round((p_args ->> 'rating')::numeric)::int end;
    insert into public.hiring_screen_answers (screen_id, position, question, answer, rating, source)
    values (s.id, v_pos, v_set -> 'questions' -> (v_pos - 1) ->> 'q', nullif(v_note, ''), v_rate, 'voice')
    on conflict (screen_id, position) do update set answer = excluded.answer, rating = excluded.rating, source = excluded.source, updated_at = now();
    return jsonb_build_object('ok', true, 'position', v_pos, 'of', n);
  end if;
  return jsonb_build_object('error', 'bad-action');
end $$;
revoke all on function public.voice_tool(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.voice_tool(text, text, jsonb) to service_role;

create or replace function public.careers_screen_of(p_candidate uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.hiring_candidates; s public.hiring_screens; v_set jsonb; n int; v_state text;
begin
  select * into c from public.hiring_candidates x where x.id = p_candidate;
  if not coalesce(public.voice_candidate_live(c), false) then return null; end if;
  select * into s from public.hiring_screens x where x.candidate_id = c.id and x.state <> 'cancelled'
   order by (x.state in ('sent', 'calling', 'written', 'declined') and public.voice_screen_state(x) <> 'expired'
     and not exists (select 1 from public.hiring_screen_answers a where a.screen_id = x.id and a.source = 'written')) desc,
     x.sent_at desc limit 1;
  if s.id is null or (c.stage <> 'new' and public.voice_screen_state(s) = 'expired') then return null; end if;
  select t.body::jsonb into v_set from public.templates t where t.id = s.template_id;
  n := jsonb_array_length(v_set -> 'questions');
  v_state := case
    when public.voice_screen_state(s) = 'expired' then 'expired'
    when s.state = 'written' and exists (select 1 from public.hiring_screen_answers a where a.screen_id = s.id and a.source = 'written') then 'done'
    when s.state = 'written' then 'written'
    when s.state = 'done' then 'done'
    /* Declined the recording: the candidate may come back and consent
       until its Complete by (release 3). */
    when s.state = 'declined' then 'declined'
    /* A call open within its limit and two minutes is one the page left
       (a refresh, a closed tab): the call left is offered, as voice_start
       allows it; past that its result or the wait decides. */
    when s.state = 'calling' and s.call_started_at + make_interval(secs => coalesce(s.limit_s, 600) + 120) < now() then 'done'
    else 'open' end;
  return jsonb_strip_nulls(jsonb_build_object('state', v_state, 'of', n, 'minutes', (v_set ->> 'limit')::int,
    'again', case when v_state = 'open' and (s.drops > 0 or s.state = 'calling') then true end,
    'why', case when v_state = 'written' then s.written_why end,
    /* A technical fault, the candidate asked to try voice again (release
       3): never written answers by itself. */
    'trouble', case when v_state = 'open' then s.trouble end,
    /* A question already asked: no written answers; every call used: no
       further call (security audit, 10 Dec 2026). */
    'asked', case when v_state = 'open' and (s.asked_at is not null or exists (select 1 from public.hiring_screen_answers a
                   where a.screen_id = s.id and a.source = 'voice')) then true end,
    'used', case when v_state = 'open' and s.state <> 'calling' and s.calls >= s.call_cap then true end,
    /* The call is recorded once consent version 4 is live. */
    'record', case when v_state in ('open', 'declined') and public.voice_recording_live() then true end,
    'due_at', case when v_state in ('open', 'written', 'expired', 'declined') then s.due_at end,
    'written_minutes', case when v_state = 'written' then coalesce(s.written_limit_s / 60,
      public.app_setting_must('voice_written_minutes', null)::int) end,
    'ends_at', case when v_state = 'written' then s.written_started_at + make_interval(secs => s.written_limit_s) end,
    'questions', case when v_state = 'written' and s.written_started_at is not null then (select jsonb_agg(q ->> 'q' order by o)
      from jsonb_array_elements(v_set -> 'questions') with ordinality as x (q, o)) end));
end $$;
revoke all on function public.careers_screen_of(uuid) from public, anon, authenticated;

-- END OF SECURITY AUDIT 10 DEC ------------------------------------------------
select public.functions_tidy();
