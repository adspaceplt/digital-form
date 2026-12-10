-- ===========================================================================
-- RATE CARD WORDING ON TEMPLATES (audit 2, release 15.1; QR, 2026-12-09)
-- ===========================================================================
-- WHY: the Rate Card's words stood in their own table (`rate_card_text`,
-- 26 blocks) beside the one versioned store every other wording uses
-- (audit 2, T7).
--
-- WHAT IT CHANGES
--   * Each block's words are copied once into `templates`, kind `rate-card`,
--     key `ratecard.<key>`, English, version 1, live from the day it was last
--     saved, by whom it was saved.
--   * `rate_card_text_read()` answers the blocks as the table's select gave
--     them (key, label, page, position, value), for Services View;
--     `rate_card_text_save` keeps every refusal and its entry and writes the
--     next version, live from today; `rate_card_draft` reads the words in
--     force. Published versions keep their own snapshot.
--   * `rate_card_text` keeps each block's key, label, page and position;
--     its value and who saved it go in
--     2026-12-11-rate-card-wording-columns-dropped.sql, after the pages.
--   * Held, not built: the figures typed in the words (the currency, SST,
--     six months) as fields, and one key for the line three blocks share:
--     both change the words the team edits.
--
-- ORDER: this file; then the pages (they read `rate_card_text_read`); then
--   the columns file. Safe to run twice (the copy runs only while the value
--   column stands).
-- An open tab: until the columns file, a tab served before the pages reads
--   the column as it stood here; a block saved meanwhile reads its new words
--   once refreshed.
-- ROLLBACK: restate `rate_card_text_save` and `rate_card_draft` from
--   schema.sql's history (git show HEAD~1:supabase/schema.sql); drop
--   `rate_card_text_read`. The column holds the words as they stood at this
--   file; a block saved after it is in `templates` only: copy it back by hand.
-- ===========================================================================

-- RATE CARD WORDING ON TEMPLATES ---------------------------------------------

do $rcw$
begin
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'rate_card_text' and c.column_name = 'value') then
    execute $q$
      insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                    created_by_id, created_at, updated_at, published_by_id, published_at)
      select 'ratecard.' || t.key, 'rate-card', 'en', 1, '', t.value, 'live',
             least((t.updated_at at time zone public.agency_tz())::date, (now() at time zone public.agency_tz())::date),
             t.updated_by_id, t.updated_at, t.updated_at, t.updated_by_id, t.updated_at
        from public.rate_card_text t
       where not exists (select 1 from public.templates x where x.key = 'ratecard.' || t.key and x.language = 'en')
    $q$;
  end if;
end $rcw$;

/* The blocks as the table's select read them, the words in force today, in
   their order; for Services View. */
create or replace function public.rate_card_text_read()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'page', t.page, 'position', t.position,
           'value', coalesce(w.body, '')) order by t.position, t.key), '[]'::jsonb)
    from public.rate_card_text t
    left join lateral public.template_in_force('ratecard.' || t.key, 'en', (now() at time zone public.agency_tz())::date) w on true
   where public.allowed('services', 'view')
$$;
revoke all on function public.rate_card_text_read() from public, anon;
grant execute on function public.rate_card_text_read() to authenticated;

create or replace function public.rate_card_text_save(p_key text, p_value text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  v_row public.rate_card_text;
  v_val text := btrim(coalesce(p_value, ''));
  v_today date := (now() at time zone public.agency_tz())::date;
  v_now public.templates;
begin
  if me.id is null or not public.allowed('services', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  select * into v_row from public.rate_card_text t where t.key = p_key;
  if v_row.key is null then return jsonb_build_object('error', 'bad-key'); end if;
  if length(v_val) > 4000 then return jsonb_build_object('error', 'too-long'); end if;
  -- The words in force today (RATE CARD WORDING ON TEMPLATES, 2026-12-11).
  perform pg_advisory_xact_lock(hashtext('templates:ratecard.' || v_row.key));
  v_now := public.template_in_force('ratecard.' || v_row.key, 'en', v_today);
  if v_val = coalesce(v_now.body, '') then return jsonb_build_object('ok', true, 'same', true); end if;
  insert into public.templates (key, kind, language, version, subject, body, status, effective_from,
                                created_by_id, published_by_id, published_at)
  values ('ratecard.' || v_row.key, 'rate-card', 'en',
          coalesce((select max(x.version) from public.templates x where x.key = 'ratecard.' || v_row.key and x.language = 'en'), 0) + 1,
          '', public.agency_unfill(v_val), 'live', v_today, me.id, me.id, now());
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'service.changed', 'Rate Card wording', v_row.label || ' changed');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.rate_card_text_save(text, text) from public, anon;
grant execute on function public.rate_card_text_save(text, text) to authenticated;

create or replace function public.rate_card_draft()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'services', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', s.slug, 'category', s.category, 'name', s.name, 'rate', s.rate, 'unit', s.unit,
        'position', s.position, 'active', s.active, 'note', s.note, 'detail', s.detail,
        'min_months', s.min_months, 'spec', s.spec) order by s.position, s.slug)
      from public.services s), '[]'::jsonb),
    'text', coalesce((select jsonb_object_agg(t.key, coalesce(w.body, ''))
                        from public.rate_card_text t
                        left join lateral public.template_in_force('ratecard.' || t.key, 'en', (now() at time zone public.agency_tz())::date) w on true),
                     '{}'::jsonb),
    'settings', (select jsonb_object_agg(k, public.app_setting(k, (now() at time zone public.agency_tz())::date))
      from unnest(array['sst_pct', 'term_1_3', 'term_4_5', 'term_6_11', 'term_12_23', 'term_18_23', 'term_24']) k))
$$;
revoke all on function public.rate_card_draft() from public, anon, authenticated;

-- END OF RATE CARD WORDING ON TEMPLATES --------------------------------------

select public.functions_tidy();
