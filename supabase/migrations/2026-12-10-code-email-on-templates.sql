-- ===========================================================================
-- CODE EMAIL ON TEMPLATES (audit 2, release 13.5; QR, 2026-12-10)
-- ===========================================================================
-- WHY: one versioned store for every email's words (`templates`). QR approved
-- release 13 on 2026-12-10: storage only, every screen unchanged, each extra
-- field its own key, the old tables dropped last (13.11).
--
-- WHAT IT CHANGES
--   * The one verification code email (`code_email_template`) is copied
--     once into `templates`, kind `code`, English, version 1, live from the
--     day it was last saved: `code` (subject and message) and `code.foot`
--     (the fine print, as body; an empty fine print is an empty version,
--     as 13.2 allowed).
--   * `code_email_template_get()` answers the same three keys, from the
--     version in force today.
--   * `code_email_template_save(text, text, text)` keeps every refusal and
--     its log entry, and adds the next version of each key that moved, live
--     from today.
--   * `code_email_template_read()`, the service role's (hiring-mail,
--     quote-request, doc-sign), reads the version in force through
--     `template_in_force`, filled as before. No function is redeployed.
--   * `code_email_template` is left in place, read by nothing; it goes in
--     13.11.
--
-- ORDER: this file; the pages are unchanged. Safe to run twice.
-- An open tab: Messages › Email templates reads the same keys.
-- ROLLBACK: restate the three functions from schema.sql's history
--   (git show HEAD~1:supabase/schema.sql); the old table still holds the
--   words as they stood at this file. A wording saved after it is in
--   `templates` only: copy it back by hand before rolling back.
-- ===========================================================================

-- CODE EMAIL ON TEMPLATES ----------------------------------------------------

insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                              created_by_id, created_at, updated_at, published_by_id, published_at)
select p.key, 'code', 'en', 1, p.subject, p.body, 'live',
       least((s.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
       s.updated_by, s.updated_at, s.updated_at, s.updated_by, s.updated_at
  from public.code_email_template s
 cross join lateral (values ('code', s.subject, s.body), ('code.foot', '', coalesce(s.foot, ''))) p (key, subject, body)
 where s.id = 1
   and not exists (select 1 from public.templates x where x.key = p.key);

create or replace function public.code_email_template_get()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone public.agency_tz())::date;
  t public.templates;
  f public.templates;
begin
  if public.ops_me() is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  t := public.template_in_force('code', 'en', v_today);
  f := public.template_in_force('code.foot', 'en', v_today);
  return jsonb_build_object('subject', t.subject, 'body', t.body, 'foot', coalesce(f.body, ''));
end $$;
revoke all on function public.code_email_template_get() from public, anon;
grant execute on function public.code_email_template_get() to authenticated;

create or replace function public.code_email_template_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('subject', public.agency_fill(t.subject), 'body', public.agency_fill(t.body), 'foot', public.agency_fill(coalesce(f.body, '')))
    from public.template_in_force('code', 'en', (now() at time zone public.agency_tz())::date) t
   cross join public.template_in_force('code.foot', 'en', (now() at time zone public.agency_tz())::date) f
   where t.id is not null $$;
revoke all on function public.code_email_template_read() from public, anon, authenticated;
grant execute on function public.code_email_template_read() to service_role;

create or replace function public.code_email_template_save(p_subject text, p_body text, p_foot text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me  public.team_members := public.ops_me();
  v_today date := (now() at time zone public.agency_tz())::date;
  t   public.templates;
  f   public.templates;
  v_s text := public.template_agency_fields(btrim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g')));
  v_b text := public.template_agency_fields(btrim(replace(coalesce(p_body, ''), E'\r', '')));
  v_f text := public.template_agency_fields(btrim(replace(coalesce(p_foot, ''), E'\r', '')));
  moved text[] := '{}';
  v_bad jsonb;
begin
  if me.id is null or not public.ops_granted('team.settings', 'work') then return jsonb_build_object('error', 'denied'); end if;
  if length(v_s) < 2 or length(v_s) > 200 then return jsonb_build_object('error', 'bad-subject'); end if;
  if length(v_b) < 2 or length(v_b) > 5000 then return jsonb_build_object('error', 'bad-body'); end if;
  if length(v_f) > 1000 then return jsonb_build_object('error', 'foot-long'); end if;
  if v_s ~* '\{\s*code\s*\}' then return jsonb_build_object('error', 'code-in-subject'); end if;
  if v_b !~* '\{\s*code\s*\}' then return jsonb_build_object('error', 'no-code'); end if;
  v_bad := public.template_check(v_s || E'\n' || v_b || E'\n' || v_f, 'code');
  if v_bad is not null then return v_bad; end if;
  perform pg_advisory_xact_lock(hashtext('templates:code'));
  t := public.template_in_force('code', 'en', v_today);
  f := public.template_in_force('code.foot', 'en', v_today);
  if t.subject is distinct from v_s then moved := moved || ('Subject: ' || coalesce(t.subject, '') || ' → ' || v_s); end if;
  if t.body is distinct from v_b then moved := moved || 'Message'::text; end if;
  if coalesce(f.body, '') is distinct from v_f then moved := moved || 'Fine print'::text; end if;
  if array_length(moved, 1) is null then return jsonb_build_object('ok', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  select k.key, 'code', 'en',
         coalesce((select max(x.version) from public.templates x where x.key = k.key and x.language = 'en'), 0) + 1,
         k.subj, k.words, 'live', v_today, me.id, me.id, now()
    from (values ('code', v_s, v_b, (t.subject, t.body) is distinct from (v_s, v_b)),
                 ('code.foot', '', v_f, coalesce(f.body, '') is distinct from v_f)) k (key, subj, words, moved)
   where k.moved;
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.changed', 'Email templates', 'Verification code · ' || array_to_string(moved, ' · '));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.code_email_template_save(text, text, text) from public, anon;
grant execute on function public.code_email_template_save(text, text, text) to authenticated;

-- END OF CODE EMAIL ON TEMPLATES ---------------------------------------------

select public.functions_tidy();
