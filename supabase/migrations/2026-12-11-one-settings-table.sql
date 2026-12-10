-- ===========================================================================
-- ONE SETTINGS TABLE (audit 2, release 16b, S2; QR, 2026-12-09; approved by
-- the coordinator for QR, 2026-12-11)
-- ===========================================================================
-- WHY: three tables held one kind of fact, a figure or default effective
-- from a day: `app_settings` (key, from_date, numeric), `perf_settings`
-- (key, from_period, numeric(14,2)) and `personnel_settings` (key, text,
-- undated). One dated table holds them all.
--
-- WHAT IT CHANGES
--   * `settings` (section, key, from_date, value jsonb, set_by_id, set_at),
--     primary key (section, key, from_date); sections `app`, `performance`
--     (from_date a quarter's first day, as `perf_settings` held it) and
--     `personnel` (a default dated on the day it was saved; the latest is
--     the one in force). An app or performance value is a number, a
--     personnel value a string. RLS on, no policy, closed to every page.
--   * Backfilled whole from the three tables (personnel dated by its
--     `updated_at` in the agency's zone). A run while the old tables stand
--     adds only rows `settings` lacks (a planned day withdrawn between this
--     file and the drop would come back: apply the drop the same hour).
--   * Every reader and writer restated over `settings`, each answering as
--     before (`tests/settingstablesql.js` holds every key output-equal):
--     app_setting, app_settings_read, app_settings_set, client_email_set,
--     report_links_set, creator_bill_auto_set, payments_left_out,
--     payments_left_out_read, payments_left_out_set, auto_send_set,
--     portal_switch_set, manual_send_set, perf_setting, perf_settings_read,
--     perf_settings_set, personnel_settings_get, personnel_settings_set,
--     personnel_export. Every screen reads and saves the same.
--   * The old tables stay, unwritten, until
--     2026-12-11-old-settings-tables-dropped.sql.
--
-- ORDER: this file; then `bukku-sync` (it reads `settings` for the saved
--   payroll accounts' mark); then the drop file. An old tab reads and saves
--   through the same functions. Between this file and the deploy, the
--   running bukku-sync reads the old table's mark, which nothing writes.
--
-- ROLLBACK: restate the eighteen functions as main held them before this
--   file (each from its last band); the three tables still hold every row
--   as of this file (a save made after it is lost unless copied back:
--   insert into public.app_settings (key, from_date, value, set_by, set_at)
--   select key, from_date, (value #>> '{}')::numeric, set_by_id, set_at
--   from public.settings where section = 'app' on conflict (key, from_date)
--   do update set value = excluded.value, set_by = excluded.set_by,
--   set_at = excluded.set_at; likewise performance into perf_settings and
--   the latest personnel row a key into personnel_settings); drop table
--   public.settings. Safe to run twice.
-- ===========================================================================

-- ONE SETTINGS TABLE ---------------------------------------------------------

create table if not exists public.settings (
  section   text not null check (section in ('app', 'performance', 'personnel')),
  key       text not null,
  from_date date not null,
  value     jsonb not null,
  set_by_id uuid,
  set_at    timestamptz not null default now(),
  primary key (section, key, from_date),
  constraint settings_value_kind check (case when section = 'personnel' then jsonb_typeof(value) = 'string' else jsonb_typeof(value) = 'number' end),
  constraint settings_quarter check (section <> 'performance' or (from_date >= date '2026-07-01'
    and extract(day from from_date) = 1 and extract(month from from_date) in (1, 4, 7, 10)))
);
alter table public.settings enable row level security;
revoke all on table public.settings from public, anon, authenticated;
alter table public.settings drop constraint if exists settings_set_by_id_fkey;
alter table public.settings add constraint settings_set_by_id_fkey foreign key (set_by_id) references public.team_members(id) on delete set null;

do $$
begin
  if to_regclass('public.app_settings') is not null then
    execute $q$insert into public.settings (section, key, from_date, value, set_by_id, set_at)
      select 'app', s.key, s.from_date, to_jsonb(s.value), s.set_by, s.set_at from public.app_settings s
      on conflict (section, key, from_date) do nothing$q$;
  end if;
  if to_regclass('public.perf_settings') is not null then
    execute $q$insert into public.settings (section, key, from_date, value, set_by_id, set_at)
      select 'performance', s.key, s.from_period, to_jsonb(s.value), s.set_by, s.set_at from public.perf_settings s
      on conflict (section, key, from_date) do nothing$q$;
  end if;
  if to_regclass('public.personnel_settings') is not null then
    execute $q$insert into public.settings (section, key, from_date, value, set_by_id, set_at)
      select 'personnel', s.key, (s.updated_at at time zone public.agency_tz())::date, to_jsonb(s.value), s.updated_by, s.updated_at
        from public.personnel_settings s
      on conflict (section, key, from_date) do nothing$q$;
  end if;
end $$;

create or replace function public.app_setting(p_key text, p_at date)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.value from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s where s.key = p_key and s.from_date <= coalesce(p_at, (now() at time zone public.agency_tz())::date)
      order by s.from_date desc limit 1),
    (select s.value from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s where s.key = p_key and s.set_by is null order by s.from_date limit 1))
$$;
create or replace function public.app_settings_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_team boolean := public.is_team();
begin
  return jsonb_build_object(
    'today', (now() at time zone public.agency_tz())::date,
    'admin', v_team and public.allowed('admin'),
    'settings', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'from', s.from_date, 'value', s.value,
                   'by', case when v_team then (select t.name from public.team_members t where t.id = s.set_by) end,
                   'at', case when v_team then s.set_at end)
                 order by s.key, s.from_date) from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s
                where v_team or s.key in ('sst_pct', 'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24', 'fx_sgd', 'ad_prepay_pct', 'ad_credit_fee_pct', 'quote_reply_days')),
                '[]'::jsonb));
