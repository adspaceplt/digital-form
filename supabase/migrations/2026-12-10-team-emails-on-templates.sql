-- ===========================================================================
-- TEAM EMAILS ON TEMPLATES (audit 2, release 13.10; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * A colleague's Daily and Urgent reminders (`team_email_templates`,
--     English alone) are copied once into `templates`, kind `team`, version
--     1, live from the day each was last saved: `team.digest` and
--     `team.urgent` (subject and message) and `team.digest.button` and
--     `team.urgent.button` (the button's words as body).
--   * `team_email_templates_get()` answers the same keys, from the version in
--     force today; `team_email_template_save` keeps every refusal (the Daily
--     reminder's {list} included) and its entry (its button part named
--     Button label, as 13.6) and adds the next version of each key that
--     moved, live from today.
--   * `team_mail_claim` (team-mail) fills the version in force, its answer
--     unchanged. No function is redeployed.
--   * `team_email_templates` is left in place, read by nothing; it goes in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates reads the same keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- TEAM EMAILS ON TEMPLATES ---------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'team', s.lang, 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.team_email_templates s
 cross join lateral (values ('team.' || s.kind, s.subject, s.body),
                            ('team.' || s.kind || '.button', '', s.button)) p (key, subject, body)
 where not exists (select 1 from public.templates x where x.key = p.key and x.language = s.lang);

create or replace function public.team_email_templates_get()
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.ops_me() is null or not public.ops_granted('team.settings', 'work') then jsonb_build_object('error', 'denied')
    else jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'kind', k.kind, 'lang', 'en', 'subject', t.subject, 'body', t.body, 'button', coalesce(b.body, ''),
      'updated_at', w.ts, 'updated_by', m.name)
      order by array_position(array['digest', 'urgent'], k.kind))
      from unnest(array['digest', 'urgent']) k (kind)
      cross join lateral public.template_in_force('team.' || k.kind, 'en', (now() at time zone public.agency_tz())::date) t
      cross join lateral public.template_in_force('team.' || k.kind || '.button', 'en', (now() at time zone public.agency_tz())::date) b
      cross join lateral (select case when b.created_at > t.created_at then b.created_at else t.created_at end as ts,
                                 case when b.created_at > t.created_at then b.created_by_id else t.created_by_id end as who) w
      left join public.team_members m on m.id = w.who
     where t.id is not null), '[]'::jsonb)) end
$$;
revoke all on function public.team_email_templates_get() from public, anon;
grant execute on function public.team_email_templates_get() to authenticated;

create or replace function public.team_email_template_save(p_kind text, p_subject text, p_body text, p_button text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me    public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  t     public.templates;
  tb    public.templates;
  v_s   text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g')));
  v_b   text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  v_btn text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_button, ''), '\s+', ' ', 'g')));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  -- The wording in force today (TEAM EMAILS ON TEMPLATES, 2026-12-10).
  if p_kind is null or p_kind not in ('digest', 'urgent') then return jsonb_build_object('error', 'not-found'); end if;
  perform pg_advisory_xact_lock(hashtext('templates:team.' || p_kind));
  t := public.template_in_force('team.' || p_kind, 'en', v_today);
  tb := public.template_in_force('team.' || p_kind || '.button', 'en', v_today);
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_btn) < 2 or length(v_btn) > 40 then return jsonb_build_object('error', 'bad-button'); end if;
  if p_kind = 'digest' and v_b !~* '\{\s*list\s*\}' then return jsonb_build_object('error', 'no-list'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_btn, 'team');
  if v_bad is not null then return v_bad; end if;
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || t.subject || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if tb.body is distinct from v_btn then moved := moved || ('Button label: ' || coalesce(tb.body, '') || ' → ' || v_btn); end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'team', 'en',
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = 'en'), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('team.' || p_kind, v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('team.' || p_kind || '.button', '', v_btn, tb.body is distinct from v_btn)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates',
          case p_kind when 'digest' then 'Daily reminder' else 'Urgent reminder' end || ' · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_email_template_save(text, text, text, text) from public, anon;
grant execute on function public.team_email_template_save(text, text, text, text) to authenticated;

create or replace function public.team_mail_claim()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  t public.templates;
  tb public.templates;
  v jsonb;
  f text;
  o text;
  w text[];
  out jsonb := '[]'::jsonb;
  v_n integer;
begin
  for r in
    with c as (
      select x.id from public.team_mails x
       where x.state = 'queued' or (x.state = 'sending' and x.claimed_at < now() - interval '10 minutes')
       order by x.created_at limit 10 for update skip locked)
    update public.team_mails x set state = 'sending', claimed_at = now() from c where x.id = c.id
    returning x.*
  loop
    /* A colleague who left, or whose choice no longer holds, and a daily
       email past its day (after an outage), are never sent. */
    if not exists (select 1 from public.team_members m where m.id = r.member_id and m.active)
       or not public.team_mail_wanted(r.member_id)
       or (r.kind = 'digest' and r.day < (now() at time zone public.agency_tz())::date) then
      update public.team_mails set state = 'skipped' where id = r.id;
      continue;
    end if;
    -- The wording in force today (TEAM EMAILS ON TEMPLATES, 2026-12-10).
    t := public.template_in_force('team.' || r.kind, 'en', (now() at time zone public.agency_tz())::date);
    tb := public.template_in_force('team.' || r.kind || '.button', 'en', (now() at time zone public.agency_tz())::date);
    v_n := jsonb_array_length(r.items);
    v := public.agency_fields() || (select jsonb_build_object(
        'name', m.name, 'first name', split_part(btrim(m.name), ' ', 1),
        'count', v_n || case when v_n = 1 then ' item' else ' items' end,
        'date', public.team_mail_day(r.day),
        'item', coalesce(r.items -> 0 ->> 'title', ''),
        'since', case when r.items -> 0 ->> 'since' is not null
                      then public.team_mail_day(((r.items -> 0 ->> 'since')::timestamptz at time zone public.agency_tz())::date) else '' end,
        'list', '{list}')
      from public.team_members m where m.id = r.member_id);
    w := '{}';
    foreach f in array array[t.subject, t.body, tb.body] loop
      o := (public.template_fill(f, v)) ->> 'text';
      w := w || o;
    end loop;
    out := out || jsonb_build_object('id', r.id, 'kind', r.kind, 'items', r.items,
      'to', (select m.email from public.team_members m where m.id = r.member_id),
      'to_name', (select m.name from public.team_members m where m.id = r.member_id),
      'subject', w[1], 'body', w[2], 'button', w[3],
      'url', case when r.kind = 'urgent' then r.items -> 0 ->> 'url' else '/admin/?s=dashboard' end);
  end loop;
  return out;
end $$;
revoke all on function public.team_mail_claim() from public, anon, authenticated;
grant execute on function public.team_mail_claim() to service_role;

-- END OF TEAM EMAILS ON TEMPLATES --------------------------------------------

select public.functions_tidy();
