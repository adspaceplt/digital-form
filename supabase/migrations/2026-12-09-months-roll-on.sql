-- ===========================================================================
-- MONTHS ROLL ON — a client's next content month is made by itself from the
-- last one, and a post's blank dates come from its template.
-- 2026-12-09. Safe to run twice. Rollback at the foot. Mirrored byte for byte
-- in supabase/schema.sql under the same banner.
--
-- WHY (simplicity audit #1 and #6, QR's go 9 Dec): New month was pressed for
-- every client every month to retype the same plan, and a post's line was
-- refused for a blank date its template already knows.
--
-- WHAT CHANGED
--   1. `ops_months_roll()`: each active client whose latest month is last
--      month (not cancelled) gets this month on that month's start day,
--      through `ops_engagement_upsert` as last month's manager (else its
--      maker, who then manages it): posts planned, reports, start day and
--      the covering service line copied; the Drive folder and the meeting
--      are left for the month. Run by the existing nightly
--      `ops-repeats-daily` job (`ops_recurring_daily`, 00:10 Malaysia time),
--      first thing. Nothing is refused; New month stays for a month made
--      early or by hand. The closed loop from a quotation stays held.
--   2. `ops_create_pieces` no longer refuses `dates-required`: a blank Draft
--      due or Due date is worked out from the format's template offsets
--      (business days back from the post date, else on from today), never
--      breaking the order; a date typed stands; a format with no offsets
--      leaves the date blank.
--
-- ORDER: this file, then the page (js/ops.js stops refusing a blank date).
-- An old open tab still refuses a blank date on the page; nothing else
-- differs. A failed run leaves the functions as they were.
--
-- ROLLBACK
--   Run ops_create_pieces from 2026-10-12-pieces-of-their-own.sql and
--   ops_recurring_daily from 2026-12-06-tone-sweep-10.sql again; then
--   drop function if exists public.ops_months_roll();
--   Months already made stay (each its own row, removable from its ⋯).
-- ===========================================================================

create or replace function public.ops_months_roll()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  today  date := (now() at time zone public.agency_tz())::date;
  per    text := to_char((now() at time zone public.agency_tz())::date, 'YYYY-MM');
  prev   text := to_char(((now() at time zone public.agency_tz())::date - interval '1 month')::date, 'YYYY-MM');
  e      record;
  who    record;
  line   uuid;
  r      jsonb;
  out    jsonb := '[]'::jsonb;
  was    text := current_setting('request.jwt.claims', true);
begin
  /* A client whose latest month is last month, still running (not
     cancelled), on that month's start day or after: this month is made from
     it, its plan alone (manager, posts planned, reports, start day, service
     line); the Drive folder and the meeting are the new month's own. A
     client whose months stopped is never rolled on. */
  for e in
    select o.* from public.ops_engagements o
      join public.clients c on c.id = o.client_id and c.stage = 'active'
     where o.period = prev and o.status <> 'cancelled'
       and extract(day from today)::integer >= coalesce(o.start_day, 1)
       and not exists (select 1 from public.ops_engagements x where x.client_id = o.client_id and x.period >= per)
  loop
    /* The line: the one confirmed term line covering this month, else last
       month's where it is a running line with no term. */
    line := null;
    select min(l.id::text)::uuid into line
      from public.client_services l
     where l.client_id = e.client_id and l.state = 'confirmed' and l.archived_at is null
       and l.start_on ~ '^\d{4}-\d{2}-\d{2}'
       and (coalesce(l.term_adjust, false) or coalesce(l.tenure, 1) > 1)
       and per >= left(l.start_on, 7)
       and per <= to_char(date_trunc('month', left(l.start_on, 10)::date)
                          + make_interval(months => greatest(1, coalesce(l.tenure, 1)) - 1), 'YYYY-MM')
    having count(*) = 1;
    if line is null and e.service_line_id is not null then
      select l.id into line from public.client_services l
       where l.id = e.service_line_id and l.state = 'confirmed' and l.archived_at is null
         and not (coalesce(l.term_adjust, false) or coalesce(l.tenure, 1) > 1);
    end if;
    /* Made as last month's manager, else whoever made it (then the manager). */
    r := null;
    for who in
      select tm.id, tm.email, tm.auth_user_id from public.team_members tm
       where tm.active and tm.email is not null and tm.auth_user_id is not null
         and tm.id in (e.manager_id, e.created_by)
       order by (tm.id = e.manager_id) desc
    loop
      perform set_config('request.jwt.claims',
        jsonb_build_object('email', who.email, 'sub', who.auth_user_id, 'role', 'authenticated')::text, true);
      begin
        r := public.ops_engagement_upsert(jsonb_strip_nulls(jsonb_build_object(
          'client_id', e.client_id, 'period', per, 'new', true,
          'manager_id', who.id, 'planned_count', e.planned_count,
          'reports', to_jsonb(coalesce(e.reports, '{}'::text[])), 'start_day', e.start_day,
          'service_line_id', line)));
      exception when others then
        r := jsonb_build_object('error', sqlerrm);
      end;
      exit when not (r ? 'error');
    end loop;
    out := out || jsonb_build_object('client_id', e.client_id, 'period', per,
                                     'result', coalesce(r, '{"error":"no-colleague"}'::jsonb));
  end loop;
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return out;
end $$;
revoke all on function public.ops_months_roll() from public, anon, authenticated;

