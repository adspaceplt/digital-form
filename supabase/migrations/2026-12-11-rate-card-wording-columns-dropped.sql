-- ===========================================================================
-- RATE CARD WORDING COLUMNS DROPPED (audit 2, release 15.1; QR, 2026-12-09)
-- ===========================================================================
-- WHY: RATE CARD WORDING ON TEMPLATES (2026-12-11) moved each block's words
-- into `templates`, with who saved each version; the pages read
-- `rate_card_text_read`. A block keeps its key, label, page and position.
--
-- WHAT: `rate_card_text` drops value, updated_at, updated_by and
-- updated_by_id; its `whom_ids` trigger goes with the pair; its
-- `agency_fields` trigger keeps `label`.
--
-- ORDER: after 2026-12-11-rate-card-wording-on-templates.sql and the pages'
--   deploy. An old open tab still reading the table is refused the read
--   until refreshed (Services draws the card with no wording strip; the
--   wording sheet says the feature is not available). Safe to run twice.
--
-- BEFORE APPLYING: the coordinator keeps the columns, e.g.
--   select coalesce(json_agg(json_build_object('key', key, 'value', value,
--     'updated_at', updated_at, 'updated_by', updated_by,
--     'updated_by_id', updated_by_id)), '[]') from public.rate_card_text;
--
-- ROLLBACK: add the four columns back (value text not null default '',
--   updated_at timestamptz not null default now(), updated_by text,
--   updated_by_id uuid references team_members on delete set null), update
--   each row from the rows kept above, restate both triggers
--   (whom_ids('updated_by', 'updated_by_id'); agency_wording_fields('label',
--   'value')).
-- ===========================================================================

-- RATE CARD WORDING COLUMNS DROPPED ------------------------------------------

drop trigger if exists whom_ids on public.rate_card_text;
alter table public.rate_card_text drop column if exists value;
alter table public.rate_card_text drop column if exists updated_at;
alter table public.rate_card_text drop column if exists updated_by;
alter table public.rate_card_text drop column if exists updated_by_id;

drop trigger if exists agency_fields on public.rate_card_text;
create trigger agency_fields before insert or update on public.rate_card_text
  for each row execute function public.agency_wording_fields('label');

-- END OF RATE CARD WORDING COLUMNS DROPPED -----------------------------------
