-- ===========================================================================
-- THE MONTH AS THE CHAIN'S HUB (2026-11-28, restructure release 5)
-- ===========================================================================
-- WHY: the content month (`ops_engagements`) was tied to nothing by key.
-- Its service line was worked out on the page from dates; a Content Review
-- set reached it by the `period` text, a report by its dates, and a
-- creator campaign not at all (docs/MAP.md §G, release 5; top risk 3). The
-- user released the hold on 2026-11-28.
--
-- WHAT IT CHANGES
--   * `ops_engagements.service_line_id` → `client_services` (on delete set
--     null), chosen in the month sheet by id; `ops_engagement_upsert` takes
--     `service_line_id` (a line of the month's client, `bad-line`), every
--     other key as before.
--   * `batches.engagement_id`, `campaigns.engagement_id`,
--     `sm_reports.engagement_id` → `ops_engagements` (on delete set null;
--     the `period` text and the dates stay for display).
--     - A set: the month chosen by id names its `period`; a period changed
--       alone (Ad hoc included) finds the client's month of that period,
--       else none (`month_link_follow`).
--     - A report: its month is the client's month of its first day's
--       month; one asked for (`on_request`) holds none.
--     - A campaign: the month the sheet chose, else none.
--     - Every link names a month of the row's own client (`month-client`).
--     - A month made later takes the client's sets and reports of its
--       period that hold none (`ops_engagements_link_children`).
--   * `sm_report_guard` lets a published report take its month (the link
--     alone, its `updated_at` untouched); every refusal kept.
--   * `ops_month_links_missing()`: open months without a service line (My
--     Work and Services at View), sets with a month but no My Work month
--     (Content Review at View) and monthly reports without one (Reports at
--     View), from October 2026 (the month gate's start), each held to the
--     reader's clients. The Dashboard lists them.
--   * Backfill by client and period: a month takes the one confirmed,
--     dated monthly line covering it (none or several: left empty); a set
--     its client's month of its period; a report its client's month of its
--     first day's month. Nothing is guessed: an unmatched row stays empty.
--     Campaigns hold no period and stay empty.
--   Nothing is refused that was taken before: New month still marks the
--   months no line covers and refuses none (STANDARD.md §24).
--
-- ORDER: this file first, then the pages: a page sending `engagement_id`
--   or `service_line_id` to a database without them would be refused
--   (an unknown column, a key ignored), and this file adds no second key to
--   any pair a page embeds (embedguard). Between the two, a tab open before
--   meets only what it knew: a set saved by its period finds its month by
--   the trigger, a report as before, a month sheet without the key leaves
--   the line as it stands, a campaign saved without the key keeps its
--   month (a client changed clears it). Safe to run twice.
-- ROLLBACK: drop the triggers `batches_month_link`, `campaigns_month_link`,
--   `sm_reports_month_link`, `ops_engagements_link_children`, the functions
--   `month_link_follow`, `ops_engagements_link_children`,
--   `ops_month_links_missing`, then the four columns; restate
--   `ops_engagement_upsert` from 2026-10-22's NEW MONTH NEVER REPLACES ONE
--   band and `sm_report_guard` from its band before this one. The pages
--   go back first.
-- ===========================================================================

-- THE MONTH AS THE CHAIN'S HUB ------------------------------------------------

alter table public.ops_engagements add column if not exists service_line_id uuid;
alter table public.batches add column if not exists engagement_id uuid;
alter table public.campaigns add column if not exists engagement_id uuid;
alter table public.sm_reports add column if not exists engagement_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ops_engagements_service_line_id_fkey') then
    alter table public.ops_engagements add constraint ops_engagements_service_line_id_fkey
      foreign key (service_line_id) references public.client_services(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'batches_engagement_id_fkey') then
    alter table public.batches add constraint batches_engagement_id_fkey
      foreign key (engagement_id) references public.ops_engagements(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_engagement_id_fkey') then
    alter table public.campaigns add constraint campaigns_engagement_id_fkey
      foreign key (engagement_id) references public.ops_engagements(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sm_reports_engagement_id_fkey') then
    alter table public.sm_reports add constraint sm_reports_engagement_id_fkey
      foreign key (engagement_id) references public.ops_engagements(id) on delete set null;
  end if;
end $$;

create index if not exists ops_engagements_service_line_idx on public.ops_engagements (service_line_id);
create index if not exists batches_engagement_idx on public.batches (engagement_id);
create index if not exists campaigns_engagement_idx on public.campaigns (engagement_id);
create index if not exists sm_reports_engagement_idx on public.sm_reports (engagement_id);

/* A row's month: a set's follows its period unless a month was chosen by
   id, which then names the period; a report's is its client's month of its
   first day's month, none for one asked for; a campaign's is the one
   chosen. Every month named is the row's own client's. */
create or replace function public.month_link_follow()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e public.ops_engagements;
begin
  if tg_table_name = 'batches' then
    if new.engagement_id is not null and (tg_op = 'INSERT' or new.engagement_id is distinct from old.engagement_id) then
      null;
    elsif tg_op = 'INSERT' or new.period is distinct from old.period or new.client_id is distinct from old.client_id then
      new.engagement_id := (select x.id from public.ops_engagements x
                             where x.client_id = new.client_id and x.period = new.period);
    end if;
  elsif tg_table_name = 'sm_reports' then
    if tg_op = 'INSERT' or new.period_start is distinct from old.period_start
       or new.client_id is distinct from old.client_id or new.on_request is distinct from old.on_request then
      new.engagement_id := case when coalesce(new.on_request, false) then null else
        (select x.id from public.ops_engagements x
          where x.client_id = new.client_id and x.period = to_char(new.period_start, 'YYYY-MM')) end;
    elsif new.engagement_id is not null and new.engagement_id is distinct from old.engagement_id
          and (coalesce(new.on_request, false) or not exists (
            select 1 from public.ops_engagements x where x.id = new.engagement_id
               and x.period = to_char(new.period_start, 'YYYY-MM'))) then
      raise exception 'month-client' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'campaigns' and tg_op = 'UPDATE' and new.client_id is distinct from old.client_id
        and new.engagement_id is not distinct from old.engagement_id then
    new.engagement_id := null;
  end if;
  if new.engagement_id is not null then
    select * into e from public.ops_engagements where id = new.engagement_id;
    if e.id is null or e.client_id <> new.client_id then
      raise exception 'month-client' using errcode = 'P0001';
    end if;
    if tg_table_name = 'batches' then new.period := e.period; end if;
  end if;
  return new;
end $$;
revoke all on function public.month_link_follow() from public, anon, authenticated;

drop trigger if exists batches_month_link on public.batches;
create trigger batches_month_link before insert or update on public.batches
  for each row execute function public.month_link_follow();
drop trigger if exists campaigns_month_link on public.campaigns;
create trigger campaigns_month_link before insert or update on public.campaigns
  for each row execute function public.month_link_follow();
drop trigger if exists sm_reports_month_link on public.sm_reports;
create trigger sm_reports_month_link before insert or update on public.sm_reports
  for each row execute function public.month_link_follow();

/* A month made after its sets and reports takes those of its period that
   hold none. */
create or replace function public.ops_engagements_link_children()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.batches set engagement_id = new.id
   where client_id = new.client_id and period = new.period and engagement_id is null;
  update public.sm_reports set engagement_id = new.id
   where client_id = new.client_id and not on_request and engagement_id is null
     and to_char(period_start, 'YYYY-MM') = new.period;
  return null;
end $$;
revoke all on function public.ops_engagements_link_children() from public, anon, authenticated;
drop trigger if exists ops_engagements_link_children on public.ops_engagements;
create trigger ops_engagements_link_children after insert on public.ops_engagements
  for each row execute function public.ops_engagements_link_children();

/* A report's own columns move only by its functions, and only while it is
   a draft; its month is a link, not its content, and is taken at any
   status without touching `updated_at`. */
create or replace function public.sm_report_guard()
returns trigger
language plpgsql set search_path = public as $$
begin
  if (to_jsonb(new) - 'engagement_id') = (to_jsonb(old) - 'engagement_id') then
    return new;
  end if;
  if coalesce(current_setting('adspace.sm_fn', true), '') = 'on' then
    new.updated_at := now();
    return new;
  end if;
  if new.status is distinct from old.status or new.version_no is distinct from old.version_no
     or new.submitted_by is distinct from old.submitted_by or new.submitted_at is distinct from old.submitted_at
     or new.confirmed_by is distinct from old.confirmed_by or new.confirmed_at is distinct from old.confirmed_at
     or new.return_note is distinct from old.return_note or new.client_id is distinct from old.client_id
     or new.kind is distinct from old.kind or new.reviewer_id is distinct from old.reviewer_id
     or new.late_reason is distinct from old.late_reason or new.gate_note is distinct from old.gate_note
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'sm-status-by-function' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' then
    raise exception 'sm-not-draft' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.sm_report_guard() from public, anon, authenticated;

/* One a client a month. A second call for the same month edits the one row
   rather than making a second; its service line is one of the client's,
   chosen by id. */
create or replace function public.ops_engagement_upsert(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.team_members;
  cid uuid;
  per text;
  eid uuid;
  k text;
  fresh boolean := false;
  prev public.ops_engagements;
  v_day integer;
  v_reports text[];
  v_was_day integer;
  v_new boolean := coalesce((p_payload ->> 'new')::boolean, false);
  v_line uuid;
begin
  p_payload := p_payload - 'new';
  m := public.ops_me();
  if m.id is null then return jsonb_build_object('error', 'not-team'); end if;
  if not public.allowed('ops', 'work') then return jsonb_build_object('error', 'denied'); end if;
  cid := (p_payload ->> 'client_id')::uuid;
  per := p_payload ->> 'period';
  if cid is null or not exists (select 1 from public.clients where id = cid) then
    return jsonb_build_object('error', 'client-required');
  end if;
  if per is null or per !~ '^\d{4}-\d{2}$' then return jsonb_build_object('error', 'bad-period'); end if;
  if p_payload ? 'start_day' and (nullif(p_payload ->> 'start_day', '') is null
     or (p_payload ->> 'start_day') !~ '^\d{1,2}$' or (p_payload ->> 'start_day')::integer not between 1 and 28) then
    return jsonb_build_object('error', 'bad-start-day');
  end if;
  if p_payload ? 'reports' then
    if jsonb_typeof(p_payload -> 'reports') <> 'array' then return jsonb_build_object('error', 'bad-reports'); end if;
    select coalesce(array_agg(distinct x), '{}') into v_reports from jsonb_array_elements_text(p_payload -> 'reports') x;
    if not (v_reports <@ array['social', 'ads']::text[]) then return jsonb_build_object('error', 'bad-reports'); end if;
  end if;
  if nullif(p_payload ->> 'service_line_id', '') is not null then
    if (p_payload ->> 'service_line_id') !~ '^[0-9a-fA-F-]{36}$' then return jsonb_build_object('error', 'bad-line'); end if;
    v_line := (p_payload ->> 'service_line_id')::uuid;
    if not exists (select 1 from public.client_services s
                    where s.id = v_line and s.client_id = cid and s.archived_at is null) then
      return jsonb_build_object('error', 'bad-line');
    end if;
  end if;

  select e.id into eid from public.ops_engagements e where e.client_id = cid and e.period = per;
  /* New month never edits a month the client holds (2026-10-22, WRK-1). */
  if eid is not null and v_new then return jsonb_build_object('error', 'exists', 'period', per); end if;
  if eid is null then
    select * into prev from public.ops_engagements o
     where o.client_id = cid and o.period < per order by o.period desc limit 1;
    v_day := coalesce((p_payload ->> 'start_day')::integer, prev.start_day, 1);
    v_reports := coalesce(v_reports, prev.reports, '{}');
    insert into public.ops_engagements (client_id, period, manager_id, planned_count, drive_url, created_by,
                                        reports, start_day, service_line_id)
    values (cid, per, coalesce((p_payload ->> 'manager_id')::uuid, m.id),
            coalesce((p_payload ->> 'planned_count')::integer, 0),
            nullif(p_payload ->> 'drive_url', ''), m.id, v_reports, v_day, v_line)
    on conflict (client_id, period) do nothing
    returning id into eid;
    /* Somebody else made it between the read and the write: theirs stands. */
    if eid is null then
      if v_new then return jsonb_build_object('error', 'exists', 'period', per); end if;
      select e.id into eid from public.ops_engagements e where e.client_id = cid and e.period = per;
    else
      fresh := true;
    end if;
  end if;
  if fresh then
    if not exists (select 1 from public.ops_engagements o where o.client_id = cid and o.id <> eid) then
    foreach k in array array['onboarding', 'pre_ads'] loop
      insert into public.ops_engagement_checks (engagement_id, key) values (eid, k)
      on conflict do nothing;
    end loop;
    end if;
    perform public.ops_engagement_log(eid, 'created', p_payload - 'client_id');
  else
    if not public.ops_may_see_engagement(eid) then return jsonb_build_object('error', 'denied'); end if;
    /* Asked for with nothing to change, the month is answered as it stands:
       a task made for a month joins it without editing it. */
    if (p_payload - 'client_id' - 'period') = '{}'::jsonb then
      return public.ops_engagement_json(eid) || jsonb_build_object('created', false);
    end if;
    select o.start_day into v_was_day from public.ops_engagements o where o.id = eid;
    update public.ops_engagements set
      manager_id = coalesce((p_payload ->> 'manager_id')::uuid, manager_id),
      planned_count = coalesce((p_payload ->> 'planned_count')::integer, planned_count),
      drive_url = case when p_payload ? 'drive_url' then nullif(p_payload ->> 'drive_url', '') else drive_url end,
      reports = coalesce(v_reports, reports),
      start_day = coalesce((p_payload ->> 'start_day')::integer, start_day),
      service_line_id = case when p_payload ? 'service_line_id' then v_line else service_line_id end,
      updated_at = now(), version = version + 1
    where id = eid;
    perform public.ops_engagement_log(eid, 'edited', p_payload - 'client_id' - 'period');
  end if;
  perform public.ops_engagement_sync_reports(eid,
    v_was_day is not null and v_was_day is distinct from (select o.start_day from public.ops_engagements o where o.id = eid));
  return public.ops_engagement_json(eid) || jsonb_build_object('created', fresh);
end $$;
revoke all on function public.ops_engagement_upsert(jsonb) from public, anon;
grant execute on function public.ops_engagement_upsert(jsonb) to authenticated;

/* What is not tied to its month: open months without a service line, sets
   with a month My Work does not hold, monthly reports without a month;
   each part at its section's View and the reader's clients, from the
   month gate's start (October 2026). */
create or replace function public.ops_month_links_missing()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  out jsonb := '[]'::jsonb;
begin
  if me.id is null then return out; end if;
  if public.allowed('ops', 'view') and public.allowed('clients.services', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'line', 'id', e.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', e.period, 'since', e.created_at)
               order by e.period, c.name)
        from public.ops_engagements e
        join public.clients c on c.id = e.client_id
       where e.service_line_id is null and e.status not in ('completed', 'cancelled')
         and e.period >= '2026-10' and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  if public.allowed('review.sets', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'set', 'id', b.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', b.period, 'title', b.title, 'since', b.created_at)
               order by b.period, c.name)
        from public.batches b
        join public.clients c on c.id = b.client_id
       where b.engagement_id is null and b.period is not null and b.period >= '2026-10'
         and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  if public.allowed('reports', 'view') then
    out := out || coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'report', 'id', r.id, 'client', c.id, 'name', c.name,
               'slug', c.slug, 'owner', c.owner, 'period', to_char(r.period_start, 'YYYY-MM'),
               'report_kind', r.kind, 'brand', r.brand_name, 'since', r.created_at)
               order by r.period_start, c.name)
        from public.sm_reports r
        join public.clients c on c.id = r.client_id
       where r.engagement_id is null and not r.on_request and r.period_start >= date '2026-10-01'
         and public.client_seen(c.id, 'view')), '[]'::jsonb);
  end if;
  return out;
end $$;
revoke all on function public.ops_month_links_missing() from public, anon;
grant execute on function public.ops_month_links_missing() to authenticated;

-- Backfill, by client and period alone; a row with no match stays empty.
update public.ops_engagements e set service_line_id = m.line
  from (select x.id, min(l.id::text)::uuid as line, count(*) as n
          from public.ops_engagements x
          join public.client_services l on l.client_id = x.client_id and l.state = 'confirmed'
           and l.archived_at is null and l.start_on ~ '^\d{4}-\d{2}-\d{2}'
           and (coalesce(l.term_adjust, false) or coalesce(l.tenure, 1) > 1)
           and x.period >= left(l.start_on, 7)
           and x.period <= to_char(date_trunc('month', left(l.start_on, 10)::date)
                                   + make_interval(months => greatest(1, coalesce(l.tenure, 1)) - 1), 'YYYY-MM')
         group by x.id) m
 where m.id = e.id and m.n = 1 and e.service_line_id is null;
update public.batches b set engagement_id = e.id
  from public.ops_engagements e
 where b.engagement_id is null and e.client_id = b.client_id and e.period = b.period;
update public.sm_reports r set engagement_id = e.id
  from public.ops_engagements e
 where r.engagement_id is null and not r.on_request
   and e.client_id = r.client_id and e.period = to_char(r.period_start, 'YYYY-MM');

-- END OF THE MONTH AS THE CHAIN'S HUB -----------------------------------------

select public.functions_tidy();
