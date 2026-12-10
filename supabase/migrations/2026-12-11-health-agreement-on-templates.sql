-- ===========================================================================
-- HEALTH AGREEMENT ON TEMPLATES (audit 2, release 15.2; QR, 2026-12-09)
-- ===========================================================================
-- WHY: the Health agreement's words stood in their own table
-- (`health_wordings`, one row a version, two jsonb arrays) beside the one
-- versioned store every other wording uses (audit 2, T8).
--
-- WHAT IT CHANGES
--   * Each version is copied once into `templates`, kind `health`, as two
--     keys versioned together: `health.care` (the company's lines) and
--     `health.terms` (What you agree to), English, one line a line of the
--     body, live from the day it was made. Kind `health` has no fields, so
--     the Templates editor can neither draft nor publish either key, and
--     `consent_lines` (kind `consent`, open to anon) never answers them: the
--     words stay the team's, read as before.
--   * One version names both keys: `health_consents.wording` stays the
--     pair's version, an integer with no foreign key (it names two rows).
--   * `health_wording_at(version)` (internal): a version's words as the
--     table answered them (version, care, terms, made_at).
--     `health_wording_now()` reads the latest version of `health.terms`;
--     `health_wording_read`, `health_mine` and `health_wording_save` read
--     and write the store, every refusal (`denied`, `stale`, `bad-care`,
--     `bad-terms`, `too-long`), `unchanged` and its entry kept. A line is
--     kept on one line (a line break inside a line is a space; the page
--     already sends each line so).
--   * `health_wordings` stays, unread; it is dropped in its own file after
--     the snapshot.
--
-- ORDER: this file; the pages are unchanged (each payload is the same).
--   Safe to run twice (the copy runs only while the table stands, each
--   version once).
-- ROLLBACK: restate `health_wording_now`, `health_wording_read`,
--   `health_mine` and `health_wording_save` from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); drop function
--   public.health_wording_at(int). A version saved after this file is in
--   `templates` alone: copy it back first,
--     insert into public.health_wordings (version, care, terms, made_at)
--     select c.version, to_jsonb(string_to_array(c.body, chr(10))),
--            to_jsonb(string_to_array(t.body, chr(10))), c.published_at
--       from public.templates c join public.templates t
--         on t.key = 'health.terms' and t.language = 'en' and t.version = c.version
--      where c.key = 'health.care' and c.language = 'en'
--        and not exists (select 1 from public.health_wordings w where w.version = c.version);
--   The copied rows are live and kept by `templates_guard` (to take them
--   out, `alter table public.templates disable trigger templates_guard`
--   around `delete from public.templates where kind = 'health'`).
-- ===========================================================================

-- HEALTH AGREEMENT ON TEMPLATES ----------------------------------------------

do $haw$
begin
  if to_regclass('public.health_wordings') is not null then
    execute $q$
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                    created_at, updated_at, published_at)
      select k.key, 'health', 'en', w.version, '',
             array_to_string(array(select jsonb_array_elements_text(case k.key when 'health.care' then w.care else w.terms end)), chr(10)),
             'live', (w.made_at at time zone public.agency_tz())::date, w.made_at, w.made_at, w.made_at
        from public.health_wordings w
       cross join (values ('health.care'), ('health.terms')) k (key)
       where not exists (select 1 from public.templates x where x.key = k.key and x.language = 'en' and x.version = w.version)
       order by w.version, k.key
    $q$;
  end if;
end $haw$;

/* A version's words, as the table answered them: both keys of the version,
   each line a line of the body. */
create or replace function public.health_wording_at(p_version int)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version', c.version, 'care', to_jsonb(string_to_array(c.body, chr(10))),
           'terms', to_jsonb(string_to_array(t.body, chr(10))), 'made_at', c.published_at)
    from public.templates c
    join public.templates t on t.key = 'health.terms' and t.language = 'en' and t.version = c.version and t.status = 'live'
   where c.key = 'health.care' and c.language = 'en' and c.version = p_version and c.status = 'live'
$$;
revoke all on function public.health_wording_at(int) from public, anon, authenticated;

create or replace function public.health_wording_now()
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(max(x.version), 1) from public.templates x
   where x.key = 'health.terms' and x.language = 'en' and x.status = 'live'
$$;
revoke all on function public.health_wording_now() from public, anon, authenticated;

/* The agreement in force: its lines and how many colleagues stand agreed
   to it. Business settings. */
create or replace function public.health_wording_read()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_w jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  v_w := public.health_wording_at(public.health_wording_now());
  if v_w is null then return jsonb_build_object('error', 'not-found'); end if;
  return jsonb_build_object('ok', true, 'version', v_w -> 'version', 'care', v_w -> 'care', 'terms', v_w -> 'terms',
    'made_at', v_w -> 'made_at',
    'agreed', (select count(*) from public.health_consents c
                where c.withdrawn_at is null and c.wording >= (v_w ->> 'version')::int));
end $$;
revoke all on function public.health_wording_read() from public, anon;
grant execute on function public.health_wording_read() to authenticated;

/* A changed agreement is a new version of both keys, live from today:
   every colleague is asked to agree again. Business settings at Manage. */
