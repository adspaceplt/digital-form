-- ============================================================================
-- THE CLIENT'S PRICE ON A BOOKING, SET AND WITHHELD BY THE SERVER (2026-12-09)
-- ============================================================================
-- WHY (access release C, permissions R4; QR, 7 and 9 Dec 2026: the
-- client's price on a creator booking is seen and set by whoever may see
-- client money, Head of Department and above, never the Executive role).
-- `campaign_options.rate` was written straight from the page and read by
-- anyone at Creators, so a colleague at Creators Edit could set or read
-- the client's price outside the screen.
-- LAYERS (DESIGN.md §7): identity (a booking by its id); presentation (the
-- booking's price drawn at `campaigns.rate` alone).
--
-- WHAT
--   * A part `campaigns.rate` (Client rate on a booking), a tab of
--     Creators: written by the Billing and invoices module (`client_money`)
--     at None, View and Edit (Manage writes Edit). Every role of modules
--     is written afresh; a fixed set holds no Creators.
--   * The column is withheld: `rate` is no longer granted to a browser
--     (every other column of `campaign_options` is); it is read through
--     `campaign_option_rates(p_campaign)` (null for every campaign), which
--     answers `denied` below `campaigns.rate` View.
--   * `campaign_option_rate_set(p_option, p_rate)` sets it at
--     `campaigns.rate` Edit, with Campaigns at Edit and the client in the
--     caller's scope, while the booking is offered, chosen or a backup
--     (`agreed` after: the price the client agreed to stands).
--   * Trigger `campaign_options_rate_guard`: a browser's insert below
--     `campaigns.rate` Edit takes the creator's list price
--     (`campaign_option_list_rate`, in S$ at `fx_sgd` for a client billed
--     in S$), whatever the page sent, and is refused `rate-unset` where the
--     creator has none; a browser's update of `rate` is refused 42501
--     (`rate-denied`): the price moves through the function alone.
--   * `creator_totals` answers what clients were billed and the margin at
--     `campaigns.rate` View too (null below it).
--   * Its check: every colleague's allowed_of, every key at View, Edit and
--     Manage, is compared before and after; the one difference allowed is
--     `campaigns.rate`. Any other undoes the whole file (rate-moved).
--
-- ORDER: pages first (they stop reading and writing the column, and ask
--   `campaign_option_rates`, which reads `Could not load` until this file
--   runs: the amounts are left out, never drawn as nothing), then this
--   file. An old open tab after it: its `*` read of the bookings is
--   refused (Could not load, Retry loads the new page), its rate edit is
--   refused rate-denied.
-- SAFE TO RUN TWICE: create or replace; the key and module rows upserted;
--   the grants restated; the check runs each time.
-- ROLLBACK:
--   grant select on public.campaign_options to authenticated;
--   drop trigger if exists campaign_options_rate_guard on public.campaign_options;
--   drop function if exists public.campaign_options_rate_guard();
--   drop function if exists public.campaign_option_rate_set(uuid, numeric);
--   drop function if exists public.campaign_option_rates(uuid);
--   drop function if exists public.campaign_option_list_rate(uuid, uuid);
--   update public.access_job_keys set keys = keys - 'campaigns.rate' where job = 'client_money';
--   delete from public.access_keys where key = 'campaigns.rate';
--   update public.team_roles set jobs = jobs where jobs is not null and not coalesce(is_admin, false);
--   update public.team_members set access_plus = access_plus where access_plus <> '{}'::jsonb;
--   and `creator_totals` restated from `git show f4189d5:supabase/schema.sql`.
-- ============================================================================

-- BOOKING RATE (2026-12-09-booking-rate-server-side.sql)

/* The creator's list price for a booking, in the client's billing
   currency: S$ at `fx_sgd` for a Singapore client billed in S$ (null where
   the rate is unset), as the page's `rateFromList` reads it. */
create or replace function public.campaign_option_list_rate(p_campaign uuid, p_creator uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select case
           when public.client_bill_market(cl.market, cl.bill_sgd) = 'SG'
             then round(cr.client_rate / nullif(public.app_setting('fx_sgd', (now() at time zone public.agency_tz())::date), 0), 2)
           else cr.client_rate end
    from public.creators cr
    left join public.campaigns cm on cm.id = p_campaign
    left join public.clients cl on cl.id = cm.client_id
   where cr.id = p_creator and public.allowed('campaigns.creators', 'view')
$$;
/* Kept by `authenticated`: the guard below runs as the caller. */
revoke all on function public.campaign_option_list_rate(uuid, uuid) from public, anon;
grant execute on function public.campaign_option_list_rate(uuid, uuid) to authenticated;

/* A browser's write of the price: below `campaigns.rate` Edit an insert
   takes the list price and an update of it is refused. Security invoker,
   so a write made inside a security definer function (current_user its
   owner) is that function's to ask. */
create or replace function public.campaign_options_rate_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if public.allowed('campaigns.rate', 'work') then return new; end if;
  if tg_op = 'INSERT' then
    new.rate := public.campaign_option_list_rate(new.campaign_id, new.creator_id);
    if new.rate is null or new.rate <= 0 then
      raise exception 'This creator has no client rate. Set the rate in the Creators List.' using errcode = 'P0001', hint = 'rate-unset';
    end if;
    return new;
  end if;
  if new.rate is distinct from old.rate then
    raise exception 'You do not have permission to change the client rate. Please ask an admin.'
      using errcode = '42501', hint = 'rate-denied';
  end if;
  return new;
end $$;
revoke all on function public.campaign_options_rate_guard() from public, anon;
drop trigger if exists campaign_options_rate_guard on public.campaign_options;
create trigger campaign_options_rate_guard before insert or update on public.campaign_options
  for each row execute function public.campaign_options_rate_guard();

/* The client's price on each booking of a campaign (every campaign where
   null), in the caller's client scope; `denied` below `campaigns.rate`
   View. */
create or replace function public.campaign_option_rates(p_campaign uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_free boolean;
begin
  if me.id is null or not public.allowed('campaigns.campaigns', 'view') or not public.allowed('campaigns.rate', 'view') then
    return jsonb_build_object('error', 'denied');
  end if;
  v_free := public.client_scope_free('view');
  return jsonb_build_object('ok', true, 'rates', coalesce((
    select jsonb_object_agg(o.id::text, o.rate)
      from public.campaign_options o
     where (p_campaign is null or o.campaign_id = p_campaign)
       and (v_free or public.client_scope_ok('campaign', o.campaign_id, 'view'))), '{}'::jsonb));
end $$;
revoke all on function public.campaign_option_rates(uuid) from public, anon;
grant execute on function public.campaign_option_rates(uuid) to authenticated;

/* Sets the client's price on one booking: `campaigns.rate` Edit, Campaigns
   at Edit, the client in the caller's scope. */
create or replace function public.campaign_option_rate_set(p_option uuid, p_rate numeric)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  o public.campaign_options;
begin
  if me.id is null or not public.allowed('campaigns.campaigns', 'work') or not public.allowed('campaigns.rate', 'work') then
    return jsonb_build_object('error', 'denied');
  end if;
  if p_rate is null or p_rate <= 0 or p_rate > 1000000 then return jsonb_build_object('error', 'bad-rate'); end if;
  select * into o from public.campaign_options where id = p_option for update;
  if o.id is null or not (public.client_scope_free('work') or public.client_scope_ok('campaign', o.campaign_id, 'work')) then
    return jsonb_build_object('error', 'not-found');
  end if;
  /* Once the client has agreed at a price, that price stands. */
  if o.state not in ('option', 'shortlisted', 'backup') then return jsonb_build_object('error', 'agreed'); end if;
  update public.campaign_options set rate = round(p_rate, 2) where id = o.id;
  return jsonb_build_object('ok', true, 'rate', round(p_rate, 2), 'was', o.rate);
end $$;
revoke all on function public.campaign_option_rate_set(uuid, numeric) from public, anon;
grant execute on function public.campaign_option_rate_set(uuid, numeric) to authenticated;

/* A creator's totals: what clients were billed, and the margin, at
   `campaigns.rate` View too. */
create or replace function public.creator_totals(p_creator uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pay boolean := public.ops_granted('campaigns.pay', 'view');
        -- What clients were billed is the client's price: `campaigns.rate` too.
        v_camp boolean := public.allowed('campaigns.campaigns', 'view') and public.allowed('campaigns.rate', 'view');
        v_admin boolean := public.perf_is_admin();
begin
  if (public.ops_me()).id is null or not public.allowed('campaigns.creators', 'view') then return jsonb_build_object('error', 'denied'); end if;
  if not exists (select 1 from public.creators c where c.id = p_creator) then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'pay', v_pay,
    -- What clients were billed for this creator: each booking's client rate
    -- from Confirmed on, in the currency its client is billed in, only on
    -- campaigns the caller may read.
    'billed', case when not v_camp then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end as cur,
                     sum(o.rate) as amt, count(*) as n
                from public.campaign_options o
                join public.campaigns m on m.id = o.campaign_id
                join public.clients c on c.id = m.client_id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and public.client_seen(c.id, 'view')
               group by 1) x), '[]'::jsonb) end,
    -- The fees agreed with the creator, from Confirmed on, in the currency
    -- they are paid in (2026-11-13), at Creator payments View alone.
    'agreed', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(f.amount) as amt, count(*) as n
                from public.campaign_options o join public.creator_fees f on f.option_id = o.id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
               group by 1) x), '[]'::jsonb) end,
    -- Outstanding: the fees of those bookings no paid bill holds.
    'owed', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(f.amount) as amt, count(*) as n
                from public.campaign_options o join public.creator_fees f on f.option_id = o.id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and not exists (select 1 from public.creator_bills b where b.option_id = o.id and b.status = 'paid' and not b.gone)
               group by 1) x), '[]'::jsonb) end,
    -- Margin: the client rate less the fee, each booking whose client is
    -- billed in the fee's own currency, never across currencies; an admin's
    -- alone (team.perfadmin, revenue and profit; 2026-11-13).
    'margin', case when not (v_pay and v_camp and v_admin) then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bookings', x.n) order by x.cur)
        from (select f.currency as cur, sum(o.rate - f.amount) as amt, count(*) as n
                from public.campaign_options o
                join public.creator_fees f on f.option_id = o.id
                join public.campaigns m on m.id = o.campaign_id
                join public.clients c on c.id = m.client_id
               where o.creator_id = p_creator
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and public.client_seen(c.id, 'view')
                 and f.currency = case when public.client_bill_market(c.market, c.bill_sgd) = 'SG' then 'SGD' else public.agency('currency') end
               group by 1) x), '[]'::jsonb) end,
    -- What was paid to the creator for those same bookings, so Agreed is
    -- Paid and Outstanding together (2026-11-19), at Creator payments View.
    'paid', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bills', x.n) order by x.cur)
        from (select coalesce(b.currency, public.agency('currency')) as cur, sum(b.amount) as amt, count(*) as n
                from public.creator_bills b
                join public.campaign_options o on o.id = b.option_id
               where b.creator_id = p_creator and b.status = 'paid' and not b.gone
                 and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                 and exists (select 1 from public.creator_fees f where f.option_id = o.id)
               group by 1) x), '[]'::jsonb) end,
    -- Earlier payments: the paid bills no booking here holds (a job from
    -- before the portal), apart from Paid so neither is read against the
    -- other; an empty list where there are none.
    'earlier', case when not v_pay then null else
      coalesce((select jsonb_agg(jsonb_build_object('currency', x.cur, 'amount', x.amt, 'bills', x.n) order by x.cur)
        from (select coalesce(b.currency, public.agency('currency')) as cur, sum(b.amount) as amt, count(*) as n
                from public.creator_bills b
               where b.creator_id = p_creator and b.status = 'paid' and not b.gone
                 and not exists (select 1 from public.campaign_options o where o.id = b.option_id
                                   and o.state not in ('option', 'shortlisted', 'backup', 'withdrawn', 'replaced')
                                   and exists (select 1 from public.creator_fees f where f.option_id = o.id))
               group by 1) x), '[]'::jsonb) end);
