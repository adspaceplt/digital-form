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
-- ORDER: this file, then the pages (an older page ignores `sla` and never
--   sends the two keys).
-- SAFE TO RUN TWICE: seeds guarded by `not exists`; create or replace.
-- ROLLBACK: run `perf_settings_set` as schema.sql stood before this file
--   (RATE TARGETS IN PERFORMANCE SETTINGS, 2026-12-07-rate-targets-in-settings.sql)
--   and `perf_ops_rate` as it stood (FEEDBACK SATISFACTION RATE,
--   2026-11-27-feedback-satisfaction-rate.sql), then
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
  h_ir   numeric := coalesce(public.perf_setting('sla_internal_review_hours', p_period), 72);
  h_rv   numeric := coalesce(public.perf_setting('sla_revision_hours', p_period), 48);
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

select public.functions_tidy();
