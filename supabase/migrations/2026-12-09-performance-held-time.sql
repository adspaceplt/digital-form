-- ===========================================================================
-- PERFORMANCE ON HELD TIME (2026-12-09)
-- ===========================================================================
-- WHY: QR approved (9 Dec 2026) one rule for everyone, never by department:
-- each colleague is measured only on the time they held a task, read from
-- its owner rows (`ops_task_assignees` assigned_at to ended_at), strictly,
-- with no grace day and no exclusion. Before, every figure went to whoever
-- holds the task now, so a reviewer inherited a writer's late draft.
-- LAYERS (DESIGN.md §7): business chain (My Work feeds Performance, by task
-- and colleague id); business figures (`perf_settings`).
-- WHAT IT CHANGES
--   * `perf_settings`: `sla_internal_review_hours` 72 and
--     `sla_revision_hours` 48, from 2026-07-01, seeded once a key.
--   * `perf_settings_set`: takes the two, each a whole 1 to 720.
--   * `perf_ops_rate(member, month)`: the three My Work figures on held
--     time. On-time posting (`posting` due, on_time), timeline adherence
--     (`timeline` reached, met) and a new `sla` (visits, met): every visit
--     to an internal review or revision step that ended in the month,
--     charged to the owner holding it when it began, met within the step's
--     limit. A deadline nobody held on its day (a task entered after it) is
--     nobody's, answered as `timeline.left_out` for its first holder; a
--     colleague given a task past a deadline by its holder is measured on
--     passing it on within the step's limit. Client satisfaction is unchanged.
--   * Needs you today and the team's daily email (`morning_watch_detect`,
--     restated from ONE COPY PER SETTING, 2026-12-09-one-copy-per-setting.sql;
--     `morning_watch_kind_ok`, `team_mail_detect`, from REPORTS SENT BY THEIR
--     DUE DAY, 2026-12-09-reports-sent-by-due.sql): a post still
--     waiting on the client (client review or waiting) within
--     `watch_client_wait_before_post_days` (2, an app setting) working days
--     of its post day, or past it, is urgent for the task's person in charge
--     (kind `post_waiting`), leading, never cut by the seven.
--   * `app_settings_set` (restated from ONE COPY PER SETTING,
--     2026-12-09-one-copy-per-setting.sql): takes that setting, a whole 0 to 10,
--     filed as Morning watch, post waiting on the client from.
-- ORDER: this file, then the pages (an older page ignores `sla` and never
--   sends the two keys; an older Dashboard draws `post_waiting` with no
--   reason line and Open).
-- SAFE TO RUN TWICE: seeds guarded by `not exists`; create or replace.
-- ROLLBACK: run `perf_settings_set` as schema.sql stood before this file
--   (RATE TARGETS IN PERFORMANCE SETTINGS, 2026-12-07-rate-targets-in-settings.sql)
--   and `perf_ops_rate` as it stood (FEEDBACK SATISFACTION RATE,
--   2026-11-27-feedback-satisfaction-rate.sql), `morning_watch_kind_ok` and
--   `team_mail_detect` as 2026-12-09-reports-sent-by-due.sql left them,
--   `morning_watch_detect` and `app_settings_set` as
--   2026-12-09-one-copy-per-setting.sql left them, then
--   delete from public.app_settings where key = 'watch_client_wait_before_post_days';
--   delete from public.perf_settings where key in ('sla_internal_review_hours', 'sla_revision_hours');
-- ===========================================================================