end $$;
revoke all on function public.creator_totals(uuid) from public, anon;
grant execute on function public.creator_totals(uuid) to authenticated;

/* The column withheld from a browser: every other column granted. */
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'campaign_options' and column_name <> 'rate';
  revoke select on table public.campaign_options from anon, authenticated;
  execute format('grant select (%s) on table public.campaign_options to authenticated', cols);
end $$;

/* The part, its module, and every role and colleague written afresh;
   only `campaigns.rate` may move. */
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_diff text;
begin
  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_before
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;

  insert into public.access_keys (key, tier, label, holds)
  values ('campaigns.rate', 'tab', 'Client rate on a booking', '')
  on conflict (key) do update set tier = excluded.tier, label = excluded.label, holds = excluded.holds;
  update public.access_job_keys
     set keys = keys || jsonb_build_object('campaigns.rate', case level when 'manage' then 'work' else level end)
   where job = 'client_money';

  update public.team_roles set jobs = jobs where jobs is not null and not coalesce(is_admin, false);
  update public.team_members m set access_plus = m.access_plus where m.access_plus <> '{}'::jsonb;

  select coalesce(jsonb_object_agg(m.id::text || '|' || k.key || '|' || l.lv, public.allowed_of(m.id, k.key, l.lv)), '{}'::jsonb)
    into v_after
    from public.team_members m
    cross join (select distinct e.key from public.team_members x cross join lateral jsonb_object_keys(coalesce(x.access, '{}'::jsonb)) e(key)
                union select a.key from public.access_keys a) k
    cross join (values ('view'), ('work'), ('manage')) l(lv)
   where m.removed_at is null;
  select string_agg(a.key, ', ') into v_diff
    from jsonb_each(v_after) a
   where (v_before -> a.key) is distinct from a.value
     and a.key not like '%|campaigns.rate|%';
  if v_diff is null then
    select string_agg(b.key, ', ') into v_diff from jsonb_each(v_before) b where not (v_after ? b.key);
  end if;
  if v_diff is not null then
    raise exception 'rate-moved' using detail = left(v_diff, 2000);
  end if;
end $$;

select public.functions_tidy();
