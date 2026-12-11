-- ===========================================================================
-- PERFORMANCE ISSUES EDITED AND RESTORED (2026-12-11)
-- ===========================================================================
-- WHY (QR, 2026-12-11): an issue's ⋯ held Withdraw alone, so a typo meant
-- withdrawing the issue, and the withdrawn issue then left the list.
-- LAYERS (DESIGN.md §7): identity (an issue by its id, its client by id);
-- business chain (an issue feeds the month's points and grade).
-- WHAT IT CHANGES
--   * `perf_breaches.rev`: each edit or restore moves it, so an edit made
--     over an older copy is refused `stale`.
--   * `perf_breach_edit(p_token, p_breach, p_payload, p_rev)`: Work and a
--     live unlock, never one's own review, a draft month alone
--     (`month-released`), never a withdrawn issue (`withdrawn`); the same
--     fields and refusals as Add issue, the date within the issue's own
--     month (`bad-date`). Files `breach_edited` with each changed field from
--     and to; a save that changes nothing files nothing.
--   * `perf_breach_restore(p_token, p_breach)`: a withdrawn issue of a
--     draft month counted again, filed `breach_restored`.
--   * `perf_breach_delete(p_token, p_breach)` (QR, 2026-12-11: Withdraw
--     then Delete, as Void then Delete for a document): Performance at
--     Manage and a live unlock, never one's own review, a draft month
--     alone, a withdrawn issue alone (`not-withdrawn`). Files
--     `breach_deleted` keeping the description, level and the reason it
--     was withdrawn; a query naming it keeps its words (`perf_disputes`'
--     key is on delete set null).
--   * `perf_breaches_vic` restated: a client corrected by an edit stamps the
--     issue's VIC mark from that client; any other change still refuses
--     `vic-stamped`.
--   * `perf_breaches_json` restated: answers `rev`.
--   * `perf_breaches_live`: an issue added, edited, withdrawn, restored or deleted
--     pings its review's private channel as `perf_reviews_live` does (no
--     fields, the review's status and rev, who), so every reviewer with the
--     month open draws it within about 2 seconds. Before, only a change to
--     the review row pinged.
-- ORDER: this file, then the pages. An old tab never calls the new
--   functions and ignores `rev`; it now also hears a ping when an issue
--   changes, and reads the review again, as it does after any save.
-- SAFE TO RUN TWICE: `add column if not exists`, create or replace, the
--   trigger dropped before it is made.
-- ROLLBACK (safe to run twice):
--   drop trigger if exists perf_breaches_live on public.perf_breaches;
--   drop function if exists public.perf_breaches_live();
--   drop function if exists public.perf_breach_edit(text, uuid, jsonb, integer);
--   drop function if exists public.perf_breach_restore(text, uuid);
--   drop function if exists public.perf_breach_delete(text, uuid);
--   then `perf_breaches_vic` as VIC PERFORMANCE (2026-10-15-vic-performance.sql)
--   left it and `perf_breaches_json` as BREACH POINTS ADDED AS NUMBERS left
--   it; the `rev` column may stay unread.
-- ===========================================================================

alter table public.perf_breaches add column if not exists rev integer not null default 0;

/* An issue is a VIC client's as the client stood the day it was logged; a
   client corrected by an edit is read as it stands at the edit. */
create or replace function public.perf_breaches_vic()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.vic := new.client_id is not null
               and exists (select 1 from public.clients c where c.id = new.client_id and c.vic_at is not null);
  elsif new.client_id is distinct from old.client_id and new.vic is not distinct from old.vic
        and current_setting('perf.breach_edit', true) = 'on' then
    new.vic := new.client_id is not null
               and exists (select 1 from public.clients c where c.id = new.client_id and c.vic_at is not null);
  elsif new.vic is distinct from old.vic or new.client_id is distinct from old.client_id then
    raise exception 'vic-stamped'
      using hint = 'Whether an issue was a VIC client''s is kept as it was logged.';
  end if;
  return new;
end $$;
revoke all on function public.perf_breaches_vic() from public, anon, authenticated;

create or replace function public.perf_breaches_json(p_member uuid, p_period date, p_with_void boolean)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'occurred_on', b.occurred_on, 'category', b.category,
           'severity', b.severity, 'repeated', b.repeated, 'late', b.late,
           'what', b.what, 'evidence', b.evidence,
           'deduction', round(public.perf_points_at(b.severity, b.repeated, b.late, b.vic, p_period), 2),
           'client_id', b.client_id, 'client_name', (select c.name from public.clients c where c.id = b.client_id),
           'vic', b.vic, 'vic_x', case when b.vic then public.perf_setting('ded_vic', p_period) end,
           'logged_by', (select name from public.team_members where id = b.logged_by),
           'logged_at', b.logged_at, 'voided_at', b.voided_at, 'void_reason', b.void_reason,
           'rev', b.rev)
         order by b.occurred_on, b.logged_at, b.id), '[]'::jsonb)
    from public.perf_breaches b
   where b.team_member_id = p_member and b.period = p_period
     and (p_with_void or b.voided_at is null)