create or replace function public.ops_recurring_daily()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a   record;
  pp  text;
  out jsonb := '[]'::jsonb;
  was text := current_setting('request.jwt.claims', true);
begin
  /* Each active client's next content month is made on its start day from
     the month before (simplicity audit #1, 2026-12-09). */
  perform public.ops_months_roll();
  update public.ops_recurring_rules r
     set last_error = 'No active colleague can create it: the colleague who scheduled it and the colleague assigned to its task have left.',
         last_error_at = now()
   where r.active
     and not exists (
       select 1 from public.team_members tm
        where tm.active and tm.email is not null
          and tm.id in (r.created_by,
                        (select x.team_member_id from public.ops_task_assignees x
                          where x.task_id = r.source_task_id and x.responsibility = 'owner' and x.ended_at is null
                          limit 1)));
  for a in
    select actor.email, actor.auth_user_id, array_agg(r.id order by r.id) as rules
      from public.ops_recurring_rules r
      left join public.ops_tasks s on s.id = r.source_task_id
      cross join lateral (
        select tm.email, tm.auth_user_id from public.team_members tm
         where tm.active and tm.email is not null
           and tm.id in (r.created_by,
                         (select x.team_member_id from public.ops_task_assignees x
                           where x.task_id = s.id and x.responsibility = 'owner' and x.ended_at is null
                           limit 1))
         order by (tm.id = r.created_by) desc nulls last
         limit 1) actor
     where r.active
     group by actor.email, actor.auth_user_id
  loop
    perform set_config('request.jwt.claims',
      jsonb_build_object('email', a.email, 'sub', a.auth_user_id, 'role', 'authenticated')::text, true);
    update public.ops_recurring_rules r
       set last_error = 'The colleague assigned to it no longer has access to the original task.', last_error_at = now()
     where r.id = any (a.rules) and r.source_task_id is not null
       and not public.ops_may_see_task(r.source_task_id);
    foreach pp in array public.ops_recurring_periods() loop
      out := out || jsonb_build_object('period', pp, 'rules', to_jsonb(a.rules),
                                       'result', public.ops_generate_recurring(pp, a.rules));
    end loop;
    update public.ops_recurring_rules r
       set last_error = null, last_error_at = null
     where r.id = any (a.rules) and r.last_error_at < now();
  end loop;
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return out;
end $$;
revoke all on function public.ops_recurring_daily() from public, anon, authenticated;

