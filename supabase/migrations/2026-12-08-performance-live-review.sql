-- ===========================================================================
-- PERFORMANCE LIVE REVIEW (2026-12-08)
-- ===========================================================================
-- WHY: QR, 8 Dec 2026: several reviewers score one colleague's month
-- together, at the same time, each on their own device, and every screen
-- stays in step. A whole-sheet Save let the second reviewer's press refuse
-- (`stale`) or, before that, write over the first one's work.
-- LAYERS (DESIGN.md §7): identity (the review by its colleague's id and
-- month; who changed a field by `team_members.id`) and presentation (the
-- review sheet saves a field at a time and listens on its review's channel).
-- WHAT IT CHANGES
--   * `perf_field_value(review, field)`: one field's stored value, the one
--     reading both the save and its refusal use. Fields: `score.{category}`,
--     `rate.{rate}`, `note.{category}`, `plan.improvement`,
--     `plan.review_by`, `plan.reward_step`, `plan.evaluated_on`.
--   * `perf_save_field(p_token, p_member, p_period, p_field, p_value,
--     p_prior)`: writes that one field through `perf_save` (every check it
--     makes stands: the code, the level, own review, the month, a confirmed
--     period, draft or plan), only where the field still holds `p_prior`,
--     the value the page last read; otherwise refused `changed` with the
--     field's current `value`, who changed it (`by`) and the record. Two
--     people on different fields both keep their changes; two on the same
--     field, the second is refused and keeps what they typed on the page.
--     A note is held to 2,000 characters (`too-long`); an unknown field is
--     `bad-field`.
--   * `perf_save` restated: a note's change is filed by its category
--     (`{key: notes, field}`), never its text.
--   * `perf_reviews_live`: after every insert, update or delete of a review
--     a ping goes to its private channel `perf:{colleague id}:{YYYY-MM}`
--     (`realtime.send`, private): which fields moved, the status, the rev,
--     who (name and id). It carries no score, rate or note: a screen that
--     hears it reads the review again through `perf_open` with its own
--     unlock. A failed ping never fails the save.
--   * `perf_live_for(topic)`: whether the caller may join that channel: a
--     colleague holding `team.performance` at View, with a live unlock of
--     their own (`perf_unlocks`), never on their own review.
--   * Two policies on `realtime.messages` (where Realtime is installed):
--     reading a `perf:` topic's broadcast and presence, and sending its
--     presence alone, both asked of `perf_live_for`. Presence (who has the
--     review open, who is typing where) is never stored.
-- ORDER: this file first, then the pages. An old tab meets nothing new: it
-- keeps calling `perf_save`, which stays, and never joins a channel. Pages
-- first would leave the new sheet's every field Not saved until it runs.
-- ROLLBACK (its own, safe to run twice):
--   drop policy if exists perf_live_read on realtime.messages;
--   drop policy if exists perf_live_presence on realtime.messages;
--   drop trigger if exists perf_reviews_live on public.perf_reviews;
--   drop function if exists public.perf_reviews_live();
--   drop function if exists public.perf_live_for(text);
--   drop function if exists public.perf_save_field(text, uuid, date, text, jsonb, jsonb);
--   drop function if exists public.perf_field_value(public.perf_reviews, text);
--   and `perf_save` as it stood before (filing `{key: notes}` alone).
-- ===========================================================================

create or replace function public.perf_field_value(r public.perf_reviews, p_field text)
returns jsonb
language sql stable set search_path = public as $$
  select case
    when r.id is null then null
    when p_field = 'score.output'      then to_jsonb(r.s_output)
    when p_field = 'score.accuracy'    then to_jsonb(r.s_accuracy)
    when p_field = 'score.delivery'    then to_jsonb(r.s_delivery)
    when p_field = 'score.client'      then to_jsonb(r.s_client)
    when p_field = 'score.comms'       then to_jsonb(r.s_comms)
    when p_field = 'score.initiative'  then to_jsonb(r.s_initiative)
    when p_field = 'rate.posting'      then to_jsonb(r.r_posting)
    when p_field = 'rate.timeline'     then to_jsonb(r.r_timeline)
    when p_field = 'rate.satisfaction' then to_jsonb(r.r_satisfaction)
    when p_field = 'rate.pacing'       then to_jsonb(r.r_pacing)
    when p_field = 'rate.sla'          then to_jsonb(r.r_sla)
    when p_field like 'note.%'         then to_jsonb(nullif(btrim(coalesce(r.notes ->> substr(p_field, 6), '')), ''))
    when p_field = 'plan.improvement'  then to_jsonb(r.improvement)
    when p_field = 'plan.review_by'    then to_jsonb(r.review_by)
    when p_field = 'plan.reward_step'  then to_jsonb(r.reward_step)
    when p_field = 'plan.evaluated_on' then to_jsonb(r.evaluated_on)
  end
$$;
revoke all on function public.perf_field_value(public.perf_reviews, text) from public, anon, authenticated;

create or replace function public.perf_save_field(p_token text, p_member uuid, p_period date,
                                                  p_field text, p_value jsonb, p_prior jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  err text; r public.perf_reviews; p date := date_trunc('month', p_period)::date;
  part text := split_part(coalesce(p_field, ''), '.', 1);
  k text := split_part(coalesce(p_field, ''), '.', 2);
  cur jsonb; v jsonb; was jsonb; payload jsonb; who text;
  /* A value as the page draws it: an empty text, a null and no value alike;
     a number as its number, so 24 and 24.0 are one value. */
  norm_v jsonb; norm_c jsonb;
begin
  err := public.perf_check(p_token, 'work');
  if err is not null then return jsonb_build_object('error', err); end if;
  if not ((part = 'score' and k in ('output', 'accuracy', 'delivery', 'client', 'comms', 'initiative'))
       or (part = 'note' and k in ('output', 'accuracy', 'delivery', 'client', 'comms', 'initiative'))
       or (part = 'rate' and k in ('posting', 'timeline', 'satisfaction', 'pacing', 'sla'))
       or (part = 'plan' and k in ('improvement', 'review_by', 'reward_step', 'evaluated_on'))) then
    return jsonb_build_object('error', 'bad-field', 'field', p_field);
  end if;
  v := case when p_value is null or jsonb_typeof(p_value) = 'null' then null
            when jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '' then null
            else p_value end;
  if part = 'note' and v is not null and (jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 2000) then
    return jsonb_build_object('error', 'too-long', 'field', p_field, 'max', 2000);
  end if;

  select * into r from public.perf_reviews where team_member_id = p_member and period = p for update;
  cur := public.perf_field_value(r, p_field);
  norm_c := case when cur is null or jsonb_typeof(cur) = 'null' then null
                 when jsonb_typeof(cur) = 'number' then to_jsonb((cur #>> '{}')::numeric)
                 else to_jsonb(btrim(cur #>> '{}')) end;
  was := case when p_prior is null or jsonb_typeof(p_prior) = 'null' then null
              when jsonb_typeof(p_prior) = 'string' and btrim(p_prior #>> '{}') = '' then null
              when jsonb_typeof(p_prior) = 'number' then to_jsonb((p_prior #>> '{}')::numeric)
              when jsonb_typeof(p_prior) = 'string' and part in ('score', 'rate')
                   and (p_prior #>> '{}') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then to_jsonb((p_prior #>> '{}')::numeric)
              else to_jsonb(btrim(p_prior #>> '{}')) end;
  /* Somebody else wrote this field since the page read it: the second
     writer is refused and shown what stands, never written over. */
  if was is distinct from norm_c then
    if r.id is not null then
      select m.name into who
        from public.perf_events e left join public.team_members m on m.id = e.actor_id
       where e.review_id = r.id and e.kind = 'scored'
         and exists (select 1 from jsonb_array_elements(coalesce(e.detail -> 'changed', '[]'::jsonb)) c
                      where (part in ('score', 'rate') and c ->> 'key' = k)
                         or (part = 'note' and c ->> 'key' = 'notes' and c ->> 'field' = k)
                         or (part = 'plan' and k = 'evaluated_on' and c ->> 'key' = 'evaluated_on')
                         or (part = 'plan' and k <> 'evaluated_on' and c ->> 'key' = 'plan'))
       order by e.created_at desc limit 1;
    end if;
    return jsonb_build_object('error', 'changed', 'field', p_field, 'value', cur, 'by', who,
                              'record', case when r.id is null then null else public.perf_json(r, true) end);
  end if;
  norm_v := case when v is null then null
                 when jsonb_typeof(v) = 'number' then to_jsonb((v #>> '{}')::numeric)
                 else to_jsonb(btrim(v #>> '{}')) end;
  /* Nothing to write: the field already holds it. */
  if r.id is not null and norm_v is not distinct from norm_c then
    return public.perf_json(r, true);
  end if;

  payload := case part
    when 'score' then jsonb_build_object('scores', jsonb_build_object(k, v))
    when 'rate'  then jsonb_build_object('rates', jsonb_build_object(k, v))
    when 'note'  then jsonb_build_object('notes',
                        case when v is null then coalesce(r.notes, '{}'::jsonb) - k
                             else coalesce(r.notes, '{}'::jsonb) || jsonb_build_object(k, btrim(v #>> '{}')) end)
    else jsonb_build_object(k, coalesce(v #>> '{}', ''))
  end;
  return public.perf_save(p_token, p_member, p_period, payload, case when r.id is null then null else r.rev end);
end $$;
revoke all on function public.perf_save_field(text, uuid, date, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.perf_save_field(text, uuid, date, text, jsonb, jsonb) to authenticated;

create or replace function public.perf_save(p_token text, p_member uuid, p_period date,
                                            p_payload jsonb, p_rev integer)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  err text; m public.team_members; r public.perf_reviews; p date := date_trunc('month', p_period)::date;
  sc jsonb := coalesce(p_payload -> 'scores', '{}'::jsonb);
  rt jsonb := coalesce(p_payload -> 'rates', '{}'::jsonb);
  k text; v jsonb; mx numeric; rb date; ev date; was public.perf_reviews; changed jsonb; held jsonb;
begin
  err := public.perf_check(p_token, 'work');
  if err is not null then return jsonb_build_object('error', err); end if;
  m := public.ops_me();
  if p_member = m.id then return jsonb_build_object('error', 'own-review'); end if;
  if not exists (select 1 from public.team_members where id = p_member and active) then
    return jsonb_build_object('error', 'not-found');
  end if;
  /* Reviews run from June 2026 to the month in hand, never ahead of it. */
  if p < date '2026-06-01' or p > date_trunc('month', public.perf_today())::date then
    return jsonb_build_object('error', 'bad-month', 'from', date '2026-06-01');
  end if;
  if jsonb_typeof(sc) <> 'object' or jsonb_typeof(rt) <> 'object'
     or (p_payload ? 'notes' and jsonb_typeof(p_payload -> 'notes') <> 'object') then
    return jsonb_build_object('error', 'bad-payload');
  end if;
  for k, v in select key, value from jsonb_each(sc) loop
    mx := case k when 'output' then 25 when 'accuracy' then 15 when 'delivery' then 15
                 when 'client' then 20 when 'comms' then 15 when 'initiative' then 10 end;
    if mx is null then return jsonb_build_object('error', 'bad-score', 'key', k); end if;
    if jsonb_typeof(v) <> 'null' then
      if jsonb_typeof(v) <> 'number' then return jsonb_build_object('error', 'bad-score', 'key', k, 'max', mx); end if;
      if (v #>> '{}')::numeric not between 0 and mx or round((v #>> '{}')::numeric, 1) <> (v #>> '{}')::numeric then
        return jsonb_build_object('error', 'bad-score', 'key', k, 'max', mx);
      end if;
    end if;
  end loop;
  for k, v in select key, value from jsonb_each(rt) loop
    mx := case k when 'pacing' then 1000 when 'posting' then 100 when 'timeline' then 100
                 when 'satisfaction' then 100 when 'sla' then 100 end;
    if mx is null then return jsonb_build_object('error', 'bad-rate', 'key', k); end if;
    if jsonb_typeof(v) <> 'null' then
      if jsonb_typeof(v) <> 'number' then return jsonb_build_object('error', 'bad-rate', 'key', k); end if;
      if (v #>> '{}')::numeric not between 0 and mx then return jsonb_build_object('error', 'bad-rate', 'key', k); end if;
    end if;
  end loop;
  if coalesce(p_payload ->> 'review_by', '') <> '' then
    begin
      rb := (p_payload ->> 'review_by')::date;
    exception when others then
      return jsonb_build_object('error', 'bad-date');
    end;
  end if;

  /* The day the month was evaluated: on or after its first day, never
     after today in Malaysia. */
  if coalesce(p_payload ->> 'evaluated_on', '') <> '' then
    begin
      ev := (p_payload ->> 'evaluated_on')::date;
    exception when others then
      return jsonb_build_object('error', 'bad-eval-date');
    end;
    if ev < p or ev > (now() at time zone public.agency_tz())::date then
      return jsonb_build_object('error', 'bad-eval-date');
    end if;
  end if;

  /* A month inside a confirmed quarter or half is paid on that snapshot:
     nothing in it is begun or scored until the period is reopened. */
  held := public.perf_period_held(p);
  if held is not null then return held; end if;

  select * into r from public.perf_reviews where team_member_id = p_member and period = p for update;
  if r.id is null then
    insert into public.perf_reviews (team_member_id, period) values (p_member, p)
    on conflict (team_member_id, period) do nothing;
    select * into r from public.perf_reviews where team_member_id = p_member and period = p for update;
    perform public.perf_log(r.id, p_member, 'started', '{}'::jsonb);
  elsif p_rev is not null and r.rev <> p_rev then
    return jsonb_build_object('error', 'stale', 'record', public.perf_json(r, true));
  end if;
  /* The scores are the draft's. What the month asks of the person next (the
     improvement, the date it is reviewed by, the step or reward) is written
     at the 1-1 and may be filled in until the record is final. */
  if r.status = 'final' or (r.status <> 'draft'
       and (p_payload - 'improvement' - 'review_by' - 'reward_step' - 'evaluated_on') <> '{}'::jsonb) then
    return jsonb_build_object('error', 'not-draft');
  end if;

  was := r;
  update public.perf_reviews set
    s_output     = case when sc ? 'output'     then (sc ->> 'output')::numeric     else s_output end,
    s_accuracy   = case when sc ? 'accuracy'   then (sc ->> 'accuracy')::numeric   else s_accuracy end,
    s_delivery   = case when sc ? 'delivery'   then (sc ->> 'delivery')::numeric   else s_delivery end,
    s_client     = case when sc ? 'client'     then (sc ->> 'client')::numeric     else s_client end,
    s_comms      = case when sc ? 'comms'      then (sc ->> 'comms')::numeric      else s_comms end,
    s_initiative = case when sc ? 'initiative' then (sc ->> 'initiative')::numeric else s_initiative end,
    r_posting      = case when rt ? 'posting'      then (rt ->> 'posting')::numeric      else r_posting end,
    r_timeline     = case when rt ? 'timeline'     then (rt ->> 'timeline')::numeric     else r_timeline end,
    r_satisfaction = case when rt ? 'satisfaction' then (rt ->> 'satisfaction')::numeric else r_satisfaction end,
    r_pacing       = case when rt ? 'pacing'       then (rt ->> 'pacing')::numeric       else r_pacing end,
    r_sla          = case when rt ? 'sla'          then (rt ->> 'sla')::numeric          else r_sla end,
    notes       = case when p_payload ? 'notes' then coalesce(p_payload -> 'notes', '{}'::jsonb) else notes end,
    improvement = case when p_payload ? 'improvement' then nullif(btrim(p_payload ->> 'improvement'), '') else improvement end,
    review_by   = case when p_payload ? 'review_by' then rb else review_by end,
    reward_step = case when p_payload ? 'reward_step' then nullif(btrim(p_payload ->> 'reward_step'), '') else reward_step end,
    evaluated_on = case when p_payload ? 'evaluated_on' then ev else evaluated_on end,
    updated_at = now(), rev = rev + 1
  where id = r.id
  returning * into r;
  /* What the save changed, named: each scorecard and rate whose value moved,
     from and to, then each category whose note moved (never its words), then
     whether the plan moved. A save that moved nothing is not filed. */
  select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'from', c.a, 'to', c.b) order by c.n), '[]'::jsonb)
    into changed
    from (values (1, 'output', was.s_output, r.s_output), (2, 'accuracy', was.s_accuracy, r.s_accuracy),
                 (3, 'delivery', was.s_delivery, r.s_delivery), (4, 'client', was.s_client, r.s_client),
                 (5, 'comms', was.s_comms, r.s_comms), (6, 'initiative', was.s_initiative, r.s_initiative),
                 (7, 'posting', was.r_posting, r.r_posting), (8, 'timeline', was.r_timeline, r.r_timeline),
                 (9, 'satisfaction', was.r_satisfaction, r.r_satisfaction), (10, 'pacing', was.r_pacing, r.r_pacing),
                 (11, 'sla', was.r_sla, r.r_sla)) as c(n, key, a, b)
   where c.a is distinct from c.b;
  select changed || coalesce(jsonb_agg(jsonb_build_object('key', 'notes', 'field', c.k) order by c.n), '[]'::jsonb)
    into changed
    from (values (1, 'output'), (2, 'accuracy'), (3, 'delivery'), (4, 'client'), (5, 'comms'), (6, 'initiative')) as c(n, k)
   where coalesce(was.notes ->> c.k, '') is distinct from coalesce(r.notes ->> c.k, '');
  if was.improvement is distinct from r.improvement or was.review_by is distinct from r.review_by
     or was.reward_step is distinct from r.reward_step then
    changed := changed || jsonb_build_array(jsonb_build_object('key', 'plan'));
  end if;
  if was.evaluated_on is distinct from r.evaluated_on then
    changed := changed || jsonb_build_array(jsonb_build_object('key', 'evaluated_on', 'from', was.evaluated_on, 'to', r.evaluated_on));
  end if;
  if jsonb_array_length(changed) > 0 then
    perform public.perf_log(r.id, p_member, 'scored', jsonb_build_object('changed', changed));
  end if;
  return public.perf_json(r, true);
end $$;
revoke all on function public.perf_save(text, uuid, date, jsonb, integer) from public, anon, authenticated;
grant execute on function public.perf_save(text, uuid, date, jsonb, integer) to authenticated;

/* May the caller hear this review's channel? Performance at View, the
   master code's live unlock of their own, and never their own review. The
   topic is `perf:{colleague id}:{YYYY-MM}`. */
create or replace function public.perf_live_for(p_topic text)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me public.team_members; who uuid;
begin
  if coalesce(p_topic, '') !~ '^perf:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}$' then return false; end if;
  who := split_part(p_topic, ':', 2)::uuid;
  me := public.ops_me();
  if me.id is null or me.id = who then return false; end if;
  if not public.ops_granted('team.performance', 'view') or not public.perf_code_set() then return false; end if;
  return exists (select 1 from public.perf_unlocks u where u.team_member_id = me.id and u.expires_at > now());
end $$;
revoke all on function public.perf_live_for(text) from public, anon, authenticated;
grant execute on function public.perf_live_for(text) to authenticated;

/* Every change to a review is pinged on its channel: which fields moved,
   its status and rev, and who. Never a value: a screen reads the review
   again with its own unlock. Where Realtime is not installed (a test
   database) nothing is sent, and a failed ping never fails the write. */
create or replace function public.perf_reviews_live()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.perf_reviews := case when tg_op = 'DELETE' then old else new end;
  o public.perf_reviews; f text[] := '{}'; me public.team_members; k text;
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return null; end if;
  if tg_op = 'UPDATE' then
    o := old;
    if o.s_output is distinct from r.s_output then f := array_append(f, 'score.output'); end if;
    if o.s_accuracy is distinct from r.s_accuracy then f := array_append(f, 'score.accuracy'); end if;
    if o.s_delivery is distinct from r.s_delivery then f := array_append(f, 'score.delivery'); end if;
    if o.s_client is distinct from r.s_client then f := array_append(f, 'score.client'); end if;
    if o.s_comms is distinct from r.s_comms then f := array_append(f, 'score.comms'); end if;
    if o.s_initiative is distinct from r.s_initiative then f := array_append(f, 'score.initiative'); end if;
    if o.r_posting is distinct from r.r_posting then f := array_append(f, 'rate.posting'); end if;
    if o.r_timeline is distinct from r.r_timeline then f := array_append(f, 'rate.timeline'); end if;
    if o.r_satisfaction is distinct from r.r_satisfaction then f := array_append(f, 'rate.satisfaction'); end if;
    if o.r_pacing is distinct from r.r_pacing then f := array_append(f, 'rate.pacing'); end if;
    if o.r_sla is distinct from r.r_sla then f := array_append(f, 'rate.sla'); end if;
    foreach k in array array['output', 'accuracy', 'delivery', 'client', 'comms', 'initiative'] loop
      if coalesce(o.notes ->> k, '') is distinct from coalesce(r.notes ->> k, '') then f := array_append(f, 'note.' || k); end if;
    end loop;
    if o.improvement is distinct from r.improvement then f := array_append(f, 'plan.improvement'); end if;
    if o.review_by is distinct from r.review_by then f := array_append(f, 'plan.review_by'); end if;
    if o.reward_step is distinct from r.reward_step then f := array_append(f, 'plan.reward_step'); end if;
    if o.evaluated_on is distinct from r.evaluated_on then f := array_append(f, 'plan.evaluated_on'); end if;
  end if;
  me := public.ops_me();
  begin
    execute 'select realtime.send($1, $2, $3, true)'
      using jsonb_build_object('fields', to_jsonb(f), 'status', case when tg_op = 'DELETE' then 'deleted' else r.status end,
                               'rev', r.rev, 'by', me.name, 'by_id', me.id),
            'changed', 'perf:' || r.team_member_id::text || ':' || to_char(r.period, 'YYYY-MM');
  exception when others then
    null;
  end;
  return null;
end $$;
revoke all on function public.perf_reviews_live() from public, anon, authenticated;
drop trigger if exists perf_reviews_live on public.perf_reviews;
create trigger perf_reviews_live after insert or update or delete on public.perf_reviews
  for each row execute function public.perf_reviews_live();

/* Who may hear a review's channel, and send their presence on it. Realtime's
   own table, where it is installed. */
do $$
begin
  if to_regclass('realtime.messages') is null then return; end if;
  execute 'drop policy if exists perf_live_read on realtime.messages';
  execute $p$create policy perf_live_read on realtime.messages for select to authenticated
    using (realtime.messages.extension in ('broadcast', 'presence')
           and (select realtime.topic()) like 'perf:%'
           and (select public.perf_live_for(realtime.topic())))$p$;
  execute 'drop policy if exists perf_live_presence on realtime.messages';
  execute $p$create policy perf_live_presence on realtime.messages for insert to authenticated
    with check (realtime.messages.extension = 'presence'
                and (select realtime.topic()) like 'perf:%'
                and (select public.perf_live_for(realtime.topic())))$p$;
end $$;

-- END OF PERFORMANCE LIVE REVIEW

select public.functions_tidy();
