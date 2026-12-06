-- ===========================================================================
-- COMPANY ASSETS: THE TERMS' CONSENT LINE AND THE AUDIT'S FIVE FIXES (2026-12-06)
-- ===========================================================================
-- WHY: the user (QR, 2026-12-06) approved two changes to Company assets.
--   A. The asset terms' last line no longer says "and only with your
--      written consent": consent is taken where it matters, at Accept on a
--      damage report (the tick and the typed name, Employment Act 1955),
--      which stays. No colleague had acknowledged version 1 (0 rows in
--      `asset_terms_acks` on the live database at the release), so
--      version 1 is corrected in place, English and 中文, rather than a
--      version 2 asking everyone to acknowledge again. The correction runs
--      only while nobody has acknowledged version 1 and only on the old
--      words, so it is safe twice and leaves an acknowledged version alone.
--   B. The audit of 2026-12-05-assets-loans.sql and
--      2026-12-06-assets-release-2.sql:
--      1. `asset_report_pay_undo` put back the lines an older payment had
--         shrunk, over what a later payment had shrunk since: it now
--         undoes the report's latest payment alone (`not-latest`).
--      2. `asset_report_pay` ran before the colleague accepted: it now
--         refuses until they have (`not-accepted`); `asset_lines_make` and
--         the consent words in `asset_report_accept` read what is still
--         owed, the amount less any payment recorded.
--      3. `asset_lines_make` rounded the monthly figure, so RM 0.30 over 12
--         months made a last line below zero: each month is now cut to the
--         sen (`trunc`) and the last takes what is left, over no more
--         lines than sen owed (RM 0.05 over 12 months is 5 lines of RM
--         0.01, never a line of RM 0.00 the table refuses); `asset_wage_ok`
--         and the consent words split it the same way.
--      4. `asset_report_accept` locks the colleague's row before
--         `asset_wage_ok`, so two acceptances at once cannot both pass the
--         half-salary limit.
--      5. `scan_undo` reopened a returned loan on an item since assigned,
--         sent for repair, reported lost or disposed of: it now refuses
--         (`moved-on`) unless the item still reads Available.
-- LAYERS (DESIGN.md §7): content (layer 3, the terms are a template) and
--   the business chain (layer 4, a report's payments and deduction lines).
-- ORDER: pages first (the Record payment button hidden until accepted, Undo
--   on the latest payment alone, the two refusals said), then this file.
--   An old tab meets the refusals said as "Not saved. Please try again."
--   until it refreshes; nothing it writes is wrong in between.
-- SAFE TWICE: every function is `create or replace`; the template update
--   matches only the old words and only while version 1 has no
--   acknowledgement.
-- ROLLBACK: re-run each function's block from the file that made it before
--   (`asset_wage_ok`, `asset_lines_make`, `asset_report_accept`,
--   `asset_report_pay`, `asset_report_pay_undo` from
--   2026-12-06-assets-release-2.sql; `scan_undo` from
--   2026-12-05-assets-loans.sql), then `select public.functions_tidy();`.
--   The terms' words: the same update with the two strings swapped, run
--   while version 1 has no acknowledgement.
-- ===========================================================================

do $$
begin
  if not exists (select 1 from public.asset_terms_acks k where k.version = 1)
     and exists (select 1 from public.templates t where t.key = 'asset.terms' and t.version = 1
                   and (t.body like '%, and only with your written consent.%' or t.body like '%，惟须事先取得您的书面同意。%')) then
    alter table public.templates disable trigger templates_guard;
    update public.templates t
       set body = replace(replace(t.body, ', and only with your written consent.', '.'), '，惟须事先取得您的书面同意。', '。'),
           updated_at = now()
     where t.key = 'asset.terms' and t.version = 1
       and (t.body like '%, and only with your written consent.%' or t.body like '%，惟须事先取得您的书面同意。%');
    alter table public.templates enable trigger templates_guard;
  end if;
end $$;

create or replace function public.asset_wage_ok(p_member uuid, p_report uuid, p_from date, p_months int, p_amount numeric)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_each numeric := trunc(p_amount / p_months, 2);
  v_m date;
  v_w numeric;
  v_other numeric;
begin
  for i in 0 .. p_months - 1 loop
    v_m := (p_from + make_interval(months => i))::date;
    v_w := public.asset_wage(p_member, v_m);
    if v_w is null or v_w <= 0 then return 'no-salary'; end if;
    select coalesce(sum(p.amount), 0) into v_other from public.asset_payments p
     where p.member_id = p_member and p.kind = 'salary' and p.month = v_m and p.report_id is distinct from p_report;
    if (v_other + (case when i = p_months - 1 then p_amount - v_each * (p_months - 1) else v_each end)) > v_w * 0.5 then
      return 'over-limit';
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.asset_wage_ok(uuid, uuid, date, int, numeric) from public, anon, authenticated;

create or replace function public.asset_lines_make(r public.asset_reports)
returns int language plpgsql volatile security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_owed numeric := r.amount - coalesce((select sum(p.amount) from public.asset_payments p
                                           where p.report_id = r.id and p.kind = 'payment' and p.done_at is not null), 0);
  v_n int := least(r.months, (v_owed * 100)::int);
  v_each numeric;
begin
  if v_n <= 0 then return 0; end if;
  v_each := trunc(v_owed / v_n, 2);
  for i in 0 .. v_n - 1 loop
    insert into public.asset_payments (report_id, member_id, kind, month, n, of_n, amount)
    values (r.id, r.member_id, 'salary', (v_from + make_interval(months => i))::date, i + 1, v_n,
            case when i = v_n - 1 then v_owed - v_each * (v_n - 1) else v_each end);
  end loop;
  return v_n;
end $$;
revoke all on function public.asset_lines_make(public.asset_reports) from public, anon, authenticated;

create or replace function public.asset_report_accept(p_id uuid, p_agree boolean, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  me public.team_members;
  r public.asset_reports;
  a public.assets;
  v_name text := btrim(coalesce(p_name, ''));
  v_words text;
  v_why text;
  v_owed numeric;
  v_n int;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  g := public.mine_gate('assets');
  if g is not null then return g; end if;
  me := public.ops_me();
  select * into r from public.asset_reports x where x.id = p_id for update;
  if r.id is null or r.member_id is distinct from me.id then return jsonb_build_object('error', 'not-found'); end if;
  if r.decided_at is null or coalesce(r.amount, 0) = 0 then return jsonb_build_object('error', 'not-decided'); end if;
  if r.accepted_at is not null then return jsonb_build_object('ok', true, 'same', true); end if;
  if not coalesce(p_agree, false) then return jsonb_build_object('error', 'agree-needed'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 160 then return jsonb_build_object('error', 'name-needed'); end if;
  v_owed := r.amount - coalesce((select sum(p.amount) from public.asset_payments p
                                  where p.report_id = r.id and p.kind = 'payment' and p.done_at is not null), 0);
  v_n := greatest(1, least(r.months, (v_owed * 100)::int));
  if r.how = 'salary' and v_owed > 0 then
    perform 1 from public.team_members t where t.id = r.member_id for update;
    v_why := public.asset_wage_ok(r.member_id, r.id, (date_trunc('month', v_today) + interval '1 month')::date, v_n, v_owed);
    if v_why is not null then return jsonb_build_object('error', v_why); end if;
  end if;
  v_words := case when r.how = 'salary'
    then 'I agree to RM ' || to_char(trunc(v_owed / v_n, 2), 'FM999,999,990.00') || ' being deducted from my salary each month until RM ' ||
         to_char(v_owed, 'FM999,999,990.00') || ' is paid.'
    else 'I agree to pay RM ' || to_char(v_owed, 'FM999,999,990.00') || ' in one payment.' end;
  update public.asset_reports set accepted_at = now(), consent_name = v_name, consent_words = v_words, updated_at = now()
   where id = r.id returning * into r;
  if r.how = 'salary' then perform public.asset_lines_make(r); end if;
  update public.ops_notifications set read_at = coalesce(read_at, now()) where dedupe_key like 'asset.decided:' || r.id::text || '%';
  select * into a from public.assets x where x.id = r.asset_id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.accepted', r.ref, 'Decision accepted: ' || v_words || ' Signed ' || v_name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_accept(uuid, boolean, text) from public, anon;
grant execute on function public.asset_report_accept(uuid, boolean, text) to authenticated;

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
  values (me.name, 'asset.paid', r.ref, 'Payment of RM ' || to_char(p_amount, 'FM999,999,990.00') || ' recorded');
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;
revoke all on function public.asset_report_pay(uuid, numeric, date, text) from public, anon;
grant execute on function public.asset_report_pay(uuid, numeric, date, text) to authenticated;

create or replace function public.asset_report_pay_undo(p_line uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  p public.asset_payments;
  r public.asset_reports;
  x jsonb;
begin
  if me.id is null or not public.assets_may('work') then return jsonb_build_object('error', 'denied'); end if;
  select * into p from public.asset_payments y where y.id = p_line and y.kind = 'payment' for update;
  if p.id is null then return jsonb_build_object('error', 'not-found'); end if;
  select * into r from public.asset_reports y where y.id = p.report_id for update;
  if exists (select 1 from public.asset_payments y where y.report_id = r.id and y.kind = 'payment' and y.id <> p.id
              and (y.created_at, y.id) > (p.created_at, p.id)) then
    return jsonb_build_object('error', 'not-latest');
  end if;
  for x in select * from jsonb_array_elements(coalesce(p.adjusted, '[]'::jsonb)) loop
    if exists (select 1 from public.asset_payments y where y.id = (x->>'id')::uuid and y.done_at is not null) then
      return jsonb_build_object('error', 'moved-on');
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p.adjusted, '[]'::jsonb)) loop
    insert into public.asset_payments (id, report_id, member_id, kind, month, n, of_n, amount)
    values ((x->>'id')::uuid, r.id, r.member_id, 'salary', (x->>'month')::date, (x->>'n')::int, (x->>'of_n')::int, (x->>'amount')::numeric)
    on conflict (id) do update set amount = excluded.amount;
  end loop;
  delete from public.asset_payments where id = p.id;
  update public.asset_reports set updated_at = now() where id = r.id;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'asset.paid', r.ref, 'Payment of RM ' || to_char(p.amount, 'FM999,999,990.00') || ' undone');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asset_report_pay_undo(uuid) from public, anon;
grant execute on function public.asset_report_pay_undo(uuid) to authenticated;

create or replace function public.scan_undo(p_kind text, p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.scan_me();
  v_id uuid;
  l public.asset_loans;
  a public.assets;
  v_loans uuid[] := '{}';
begin
  if me.id is null then return jsonb_build_object('error', 'denied'); end if;
  if coalesce(p_kind, '') not in ('take', 'return') then return jsonb_build_object('error', 'bad-request'); end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 100 then return jsonb_build_object('error', 'bad-request'); end if;
  /* Every item is checked before any is changed: all or none. */
  for v_id in select distinct x from unnest(p_ids) x where x is not null loop
    select * into a from public.assets x where x.id = v_id for update;
    if a.id is null then continue; end if;
    if p_kind = 'take' then
      select * into l from public.asset_loans x
       where x.asset_id = a.id and x.back_at is null and x.out_to = me.id and x.out_at > now() - interval '15 minutes';
      if l.id is null then return jsonb_build_object('error', 'moved-on', 'ref', a.ref); end if;
    else
      select * into l from public.asset_loans x
       where x.asset_id = a.id and x.back_at is not null and x.returned_by = me.id and x.back_at > now() - interval '15 minutes'
       order by x.back_at desc limit 1;
      if l.id is null or exists (select 1 from public.asset_loans x where x.asset_id = a.id and x.out_at > l.out_at)
         or public.asset_json(a.id) ->> 'state' <> 'available' then
        return jsonb_build_object('error', 'moved-on', 'ref', a.ref);
      end if;
    end if;
    v_loans := v_loans || l.id;
  end loop;
  for l in select * from public.asset_loans x where x.id = any(v_loans) loop
    select * into a from public.assets x where x.id = l.asset_id;
    if p_kind = 'take' then
      delete from public.asset_loans where id = l.id;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'asset.loan_undone', a.ref, a.name || ': taken out by ' || me.name || ', undone');
    else
      update public.asset_loans set back_at = null, returned_by = null, returned_by_name = null, back_how = null where id = l.id;
      insert into public.activity_log (actor, action, subject, detail)
      values (me.name, 'asset.loan_undone', a.ref, a.name || ': returned by ' || me.name || ', undone');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'undone', cardinality(v_loans));
end $$;
revoke all on function public.scan_undo(text, uuid[]) from public, anon;
grant execute on function public.scan_undo(text, uuid[]) to authenticated;

select public.functions_tidy();