insert into public.perf_settings (key, from_period, value)
select k.key, date '2026-07-01', k.value
  from (values ('sla_internal_review_hours', 72), ('sla_revision_hours', 48)) k(key, value)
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
    'target_posting', 'target_timeline', 'target_satisfaction', 'target_pacing', 'target_sla',
    'sla_internal_review_hours', 'sla_revision_hours'];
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
       or (v_k in ('sla_internal_review_hours', 'sla_revision_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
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

create or replace function public.perf_ops_rate(p_member uuid, p_period date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  tz     text := public.agency_tz();
  m_day  date := date_trunc('month', p_period)::date;
  m_end  date := (date_trunc('month', p_period) + interval '1 month')::date;
  m_from timestamptz := m_day::timestamp at time zone public.agency_tz();
  m_to   timestamptz := m_end::timestamp at time zone public.agency_tz();
  today  date := (now() at time zone public.agency_tz())::date;
  h_ir   numeric := public.perf_setting_must('sla_internal_review_hours', p_period);
  h_rv   numeric := public.perf_setting_must('sla_revision_hours', p_period);
  p_due integer; p_ok integer; t_reached integer; t_met integer; t_out integer; v_n integer; v_met integer;
  s_n integer := 0; s_rate numeric;
begin
  if to_regclass('public.ops_tasks') is null then return null; end if;

  /* HELD TIME (2026-12-09, QR): one rule for everyone. A colleague is
     measured only on the time they held a task, read from its owner rows
     (assigned_at to ended_at), with no grace day and no exclusion. */

  /* Timeline adherence: every deadline (first draft, final, priority) on a
     workflow with a client review, whose day falls in the month and has
     passed. The first draft is met at the first move to internal review or
     beyond, the final and a priority at the first move to client review or
     beyond; a date strictly by its day, a priority by its hour. It is
     charged to the owner holding the task when it was met, if on time, else
     when its day ended; a deadline nobody held then (a task entered after
     its day) is nobody's, counted as left out for its first holder. */
  with tk as (
    select t.id, t.workflow_id, t.current_first_draft_due_at, t.current_final_due_at,
           public.ops_priority_by(coalesce(t.priority_at, t.created_at), t.priority_level) as prio_by
      from public.ops_tasks t
     where t.cancelled_at is null
       and exists (select 1 from public.ops_workflow_stages s
                    where s.workflow_id = t.workflow_id and s.stage_group = 'client_review')
  ),
  mv as (
    select tk.id, w.stage_group as g, e.created_at as at
      from tk
      join public.ops_task_events e on e.task_id = tk.id and e.event_type = 'stage_changed'
      join public.ops_workflow_stages w on w.workflow_id = tk.workflow_id and w.key = e.to_value ->> 'stage_key'
  ),
  dl as (
    select tk.id, 'first_draft'::text as kind, tk.current_first_draft_due_at as due, false as prio,
           (select min(mv.at) from mv where mv.id = tk.id
               and mv.g in ('internal_review', 'revision', 'client_review', 'approved', 'scheduled',
                            'live', 'performance', 'done', 'delivered')) as met_at
      from tk where tk.current_first_draft_due_at is not null
    union all
    select tk.id, 'final', tk.current_final_due_at, false,
           (select min(mv.at) from mv where mv.id = tk.id
               and mv.g in ('client_review', 'approved', 'scheduled', 'live', 'performance', 'done', 'delivered'))
      from tk where tk.current_final_due_at is not null
    union all
    select tk.id, 'priority', tk.prio_by, true,
           (select min(mv.at) from mv where mv.id = tk.id
               and mv.g in ('client_review', 'approved', 'scheduled', 'live', 'performance', 'done', 'delivered'))
      from tk where tk.prio_by is not null
  ),
  judged as (
    select dl.id, dl.kind, dl.met_at, (dl.due at time zone tz)::date as due_day,
           case when dl.prio then dl.met_at is not null and dl.met_at <= dl.due
                else dl.met_at is not null and (dl.met_at at time zone tz)::date <= (dl.due at time zone tz)::date end as ok,
           case when dl.prio then dl.due
                else (((dl.due at time zone tz)::date + 1)::timestamp at time zone tz) end as fell
      from dl
     where case when dl.prio then dl.due < now() else (dl.due at time zone tz)::date < today end
       and (dl.due at time zone tz)::date >= m_day and (dl.due at time zone tz)::date < m_end
  ),
  charged as (
    select j.*,
           (select a.team_member_id from public.ops_task_assignees a
             where a.task_id = j.id and a.responsibility = 'owner'
               and a.assigned_at <= case when j.ok then j.met_at else j.fell end
               and (a.ended_at is null or a.ended_at > case when j.ok then j.met_at else j.fell end)
             order by a.assigned_at desc limit 1) as member
      from judged j
  ),
  /* Inherited: a colleague handed a task already past a deadline's day by
     the colleague who held it then is measured on passing it on within the
     step's limit (a final the internal review's, a first draft or a
     priority the revision's), once passed on or out of time. */
  inherited as (
    select a.team_member_id as member,
           least(a.ended_at, c.met_at) is not null
             and least(a.ended_at, c.met_at) - a.assigned_at
                 <= make_interval(hours => (case when c.kind = 'final' then h_ir else h_rv end)::integer) as ok
      from charged c
      join public.ops_task_assignees a on a.task_id = c.id and a.responsibility = 'owner'
       and a.assigned_at > c.fell and (c.met_at is null or a.assigned_at < c.met_at)
     where not c.ok and c.member is not null and a.team_member_id <> c.member
       and (least(a.ended_at, c.met_at) is not null
            or now() - a.assigned_at > make_interval(hours => (case when c.kind = 'final' then h_ir else h_rv end)::integer))
  ),
  /* On-time posting: posts whose post day falls in the month and has
     passed, on a workflow with a Live step, not cancelled, that the
     colleague held at any point up to the post going live (else up to the
     end of its post day). Met where it went live (Live, or the first move
     past it) by its post day, or where the colleague had handed it on
     before the post day with every deadline of the month they held on it
     met. A post never marked Live is not met by whoever still holds it. */
  p as (
    select t.id, t.live_at, (t.publish_at at time zone tz)::date as pd,
           coalesce((t.live_at at time zone tz)::date,
                    (select (min(e.created_at) at time zone tz)::date
                       from public.ops_task_events e
                       join public.ops_workflow_stages w on w.workflow_id = t.workflow_id and w.key = e.to_value ->> 'stage_key'
                      where e.task_id = t.id and e.event_type = 'stage_changed'
                        and w.stage_group in ('live', 'performance', 'done'))) as ld
      from public.ops_tasks t
     where t.publish_at >= m_from and t.publish_at < m_to
       and t.cancelled_at is null
       and (t.publish_at at time zone tz)::date < today
       and exists (select 1 from public.ops_workflow_stages s
                    where s.workflow_id = t.workflow_id and s.stage_group = 'live')
  ),
  h as (
    select p.id, p.pd, p.ld, bool_or(a.ended_at is null) as still, max(a.ended_at) as last_end
      from p
      join public.ops_task_assignees a on a.task_id = p.id and a.responsibility = 'owner' and a.team_member_id = p_member
     where a.assigned_at <= coalesce(p.live_at, ((p.pd + 1)::timestamp at time zone tz))
     group by p.id, p.pd, p.ld
  )
  select (select count(*) from charged c where c.member = p_member)
           + (select count(*) from inherited i where i.member = p_member),
         (select count(*) from charged c where c.member = p_member and c.ok)
           + (select count(*) from inherited i where i.member = p_member and i.ok),
         /* Deadlines that fell before the task was entered: nobody's, and
            named on the review beside the first person given the task. */
         (select count(*) from charged c where c.member is null
             and (select a.team_member_id from public.ops_task_assignees a
                   where a.task_id = c.id and a.responsibility = 'owner'
                   order by a.assigned_at limit 1) = p_member),
         (select count(*) from h),
         (select count(*) from h
           where (h.ld is not null and h.ld <= h.pd)
              or (not h.still and (h.last_end at time zone tz)::date < h.pd
                  and not exists (select 1 from charged c where c.id = h.id and c.member = p_member and not c.ok)))
    into t_reached, t_met, t_out, p_due, p_ok;

  /* Response within SLA: every visit to an internal review or revision step
     that ended in the month, charged to the owner holding the task when it
     began; met where it ended within the step's limit (Performance
     settings, from a quarter). */
  with ev as (
    select t.id, w.stage_group as g, e.created_at as at,
           lead(e.created_at) over (partition by t.id order by e.created_at, e.id) as nx
      from public.ops_tasks t
      join public.ops_task_events e on e.task_id = t.id and e.event_type = 'stage_changed'
      join public.ops_workflow_stages w on w.workflow_id = t.workflow_id and w.key = e.to_value ->> 'stage_key'
     where t.cancelled_at is null
  )
  select count(*),
         count(*) filter (where ev.nx - ev.at <= make_interval(hours => (case when ev.g = 'internal_review' then h_ir else h_rv end)::integer))
    into v_n, v_met
    from ev
   where ev.g in ('internal_review', 'revision') and ev.nx >= m_from and ev.nx < m_to
     and (select a.team_member_id from public.ops_task_assignees a
           where a.task_id = ev.id and a.responsibility = 'owner'
             and a.assigned_at <= ev.at and (a.ended_at is null or a.ended_at > ev.at)
           order by a.assigned_at desc limit 1) = p_member;

  /* Client satisfaction (FEEDBACK SATISFACTION RATE): the account manager
     question of each answer submitted in the month (MYT) naming this
     colleague, each as a percentage of its own scale's maximum, then
     averaged; a month with no answer has no rate, never 0. Withheld where
     the reader may not see the manager's score. */
  if public.feedback_sees_manager(p_member) then
    select count(*), round(avg(r.manager_score::numeric * 100 / q.scale_max), 1)
      into s_n, s_rate
      from public.feedback_responses r
      join public.feedback_questions q on q.kind = r.kind and q.about_manager and q.type = 'scale' and q.scale_max > 0
     where r.manager_id = p_member and r.manager_score is not null
       and r.submitted_at >= m_from and r.submitted_at < m_to;
  end if;

  return jsonb_build_object(
    'posting',  jsonb_build_object('due', p_due, 'on_time', p_ok),
    'timeline', jsonb_build_object('reached', t_reached, 'met', t_met, 'left_out', t_out),
    'sla',      jsonb_build_object('visits', v_n, 'met', v_met))
    || case when s_n > 0 then jsonb_build_object('satisfaction', jsonb_build_object('answers', s_n, 'rate', s_rate)) else '{}'::jsonb end;
end $$;
revoke all on function public.perf_ops_rate(uuid, date) from public, anon, authenticated;

create or replace function public.app_settings_set(p_from date, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.team_members; v_k text; v_v numeric; v_was numeric; v_name text; v_unit text; v_pre text;
  v_today date := (now() at time zone public.agency_tz())::date;
  v_keys constant text[] := array['lead_followup_hours', 'proposal_followup_days', 'sst_pct',
    'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'report_due_days', 'revision_due_days',
    'ai_price_in', 'ai_price_out', 'meta_checks', 'approval_reminder_days', 'ai_price_search',
    'reach_allowance_pct', 'priority_urgent_hours', 'priority_high_hours', 'priority_medium_hours',
    'task_remind_hours', 'task_start_days', 'quote_valid_days', 'details_form_days', 'wa_repeat_hours',
    'bench_cpr_low', 'bench_cpr_mid', 'bench_cpr_high', 'bench_cpr_top', 'bench_msg_min', 'bench_msg_target', 'bench_msg_max',
    'bench_form_min', 'bench_form_target', 'bench_form_max', 'bench_cpm_min', 'bench_cpm_max', 'bench_cpl_rise',
    'bench_reels_share', 'bench_ad_spend_pct', 'bench_adset_daily', 'vic_lead_followup_hours', 'vic_proposal_followup_days', 'fx_sgd',
    'health_keep_months', 'health_leaver_months', 'abroad_days', 'abroad_remind_hours', 'analytics_from',
    'analytics_change_pct', 'analytics_churn_pct', 'quote_reply_days', 'quote_details_days', 'quote_details_close_days', 'quote_wa_day', 'client_email_on', 'ai_price_image', 'report_post_links', 'creator_bill_on_completed',
    'creator_pay_days_myr', 'creator_pay_days_other', 'task_past_days', 'hiring_invite_days', 'hiring_link_days', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'feedback_reuse_minutes', 'plan_db_mb', 'plan_db_alert_pct',
    'timely_pct', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'hiring_decision_days', 'verify_code_from',
    'work_start', 'work_end', 'work_lunch_min', 'work_weekend',
    'health_cap_default', 'health_near_pct', 'health_task_hours', 'health_remind_days', 'health_alert',
    'outstation_office_lat', 'outstation_office_lng', 'outstation_accuracy_m', 'outstation_keep_months',
    'outstation_office_radius_m', 'outstation_remind_hours',
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct',
    'activity_routine_months', 'activity_keep_months', 'jobs_keep_days', 'activity_window_days', 'send_undo_seconds',
    'voice_on', 'voice_month_minutes', 'voice_wait_minutes', 'voice_keep_months', 'voice_written_minutes', 'voice_complete_days', 'voice_remind_days',
    'voice_wrap_s', 'voice_close_s',
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'watch_client_wait_before_post_days', 'leave_notice_days',
    'team_mail_on', 'team_mail_at', 'team_mail_urgent_hours', 'team_mail_default', 'asset_loan_days',
    'asset_pay_wear', 'asset_pay_accident', 'asset_pay_negligence', 'asset_pay_loss', 'asset_decide_two', 'asset_dispute_days',
    'asset_deduct_months', 'asset_deduct_max', 'asset_check_month', 'asset_check_days',
    'cash_recurring_months', 'cash_risk_days', 'cash_risk_late_pct', 'cash_risk_top'];
  v_moved text[] := '{}';
  v_drop boolean; v_fw text; v_fv text;
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  if p_from is null or p_from < v_today then return jsonb_build_object('error', 'past', 'today', v_today); end if;
  if jsonb_typeof(p_values) is distinct from 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  for v_k in select jsonb_object_keys(p_values) loop
    if not (v_k = any(v_keys)) or jsonb_typeof(p_values -> v_k) <> 'number' then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
    v_v := (p_values ->> v_k)::numeric;
    if round(v_v, case when v_k = 'fx_sgd' then 4 when v_k in ('outstation_office_lat', 'outstation_office_lng') then 6 else 2 end) <> v_v
       or (v_k = 'fx_sgd' and (v_v < 0.5 or v_v > 10))
       or (v_k in ('lead_followup_hours', 'vic_lead_followup_hours') and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k in ('proposal_followup_days', 'vic_proposal_followup_days') and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'report_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'revision_due_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'approval_reminder_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'sst_pct' and (v_v < 0 or v_v > 100))
       or (v_k like 'term_%' and (v_v < -100 or v_v > 100))
       or (v_k like 'ai_price_%' and (v_v < 0 or v_v > 1000))
       or (v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') and v_v not in (0, 1))
       or (v_k = 'reach_allowance_pct' and (v_v < 0 or v_v > 5))
       or (v_k like 'priority_%_hours' and (v_v < 1 or v_v > 720 or v_v <> trunc(v_v)))
       or (v_k = 'task_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'task_start_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'task_past_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_invite_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_link_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_pool_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'ad_prepay_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'ad_credit_fee_pct' and (v_v < 0 or v_v > 100))
       or (v_k = 'feedback_quiet_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'feedback_reuse_minutes' and (v_v < 0 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_keep_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_mb' and (v_v < 100 or v_v > 1000000 or v_v <> trunc(v_v)))
       or (v_k = 'plan_db_alert_pct' and (v_v < 10 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'timely_late_days' and (v_v < 0 or v_v > 30 or round(v_v, 1) <> v_v))
       or (v_k = 'stage_back_days' and (v_v < 0 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_reply_days' and (v_v < 1 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'session_idle_days' and (v_v < 0 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'reveal_seconds' and (v_v < 10 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'hiring_decision_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k in ('quote_valid_days', 'details_form_days') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'quote_reply_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_days' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'quote_details_close_days' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k in ('creator_pay_days_myr', 'creator_pay_days_other') and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'wa_repeat_hours' and (v_v < 0 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'quote_wa_day' and (v_v < 0 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'health_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'health_leaver_months' and (v_v < 1 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'activity_routine_months' and (v_v < 1 or v_v > 36 or v_v <> trunc(v_v)))
       or (v_k = 'activity_keep_months' and (v_v < 12 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'jobs_keep_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'activity_window_days' and (v_v < 1 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'send_undo_seconds' and (v_v < 10 or v_v > 300 or v_v <> trunc(v_v)))
       or (v_k = 'voice_month_minutes' and (v_v < 0 or v_v > 600 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wait_minutes' and (v_v < 15 or v_v > 240 or v_v <> trunc(v_v)))
       or (v_k = 'voice_keep_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'voice_written_minutes' and (v_v < 5 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_complete_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'voice_remind_days' and (v_v < 1 or v_v > 6 or v_v <> trunc(v_v)))
       or (v_k = 'voice_wrap_s' and (v_v < 15 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'voice_close_s' and (v_v < 5 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'watch_at' and (v_v < 500 or v_v > 1159 or v_v <> trunc(v_v) or mod(v_v, 100) not in (11, 41)))
       or (v_k = 'watch_quiet_days' and (v_v < 3 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'watch_wait_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'watch_client_wait_before_post_days' and (v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'watch_refresh_day' and (v_v < 0 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_at' and (v_v < 600 or v_v > 1100 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 30)))
       or (v_k = 'team_mail_urgent_hours' and (v_v < 1 or v_v > 168 or v_v <> trunc(v_v)))
       or (v_k = 'team_mail_default' and v_v not in (0, 1, 2))
       or (v_k = 'asset_loan_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k like 'asset\_pay\_%' and (v_v < 0 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'asset_dispute_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_months' and (v_v < 1 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'asset_deduct_max' and (v_v < 0 or v_v > 10000))
       or (v_k = 'asset_check_month' and (v_v < 0 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'asset_check_days' and (v_v < 7 or v_v > 90 or v_v <> trunc(v_v)))
       or (v_k = 'leave_notice_days' and (v_v < 0 or v_v > 60 or v_v <> trunc(v_v)))
       or (v_k = 'health_cap_default' and (v_v < 1 or v_v > 80 or v_v <> trunc(v_v)))
       or (v_k = 'health_near_pct' and (v_v < 50 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'health_task_hours' and (v_v < 0.5 or v_v > 40 or v_v * 2 <> trunc(v_v * 2)))
       or (v_k = 'health_remind_days' and (v_v < 0 or v_v > 14 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_lat' and (v_v < -90 or v_v > 90))
       or (v_k = 'outstation_office_lng' and (v_v < -180 or v_v > 180))
       or (v_k = 'outstation_accuracy_m' and (v_v < 5 or v_v > 500 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_keep_months' and (v_v < 6 or v_v > 120 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_office_radius_m' and (v_v < 20 or v_v > 1000 or v_v <> trunc(v_v)))
       or (v_k = 'outstation_remind_hours' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_days' and (v_v < 1 or v_v > 30 or v_v <> trunc(v_v)))
       or (v_k = 'abroad_remind_hours' and (v_v < 0 or v_v > 24 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_from' and (v_v < 202308 or v_v > 209912 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 12))
       or (v_k = 'verify_code_from' and (v_v < 20230814 or v_v > 20991231 or v_v <> trunc(v_v) or mod(v_v, 100) not between 1 and 31 or mod(trunc(v_v / 100), 100) not between 1 and 12))
       or (v_k in ('work_start', 'work_end') and (v_v < 0 or v_v > 2345 or v_v <> trunc(v_v) or mod(v_v, 100) not in (0, 15, 30, 45)))
       or (v_k = 'work_lunch_min' and (v_v < 0 or v_v > 180 or v_v <> trunc(v_v) or mod(v_v, 15) <> 0))
       or (v_k = 'work_weekend' and v_v not in (0, 1, 2))
       or (v_k = 'analytics_change_pct' and (v_v < 1 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'analytics_churn_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_recurring_months' and (v_v < 1 or v_v > 12 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_days' and (v_v < 1 or v_v > 365 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_late_pct' and (v_v < 1 or v_v > 100 or v_v <> trunc(v_v)))
       or (v_k = 'cash_risk_top' and (v_v < 1 or v_v > 10 or v_v <> trunc(v_v)))
       or (v_k in ('bench_reels_share') and (v_v < 0 or v_v > 100))
       or (v_k = 'bench_ad_spend_pct' and (v_v < 1 or v_v > 100))
       or (v_k = 'bench_cpl_rise' and (v_v < -100 or v_v > 100))
       or (v_k like 'bench_%' and v_k not in ('bench_reels_share', 'bench_ad_spend_pct', 'bench_cpl_rise') and (v_v < 0 or v_v > 10000)) then
      return jsonb_build_object('error', 'bad-value', 'key', v_k);
    end if;
  end loop;
  /* A working day ends after it starts, as the two stand on the From day. */
  if (p_values ? 'work_start' or p_values ? 'work_end')
     and coalesce((p_values ->> 'work_end')::numeric, public.app_setting('work_end', p_from))
      <= coalesce((p_values ->> 'work_start')::numeric, public.app_setting('work_start', p_from)) then
    return jsonb_build_object('error', 'bad-hours');
  end if;
  /* A voice call closes after it wraps up: Close at fewer seconds left than
     Wrap up at, as the two stand on the From day. */
  if (p_values ? 'voice_wrap_s' or p_values ? 'voice_close_s')
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting_must('voice_close_s', p_from))
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting_must('voice_wrap_s', p_from)) then
    return jsonb_build_object('error', 'bad-value', 'key', case when p_values ? 'voice_close_s' then 'voice_close_s' else 'voice_wrap_s' end);
  end if;
  for v_k in select jsonb_object_keys(p_values) loop
    v_v := (p_values ->> v_k)::numeric;
    v_was := public.app_setting(v_k, p_from);
    if v_was is distinct from v_v then
      /* A planned change saved back to the value in force the day before is
         withdrawn: its row goes, rather than a second row restating it. */
      v_drop := p_from > v_today
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from public.app_settings s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.app_settings s where s.key = v_k and s.from_date = p_from;
      else
        insert into public.app_settings (key, from_date, value, set_by, set_at)
        values (v_k, p_from, v_v, v_me.id, now())
        on conflict (key, from_date) do update set value = excluded.value, set_by = excluded.set_by, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then 'SST' when 'term_1_3' then 'Under 3 months' when 'term_4_5' then '3-month commitment'
        when 'term_6_11' then '6-month commitment' when 'term_12_23' then '12-month commitment' when 'term_18_23' then '18-month commitment' when 'term_24' then '24-month commitment'
        when 'revision_due_days' then 'Revision due' when 'ai_price_in' then 'AI input price per million tokens'
        when 'ai_price_out' then 'AI output price per million tokens' when 'ai_price_search' then 'AI web search price per thousand searches' when 'ai_price_image' then 'AI price per scene picture' when 'meta_checks' then 'Meta checks' when 'client_email_on' then 'Send by email' when 'report_post_links' then 'Posts linked to tasks' when 'creator_bill_on_completed' then 'Bill creators on Completed'
        when 'approval_reminder_days' then 'Approval reminder' when 'reach_allowance_pct' then 'Reach allowance'
        when 'priority_urgent_hours' then 'Urgent deadline' when 'priority_high_hours' then 'High deadline'
        when 'priority_medium_hours' then 'Medium deadline' when 'task_remind_hours' then 'Task reminders'
        when 'task_start_days' then 'Not started reminder' when 'task_past_days' then 'Past dates on new tasks' when 'hiring_invite_days' then 'Interview times within' when 'hiring_link_days' then 'Candidate link open' when 'hiring_pool_months' then 'Talent pool kept' when 'hiring_keep_months' then 'Closed candidates kept' when 'feedback_quiet_months' then 'Feedback last requested within' when 'feedback_reuse_minutes' then 'Same feedback request by email within' when 'quote_valid_days' then 'Quotation validity' when 'details_form_days' then 'Details form open'
        when 'quote_reply_days' then 'Contact within'
        when 'quote_details_days' then 'Details reply within' when 'quote_details_close_days' then 'Close after Reply by'
        when 'plan_db_mb' then 'Database plan' when 'plan_db_alert_pct' then 'Database alert'
        when 'timely_pct' then 'On time or early target' when 'timely_late_days' then 'Average lateness target'
        when 'stage_back_days' then 'Past dates on stage moves'
        when 'hiring_reply_days' then 'Interview reply time'
        when 'session_idle_days' then 'Signed-in devices'
        when 'reveal_seconds' then 'Hidden personal details'
        when 'hiring_decision_days' then 'Decision time'
        when 'creator_pay_days_myr' then 'Creator payment in ' || public.agency('currency') when 'creator_pay_days_other' then 'Creator payment in other currencies'
        when 'wa_repeat_hours' then 'WhatsApp sent again'
        when 'quote_wa_day' then 'Quotation portal on WhatsApp'
        when 'bench_cpr_low' then 'Property cost per result, tier 1 from' when 'bench_cpr_mid' then 'Property cost per result, tier 2 from'
        when 'bench_cpr_high' then 'Property cost per result, tier 3 from' when 'bench_cpr_top' then 'Property cost per result, tier 3 up to'
        when 'bench_msg_min' then 'Messaging cost per result, low' when 'bench_msg_target' then 'Messaging cost per result, target'
        when 'bench_msg_max' then 'Messaging cost per result, high' when 'bench_form_min' then 'Lead form cost per result, low'
        when 'bench_form_target' then 'Lead form cost per result, target' when 'bench_form_max' then 'Lead form cost per result, high'
        when 'bench_cpm_min' then 'Cost per 1,000 impressions, low' when 'bench_cpm_max' then 'Cost per 1,000 impressions, high'
        when 'bench_cpl_rise' then 'Yearly rise in cost per lead' when 'bench_reels_share' then 'Reels share of impressions'
        when 'bench_ad_spend_pct' then 'Ad spend share of the budget' when 'bench_adset_daily' then 'Minimum daily budget per ad set'
        when 'fx_sgd' then 'Singapore dollar rate'
        when 'activity_routine_months' then 'Routine activity kept' when 'activity_keep_months' then 'Important activity kept'
        when 'jobs_keep_days' then 'Automatic run history kept' when 'activity_window_days' then 'Activity lists show'
        when 'send_undo_seconds' then 'Undo before sending'
        when 'health_keep_months' then 'Health check-ins kept' when 'health_leaver_months' then 'Leavers'' health data kept'
        when 'health_cap_default' then 'Health default weekly capacity' when 'health_near_pct' then 'Health near capacity'
        when 'health_task_hours' then 'Health default hours per task' when 'health_remind_days' then 'Health check-in reminder'
        when 'health_alert' then 'Health heavy workload notice'
        when 'outstation_office_lat' then 'Office latitude' when 'outstation_office_lng' then 'Office longitude'
        when 'outstation_accuracy_m' then 'Location accuracy limit' when 'outstation_keep_months' then 'Outstation trips kept'
        when 'outstation_office_radius_m' then 'Office radius' when 'outstation_remind_hours' then 'Reminder for open trips'
        when 'abroad_days' then 'Overseas approval' when 'abroad_remind_hours' then 'Overseas reminder'
        when 'analytics_from' then 'Analytics counts from'
        when 'verify_code_from' then 'Document IDs printed from'
        when 'ad_prepay_pct' then 'Next month''s budget requested at' when 'ad_credit_fee_pct' then 'Agency Credit Term Fee'
        when 'work_start' then 'Working hours start' when 'work_end' then 'Working hours end'
        when 'work_lunch_min' then 'Lunch' when 'work_weekend' then 'Saturday and Sunday'
        when 'analytics_change_pct' then 'Analytics change threshold' when 'analytics_churn_pct' then 'Analytics quarterly churn alert'
        when 'voice_on' then 'Voice screening' when 'voice_month_minutes' then 'Voice minutes per month'
        when 'voice_wait_minutes' then 'Voice screening wait for result' when 'voice_keep_months' then 'Voice transcripts kept'
        when 'voice_written_minutes' then 'Written answers time limit' when 'voice_complete_days' then 'Time to complete voice screening'
        when 'voice_remind_days' then 'Voice screening reminder'
        when 'voice_wrap_s' then 'Call wrap-up starts at' when 'voice_close_s' then 'Call ends at'
        when 'watch_on' then 'Morning watch' when 'watch_at' then 'Morning watch time'
        when 'watch_quiet_days' then 'Morning watch, client with no contact after' when 'watch_wait_days' then 'Morning watch, content set waiting after'
        when 'watch_refresh_day' then 'Morning watch refreshes per day'
        when 'watch_client_wait_before_post_days' then 'Morning watch, post waiting on the client from'
        when 'team_mail_on' then 'Team email reminders' when 'team_mail_at' then 'Team email reminders time'
        when 'team_mail_urgent_hours' then 'Urgent team email after' when 'team_mail_default' then 'Team email reminders default'
        when 'asset_loan_days' then 'Loans overdue after'
        when 'asset_pay_wear' then 'Colleague pays for fair wear' when 'asset_pay_accident' then 'Colleague pays for an accident'
        when 'asset_pay_negligence' then 'Colleague pays for negligence' when 'asset_pay_loss' then 'Colleague pays for a loss'
        when 'asset_decide_two' then 'HR recommends before an admin decides' when 'asset_dispute_days' then 'Dispute window'
        when 'asset_deduct_months' then 'Salary deduction, maximum months' when 'asset_deduct_max' then 'Salary deduction, maximum per month'
        when 'asset_check_month' then 'Yearly check month' when 'asset_check_days' then 'Yearly check, days to answer'
        when 'leave_notice_days' then 'Leave notice'
        when 'cash_recurring_months' then 'Cash flow: recurring after' when 'cash_risk_days' then 'Cash flow: high risk from average days late'
        when 'cash_risk_late_pct' then 'Cash flow: high risk from share paid late' when 'cash_risk_top' then 'Cash flow: high-risk payers highlighted'
        else 'Report due' end;
      v_pre := case when v_k in ('fx_sgd', 'asset_deduct_max') then public.agency('currency_sign') || ' ' when v_k like 'ai_price_%' then 'US$' when v_k like 'bench_%' and v_k not in ('bench_cpl_rise', 'bench_reels_share', 'bench_ad_spend_pct') then public.agency('currency_sign') || ' ' else '' end;
      v_unit := case when v_k = 'fx_sgd' then ' per S$1' when v_k in ('lead_followup_hours', 'vic_lead_followup_hours', 'task_remind_hours', 'team_mail_urgent_hours', 'wa_repeat_hours', 'abroad_remind_hours', 'health_cap_default', 'health_task_hours') or v_k like 'priority_%_hours' then ' hours'
        when v_k in ('proposal_followup_days', 'vic_proposal_followup_days', 'report_due_days', 'revision_due_days', 'approval_reminder_days', 'task_start_days', 'task_past_days', 'quote_valid_days', 'details_form_days', 'quote_details_close_days', 'abroad_days', 'hiring_invite_days', 'hiring_link_days', 'timely_late_days', 'stage_back_days', 'hiring_reply_days', 'session_idle_days', 'health_remind_days', 'jobs_keep_days', 'activity_window_days', 'voice_complete_days', 'watch_quiet_days', 'watch_wait_days', 'leave_notice_days', 'asset_loan_days', 'asset_dispute_days', 'asset_check_days') then ' days'
        when v_k = 'voice_remind_days' then ' days before Complete by'
        when v_k = 'watch_client_wait_before_post_days' then ' working days before the post date'
        when v_k in ('quote_reply_days', 'quote_details_days', 'creator_pay_days_myr', 'creator_pay_days_other', 'hiring_decision_days') then ' working days'
        when v_k in ('quote_wa_day', 'watch_refresh_day') then ' per day'
        when v_k = 'plan_db_mb' then ' MB'
        when v_k in ('work_lunch_min', 'voice_month_minutes', 'voice_wait_minutes', 'voice_written_minutes', 'feedback_reuse_minutes') then ' minutes'
        when v_k in ('reveal_seconds', 'send_undo_seconds') then ' seconds'
        when v_k in ('voice_wrap_s', 'voice_close_s') then ' seconds left'
        when v_k in ('outstation_accuracy_m', 'outstation_office_radius_m') then ' m'
        when v_k = 'outstation_remind_hours' then ' hours'
        when v_k in ('outstation_office_lat', 'outstation_office_lng') then ''
        when v_k = 'asset_deduct_months' then ' months'
        when v_k = 'cash_recurring_months' then ' months in a row'
        when v_k = 'cash_risk_days' then ' days'
        when v_k = 'cash_risk_top' then ' payers'
        when v_k = 'asset_check_month' then ''
        when v_k in ('health_keep_months', 'hiring_pool_months', 'hiring_keep_months', 'feedback_quiet_months', 'health_leaver_months', 'outstation_keep_months', 'activity_routine_months', 'activity_keep_months', 'voice_keep_months') then ' months'
        when v_pre <> '' then '' else '%' end;
      v_fw := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_was = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_at' then coalesce(public.work_hours_word('work_start', v_was), 'not set')
              when v_k = 'team_mail_default' then case when v_was = 1 then 'On' when v_was = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then coalesce(public.work_hours_word(v_k, v_was), 'not set')
              when v_k = 'analytics_from' then coalesce(substr(public.register_day(to_date(v_was::bigint::text, 'YYYYMM')), 3), 'not set')
              when v_k = 'verify_code_from' then coalesce(public.register_day(to_date(v_was::bigint::text, 'YYYYMMDD')), 'not set') else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') end;
      v_fv := case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then case when v_v = 1 then 'On' else 'Off' end
              when v_k = 'watch_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_at' then public.work_hours_word('work_start', v_v)
              when v_k = 'team_mail_default' then case when v_v = 1 then 'On' when v_v = 0 then 'Off' else 'Only without phone notifications' end
              when v_k like 'work\_%' and v_k <> 'work_lunch_min' then public.work_hours_word(v_k, v_v)
              when v_k = 'analytics_from' then substr(public.register_day(to_date(v_v::bigint::text, 'YYYYMM')), 3)
              when v_k = 'verify_code_from' then public.register_day(to_date(v_v::bigint::text, 'YYYYMMDD')) else v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit end;
      insert into public.activity_log (actor, action, subject, detail)
      values (coalesce(v_me.name, 'admin'), 'team.changed', 'Settings',
              case when v_drop then v_name || ': planned change withdrawn · ' || v_fw || ' from ' || public.register_day(p_from) ||
                ', stays ' || v_fv else
              case when v_k in ('analytics_from', 'verify_code_from', 'watch_at', 'team_mail_at', 'team_mail_default') or (v_k like 'work\_%' and v_k <> 'work_lunch_min') then v_name || ': ' || v_fw || ' → ' || v_fv || ' · from ' || public.register_day(p_from) else
              v_name || ': ' || case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then
                case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_v = 1 then 'On' else 'Off' end ||
                ' · from ' || public.register_day(p_from) else '' end ||
              case when v_k in ('meta_checks', 'client_email_on', 'report_post_links', 'health_alert', 'creator_bill_on_completed', 'voice_on', 'watch_on', 'team_mail_on', 'asset_decide_two') then '' else coalesce(v_pre ||
              trim(to_char(v_was, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit, 'not set') || ' → ' || v_pre ||
              trim(to_char(v_v, case when v_k = 'fx_sgd' then 'FM999999990.9999' when v_k in ('outstation_office_lat', 'outstation_office_lng') then 'FM990.999999' else 'FM999999990.99' end), '.') || v_unit ||
              ' · from ' || public.register_day(p_from) end end end);
      v_moved := v_moved || v_k;
    end if;
  end loop;
  return public.app_settings_read() || jsonb_build_object('changed', to_jsonb(v_moved));
end $$;
revoke all on function public.app_settings_set(date, jsonb) from public, anon;
grant execute on function public.app_settings_set(date, jsonb) to authenticated;

insert into public.app_settings (key, from_date, value)
select 'watch_client_wait_before_post_days', date '2023-08-14', 2
 where not exists (select 1 from public.app_settings s where s.key = 'watch_client_wait_before_post_days');

create or replace function public.morning_watch_kind_ok(p_kind text)
returns boolean
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'task_late' then public.module_on('ops') and public.allowed('ops', 'view')
    when 'task_today' then public.module_on('ops') and public.allowed('ops', 'view')
    when 'lead_followup' then public.module_on('clients') and public.allowed('clients.leads', 'view')
    when 'next_action' then public.module_on('clients') and public.allowed('clients.calls', 'view')
    when 'client_quiet' then public.module_on('clients') and public.allowed('clients', 'view')
    when 'set_waiting' then public.module_on('review') and public.allowed('review.sets', 'view')
    when 'invoice_overdue' then public.module_on('bukku') and public.module_on('clients') and public.allowed('clients.billing', 'manage')
    when 'post_waiting' then public.module_on('ops') and public.allowed('ops', 'view')
    when 'report_late' then public.module_on('reports') and public.allowed('reports', 'work')
    else false end
$$;
revoke all on function public.morning_watch_kind_ok(text) from public, anon, authenticated;

create or replace function public.morning_watch_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_quiet integer := greatest(public.app_setting_must('watch_quiet_days', v_today)::integer, 1);
  v_wait integer := greatest(public.app_setting_must('watch_wait_days', v_today)::integer, 1);
  v_items jsonb := '[]'::jsonb;
  v_owed jsonb;
  v_tasks uuid[] := '{}';
  v_rep jsonb;
  v_before integer := greatest(public.app_setting_must('watch_client_wait_before_post_days', v_today)::integer, 0);
  v_post jsonb;
begin
  if v_me.id is null then return '[]'::jsonb; end if;
  if public.morning_watch_kind_ok('task_late') then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb), coalesce(array_agg(x.tid), '{}') into v_items, v_tasks from (
      select t.id as tid, jsonb_build_object('key', 'task:' || t.id, 'kind', case when public.ops_task_late(t.id) then 'task_late' else 'task_today' end,
        'id', t.id, 'title', left(coalesce(t.code || ' ', '') || t.title, 160), 'client', c.name, 'client_id', t.client_id,
        'days', case when public.ops_task_late(t.id) and t.current_final_due_at is not null
                     then greatest(v_today - (t.current_final_due_at at time zone public.agency_tz())::date, 0) else 0 end,
        'due', (t.current_final_due_at at time zone public.agency_tz())::date,
        'open', jsonb_build_object('kind', 'task', 'id', t.id)) as j
        from public.ops_tasks t
        join public.ops_task_assignees a on a.task_id = t.id and a.team_member_id = v_me.id
         and a.responsibility = 'owner' and a.ended_at is null
        left join public.clients c on c.id = t.client_id
       where t.completed_at is null and not coalesce(c.is_test, false) and t.cancelled_at is null and t.archived_at is null
         and (public.ops_task_late(t.id)
              or (t.current_final_due_at at time zone public.agency_tz())::date = v_today)) x;
  end if;
  if public.morning_watch_kind_ok('lead_followup') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'lead:' || c.id, 'kind', 'lead_followup',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'stage', c.stage,
        'days', floor(extract(epoch from now() - c.stage_since - make_interval(hours => l.hrs)) / 86400)::integer,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select case
          when c.stage = 'lead' then public.app_setting_must(case when c.vic_at is not null then 'vic_lead_followup_hours' else 'lead_followup_hours' end, v_today)
          else public.app_setting_must(case when c.vic_at is not null then 'vic_proposal_followup_days' else 'proposal_followup_days' end, v_today) * 24
        end::integer as hrs) l
     where c.stage in ('lead', 'proposal') and not c.is_test and (c.sales_by = v_me.id or c.owner_id = v_me.id)
       and c.stage_since is not null and l.hrs > 0 and c.stage_since + make_interval(hours => l.hrs) <= now()), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('next_action') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'touch:' || x.id, 'kind', 'next_action',
        'id', x.id, 'title', left(x.next_action, 160), 'client', c.name, 'client_id', c.id,
        'days', v_today - x.next_at, 'due', x.next_at,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.client_touches x join public.clients c on c.id = x.client_id
     where x.by_whom_id = v_me.id and not c.is_test and x.archived_at is null and x.done_at is null
       and x.next_action is not null and x.next_at <= v_today), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('client_quiet') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'quiet:' || c.id, 'kind', 'client_quiet',
        'id', c.id, 'title', c.name, 'client', c.name, 'client_id', c.id, 'days', v_today - q.last_day,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'calls')))
      from public.clients c
      cross join lateral (select greatest((select max(x.happened_at) from public.client_touches x
                                            where x.client_id = c.id and x.archived_at is null),
                                          (c.stage_since at time zone public.agency_tz())::date) as last_day) q
     where c.stage = 'active' and not c.is_test and c.owner_id = v_me.id and q.last_day is not null
       and q.last_day <= v_today - v_quiet), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('set_waiting') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'set:' || b.id, 'kind', 'set_waiting',
        'id', b.id, 'title', b.title, 'client', c.name, 'client_id', c.id,
        'days', v_today - (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date,
        'posts', w.n_posts, 'decided', w.n_approved + w.n_changes,
        'open', jsonb_build_object('kind', 'set', 'id', b.id, 'client_id', c.id)))
      from public.review_sets_waiting() w
      join public.batches b on b.id = w.set_id
      join public.clients c on c.id = b.client_id
     where c.owner_id = v_me.id and not c.is_test
       and (coalesce(b.published_at, b.created_at) at time zone public.agency_tz())::date <= v_today - v_wait), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('invoice_overdue') then
    /* Read from the one book (2026-12-01, CASH FLOW): a client's invoice
       whether its contact is linked to the client or to one of its
       companies, overdue by the one rule (`payments_due`). */
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'invoice:' || d.doc_id, 'kind', 'invoice_overdue',
        'id', d.doc_id, 'title', coalesce(nullif(d.number, ''), 'Invoice'), 'client', c.name, 'client_id', c.id,
        'days', v_today - d.overdue_from, 'due', d.overdue_from, 'amount', d.overdue, 'currency', d.currency,
        'open', jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug, 'tab', 'billing')))
      from public.payments_book(v_today) d
      join public.clients c on c.id = d.client_id
     where d.source = 'client' and d.overdue > 0 and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
  end if;
  if public.morning_watch_kind_ok('report_late') then
    v_owed := public.sm_reports_owed_items(null);
    v_rep := coalesce((select jsonb_agg(jsonb_build_object('key', 'report:' || coalesce(r ->> 'report_id', (r ->> 'client_id') || ':' || (r ->> 'kind')),
        'kind', 'report_late', 'id', r ->> 'report_id', 'title', case r ->> 'kind' when 'ads' then 'Advertising Report' else 'Accounts Report' end,
        'client', c.name, 'client_id', c.id, 'task', r ->> 'task_id', 'unsent', coalesce((r ->> 'unsent')::boolean, false),
        'due', ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date,
        'days', greatest(v_today - ((r ->> 'due')::timestamptz at time zone public.agency_tz())::date, 0),
        'open', case when r ->> 'report_id' is not null then jsonb_build_object('kind', 'report', 'id', r ->> 'report_id')
                     when r ->> 'task_id' is not null then jsonb_build_object('kind', 'task', 'id', r ->> 'task_id')
                     else jsonb_build_object('kind', 'client', 'id', c.id, 'slug', c.slug) end))
      from jsonb_array_elements(case when jsonb_typeof(v_owed -> 'items') = 'array' then v_owed -> 'items' else '[]'::jsonb end) r
      join public.clients c on c.id = (r ->> 'client_id')::uuid
     where (r ->> 'late')::boolean and not c.is_test and c.owner_id = v_me.id), '[]'::jsonb);
    /* A late report task of the caller's is said once, as its report. */
    v_items := coalesce((select jsonb_agg(i) from jsonb_array_elements(v_items) i
                          where not (i ->> 'kind' in ('task_late', 'task_today')
                                     and exists (select 1 from jsonb_array_elements(v_rep) x where x ->> 'task' = i ->> 'id'))), '[]'::jsonb) || v_rep;
  end if;
  /* A post still waiting on the client (client review or waiting) within
     `watch_client_wait_before_post_days` working days of its post day, or
     past it, is urgent for the task's person in charge: the open month's
     manager, else the task's, else whoever made it (QR, 2026-12-09). */
  if public.morning_watch_kind_ok('post_waiting') then
    v_post := coalesce((select jsonb_agg(jsonb_build_object('key', 'post:' || t.id, 'kind', 'post_waiting',
        'id', t.id, 'title', left(coalesce(t.code || ' ', '') || t.title, 160), 'client', c.name, 'client_id', t.client_id,
        'due', (t.publish_at at time zone public.agency_tz())::date,
        'days', greatest(v_today - (t.publish_at at time zone public.agency_tz())::date, 0),
        'open', jsonb_build_object('kind', 'task', 'id', t.id)))
      from public.ops_tasks t
      join public.ops_workflow_stages s on s.id = t.stage_id
      left join public.ops_engagements e on e.id = t.engagement_id
      left join public.clients c on c.id = t.client_id
     where s.stage_group in ('client_review', 'waiting') and t.publish_at is not null and t.live_at is null
       and t.completed_at is null and t.cancelled_at is null and t.archived_at is null and not coalesce(c.is_test, false)
       and coalesce(e.manager_id, t.manager_id, t.created_by) = v_me.id
       and (select count(*) from generate_series(v_today + 1, (t.publish_at at time zone public.agency_tz())::date, interval '1 day') g
             where public.is_working_day(g::date)) <= v_before), '[]'::jsonb);
    /* Said once, as the post waiting on the client. */
    v_items := coalesce((select jsonb_agg(i) from jsonb_array_elements(v_items) i
                          where not (i ->> 'kind' in ('task_late', 'task_today')
                                     and exists (select 1 from jsonb_array_elements(v_post) x where x ->> 'id' = i ->> 'id'))), '[]'::jsonb) || v_post;
  end if;
  /* A post waiting on the client near its day leads (QR, 2026-12-09), then a
     report owed past its due day; neither is cut by the seven:
     the client's person in charge sends it by then (QR, 2026-12-09). */
  return coalesce((select jsonb_agg(i order by n)
    from (select i, row_number() over (order by case i ->> 'kind' when 'post_waiting' then 0 when 'report_late' then 1 else 2 end,
                   case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as n,
                 row_number() over (partition by i ->> 'kind' in ('report_late', 'post_waiting')
                   order by case when i ->> 'kind' = 'task_today' or (i ->> 'kind' = 'next_action' and (i ->> 'days')::integer = 0) then 1 else 0 end,
                   (i ->> 'days')::integer desc nulls last, i ->> 'key') as k
            from jsonb_array_elements(v_items) i) s
   where s.i ->> 'kind' in ('report_late', 'post_waiting') or s.k <= 7), '[]'::jsonb);
end $$;
revoke all on function public.morning_watch_detect() from public, anon, authenticated;

create or replace function public.team_mail_detect()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_items jsonb := '[]'::jsonb;
  v_watch jsonb;
  v_lm date := (date_trunc('month', now() at time zone public.agency_tz()) - interval '1 month')::date;
begin
  if me.id is null then return '[]'::jsonb; end if;
  /* To sign or acknowledge: the one copy the ten-minute urgent check reads alone. */
  v_items := public.team_mail_ack_detect();
  /* To approve: a due date change asked of the caller. */
  if public.morning_watch_kind_ok('task_late') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'due:' || q.id,
        'group', 'approve', 'title', 'New due date for ' || left(coalesce(t.code || ' ', '') || t.title, 140) || ' from ' || coalesce(a.name, 'a colleague'),
        'since', q.asked_at,
        'note', 'Requested ' || public.team_mail_day((q.asked_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=work&open=' || t.id) order by q.asked_at)
      from public.ops_due_requests q
      join public.ops_tasks t on t.id = q.task_id
      left join public.team_members a on a.id = q.asked_by
     where q.state = 'asked' and q.decider_id = me.id), '[]'::jsonb);
  end if;
  /* What else waits on the caller since the builds of 5 to 8 Dec (QR,
     2026-12-09), each asked of its module and access as the screen that
     holds it asks, and each to whom it waits on alone. */
  /* To approve: a recognition another colleague gave, at Performance Work. */
  if public.module_on('performance') and public.allowed('team.performance', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'recognition:' || r.id,
        'group', 'approve', 'title', 'Recognition for ' || coalesce(m.name, 'a colleague') || ' from ' || coalesce(g.name, 'a colleague'),
        'since', r.created_at,
        'note', 'Given ' || public.team_mail_day(r.given_on),
        'url', '/admin/?s=team&tab=performance') order by r.created_at)
      from public.perf_recognitions r
      left join public.team_members m on m.id = r.team_member_id
      left join public.team_members g on g.id = r.giver_id
     where r.status = 'waiting' and r.giver_id <> me.id and r.team_member_id <> me.id), '[]'::jsonb);
  end if;
  /* To approve: a supplier waiting for approval, at Suppliers Work. */
  if public.module_on('suppliers') and public.allowed('suppliers', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'supplier:' || x.id,
        'group', 'approve', 'title', 'Supplier: ' || x.name,
        'since', x.updated_at,
        'note', 'Pending approval since ' || public.team_mail_day((x.updated_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=suppliers&supplier=' || x.id) order by x.updated_at)
      from public.suppliers x where x.status = 'pending'), '[]'::jsonb);
  end if;
  /* To approve: a delete request another colleague made, for an admin. */
  if me.is_admin or me.role = 'admin' then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'delreq:' || q.id,
        'group', 'approve', 'title', 'Delete request: ' || coalesce(nullif(btrim(q.label), ''), q.kind),
        'since', q.created_at,
        'note', 'Requested ' || public.team_mail_day((q.created_at at time zone public.agency_tz())::date),
        'url', '/admin/?s=settings&tab=portal&open=delreq') order by q.created_at)
      from public.delete_requests q where q.state in ('open', 'approving') and q.requested_by <> me.id), '[]'::jsonb);
  end if;
  /* Tasks: an asset the caller holds, past the day it was due back. */
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'assetback:' || x.id,
      'group', 'task', 'title', 'Return ' || t.name || ' (' || t.ref || ')', 'late', true,
      'note', 'Due back ' || public.team_mail_day(x.due_back),
      'url', '/admin/?s=mine&view=assets') order by x.due_back)
    from public.asset_assignments x join public.assets t on t.id = x.asset_id
   where x.member_id = me.id and x.returned_on is null and x.due_back < v_today), '[]'::jsonb);
  /* Tasks: the yearly asset check past its day and not closed, at Assets Work. */
  if public.allowed('team.assets', 'work') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'assetcheck:' || c.id,
        'group', 'task', 'title', 'Yearly asset check ' || c.year, 'late', true,
        'note', 'Due ' || public.team_mail_day(c.due_on),
        'url', '/admin/?s=team&tab=assets&aview=check') order by c.year)
      from public.asset_checks c where c.closed_at is null and c.due_on < v_today), '[]'::jsonb);
  end if;
  /* Tasks: last month's self-rating, while it is open to the caller. */
  if public.module_on('performance') and not coalesce(me.system, false)
     and not exists (select 1 from public.perf_self_ratings x where x.team_member_id = me.id and x.period = v_lm)
     and public.perf_self_open(me.id, v_lm) is null then
    v_items := v_items || jsonb_build_array(jsonb_build_object('key', 'selfrating:' || v_lm,
      'group', 'task', 'title', 'Self-rating for ' || to_char(v_lm, 'FMMonth YYYY'),
      'url', '/admin/?s=mine&view=reviews'));
  end if;
  /* Tasks: a scorecard owed by the caller as the candidate's owner or
     interviewer, once their interview has ended (hiring's own people alone). */
  if public.module_on('hiring') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'score:' || c.id,
        'group', 'task', 'title', 'Scorecard for ' || c.name || ', ' || c.position,
        'note', 'Interviewed ' || public.team_mail_day((i.ends at time zone public.agency_tz())::date),
        'url', '/admin/?s=team&tab=hiring&candidate=' || c.id || '&ctab=scores') order by i.ends)
      from public.hiring_people p
      join public.hiring_candidates c on c.id = p.candidate_id
      cross join lateral (select max(v.slots[v.picked] + make_interval(mins => v.minutes)) as ends
                            from public.hiring_interviews v
                           where v.candidate_id = c.id and v.state = 'confirmed' and v.picked is not null) i
     where p.team_member_id = me.id and c.stage = 'interview' and i.ends <= now()
       and not exists (select 1 from public.hiring_scores s where s.candidate_id = c.id and s.team_member_id = me.id)), '[]'::jsonb);
  end if;
  /* Tasks: a document the caller issued, signed by the client, its sealed
     copy not yet made where its template keeps one. */
  if public.module_on('register') then
    v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'seal:' || d.id,
        'group', 'task', 'title', coalesce(nullif(btrim(d.title), ''), 'Document') || ' (' || d.serial || ')',
        'note', 'Signed ' || public.team_mail_day((g.signed_at at time zone public.agency_tz())::date) || ', not sealed',
        'url', '/admin/?s=register') order by g.signed_at)
      from public.documents d join public.document_signing g on g.document_id = d.id
     where coalesce(d.issued_by_id, g.sent_by_id) = me.id and d.voided_at is null
       and g.signed_at is not null and g.sealed_at is null
       and coalesce((d.body -> 'template' ->> 'sealed')::boolean, false)
       and public.register_may(d.family, 'work')), '[]'::jsonb);
  end if;
  /* Morning watch's items: a post waiting on the client near its day and
     a report not sent by its due day urgent, then
     tasks late or due today, then the clients'. */
  v_watch := public.morning_watch_detect();
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', i ->> 'key',
      'group', case when i ->> 'kind' in ('report_late', 'post_waiting') then 'urgent' when i ->> 'kind' in ('task_late', 'task_today') then 'task' else 'client' end,
      'title', case when coalesce(i ->> 'client', '') <> '' and i ->> 'client' is distinct from i ->> 'title'
                    then (i ->> 'client') || ': ' || (i ->> 'title') else i ->> 'title' end,
      'late', i ->> 'kind' in ('task_late', 'invoice_overdue', 'report_late', 'post_waiting') or (i ->> 'kind' in ('next_action', 'lead_followup') and d.n > 0),
      'note', case i ->> 'kind'
        when 'task_late' then case when d.n > 0 then 'Late ' || d.w else 'Late' end
        when 'task_today' then 'Due today'
        when 'next_action' then case when d.n > 0 then 'Follow-up ' || d.w || ' overdue' else 'Follow-up due today' end
        when 'lead_followup' then case when d.n > 0 then 'Follow-up ' || d.w || ' overdue' else 'Follow-up due today' end
        when 'client_quiet' then 'No contact for ' || d.w
        when 'set_waiting' then 'Waiting on the client ' || d.w
        when 'invoice_overdue' then d.w || ' overdue'
        when 'post_waiting' then 'Waiting on the client · Post date ' || public.register_day((w.i ->> 'due')::date)
        when 'report_late' then case when coalesce((i ->> 'unsent')::boolean, false) then 'Not sent · ' else '' end
                             || case when d.n > 0 then 'Late ' || d.w else 'Late' end
        else '' end,
      'url', case o ->> 'kind'
        when 'task' then '/admin/?s=work&open=' || (o ->> 'id')
        when 'set' then '/admin/?s=review&client=' || coalesce(o ->> 'client_id', '') || '&set=' || (o ->> 'id')
        when 'report' then '/admin/?s=reports&report=' || (o ->> 'id')
        else '/admin/?s=clients&client=' || coalesce(o ->> 'slug', o ->> 'id') || coalesce('&tab=' || (o ->> 'tab'), '') end)
      order by w.n)
    from jsonb_array_elements(case when jsonb_typeof(v_watch) = 'array' then v_watch else '[]'::jsonb end) with ordinality as w (i, n)
    cross join lateral (select w.i -> 'open' as o) x
    /* A day count as the Dashboard says it: 1 day, 4 days. */
    cross join lateral (select coalesce((w.i ->> 'days')::integer, 0) as n,
      coalesce((w.i ->> 'days')::integer, 0) || case when coalesce((w.i ->> 'days')::integer, 0) = 1 then ' day' else ' days' end as w) d), '[]'::jsonb);
  /* The caller's other unread notifications, newest first, eight at most. */
  v_items := v_items || coalesce((select jsonb_agg(jsonb_build_object('key', 'notice:' || n.id,
      'group', 'notice', 'title', left(n.title || coalesce(': ' || nullif(btrim(n.body), ''), ''), 200),
      'since', n.created_at, 'url', public.ops_notification_url(n)) order by n.created_at desc)
    from (select x.* from public.ops_notifications x
           where x.team_member_id = me.id and x.read_at is null and x.hidden_at is null
             and x.kind not in (select k.kind from public.team_mail_ack_kinds k)
           order by x.created_at desc limit 8) n), '[]'::jsonb);
  return v_items;
end $$;
revoke all on function public.team_mail_detect() from public, anon, authenticated;

select public.functions_tidy();
