-- ===========================================================================
-- VOICE SET KEYS (audit 2, release 15.3; QR, 2026-12-09)
-- ===========================================================================
-- WHY: a voice screening set's versions are the template store's rows keyed
-- `voice.{set id}`: the set was named by its id written into words, so a
-- key could name a set that does not exist and nothing held a set while its
-- versions stood (audit 2, T9).
--
-- WHAT IT CHANGES
--   * `templates.voice_set_id`: the set a voice key names, generated from
--     the key (stored; null for every other key, `voice.warmup` included),
--     with its foreign key to `voice_sets` (on delete restrict: a set is
--     removed softly and never deleted, so a past screening keeps the
--     version it used), added `not valid` and validated where every key
--     names a set (live: 52 versions of 8 sets, each naming its set).
--   * Every writer and reader is unchanged: the key stays as it is, and the
--     column is written by the database alone.
--
-- ORDER: this file alone; no page reads the column. Safe to run twice.
-- ROLLBACK: alter table public.templates drop column if exists voice_set_id;
--   (its key and index go with it).
-- ===========================================================================

-- VOICE SET KEYS -------------------------------------------------------------

alter table public.templates add column if not exists voice_set_id uuid
  generated always as (case when kind = 'voice'
    and key ~ '^voice\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(key, 7)::uuid end) stored;
comment on column public.templates.voice_set_id is
  'derived: the voice set a voice key names (voice.{set id}), generated from the key';
create index if not exists templates_voice_set_idx on public.templates (voice_set_id) where voice_set_id is not null;

do $vsk$
begin
  if not exists (select 1 from pg_constraint c where c.conname = 'templates_voice_set_id_fkey'
                  and c.conrelid = 'public.templates'::regclass) then
    alter table public.templates add constraint templates_voice_set_id_fkey
      foreign key (voice_set_id) references public.voice_sets (id) on delete restrict not valid;
  end if;
  if not exists (select 1 from public.templates t
                  where t.voice_set_id is not null
                    and not exists (select 1 from public.voice_sets v where v.id = t.voice_set_id)) then
    alter table public.templates validate constraint templates_voice_set_id_fkey;
  end if;
end $vsk$;

-- END OF VOICE SET KEYS ------------------------------------------------------

select public.functions_tidy();
