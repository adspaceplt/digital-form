-- 2026-12-03 · Christmas board: the tree before it opens.
--
-- The user, 3 Dec: after 7 pm the evening has dinner and a briefing before
-- the drawing starts. While Intake is Paused the TV shows the tree with the
-- host's own words and the QR code's card without its code; the code shows
-- only once Intake is Open (or Slow). The words are the host's:
--   event.pre_words   { title1, title2, line } (two title lines of 24
--                     characters at most, a line of 90).
--   tree()            carries them as `pre`.
--   pre_set(p)        the host saves them (host_ok), and the TV hears.
-- Safe to run twice. Rollback:
--   drop function if exists xmas2026.pre_set(jsonb);
--   alter table xmas2026.event drop column if exists pre_words;
--   then tree() as in 2026-12-01-xmas2026.sql.

alter table xmas2026.event add column if not exists pre_words jsonb not null
  default '{"title1": "Merry", "title2": "Christmas", "line": "The tree opens soon. Get ready to draw your ornament."}'::jsonb;

create or replace function xmas2026.tree()
returns jsonb
language sql stable security definer set search_path = xmas2026, public as $$
  select xmas2026.news() || jsonb_build_object(
    'party_at', e.party_at, 'close_at', e.close_at, 'reveal_plan', e.reveal_plan, 'reveal_auto', e.reveal_auto,
    'intake', e.intake, 'beat_secs', e.beat_secs, 'top_secs', e.top_secs, 'music', e.music, 'cmd', e.cmd,
    'pre', e.pre_words)
    from xmas2026.event e where e.id = 1
$$;

create or replace function xmas2026.pre_set(p jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = xmas2026, public as $$
declare
  v_t1 text := btrim(coalesce(p ->> 'title1', ''));
  v_t2 text := btrim(coalesce(p ->> 'title2', ''));
  v_ln text := btrim(coalesce(p ->> 'line', ''));
begin
  if not xmas2026.host_ok() then return jsonb_build_object('error', 'denied'); end if;
  if v_t1 = '' or length(v_t1) > 24 or length(v_t2) > 24 or length(v_ln) > 90 then return jsonb_build_object('error', 'bad'); end if;
  update xmas2026.event e set pre_words = jsonb_build_object('title1', v_t1, 'title2', v_t2, 'line', v_ln), updated_at = now() where e.id = 1;
  perform xmas2026.ping();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function xmas2026.pre_set(jsonb) from public, anon, authenticated;
grant execute on function xmas2026.pre_set(jsonb) to authenticated, service_role;
