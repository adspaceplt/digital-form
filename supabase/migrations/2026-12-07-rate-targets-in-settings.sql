-- ===========================================================================
-- RATE TARGETS IN PERFORMANCE SETTINGS (2026-12-07)
-- ===========================================================================
-- WHY: QR's sweep, Saved settings = every display (6 Dec 2026), E4, QR's
-- choice (yes): the five rates' targets behind a month's suggested scores
-- (on-time posting 95%, timeline adherence 90%, client satisfaction 90%,
-- budget pacing variance 10% or under, response within SLA 90%) were typed
-- in `perf_calc` and the review page. They become Performance settings,
-- effective from a quarter as every other figure there, seeded with
-- today's values so no month's suggestion moves.
-- LAYERS (DESIGN.md §7): business figures (`perf_settings`), read by
-- `perf_calc` and drawn by the review page from its answer (`targets`).
-- WHAT IT CHANGES
--   * `perf_settings`: `target_posting` 95, `target_timeline` 90,
--     `target_satisfaction` 90, `target_pacing` 10, `target_sla` 90, from
--     2026-07-01, seeded once a key.
--   * `perf_settings_set`: takes the five, each 1 to 100.
--   * `perf_calc`: bands each rate on the month's target; budget pacing is
--     amber within twice its target (20 today, as before); the answer
--     carries `targets`. A final month keeps the result it was given.
-- ORDER: this file, then the pages (an older page ignores `targets` and
--   never sends the new keys).
-- SAFE TO RUN TWICE: seeds guarded by `not exists`; create or replace.
-- ROLLBACK: run `perf_settings_set` and `perf_calc` as schema.sql stood
--   before this file (perf_settings_set: RECOGNITION,
--   2026-11-22-recognition.sql; perf_calc: SAVED SETTINGS READ,
--   2026-12-07-saved-settings-read.sql), then
--   delete from public.perf_settings where key like 'target\_%';
-- ===========================================================================

insert into public.perf_settings (key, from_period, value)
select k.key, date '2026-07-01', k.value
  from (values ('target_posting', 95), ('target_timeline', 90), ('target_satisfaction', 90),
               ('target_pacing', 10), ('target_sla', 90)) k(key, value)
 where not exists (select 1 from public.perf_settings s where s.key = k.key);