create or replace function public.ops_create_pieces(p_payload jsonb, p_idem text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m      public.team_members;
  n      integer;
  pc     jsonb;
  i      integer := 0;
  w      integer;
  k      integer;
  inweek integer;
  per    text;
  first_day date;
  last_off integer;
  spread boolean;
  base   jsonb;
  one    jsonb;
  made   jsonb := '[]'::jsonb;
  rep    jsonb;
  rule   jsonb;
  ids    uuid[] := '{}';
  gen    jsonb := '[]'::jsonb;
  pp     text;
  said   text;
  fdo    integer;
  fio    integer;
  pub    timestamptz;
  fdt    timestamptz;
  fnt    timestamptz;
begin
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if jsonb_typeof(p_payload -> 'pieces') is distinct from 'array' then
    return jsonb_build_object('error', 'bad-count');
  end if;
  n := jsonb_array_length(p_payload -> 'pieces');
  if n < 1 or n > 60 then return jsonb_build_object('error', 'bad-count'); end if;
  rep := case when jsonb_typeof(p_payload -> 'repeat') = 'object' then p_payload -> 'repeat' end;
  if rep is not null then
    if coalesce(rep ->> 'frequency', '') not in ('weekly', 'monthly', 'custom') then
      return jsonb_build_object('error', 'bad-frequency');
    end if;
    if rep ->> 'frequency' = 'custom' and coalesce((rep ->> 'interval_days')::integer, 0) < 1 then
      return jsonb_build_object('error', 'interval-required');
    end if;
  end if;

  /* What every piece shares: whose it is and which month. A piece names its
     own description, format, week and dates, and may name its own type,
     owner and priority; the shared ones stand where it names none (a page
     from before sends them once). Only a sheet's one piece carries a brief. */
  base := jsonb_strip_nulls(jsonb_build_object(
    'scope', p_payload ->> 'scope', 'client_id', p_payload ->> 'client_id',
    'engagement_id', p_payload ->> 'engagement_id',
    'code_period', p_payload ->> 'code_period',
    'task_type', p_payload ->> 'task_type',
    'owner_id', p_payload ->> 'owner_id',
    'priority_level', p_payload -> 'priority_level',
    'complexity', p_payload ->> 'complexity',
    'description', case when n = 1 then p_payload ->> 'description' end));
  per := p_payload ->> 'code_period';
  if per ~ '^\d{4}-\d{2}$' and coalesce(p_payload ->> 'scope', 'client') <> 'internal' then
    first_day := (per || '-01')::date;
    last_off := ((first_day + interval '1 month')::date - first_day) - 1;
  end if;
  /* Only a repeat needs a day to count from; plain pieces take the dates
     typed on their rows and nothing else. */
  spread := first_day is not null and rep is not null;
  base := base || jsonb_build_object('dates_as_given', true);

  begin
    for pc in select x from jsonb_array_elements(p_payload -> 'pieces') x loop
      i := i + 1;
      w := least(5, greatest(1, coalesce((pc ->> 'code_week')::integer, 1)));
      one := base || jsonb_strip_nulls(jsonb_build_object(
        'content_desc', nullif(btrim(coalesce(pc ->> 'content_desc', '')), ''),
        'deliverable_type', nullif(pc ->> 'deliverable_type', ''),
        'code_week', case when first_day is not null then w end,
        'task_type', nullif(pc ->> 'task_type', ''),
        'owner_id', nullif(pc ->> 'owner_id', ''),
        'priority_level', case when jsonb_typeof(pc -> 'priority_level') = 'number'
                               then pc -> 'priority_level' end));
      /* Every piece carries the three dates typed on its row: the draft
         due (ready for AQC review), the due date (to the client) and the
         post date (2026-10-06). */
      one := one || jsonb_strip_nulls(jsonb_build_object(
        'first_draft_due_at', nullif(pc ->> 'first_draft_due_at', ''),
        'final_due_at', nullif(pc ->> 'final_due_at', ''),
        'publish_at', nullif(pc ->> 'publish_at', '')));
      /* A draft due or due date left blank is worked out from the format's
         template: its offsets in business days back from the post date, else
         on from today; a date typed stands, a worked-out date that would
         break the order is left blank, and nothing is refused for a blank
         (simplicity audit #6, 2026-12-09). */
      if not (one ? 'first_draft_due_at' and one ? 'final_due_at') then
        fdo := null; fio := null;
        select t.first_draft_offset_business_days, t.final_offset_business_days into fdo, fio
          from public.ops_template_variants v
          join public.ops_task_templates t on t.id = v.template_id and t.active
         where v.format = one ->> 'deliverable_type'
         limit 1;
        pub := (one ->> 'publish_at')::timestamptz;
        fdt := (one ->> 'first_draft_due_at')::timestamptz;
        fnt := (one ->> 'final_due_at')::timestamptz;
        if fnt is null and fio is not null then
          fnt := case when pub is not null then public.ops_add_business_days(pub, -fio)
                      else public.ops_add_business_days(now(), fio) end;
          if public.ops_due_order_ok(fdt, fnt) then
            one := one || jsonb_build_object('final_due_at', fnt);
          else
            fnt := null;
          end if;
        end if;
        if fdt is null and fdo is not null then
          fdt := case when pub is not null then public.ops_add_business_days(pub, -fdo)
                      else public.ops_add_business_days(now(), fdo) end;
          if public.ops_due_order_ok(fdt, fnt) then
            one := one || jsonb_build_object('first_draft_due_at', fdt);
          end if;
        end if;
      end if;
      /* A tentative day inside the piece's week, the week's pieces spread
         across its seven days, so the calendar has somewhere to put each one
         and a repeat a day to count from; the content meeting fixes the real
         date. Never past the month's last day, which only week 5 reaches. */
      if spread and not (one ? 'publish_at') then
        select count(*) filter (where least(5, greatest(1, coalesce((y ->> 'code_week')::integer, 1))) = w),
               count(*) filter (where least(5, greatest(1, coalesce((y ->> 'code_week')::integer, 1))) = w and o < i)
          into inweek, k
          from jsonb_array_elements(p_payload -> 'pieces') with ordinality as a(y, o);
        one := one || jsonb_build_object('publish_at',
          (first_day + least((w - 1) * 7 + (k * 7) / greatest(inweek, 1), last_off))::timestamptz);
      end if;
      one := public.ops_create_task(one, case when p_idem is null then null else p_idem || ':' || i end);
      if one ? 'error' then raise exception using message = one::text; end if;
      made := made || jsonb_build_object('id', one ->> 'id', 'code', one ->> 'code', 'title', one ->> 'title');
      ids := ids || (one ->> 'id')::uuid;
      if rep is not null then
        rule := public.ops_set_recurring((one ->> 'id')::uuid, jsonb_strip_nulls(jsonb_build_object(
          'frequency', rep ->> 'frequency',
          'interval_days', case when rep ->> 'frequency' = 'custom' then rep -> 'interval_days' end,
          'ends_on', nullif(rep ->> 'ends_on', ''),
          'max_count', rep -> 'max_count')));
        if rule ? 'error' then raise exception using message = rule::text; end if;
      end if;
    end loop;
  exception when raise_exception then
    /* A refusal part way leaves nothing behind: the block's writes are
       undone and the refusal is answered as it was given. */
    said := sqlerrm;
    begin
      return said::jsonb;
    exception when others then
      return jsonb_build_object('error', said);
    end;
  end;

  /* What the new rules already owe is made now rather than tomorrow morning. */
  if rep is not null then
    foreach pp in array public.ops_recurring_periods() loop
      gen := gen || public.ops_generate_recurring(pp,
        array(select r.id from public.ops_recurring_rules r where r.active and r.source_task_id = any (ids)));
    end loop;
  end if;
  return jsonb_build_object('count', n, 'tasks', made, 'repeats', gen);
end $$;
grant execute on function public.ops_create_pieces(jsonb, text) to authenticated;

-- END OF MONTHS ROLL ON ----------------------------------------------------

select public.functions_tidy();
