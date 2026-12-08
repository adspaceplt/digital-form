-- ===========================================================================
-- CASH FLOW FORECAST (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026: the Cash flow tab was weak; its weeks covered the
-- month's open invoices and then read zero, and Slowest payers needed
-- better figures. "Imagine a listed company's report." Built without a
-- mockup at QR's word; Analytics' access is unchanged.
--
-- WHAT IT CHANGES
--   * `payments_cash_flow(currency)` answers a 13-week rolling forecast:
--     each open instalment on its due date moved by its payer's own average
--     days late over 12 months; what a payer, a vendor or an expense
--     account was billed every month of the last `cash_recurring_months`
--     full months, expected again on its usual day at its median month,
--     after its usual days to pay; every creator booking posted with a fee
--     and no bill yet, on its Pay by; each week's in, out, how much of each
--     is expected rather than invoiced, and the closing position from an
--     opening of none (no Bukku bank balance is held: `bank` false). Also
--     receivables by age today and 30 days ago, with a client drill-down;
--     days to collect at each of the last 11 month ends and today; the last
--     13 weeks as paid; and Slowest payers with average days late, the
--     share paid late, the overdue and its oldest date, and a risk mark
--     from the three Business settings below, the median payer's days late
--     as the reference.
--   * Business settings (Settings, Clients: Analytics), each through
--     `app_settings_set`: `cash_recurring_months` (3, 1 to 12),
--     `cash_risk_days` (30, 1 to 365), `cash_risk_late_pct` (50, 1 to 100),
--     `cash_risk_top` (5, 1 to 10: how many High risk payers are drawn red).
--
-- ORDER: this file, then the page (an old tab reads the old fields, which
-- the answer still carries). Safe to run twice.
-- ROLLBACK: restate `payments_cash_flow` and `app_settings_set` from
-- 2026-12-07-home-currency-functions.sql; the four settings' rows may stay.
-- ===========================================================================

insert into public.app_settings (key, from_date, value)
select k, date '2023-08-14', v from (values ('cash_recurring_months', 3), ('cash_risk_days', 30), ('cash_risk_late_pct', 50), ('cash_risk_top', 5)) s(k, v)
 where not exists (select 1 from public.app_settings x where x.key = s.k);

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
    'watch_on', 'watch_at', 'watch_quiet_days', 'watch_wait_days', 'watch_refresh_day', 'leave_notice_days',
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
     and coalesce((p_values ->> 'voice_close_s')::numeric, public.app_setting('voice_close_s', p_from), 10)
      >= coalesce((p_values ->> 'voice_wrap_s')::numeric, public.app_setting('voice_wrap_s', p_from), 30) then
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

create or replace function public.payments_cash_flow(p_currency text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_from date;
  v_y1 date;
  v_m0 date;
  v_m1 date;
  v_wk0 date;
  v_end date;
  v_scope jsonb;
  v_all boolean;
  v_cur text;
  v_curs jsonb;
  v_docs jsonb;
  v_how jsonb;
  v_weeks jsonb;
  v_later jsonb;
  v_months jsonb;
  v_cats jsonb;
  v_late jsonb;
  v_tot jsonb;
  v_age jsonb;
  v_age_prev jsonb;
  v_age_by jsonb;
  v_dso jsonb;
  v_past jsonb;
  v_med numeric;
  v_read timestamptz;
  v_in jsonb;
  v_out jsonb;
  v_exp jsonb;
  v_rec integer := greatest(1, coalesce(public.app_setting('cash_recurring_months', null), 3))::integer;
  v_rdays numeric := coalesce(public.app_setting('cash_risk_days', null), 30);
  v_rpct numeric := coalesce(public.app_setting('cash_risk_late_pct', null), 50);
begin
  if me.id is null or not public.allowed('clients.billing', 'manage') or not public.analytics_on() then
    return jsonb_build_object('error', 'denied');
  end if;
  v_scope := public.invoice_scope();
  if v_scope ? 'error' then return jsonb_build_object('error', v_scope ->> 'error'); end if;
  v_all := coalesce((v_scope ->> 'all')::boolean, false);
  v_from := (v_today - interval '24 months')::date;
  v_y1 := (v_today - interval '12 months')::date;
  v_m0 := (date_trunc('month', v_today) - interval '11 months')::date;
  v_m1 := date_trunc('month', v_today)::date;
  v_wk0 := v_today - (extract(isodow from v_today)::integer - 1);
  v_end := v_wk0 + 91;

  /* Every invoice of the caller's clients, read once. A payer is its client,
     else its Bukku contact. */
  select coalesce(jsonb_agg(jsonb_build_object('doc', x.doc_id, 'payer', coalesce(x.client_id::text, 'c' || x.contact_id),
           'client', x.client_id, 'name', coalesce(x.client_name, x.payer), 'slug', x.slug, 'doc_date', x.doc_date, 'due', x.due,
           'amount', x.amount, 'balance', x.balance, 'paid_on', x.paid_on, 'currency', x.currency,
           'overdue', x.overdue, 'overdue_from', x.overdue_from, 'terms', x.terms)), '[]'::jsonb)
    into v_docs
    from public.payment_docs(v_scope, v_from) x;

  /* Every document of ours (an open bill a row an instalment). */
  select coalesce(jsonb_agg(jsonb_build_object('src', b.source, 'key', b.source || ':' || coalesce(b.contact_id::text, b.category, ''),
           'due', coalesce((t ->> 'due')::date, b.due), 'doc_date', b.doc_date,
           'amt', coalesce((t ->> 'open')::numeric, 0), 'late', coalesce((t ->> 'due')::date < v_today, false),
           'currency', b.currency, 'paid_on', b.paid_on, 'amount', b.amount, 'category', b.category, 'balance', b.balance)), '[]'::jsonb)
    into v_out
    from public.payments_book(v_today) b
    left join lateral jsonb_array_elements(case when b.balance > 0 then b.terms else '[]'::jsonb end) t on true
   where b.source <> 'client' and (b.balance > 0 or coalesce(b.paid_on, b.doc_date) >= least(v_m0, v_today - 120))
     and (v_all or (b.source in ('creator', 'supplier') and b.client_id is not null and public.client_seen(b.client_id, 'view')));

  select coalesce(jsonb_agg(c.currency order by c.currency <> public.agency('currency'), c.currency), '[]'::jsonb) into v_curs
    from (select d ->> 'currency' as currency from jsonb_array_elements(v_docs) d
          union select o ->> 'currency' from jsonb_array_elements(v_out) o) c
   where c.currency is not null;
  v_cur := case when p_currency is not null and v_curs ? p_currency then p_currency
                when v_curs ? public.agency('currency') or jsonb_array_length(v_curs) = 0 then public.agency('currency')
                else v_curs ->> 0 end;

  /* How each payer pays, over the invoices paid in full in 12 months: days
     past the due date (early counts none), days from invoice to paid, and
     how many were paid late. */
  select coalesce(jsonb_object_agg(h.payer, jsonb_build_object('late', h.late, 'days', h.days, 'paid', h.paid, 'paid_late', h.paid_late, 'term', h.term)), '{}'::jsonb)
    into v_how
    from (select d.payer, round(avg(greatest(0, d.paid_on - d.due)), 1) as late, round(avg(greatest(0, d.paid_on - d.doc_date)), 1) as days,
                 count(*) as paid, count(*) filter (where d.paid_on > d.due) as paid_late, round(avg(d.due - d.doc_date)) as term
            from jsonb_to_recordset(v_docs) as d(payer text, doc_date date, due date, amount numeric, balance numeric, paid_on date, currency text)
           where d.currency = v_cur and d.balance <= 0 and d.paid_on > v_y1
           group by d.payer) h;

  /* Expected in: each open instalment on its due date moved by its payer's
     own average days late (an overdue one not yet expected lands this
     week), and the invoices a payer billed every month of the last
     `cash_recurring_months` full months, expected again on its usual day at
     its usual amount (the median month), from this month where not yet
     billed, collected after its usual days to pay. */
  select coalesce(jsonb_agg(jsonb_build_object('at', greatest(v_wk0, (t ->> 'due')::date + coalesce(round((v_how -> d.payer ->> 'late')::numeric)::integer, 0)),
           'amt', (t ->> 'open')::numeric, 'late', (t ->> 'due')::date < v_today, 'kind', 'due')), '[]'::jsonb)
    into v_in
    from jsonb_to_recordset(v_docs) as d(payer text, balance numeric, currency text, terms jsonb)
    cross join lateral jsonb_array_elements(d.terms) t
   where d.balance > 0 and d.currency = v_cur and (t ->> 'open')::numeric > 0;

  with d as (
    select * from jsonb_to_recordset(v_docs) as d(payer text, doc_date date, amount numeric, currency text) where d.currency = v_cur
  ), mon as (
    select d.payer, date_trunc('month', d.doc_date)::date as m, sum(d.amount) as amt, min(extract(day from d.doc_date)) as day
      from d where d.doc_date >= (v_m1 - make_interval(months => v_rec))::date and d.doc_date < v_m1
     group by 1, 2
  ), rec as (
    select mon.payer, percentile_cont(0.5) within group (order by mon.amt) as amt,
           percentile_cont(0.5) within group (order by mon.day)::integer as day
      from mon group by mon.payer having count(*) >= v_rec
  ), ahead as (
    select rec.payer, rec.amt,
           greatest(v_today, least((g.m + (rec.day - 1))::date, (g.m + interval '1 month' - interval '1 day')::date)) as billed
      from rec
     cross join lateral (select (v_m1 + make_interval(months => k))::date as m from generate_series(0, 4) k) g
     where not (g.m = v_m1 and exists (select 1 from d where d.payer = rec.payer and d.doc_date >= v_m1))
  )
  select v_in || coalesce(jsonb_agg(jsonb_build_object('at', a.billed + coalesce(round((v_how -> a.payer ->> 'days')::numeric)::integer,
                      round((v_how -> a.payer ->> 'term')::numeric)::integer, 0), 'amt', round(a.amt::numeric, 2), 'late', false, 'kind', 'expected')), '[]'::jsonb)
    into v_in
    from ahead a;

  /* Expected out: each open bill on its due date, every creator booking
     posted with its fee and no bill yet on its Pay by, and the bills and
     expenses a vendor (or an expense account) took every month of the last
     `cash_recurring_months`, again on its usual day after its usual days
     to pay. Payroll never enters the portal. */
  with o as (
    select * from jsonb_to_recordset(v_out) as o(src text, key text, doc_date date, paid_on date, amount numeric, currency text)
     where o.currency = v_cur
  ), mon as (
    select o.src, o.key, date_trunc('month', o.doc_date)::date as m, sum(o.amount) as amt, min(extract(day from o.doc_date)) as day
      from o where o.doc_date >= (v_m1 - make_interval(months => v_rec))::date and o.doc_date < v_m1
     group by 1, 2, 3
  ), lag as (
    select o.key, round(avg(greatest(0, o.paid_on - o.doc_date)))::integer as days from o where o.paid_on is not null group by o.key
  ), rec as (
    select mon.src, mon.key, percentile_cont(0.5) within group (order by mon.amt) as amt,
           percentile_cont(0.5) within group (order by mon.day)::integer as day
      from mon group by mon.src, mon.key having count(*) >= v_rec
  )
  select coalesce(jsonb_agg(jsonb_build_object('src', r.src, 'at',
           greatest(v_today, least((g.m + (r.day - 1))::date, (g.m + interval '1 month' - interval '1 day')::date)) + coalesce(l.days, 0),
           'amt', round(r.amt::numeric, 2))), '[]'::jsonb)
    into v_exp
    from rec r
    left join lag l on l.key = r.key
   cross join lateral (select (v_m1 + make_interval(months => k))::date as m from generate_series(0, 4) k) g
   where v_all and not (g.m = v_m1 and exists (select 1 from o where o.key = r.key and o.doc_date >= v_m1));
  select v_exp || coalesce(jsonb_agg(jsonb_build_object('src', 'creator', 'at', greatest(v_wk0, coalesce(op.pay_by, op.posted_on)),
           'amt', f.amount, 'booked', true)), '[]'::jsonb)
    into v_exp
    from public.campaign_options op
    join public.campaigns m on m.id = op.campaign_id
    join public.creator_fees f on f.option_id = op.id
   where op.state in ('posted', 'completed') and op.posted_on is not null and f.currency = v_cur and f.amount > 0
     and not exists (select 1 from public.creator_bills y where y.option_id = op.id and not y.gone)
     and (v_all or public.client_seen(m.client_id, 'view'));

  with wk as (
    select g as n, v_wk0 + g * 7 as start from generate_series(0, 12) g
  ), i as (
    select at, amt, late, kind from jsonb_to_recordset(v_in) as ci(at date, amt numeric, late boolean, kind text)
  ), o as (
    select case when late then v_wk0 else due end as at, amt, late, src, 'due' as kind
      from jsonb_to_recordset(v_out) as co(src text, due date, amt numeric, late boolean, currency text) where currency = v_cur and amt > 0
    union all
    select greatest(v_wk0, at), amt, false, src, case when booked then 'booked' else 'expected' end
      from jsonb_to_recordset(v_exp) as ce(src text, at date, amt numeric, booked boolean)
  ), w as (
    select wk.n, wk.start,
           coalesce((select sum(i.amt) from i where i.at >= wk.start and i.at < wk.start + 7), 0) as cin,
           coalesce((select sum(i.amt) from i where i.kind = 'expected' and i.at >= wk.start and i.at < wk.start + 7), 0) as cin_x,
           coalesce((select sum(i.amt) from i where i.late and i.at >= wk.start and i.at < wk.start + 7), 0) as cin_late,
           coalesce((select sum(o.amt) from o where o.at >= wk.start and o.at < wk.start + 7), 0) as cout,
           coalesce((select sum(o.amt) from o where o.kind = 'expected' and o.at >= wk.start and o.at < wk.start + 7), 0) as cout_x,
           coalesce((select sum(o.amt) from o where o.late and o.at >= wk.start and o.at < wk.start + 7), 0) as cout_late,
           coalesce((select sum(o.amt) from o where o.src = 'supplier' and o.at >= wk.start and o.at < wk.start + 7), 0) as sup,
           coalesce((select sum(o.amt) from o where o.src = 'creator' and o.at >= wk.start and o.at < wk.start + 7), 0) as cre,
           coalesce((select sum(o.amt) from o where o.src = 'other' and o.at >= wk.start and o.at < wk.start + 7), 0) as oth,
           coalesce((select sum(o.amt) from o where o.src = 'expense' and o.at >= wk.start and o.at < wk.start + 7), 0) as xp
      from wk
  ), wc as (
    select w.*, sum(w.cin - w.cout) over (order by w.n) as closing from w
  )
  select jsonb_agg(jsonb_build_object('start', w.start, 'in', w.cin, 'in_expected', w.cin_x, 'in_overdue', w.cin_late,
           'out', w.cout, 'out_expected', w.cout_x, 'out_overdue', w.cout_late,
           'suppliers', w.sup, 'creators', w.cre, 'other', w.oth, 'expenses', w.xp,
           'closing', w.closing) order by w.n),
         jsonb_build_object(
           'in', coalesce((select sum(i.amt) from i where i.at >= v_end and i.kind = 'due'), 0),
           'out', coalesce((select sum(o.amt) from o where o.at >= v_end and o.kind <> 'expected'), 0))
    into v_weeks, v_later
    from wc w;

  /* What stands open today, the Dashboard's tiles and the tab's head. */
  select jsonb_build_object(
      'receivable', coalesce((select sum((t ->> 'open')::numeric) from jsonb_to_recordset(v_docs) as d(balance numeric, currency text, terms jsonb)
                                cross join lateral jsonb_array_elements(d.terms) t where d.balance > 0 and d.currency = v_cur), 0),
      'receivable_overdue', coalesce((select sum(d.overdue) from jsonb_to_recordset(v_docs) as d(balance numeric, currency text, overdue numeric)
                                       where d.balance > 0 and d.currency = v_cur), 0),
      'payable', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(amt numeric, currency text) where currency = v_cur), 0),
      'payable_overdue', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(amt numeric, late boolean, currency text) where currency = v_cur and late), 0),
      'suppliers', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'supplier'), 0),
      'creators', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'creator'), 0),
      'other', coalesce((select sum(amt) from jsonb_to_recordset(v_out) as co(src text, amt numeric, currency text) where currency = v_cur and src = 'other'), 0))
    into v_tot;

  /* The last 13 weeks as paid, the reference for the 13 ahead. */
  select jsonb_build_object(
      'in', coalesce((select sum(d.amount) from jsonb_to_recordset(v_docs) as d(amount numeric, balance numeric, paid_on date, currency text)
                       where d.currency = v_cur and d.balance <= 0 and d.paid_on >= v_wk0 - 91 and d.paid_on < v_wk0), 0),
      'out', coalesce((select sum(o.amount) from jsonb_to_recordset(v_out) as o(amount numeric, balance numeric, paid_on date, currency text)
                        where o.currency = v_cur and coalesce(o.balance, 0) <= 0 and o.paid_on >= v_wk0 - 91 and o.paid_on < v_wk0), 0))
    into v_past;

  /* Receivables by age, by how far each open instalment is past its date:
     today, and as they stood 30 days ago (an invoice since paid at its
     whole amount, one still open at its balance). */
  with t as (
    select d.doc, d.payer, d.client, d.name, d.slug, (x ->> 'due')::date as due, (x ->> 'open')::numeric as amt
      from jsonb_to_recordset(v_docs) as d(doc bigint, payer text, client uuid, name text, slug text, balance numeric, currency text, terms jsonb)
     cross join lateral jsonb_array_elements(d.terms) x
     where d.balance > 0 and d.currency = v_cur and (x ->> 'open')::numeric > 0
  ), b as (
    select t.*, case when v_today - t.due <= 0 then 0 when v_today - t.due <= 30 then 1 when v_today - t.due <= 60 then 2
                     when v_today - t.due <= 90 then 3 else 4 end as k from t
  )
  select (select jsonb_agg(jsonb_build_object('amount', coalesce((select sum(b.amt) from b where b.k = g), 0),
                   'count', (select count(distinct b.doc) from b where b.k = g)) order by g) from generate_series(0, 4) g),
         coalesce((select jsonb_agg(c.j order by c.o desc, c.total desc) from (
           select jsonb_build_object('client', min(b.client::text), 'name', min(b.name), 'slug', min(b.slug), 'total', sum(b.amt),
                    'count', count(distinct b.doc), 'oldest', min(b.due) filter (where b.k > 0),
                    'ages', jsonb_build_array(coalesce(sum(b.amt) filter (where b.k = 0), 0), coalesce(sum(b.amt) filter (where b.k = 1), 0),
                      coalesce(sum(b.amt) filter (where b.k = 2), 0), coalesce(sum(b.amt) filter (where b.k = 3), 0), coalesce(sum(b.amt) filter (where b.k = 4), 0))) as j,
                  coalesce(sum(b.amt) filter (where b.k > 0), 0) as o, sum(b.amt) as total
             from b group by b.payer) c), '[]'::jsonb)
    into v_age, v_age_by;

  with p as (
    select d.due, case when d.balance > 0 then d.balance else d.amount end as amt
      from jsonb_to_recordset(v_docs) as d(doc_date date, due date, amount numeric, balance numeric, paid_on date, currency text)
     where d.currency = v_cur and d.doc_date <= v_today - 30 and (d.balance > 0 or d.paid_on > v_today - 30)
  ), b as (
    select p.amt, case when v_today - 30 - p.due <= 0 then 0 when v_today - 30 - p.due <= 30 then 1 when v_today - 30 - p.due <= 60 then 2
                       when v_today - 30 - p.due <= 90 then 3 else 4 end as k from p
  )
  select jsonb_agg(coalesce((select sum(b.amt) from b where b.k = g), 0) order by g) into v_age_prev from generate_series(0, 4) g;

  /* Days to collect (DSO), each month end of the last 11 and today: what
     stood unpaid then over the 90 days' invoicing before it, times 90. */
  with pt as (
    select (date_trunc('month', v_today) - make_interval(months => k) - interval '1 day')::date as at from generate_series(0, 10) k
    union all select v_today
  ), d as (
    select * from jsonb_to_recordset(v_docs) as d(doc_date date, amount numeric, balance numeric, paid_on date, currency text) where d.currency = v_cur
  )
  select jsonb_agg(jsonb_build_object('at', pt.at, 'owed', x.owed, 'billed', x.billed,
           'dso', case when x.billed > 0 then round(x.owed / x.billed * 90, 1) end) order by pt.at)
    into v_dso
    from pt
   cross join lateral (select
           coalesce((select sum(case when d.balance > 0 then d.balance else d.amount end) from d
                      where d.doc_date <= pt.at and (d.balance > 0 or d.paid_on > pt.at)), 0) as owed,
           coalesce((select sum(d.amount) from d where d.doc_date > pt.at - 90 and d.doc_date <= pt.at), 0) as billed) x;

  /* Twelve months of what was paid: an invoice or a bill once paid in full,
     on the day it was; an expense on its date. Invoiced on each invoice's
     date. A document's row is counted once (the out rows repeat a bill's
     terms, so a paid one, which holds none, stands once). */
  with m as (
    select (v_m0 + make_interval(months => g))::date as m from generate_series(0, 11) g
  ), inv as (
    select * from jsonb_to_recordset(v_docs) as d(amount numeric, paid_on date, doc_date date, balance numeric, currency text) where d.currency = v_cur
  ), paid as (
    select src, paid_on, amount from jsonb_to_recordset(v_out) as co(src text, currency text, paid_on date, amount numeric, balance numeric)
     where currency = v_cur and coalesce(balance, 0) <= 0 and paid_on is not null
  )
  select jsonb_agg(jsonb_build_object('month', m.m,
           'invoiced', coalesce((select sum(inv.amount) from inv where inv.doc_date >= m.m and inv.doc_date < (m.m + interval '1 month')::date), 0),
           'in', coalesce((select sum(inv.amount) from inv where inv.balance <= 0 and inv.paid_on >= m.m and inv.paid_on < (m.m + interval '1 month')::date), 0),
           'suppliers', coalesce((select sum(p.amount) from paid p where p.src = 'supplier' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'creators', coalesce((select sum(p.amount) from paid p where p.src = 'creator' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'other', coalesce((select sum(p.amount) from paid p where p.src = 'other' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0),
           'expenses', coalesce((select sum(p.amount) from paid p where p.src = 'expense' and p.paid_on >= m.m and p.paid_on < (m.m + interval '1 month')::date), 0))
           order by m.m)
    into v_months from m;

  /* The other bills' and expenses' categories over the 12 months, as Bukku
     names the account (never payroll), the largest first. */
  select coalesce(jsonb_agg(jsonb_build_object('category', c.category, 'amount', c.amount, 'count', c.n) order by c.amount desc, c.category), '[]'::jsonb)
    into v_cats
    from (select coalesce(category, '') as category, sum(amount) as amount, count(*) as n
            from jsonb_to_recordset(v_out) as co(src text, currency text, paid_on date, amount numeric, category text, balance numeric)
           where currency = v_cur and src in ('other', 'expense') and coalesce(balance, 0) <= 0 and paid_on >= v_m0
           group by coalesce(category, '')) c;

  /* Slowest payers: each payer's 12 months against the settings. A point
     each for average days late at `cash_risk_days` or more, a share paid
     late at `cash_risk_late_pct` or more, and an overdue amount older than
     `cash_risk_days`: two or more with money still owed is High risk, else
     one or more Watch. The median
     payer's days late is the reference. */
  select percentile_cont(0.5) within group (order by (h.value ->> 'late')::numeric) into v_med from jsonb_each(v_how) h;
  with p as (
    select d.payer, min(d.client::text) as client, min(d.name) as name, min(d.slug) as slug,
           coalesce(sum(d.overdue) filter (where d.balance > 0), 0) as overdue, min(d.overdue_from) filter (where d.balance > 0 and d.overdue > 0) as oldest,
           coalesce(sum(d.balance) filter (where d.balance > 0), 0) as open
      from jsonb_to_recordset(v_docs) as d(payer text, client uuid, name text, slug text, balance numeric, currency text, overdue numeric, overdue_from date)
     where d.currency = v_cur
     group by d.payer
  ), s as (
    select p.*, (v_how -> p.payer ->> 'late')::numeric as late, (v_how -> p.payer ->> 'paid')::integer as paid,
           case when coalesce((v_how -> p.payer ->> 'paid')::numeric, 0) > 0
                then round((v_how -> p.payer ->> 'paid_late')::numeric * 100 / (v_how -> p.payer ->> 'paid')::numeric) end as late_pct
      from p
  ), r as (
    select s.*, (case when s.late >= v_rdays then 1 else 0 end) + (case when s.late_pct >= v_rpct then 1 else 0 end)
              + (case when s.oldest is not null and v_today - s.oldest > v_rdays then 1 else 0 end) as pts
      from s where coalesce(s.late, 0) > 0 or s.overdue > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('client', r.client, 'name', r.name, 'slug', r.slug, 'days_late', r.late, 'paid', coalesce(r.paid, 0),
           'late_pct', r.late_pct, 'overdue', r.overdue, 'oldest', r.oldest, 'open', r.open,
           'risk', case when r.pts >= 2 and r.open > 0 then 'high' when r.pts >= 1 then 'watch' end)
           order by (r.pts >= 2 and r.open > 0) desc, r.pts desc, r.overdue desc, r.late desc nulls last, r.name), '[]'::jsonb)
    into v_late
    from (select * from r order by (r.pts >= 2 and r.open > 0) desc, r.pts desc, r.overdue desc, r.late desc nulls last, r.name limit 12) r;

  select max(m.read_at) into v_read from public.bukku_doc_marks m;
  return jsonb_build_object('ok', true, 'today', v_today, 'currency', v_cur, 'currencies', v_curs, 'all', v_all,
    'totals', v_tot, 'weeks', v_weeks, 'later', v_later, 'past', v_past, 'months', v_months, 'categories', v_cats, 'late', v_late,
    'late_median', v_med, 'ageing', v_age, 'ageing_prev', v_age_prev, 'ageing_by', v_age_by, 'dso', v_dso,
    'opening', null, 'bank', false, 'recurring_months', v_rec,
    'read_at', v_read);
end $$;
revoke all on function public.payments_cash_flow(text) from public, anon;
grant execute on function public.payments_cash_flow(text) to authenticated;

-- END OF CASH FLOW FORECAST --------------------------------------------------