create or replace function public.perf_settings_set(p_token text, p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_err text; v_me public.team_members; v_from date; v_k text; v_v numeric; v_was numeric;
  v_changed jsonb := '[]'::jsonb;
  v_keys constant text[] := array['prize_individual', 'prize_department', 'prize_department_min_total',
    'flex_team_share', 'flex_member_min', 'bonus_pool_revenue',
    'bonus_pool_profit_pct', 'trip_revenue', 'bonus_months_b', 'units_a', 'units_b', 'units_c', 'commission_min',
    'grade_a', 'grade_b', 'grade_c', 'grade_d', 'ded_l1', 'ded_l2', 'ded_l3', 'ded_l4', 'ded_repeat', 'ded_late',
    'ded_cap', 'dispute_days', 'remind_before_days', 'remind_again_days', 'ded_vic',
    'rec_points', 'rec_cap', 'rec_confirm',
    'target_posting', 'target_timeline', 'target_satisfaction', 'target_pacing', 'target_sla'];
  v_a numeric; v_b numeric; v_c numeric; v_d numeric;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if not public.perf_is_admin() then return jsonb_build_object('error', 'admin-only'); end if;
  v_me := public.ops_me();
  v_from := date_trunc('quarter', p_from)::date;
  if v_from is null or v_from < date '2026-07-01' then return jsonb_build_object('error', 'before-first'); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  if exists (select 1 from public.perf_rewards r
              where (r.kind = 'quarter' and r.period >= v_from)
                 or (r.kind = 'period' and (r.period + interval '6 months')::date > v_from)) then
    return jsonb_build_object('error', 'confirmed');
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if v_v < 0 or round(v_v, 2) <> v_v
       or (v_k in ('prize_individual', 'prize_department', 'bonus_pool_revenue', 'trip_revenue') and v_v >= 1e9)
       or (v_k in ('prize_department_min_total', 'flex_team_share', 'flex_member_min',
                   'bonus_pool_profit_pct', 'commission_min', 'grade_a', 'grade_b', 'grade_c', 'grade_d',
                   'ded_l1', 'ded_l2', 'ded_l3', 'ded_l4', 'ded_repeat', 'ded_late', 'ded_cap',
                   'rec_points', 'rec_cap') and v_v > 100)
       or (v_k = 'rec_confirm' and v_v not in (0, 1))
       or (v_k in ('target_posting', 'target_timeline', 'target_satisfaction', 'target_pacing', 'target_sla')
           and (v_v < 1 or v_v > 100))
       or (v_k = 'dispute_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('remind_before_days', 'remind_again_days') and (v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'bonus_months_b' and (v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'ded_vic' and (v_v < 1 or v_v > 10))
       or (v_k in ('units_a', 'units_b', 'units_c') and v_v > 10) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  -- The grade bands stay in order from the quarter on: A above B above C above D.
  v_a := coalesce((p_values ->> 'grade_a')::numeric, public.perf_setting('grade_a', v_from));
  v_b := coalesce((p_values ->> 'grade_b')::numeric, public.perf_setting('grade_b', v_from));
  v_c := coalesce((p_values ->> 'grade_c')::numeric, public.perf_setting('grade_c', v_from));
  v_d := coalesce((p_values ->> 'grade_d')::numeric, public.perf_setting('grade_d', v_from));
  if not (v_a > v_b and v_b > v_c and v_c > v_d and v_d > 0) then
    return jsonb_build_object('error', 'bad-order');
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.perf_setting(v_k, v_from);
    if v_was is distinct from v_v then
      insert into public.perf_settings (key, from_period, value, set_by, set_at)
      values (v_k, v_from, v_v, v_me.id, now())
      on conflict (key, from_period) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      v_changed := v_changed || jsonb_build_array(jsonb_build_object('key', v_k, 'from', v_was, 'to', v_v));
    end if;
  end loop;
  if jsonb_array_length(v_changed) > 0 then
    perform public.perf_log(null, null, 'settings_set', jsonb_build_object('from_period', v_from,
      'word', public.perf_quarter_word(v_from), 'changed', v_changed));
  end if;
  return public.perf_settings_read(p_token);
end $$;
revoke all on function public.perf_settings_set(text, date, jsonb) from public, anon, authenticated;
grant execute on function public.perf_settings_set(text, date, jsonb) to authenticated;

create or replace function public.perf_calc(r public.perf_reviews)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  base numeric; raw_ded numeric; ded numeric; fin numeric; l3 boolean; l4 boolean;
  g text; cap integer; rk integer; prev public.perf_reviews; prev_g text; ok boolean;
  complete boolean; path text; ads boolean; bd text; bc text; bm text;
  rank_of constant text := 'ABCDE';
  v_cap numeric;
  v_rpts numeric; v_rcap numeric; v_rn integer; raw_rec numeric; rec numeric;
  v_tg jsonb;
begin
  if r.status = 'final' and r.result is not null then return r.result; end if;
  complete := r.s_output is not null and r.s_accuracy is not null and r.s_delivery is not null
          and r.s_client is not null and r.s_comms is not null and r.s_initiative is not null;
  base := coalesce(r.s_output, 0) + coalesce(r.s_accuracy, 0) + coalesce(r.s_delivery, 0)
        + coalesce(r.s_client, 0) + coalesce(r.s_comms, 0) + coalesce(r.s_initiative, 0);
  /* Each issue's points exactly as the settings give them (two decimals,
     times the VIC multiplier), the month's total rounded once, to the 0.1
     step the scores take, before the cap. */
  select round(coalesce(sum(public.perf_points_at(severity, repeated, late, vic, r.period)), 0), 1),
         coalesce(bool_or(severity = 3), false), coalesce(bool_or(severity = 4), false)
    into raw_ded, l3, l4
    from public.perf_breaches
   where team_member_id = r.team_member_id and period = r.period and voided_at is null;
  v_cap := public.perf_setting('ded_cap', r.period);
  ded := greatest(raw_ded, -v_cap);
  /* Recognitions (2026-11-22): each confirmed one counted in the month adds
     the month's points, held to its limit; a limit of 0 adds none. */
  v_rpts := coalesce(public.perf_setting('rec_points', r.period), 0);
  v_rcap := coalesce(public.perf_setting('rec_cap', r.period), 0);
  select count(*) into v_rn from public.perf_recognitions x
   where x.team_member_id = r.team_member_id and x.period = r.period and x.status = 'confirmed';
  raw_rec := round(v_rn * v_rpts, 1);
  rec := least(raw_rec, v_rcap);
  fin := greatest(0, least(100, base + ded + rec));
  g := public.perf_grade_at(fin, r.period);
  cap := case when l4 then 4 when l3 then 2 else 0 end;
  rk := greatest(position(g in rank_of), cap);
  g := substr(rank_of, rk, 1);

  select * into prev from public.perf_reviews
   where team_member_id = r.team_member_id and period = (r.period - interval '1 month')::date
     and status <> 'draft';
  if prev.id is not null then
    prev_g := (public.perf_calc(prev)) ->> 'grade';
  end if;
  ok := (g in ('A', 'B') or (g = 'C' and prev_g is distinct from 'C')) and not l3 and not l4;
  path := case when g = 'E' or l3 or l4 then 'accountability' when g = 'D' then 'development' end;

  ads := coalesce((select runs_ads from public.perf_people where team_member_id = r.team_member_id), false);
  /* The rates' targets are the month's Performance settings (2026-12-07,
     QR's E4): budget pacing is a variance, lower is better, amber within
     twice its target. */
  v_tg := jsonb_build_object('posting', public.perf_setting('target_posting', r.period),
                             'timeline', public.perf_setting('target_timeline', r.period),
                             'satisfaction', public.perf_setting('target_satisfaction', r.period),
                             'pacing', public.perf_setting('target_pacing', r.period),
                             'sla', public.perf_setting('target_sla', r.period));
  bd := (select b from unnest(array[public.perf_band(r.r_posting, (v_tg ->> 'posting')::numeric),
                                    public.perf_band(r.r_timeline, (v_tg ->> 'timeline')::numeric)]) b
          where b is not null order by position(b in 'green amber red') desc limit 1);
  bc := (select b from unnest(array[public.perf_band(r.r_satisfaction, (v_tg ->> 'satisfaction')::numeric),
                                    case when ads and r.r_pacing is not null then
                                      case when r.r_pacing <= (v_tg ->> 'pacing')::numeric then 'green'
                                           when r.r_pacing <= (v_tg ->> 'pacing')::numeric * 2 then 'amber' else 'red' end end]) b
          where b is not null order by position(b in 'green amber red') desc limit 1);
  bm := public.perf_band(r.r_sla, (v_tg ->> 'sla')::numeric);

  return jsonb_build_object(
    'complete', complete, 'base', base, 'deduction', ded, 'deduction_raw', raw_ded,
    'recognition', rec, 'recognition_raw', raw_rec, 'recognitions', v_rn,
    'rec_points', v_rpts, 'rec_cap', v_rcap,
    'final', fin, 'cap', v_cap,
    'points', jsonb_build_object('1', public.perf_setting('ded_l1', r.period), '2', public.perf_setting('ded_l2', r.period),
                                 '3', public.perf_setting('ded_l3', r.period), '4', public.perf_setting('ded_l4', r.period),
                                 'repeat', public.perf_setting('ded_repeat', r.period), 'late', public.perf_setting('ded_late', r.period),
                                 'vic', public.perf_setting('ded_vic', r.period)),
    'raw_grade', public.perf_grade_at(fin, r.period), 'grade', g,
    'bands', jsonb_build_object('A', public.perf_setting('grade_a', r.period), 'B', public.perf_setting('grade_b', r.period),
                                'C', public.perf_setting('grade_c', r.period), 'D', public.perf_setting('grade_d', r.period)),
    'targets', v_tg,
    'grade_word', public.perf_grade_word(g),
    'capped', case when rk > position(public.perf_grade_at(fin, r.period) in rank_of) then (case when l4 then 'D' else 'B' end) end,
    'l3', l3, 'l4', l4, 'review', l4,
    'eligible', ok, 'previous_grade', prev_g,
    'path', path,
    'suggested', jsonb_build_object(
      'delivery', case bd when 'green' then 15 when 'amber' then 12 when 'red' then 7.5 end,
      'delivery_band', bd,
      'client', case bc when 'green' then 20 when 'amber' then 16 when 'red' then 10 end,
      'client_band', bc,
      'comms', case bm when 'green' then 15 when 'amber' then 12 when 'red' then 7.5 end,
      'comms_band', bm));
end $$;
revoke all on function public.perf_calc(public.perf_reviews) from public, anon, authenticated;

select public.functions_tidy();
