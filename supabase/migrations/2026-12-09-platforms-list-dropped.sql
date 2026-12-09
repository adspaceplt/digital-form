-- PLATFORMS LIST DROPPED (2026-12-09): a booking's platforms are its rows
--
-- WHY (audit release 5b): 2026-12-08-platforms.sql kept a booking's comma
-- list (`campaign_options.platforms`) beside its rows for the pages and
-- functions still reading it. 2026-12-09-platforms-by-key.sql and its pages
-- read and write the rows alone, so the list goes.
--
-- WHAT: `campaign_option_platforms_set` writes the rows itself; the two
-- triggers keeping them from the list and their functions go; the column
-- goes.
--
-- ORDER: after 2026-12-09-platforms-by-key.sql and the Pages deploy of its
-- pages. An old tab from before that deploy: saving a booking's platforms is
-- refused (the column is gone) until it reloads; adding a booking with
-- platforms likewise. Safe to run twice.
--
-- ROLLBACK:
--   alter table public.campaign_options add column if not exists platforms text not null default '';
--   update public.campaign_options o set platforms = coalesce((select string_agg(c.platform, ', ' order by c.position)
--     from public.campaign_option_platforms c where c.option_id = o.id), '');
--   then restate campaign_options_platforms(), campaign_options_platforms_sync(), their two
--   triggers and campaign_option_platforms_set from 2026-12-08-platforms.sql and
--   2026-12-09-platforms-by-key.sql.

/* A booking's platforms, written as keys in the order given (Creators
   Work), each once. */
create or replace function public.campaign_option_platforms_set(p_option uuid, p_keys text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_keys text[] := '{}'; v_s text; v_k text;
begin
  if not public.allowed('campaigns.campaigns', 'work') then return jsonb_build_object('error', 'denied'); end if;
  perform 1 from public.campaign_options o where o.id = p_option for update;
  if not found then return jsonb_build_object('error', 'not-found'); end if;
  foreach v_s in array coalesce(p_keys, '{}') loop
    if btrim(coalesce(v_s, '')) = '' then continue; end if;
    v_k := public.platform_key(v_s);
    if v_k is null then return jsonb_build_object('error', 'bad-platform'); end if;
    if not v_k = any (v_keys) then v_keys := v_keys || v_k; end if;
  end loop;
  delete from public.campaign_option_platforms c where c.option_id = p_option and not c.platform = any (v_keys);
  insert into public.campaign_option_platforms (option_id, platform, position)
  select p_option, k, n from unnest(v_keys) with ordinality u(k, n)
  on conflict (option_id, platform) do update set position = excluded.position;
  return jsonb_build_object('ok', true, 'platforms', to_jsonb(v_keys));
end $$;
revoke all on function public.campaign_option_platforms_set(uuid, text[]) from public, anon;
grant execute on function public.campaign_option_platforms_set(uuid, text[]) to authenticated;

drop trigger if exists campaign_options_platforms on public.campaign_options;
drop trigger if exists campaign_options_platforms_sync on public.campaign_options;
drop function if exists public.campaign_options_platforms();
drop function if exists public.campaign_options_platforms_sync();
alter table public.campaign_options drop column if exists platforms;

-- END OF PLATFORMS LIST DROPPED ----------------------------------------------
select public.functions_tidy();