create or replace function public.health_wording_save(p_version int, p_care text[], p_terms text[])
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_w jsonb;
  v_care jsonb;
  v_terms jsonb;
  v_next int;
  v_today date := (now() at time zone public.agency_tz())::date;
begin
  if me.id is null or not public.ops_granted('team.settings', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  perform pg_advisory_xact_lock(hashtext('health_wordings'));
  v_w := public.health_wording_at(public.health_wording_now());
  if p_version is null or (v_w ->> 'version')::int is distinct from p_version then
    return jsonb_build_object('error', 'stale', 'version', v_w -> 'version', 'care', v_w -> 'care', 'terms', v_w -> 'terms');
  end if;
  select coalesce(jsonb_agg(regexp_replace(btrim(x.l), '\s*[\r\n]+\s*', ' ', 'g') order by x.o), '[]'::jsonb) into v_care
    from unnest(coalesce(p_care, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  select coalesce(jsonb_agg(regexp_replace(btrim(x.l), '\s*[\r\n]+\s*', ' ', 'g') order by x.o), '[]'::jsonb) into v_terms
    from unnest(coalesce(p_terms, '{}'::text[])) with ordinality as x (l, o) where btrim(coalesce(x.l, '')) <> '';
  if jsonb_array_length(v_care) not between 1 and 4 then return jsonb_build_object('error', 'bad-care'); end if;
  if jsonb_array_length(v_terms) not between 1 and 10 then return jsonb_build_object('error', 'bad-terms'); end if;
  if exists (select 1 from jsonb_array_elements_text(v_care || v_terms) x (l) where length(x.l) > 600) then
    return jsonb_build_object('error', 'too-long');
  end if;
  v_care := public.agency_unfill_json(v_care);
  v_terms := public.agency_unfill_json(v_terms);
  if v_care = v_w -> 'care' and v_terms = v_w -> 'terms' then
    return jsonb_build_object('ok', true, 'version', v_w -> 'version', 'unchanged', true);
  end if;
  v_next := (v_w ->> 'version')::int + 1;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'health', 'en', v_next, '', array_to_string(array(select jsonb_array_elements_text(k.lines)), chr(10)),
         'live', v_today, me.id, me.id, now()
    from (values ('health.care', v_care), ('health.terms', v_terms)) k (key, lines);
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Health agreement', 'Version ' || v_next || '. Every colleague will be asked to agree again.');
  return jsonb_build_object('ok', true, 'version', v_next);
end $$;
revoke all on function public.health_wording_save(int, text[], text[]) from public, anon;
grant execute on function public.health_wording_save(int, text[], text[]) to authenticated;

create or replace function public.health_mine()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.team_members; g jsonb; c public.health_consents; h date;
begin
  g := public.mine_gate('health');
  if g is not null then return g; end if;
  m := public.ops_me();
  select * into c from public.health_consents where team_member_id = m.id;
  h := public.health_half(public.health_today());
  return jsonb_build_object(
    'consent', case when c.team_member_id is null then null else jsonb_build_object(
      'agreed_at', c.agreed_at, 'withdrawn_at', c.withdrawn_at, 'wording', c.wording) end,
    'wording', public.health_wording_at(public.health_wording_now()),
    'half', h, 'half_end', public.health_half_end(h),
    'period', public.health_period(m.id, public.health_today()),
    'moods', coalesce((select jsonb_agg(public.health_mood_json(x) order by x.created_at desc)
                         from (select * from public.health_moods k
                                where k.team_member_id = m.id order by k.created_at desc limit 26) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(public.health_checkin_json(x) order by x.half desc)
                           from (select * from public.health_checkins k
                                  where k.team_member_id = m.id order by k.half desc limit 12) x), '[]'::jsonb),
    'asked', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'with', w.name, 'with_id', t.with_id,
                         'note', t.note, 'status', t.status, 'at', t.created_at, 'closed_at', t.closed_at)
                         order by (t.status = 'open') desc, t.created_at desc)
                         from (select * from public.health_talks x where x.team_member_id = m.id
                                order by (x.status = 'open') desc, x.created_at desc limit 20) t
                         join public.team_members w on w.id = t.with_id), '[]'::jsonb),
    'asked_me', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'from', f.name, 'from_id', t.team_member_id,
                            'note', t.note, 'status', t.status, 'at', t.created_at, 'closed_at', t.closed_at)
                            order by (t.status = 'open') desc, t.created_at desc)
                            from (select * from public.health_talks x where x.with_id = m.id and x.status <> 'withdrawn'
                                   order by (x.status = 'open') desc, x.created_at desc limit 20) t
                            join public.team_members f on f.id = t.team_member_id), '[]'::jsonb),
    'colleagues', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'staff_code', t.staff_code)
                              order by t.staff_code nulls last, t.name)
                              from public.team_members t where t.active and t.id <> m.id), '[]'::jsonb));
end $$;
revoke all on function public.health_mine() from public, anon, authenticated;
grant execute on function public.health_mine() to authenticated;

-- END OF HEALTH AGREEMENT ON TEMPLATES ---------------------------------------

select public.functions_tidy();