end $$;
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
    'reveal_seconds', 'ad_prepay_pct', 'ad_credit_fee_pct', 'key_tries_max', 'key_tries_minutes',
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
       or (v_k = 'key_tries_max' and (v_v < 3 or v_v > 50 or v_v <> trunc(v_v)))
       or (v_k = 'key_tries_minutes' and (v_v < 5 or v_v > 1440 or v_v <> trunc(v_v)))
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
        and exists (select 1 from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s where s.key = v_k and s.from_date = p_from)
        and exists (select 1 from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s where s.key = v_k and s.from_date < p_from)
        and public.app_setting(v_k, p_from - 1) = v_v;
      if v_drop then
        delete from public.settings s where s.section = 'app' and s.key = v_k and s.from_date = p_from;
      else
        insert into public.settings (section, key, from_date, value, set_by_id, set_at)
        values ('app', v_k, p_from, to_jsonb(v_v), v_me.id, now())
        on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
      end if;
      v_name := case v_k when 'lead_followup_hours' then 'Lead follow-up limit' when 'proposal_followup_days' then 'Proposal follow-up limit'
        when 'vic_lead_followup_hours' then 'VIC lead follow-up limit' when 'vic_proposal_followup_days' then 'VIC proposal follow-up limit'
        when 'sst_pct' then public.agency('tax_label') when 'term_1_3' then 'Term discount, under 3 months' when 'term_4_5' then 'Term discount, 3 to 5 months'
        when 'term_6_11' then 'Term discount, 6 to 11 months' when 'term_12_23' then 'Term discount, 12 to 17 months' when 'term_18_23' then 'Term discount, 18 to 23 months' when 'term_24' then 'Term discount, 24 months'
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
        when 'key_tries_max' then 'Invalid links and codes, locked after' when 'key_tries_minutes' then 'Invalid links and codes, locked for'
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
        when 'watch_client_wait_before_post_days' then 'Morning watch, post waiting on the client'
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
        when 'cash_risk_late_pct' then 'Cash flow: high risk from share of invoices paid late' when 'cash_risk_top' then 'Cash flow: high-risk payers highlighted'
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
        when v_k = 'key_tries_max' then ' attempts'
        when v_k = 'key_tries_minutes' then ' minutes'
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
create or replace function public.client_email_set(p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was  numeric;
  v_to   numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_was := public.app_setting('client_email_on', v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', 'client_email_on', v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          'Send by email: ' || case when v_was = 1 then 'On' else 'Off' end || ' → ' ||
          case when v_to = 1 then 'On' else 'Off' end || ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.report_links_set(p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me     public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was  numeric;
  v_to   numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_was := public.app_setting('report_post_links', v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', 'report_post_links', v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          'Posts linked to tasks: ' || case when v_was = 1 then 'On' else 'Off' end || ' → ' ||
          case when v_to = 1 then 'On' else 'Off' end || ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.creator_bill_auto_set(p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_was := public.app_setting('creator_bill_on_completed', v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', 'creator_bill_on_completed', v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          'Bill creators on Completed: ' || case when v_was = 1 then 'On' else 'Off' end || ' → ' ||
          case when v_to = 1 then 'On' else 'Off' end || ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.payments_left_out()
returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.id order by x.id), '{}'::bigint[]) from (
    select substring(s.key from '^bukku_left_out:([0-9]{1,15})$')::bigint as id,
           (array_agg(s.value order by s.from_date desc, s.set_at desc))[1] as v
      from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s
     where s.key ~ '^bukku_left_out:[0-9]{1,15}$'
       and s.from_date <= (now() at time zone public.agency_tz())::date
     group by s.key) x
   where x.v = 1
$$;
create or replace function public.payments_left_out_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if (public.ops_me()).id is null or not public.ops_granted('team.settings', 'manage') then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'accounts', to_jsonb(public.payments_left_out()),
    'saved', exists (select 1 from (select x.key, x.from_date, (x.value #>> '{}')::numeric as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'app') s where s.key = 'bukku_left_out_saved'));
end $$;
create or replace function public.payments_left_out_set(p_accounts jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_ids bigint[] := '{}';
  v_was bigint[];
  x jsonb;
  v_id bigint;
  v_gone integer := 0;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(coalesce(p_accounts, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_accounts) > 500 then
    return jsonb_build_object('error', 'bad-accounts');
  end if;
  for x in select y from jsonb_array_elements(p_accounts) y loop
    if jsonb_typeof(x) not in ('number', 'string') or (x #>> '{}') !~ '^[0-9]{1,15}$' then return jsonb_build_object('error', 'bad-accounts'); end if;
    v_ids := v_ids || (x #>> '{}')::bigint;
  end loop;
  v_was := public.payments_left_out();
  foreach v_id in array v_ids loop
    insert into public.settings (section, key, from_date, value, set_by_id) values ('app', 'bukku_left_out:' || v_id, v_today, to_jsonb(1), me.id)
    on conflict (section, key, from_date) do update set value = to_jsonb(1), set_by_id = me.id, set_at = now();
  end loop;
  foreach v_id in array v_was loop
    if not (v_id = any (v_ids)) then
      insert into public.settings (section, key, from_date, value, set_by_id) values ('app', 'bukku_left_out:' || v_id, v_today, to_jsonb(0), me.id)
      on conflict (section, key, from_date) do update set value = to_jsonb(0), set_by_id = me.id, set_at = now();
    end if;
  end loop;
  insert into public.settings (section, key, from_date, value, set_by_id) values ('app', 'bukku_left_out_saved', v_today, to_jsonb(1), me.id)
  on conflict (section, key, from_date) do update set value = to_jsonb(1), set_by_id = me.id, set_at = now();
  delete from public.bukku_docs d where d.kind in ('bill', 'expense') and d.account_ids && v_ids;
  get diagnostics v_gone = row_count;
  update public.bukku_doc_marks set back_to = null where kind in ('bill', 'expense');
  return jsonb_build_object('ok', true, 'accounts', to_jsonb(public.payments_left_out()), 'removed', v_gone);
end $$;
create or replace function public.auto_send_set(p_kind text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_key   text := case p_kind when 'email' then 'auto_email_on' when 'whatsapp' then 'auto_whatsapp_on' end;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_key is null then return jsonb_build_object('error', 'bad-kind'); end if;
  v_was := public.app_setting_must(v_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', v_key, v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          case p_kind when 'email' then 'Automatic emails: ' else 'Automatic WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.portal_switch_set(p_key text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_key is null or p_key not in ('ai_on', 'email_on', 'whatsapp_on') then return jsonb_build_object('error', 'bad-key'); end if;
  v_was := public.app_setting_must(p_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', p_key, v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Portal switches',
          case p_key when 'ai_on' then 'AI: ' when 'email_on' then 'Email: ' else 'WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.manual_send_set(p_channel text, p_on boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me      public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  v_key   text := case p_channel when 'email' then 'client_email_on' when 'whatsapp' then 'client_wa_on' end;
  v_was   numeric;
  v_to    numeric := case when coalesce(p_on, false) then 1 else 0 end;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if v_key is null then return jsonb_build_object('error', 'bad-kind'); end if;
  v_was := public.app_setting_must(v_key, v_today);
  if v_was is not distinct from v_to then return jsonb_build_object('ok', true); end if;
  insert into public.settings (section, key, from_date, value, set_by_id, set_at)
  values ('app', v_key, v_today, to_jsonb(v_to), me.id, now())
  on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Settings',
          case p_channel when 'email' then 'Send by email: ' else 'Send on WhatsApp: ' end ||
          case when v_was = 1 then 'On' else 'Off' end || ' → ' || case when v_to = 1 then 'On' else 'Off' end ||
          ' · from ' || public.register_day(v_today));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.perf_setting(p_key text, p_at date)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.value from (select x.key, x.from_date as from_period, (x.value #>> '{}')::numeric(14,2) as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'performance') s where s.key = p_key and s.from_period <= p_at
      order by s.from_period desc limit 1),
    (select s.value from (select x.key, x.from_date as from_period, (x.value #>> '{}')::numeric(14,2) as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'performance') s where s.key = p_key order by s.from_period limit 1))
$$;
create or replace function public.perf_settings_read(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_err text;
begin
  v_err := public.perf_check(p_token, 'view');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  return jsonb_build_object(
    'admin', public.perf_is_admin(),
    'settings', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'from', s.from_period,
        'word', public.perf_quarter_word(s.from_period), 'value', s.value,
        'by', (select t.name from public.team_members t where t.id = s.set_by), 'at', s.set_at)
        order by s.key, s.from_period) from (select x.key, x.from_date as from_period, (x.value #>> '{}')::numeric(14,2) as value, x.set_by_id as set_by, x.set_at from public.settings x where x.section = 'performance') s), '[]'::jsonb),
    'confirmed', jsonb_build_object(
      'quarter', (select max(r.period) from public.perf_rewards r where r.kind = 'quarter'),
      'period', (select max(r.period) from public.perf_rewards r where r.kind = 'period')),
    'events', public.perf_reward_events(array['settings_set'], null));
end $$;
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
      insert into public.settings (section, key, from_date, value, set_by_id, set_at)
      values ('performance', v_k, v_from, to_jsonb(v_v::numeric(14,2)), v_me.id, now())
      on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
      v_changed := v_changed || jsonb_build_array(jsonb_build_object('key', v_k, 'from', v_was, 'to', v_v));
    end if;
  end loop;
  if jsonb_array_length(v_changed) > 0 then
    perform public.perf_log(null, null, 'settings_set', jsonb_build_object('from_period', v_from,
      'word', public.perf_quarter_word(v_from), 'changed', v_changed));
  end if;
  return public.perf_settings_read(p_token);
end $$;
create or replace function public.personnel_settings_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ops_granted('team.settings', 'work') or public.ops_granted('team.personnel', 'work')) then
    return jsonb_build_object('error', 'denied');
  end if;
  return jsonb_build_object('ok', true, 'values', (select jsonb_object_agg(x.key, x.value) from (select distinct on (y.key) y.key, y.value #>> '{}' as value from public.settings y where y.section = 'personnel' order by y.key, y.from_date desc) x),
    'spec', public.personnel_setting_spec());
end $$;
create or replace function public.personnel_settings_set(p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.team_members; spec jsonb := public.personnel_setting_spec(); k text; v text; was text; moves text[] := '{}';
begin
  if not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then return jsonb_build_object('error', 'bad-value'); end if;
  me := public.ops_me();
  for k, v in select key, value from jsonb_each_text(p_values) loop
    if not spec ? k then return jsonb_build_object('error', 'bad-value', 'key', k); end if;
    v := btrim(coalesce(v, ''));
    if spec ->> k = '*' then
      if v !~ '^[A-Za-z0-9 ._-]{1,20}$' then return jsonb_build_object('error', 'bad-value', 'key', k); end if;
    elsif not (v = any (string_to_array(spec ->> k, '|'))) then
      return jsonb_build_object('error', 'bad-value', 'key', k);
    end if;
  end loop;
  for k, v in select key, btrim(value) from jsonb_each_text(p_values) loop
    select x.value #>> '{}' into was from public.settings x where x.section = 'personnel' and x.key = k order by x.from_date desc limit 1;
    if was is distinct from v then
      insert into public.settings (section, key, from_date, value, set_by_id, set_at)
      values ('personnel', k, (now() at time zone public.agency_tz())::date, to_jsonb(v), me.id, now())
      on conflict (section, key, from_date) do update set value = excluded.value, set_by_id = excluded.set_by_id, set_at = now();
      moves := moves || (k || ': ' || coalesce(was, 'not set') || ' → ' || v);
    end if;
  end loop;
  if cardinality(moves) > 0 then
    insert into public.activity_log (actor, action, subject, detail)
    values (coalesce(me.name, 'admin'), 'team.changed', 'AutoCount HRMS', array_to_string(moves, ' · '));
  end if;
  return public.personnel_settings_get();
end $$;
create or replace function public.personnel_export(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; me public.team_members; rows jsonb; n integer; today date := public.personnel_today();
begin
  e := public.personnel_check(p_token);
  if e is not null then return jsonb_build_object('error', e); end if;
  me := public.ops_me();
  select coalesce(jsonb_agg(jsonb_build_object(
      'member', t.id, 'code', t.staff_code, 'name', t.name, 'designation', t.designation, 'email', t.email,
      'department', t.department_id, 'department_code', d.ac_code, 'active', t.active,
      'data', coalesce(r.data, '{}'::jsonb), 'join_date', r.join_date,
      'confirm_date', public.personnel_confirm_date(r.join_date, r.probation_months),
      'employee_status', r.employee_status, 'employee_type', r.employee_type, 'contract_end', r.contract_end,
      'superior_code', (select u.staff_code from public.team_members u where u.id = r.superior_id),
      'basic_rate', case
        when s.confirmed is not null and (public.personnel_confirm_date(r.join_date, r.probation_months) is null
             or public.personnel_confirm_date(r.join_date, r.probation_months) <= today) then s.confirmed
        else coalesce(s.probation, s.confirmed) end)
      order by t.staff_code nulls last, t.name), '[]'::jsonb), count(*)
    into rows, n
    from public.team_members t
    left join public.personnel_records r on r.team_member_id = t.id
    left join public.personnel_salaries s on s.team_member_id = t.id
    left join public.departments d on d.id = t.department_id
   where t.active and not coalesce(t.system, false) and t.removed_at is null;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, 'admin'), 'team.changed', 'AutoCount HRMS', 'Downloaded for AutoCount: ' || n || ' colleagues');
  return jsonb_build_object('ok', true, 'rows', rows,
    'settings', (select jsonb_object_agg(x.key, x.value) from (select distinct on (y.key) y.key, y.value #>> '{}' as value from public.settings y where y.section = 'personnel' order by y.key, y.from_date desc) x));
end $$;

-- END OF ONE SETTINGS TABLE --------------------------------------------------

select public.functions_tidy();