$$;
revoke all on function public.perf_breaches_json(uuid, date, boolean) from public, anon, authenticated;

create or replace function public.perf_breach_edit(p_token text, p_breach uuid, p_payload jsonb, p_rev integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_err text; v_me public.team_members; v_b public.perf_breaches; v_nb public.perf_breaches; v_st text;
  v_on date; v_cat text; v_sev integer; v_rep boolean; v_late boolean; v_what text; v_ev text;
  v_cl uuid; v_ch jsonb := '[]'::jsonb;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then return jsonb_build_object('error', 'bad-payload'); end if;
  select * into v_b from public.perf_breaches where id = p_breach for update;
  if v_b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_b.team_member_id = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  if v_b.voided_at is not null then return jsonb_build_object('error', 'withdrawn'); end if;
  select status into v_st from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period;
  if v_st is not null and v_st <> 'draft' then
    return jsonb_build_object('error', 'month-released', 'month', public.perf_month_word(v_b.period));
  end if;
  if p_rev is null or p_rev <> v_b.rev then return jsonb_build_object('error', 'stale'); end if;
  begin v_on := (p_payload ->> 'occurred_on')::date; exception when others then v_on := null; end;
  if v_on is null or v_on > (now() at time zone public.agency_tz())::date
     or date_trunc('month', v_on)::date <> v_b.period then
    return jsonb_build_object('error', 'bad-date');
  end if;
  v_cat := p_payload ->> 'category';
  if v_cat is null or v_cat not in ('client', 'delivery', 'compliance', 'asset') then
    return jsonb_build_object('error', 'bad-category');
  end if;
  v_sev := case when (p_payload ->> 'severity') ~ '^[1-4]$' then (p_payload ->> 'severity')::integer end;
  if v_sev is null then return jsonb_build_object('error', 'bad-severity'); end if;
  v_what := btrim(coalesce(p_payload ->> 'what', ''));
  if v_what = '' then return jsonb_build_object('error', 'what-needed'); end if;
  if nullif(p_payload ->> 'client_id', '') is not null then
    begin v_cl := (p_payload ->> 'client_id')::uuid; exception when others then v_cl := null; end;
    if v_cl is null or not exists (select 1 from public.clients c where c.id = v_cl) then
      return jsonb_build_object('error', 'bad-client');
    end if;
  end if;
  v_ev := nullif(btrim(coalesce(p_payload ->> 'evidence', '')), '');
  v_late := case when jsonb_typeof(p_payload -> 'late') = 'boolean' then (p_payload ->> 'late')::boolean else v_b.late end;
  /* Repeated as the reviewer says, else as Add issue reads it, this issue
     left out. */
  v_rep := case when jsonb_typeof(p_payload -> 'repeated') = 'boolean'
                then (p_payload ->> 'repeated')::boolean
                else exists (select 1 from public.perf_breaches x
                              where x.team_member_id = v_b.team_member_id and x.category = v_cat
                                and x.voided_at is null and x.id <> v_b.id
                                and date_trunc('quarter', x.occurred_on) = date_trunc('quarter', v_on)
                                and x.occurred_on <= v_on) end;
  if v_on <> v_b.occurred_on then
    v_ch := v_ch || jsonb_build_object('key', 'occurred_on', 'from', v_b.occurred_on, 'to', v_on); end if;
  if v_sev <> v_b.severity then
    v_ch := v_ch || jsonb_build_object('key', 'severity', 'from', v_b.severity, 'to', v_sev); end if;
  if v_cat <> v_b.category then
    v_ch := v_ch || jsonb_build_object('key', 'category', 'from', v_b.category, 'to', v_cat); end if;
  if v_cl is distinct from v_b.client_id then
    v_ch := v_ch || jsonb_build_object('key', 'client',
      'from', (select c.name from public.clients c where c.id = v_b.client_id),
      'to', (select c.name from public.clients c where c.id = v_cl)); end if;
  if v_rep <> v_b.repeated then
    v_ch := v_ch || jsonb_build_object('key', 'repeated', 'from', v_b.repeated, 'to', v_rep); end if;
  if v_late <> v_b.late then
    v_ch := v_ch || jsonb_build_object('key', 'late', 'from', v_b.late, 'to', v_late); end if;
  if v_what <> v_b.what then
    v_ch := v_ch || jsonb_build_object('key', 'what', 'from', v_b.what, 'to', v_what); end if;
  if v_ev is distinct from v_b.evidence then
    v_ch := v_ch || jsonb_build_object('key', 'evidence', 'from', v_b.evidence, 'to', v_ev); end if;
  if jsonb_array_length(v_ch) = 0 then
    return jsonb_build_object('ok', true, 'unchanged', true, 'id', v_b.id, 'rev', v_b.rev);
  end if;
  perform set_config('perf.breach_edit', 'on', true);
  update public.perf_breaches
     set occurred_on = v_on, category = v_cat, severity = v_sev, repeated = v_rep, late = v_late,
         what = v_what, evidence = v_ev, client_id = v_cl, rev = rev + 1
   where id = v_b.id
  returning * into v_nb;
  perform set_config('perf.breach_edit', '', true);
  perform public.perf_log((select id from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period),
    v_b.team_member_id, 'breach_edited', jsonb_build_object('breach', v_b.id, 'changed', v_ch));
  return jsonb_build_object('ok', true, 'id', v_nb.id, 'rev', v_nb.rev, 'repeated', v_nb.repeated, 'vic', v_nb.vic,
    'deduction', round(public.perf_points_at(v_nb.severity, v_nb.repeated, v_nb.late, v_nb.vic, v_nb.period), 2));
end $$;
revoke all on function public.perf_breach_edit(text, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.perf_breach_edit(text, uuid, jsonb, integer) to authenticated;

create or replace function public.perf_breach_restore(p_token text, p_breach uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_err text; v_me public.team_members; v_b public.perf_breaches; v_st text;
begin
  v_err := public.perf_check(p_token, 'work');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_me := public.ops_me();
  select * into v_b from public.perf_breaches where id = p_breach for update;
  if v_b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_b.team_member_id = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  if v_b.voided_at is null then return jsonb_build_object('ok', true); end if;
  select status into v_st from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period;
  if v_st is not null and v_st <> 'draft' then
    return jsonb_build_object('error', 'month-released', 'month', public.perf_month_word(v_b.period));
  end if;
  update public.perf_breaches set voided_at = null, voided_by = null, void_reason = null, rev = rev + 1
   where id = v_b.id;
  perform public.perf_log((select id from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period),
    v_b.team_member_id, 'breach_restored', jsonb_build_object('breach', v_b.id, 'withdrawn_for', v_b.void_reason));
  return jsonb_build_object('ok', true,
    'deduction', round(public.perf_points_at(v_b.severity, v_b.repeated, v_b.late, v_b.vic, v_b.period), 2));
end $$;
revoke all on function public.perf_breach_restore(text, uuid) from public, anon, authenticated;
grant execute on function public.perf_breach_restore(text, uuid) to authenticated;

/* Withdraw, then Delete: a withdrawn issue of a draft month goes for good,
   its words kept in the month's history. */
create or replace function public.perf_breach_delete(p_token text, p_breach uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_err text; v_me public.team_members; v_b public.perf_breaches; v_st text;
begin
  v_err := public.perf_check(p_token, 'manage');
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if not public.allowed('team.performance', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  v_me := public.ops_me();
  select * into v_b from public.perf_breaches where id = p_breach for update;
  if v_b.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if v_b.team_member_id = v_me.id then return jsonb_build_object('error', 'own-review'); end if;
  if v_b.voided_at is null then return jsonb_build_object('error', 'not-withdrawn'); end if;
  select status into v_st from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period;
  if v_st is not null and v_st <> 'draft' then
    return jsonb_build_object('error', 'month-released', 'month', public.perf_month_word(v_b.period));
  end if;
  perform public.perf_log((select id from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period),
    v_b.team_member_id, 'breach_deleted', jsonb_build_object('breach', v_b.id, 'what', v_b.what, 'severity', v_b.severity,
      'withdrawn_for', v_b.void_reason));
  delete from public.perf_breaches where id = v_b.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.perf_breach_delete(text, uuid) from public, anon, authenticated;
grant execute on function public.perf_breach_delete(text, uuid) to authenticated;

/* An issue added, edited, withdrawn, restored or deleted pings its review's channel
   as a change to the review does: no field and no value, the review's
   status and rev, who. A failed ping never fails the write. */
create or replace function public.perf_breaches_live()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_b public.perf_breaches := case when tg_op = 'DELETE' then old else new end;
  v_r public.perf_reviews; v_me public.team_members;
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return null; end if;
  select * into v_r from public.perf_reviews where team_member_id = v_b.team_member_id and period = v_b.period;
  v_me := public.ops_me();
  begin
    execute 'select realtime.send($1, $2, $3, true)'
      using jsonb_build_object('fields', '[]'::jsonb, 'issues', true, 'status', v_r.status, 'rev', v_r.rev,
                               'by', v_me.name, 'by_id', v_me.id),
            'changed', 'perf:' || v_b.team_member_id::text || ':' || to_char(v_b.period, 'YYYY-MM');
  exception when others then
    null;
  end;
  return null;
end $$;
revoke all on function public.perf_breaches_live() from public, anon, authenticated;
drop trigger if exists perf_breaches_live on public.perf_breaches;
create trigger perf_breaches_live after insert or update or delete on public.perf_breaches
  for each row execute function public.perf_breaches_live();

-- END OF PERFORMANCE ISSUES EDITED AND RESTORED ------------------------------

select public.functions_tidy();
