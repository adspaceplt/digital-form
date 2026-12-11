<!-- triggers: supabase/ -->
# Database rules

Moved from `CLAUDE.md` §2, Writes, refusals, reversibility, on 2026-11-23: the lines only SQL meets. The page-side lines stay loaded.

- A column added to a table a page reads through column grants
  (`clients`, `team_members`, `quotations`, `campaigns`: every column but `invoice_url`; `campaign_options`: every column but `rate`; `campaign_confirmations`: every column but `snapshot`) is granted in the same file
  (2026-11-06: `quotations.sent_out_at` without its grant refused the
  whole Quotations list; `tests/sql.js` reads the list's columns against
  the schema's grants).
- A function finds its caller by `auth.uid()` against the row's
  `auth_user_id`, never `auth.jwt() ->> 'email'` (read as words only: the
  actor filed, whether anyone is signed in); one that sets
  `request.jwt.claims` to act as a colleague sets `sub` too
  (`tests/identitysql.js` fails a last definition finding its caller by
  the address).
- A security definer function replaced keeps every refusal of the one
  before it (2026-10-17: `delete_client` lost its own and refused no one).
- A guard trigger holds an insert as it holds an update, a page's insert
  read against a blank row (2026-10-22, SEC-1: a client could be inserted
  Active with billing by a colleague without the Billing part).
- A public form's typed name is never an actor: it is filed under the form
  (Details form, Supplier form, Quotation portal), the name in the detail
  (2026-10-22, BE-3).
- What a client page or a creator writes through a function is held to a
  length: a name 80, a note 2,000, a caption 5,000, refused `too-long`
  before anything is written (`submit_review` `too_long`; `review_draft`,
  `confirm_selection_with`, `creator_submit`,
  `portal_request_once`; `2026-10-18-what-a-client-types-is-held-to-a-length.sql`).
- A template is saved only with the fields its sender fills
  (`2026-11-10-template-fields-checked.sql`; the overnight review,
  2026-11-10): every template save (supplier, client, Email templates, both
  invoice emails, creator emails, the Meeting message) asks
  `template_check(text, kind)` against `template_fields(kind)`, the one list
  of each sender's fields, refusing `unknown-field` with the field and the
  list, said as `ADspaceWords.line.unknownField` (Unknown field {x}. Use …);
  `template_fields_all()` answers the lists to the team (`tests/tplfieldsql.js`).
- A colleague is found by their id (`clients.owner_id`, `campaigns.owner_id`,
  `quotations.made_by_id`, `submitted_by_id`, `activity_log.actor_id`,
  `member_id`), never by the name a record holds: the name is a snapshot,
  written from the id where a page picks a colleague (`owner_id_stamp`), else
  stamped from the caller's own; a name written alone links only the one
  colleague holding it; backfilled only where one colleague holds the name
  (2026-11-28, `colleagueidsql`, `owneridsql`). Every "by whom" name column
  keeps its `{column}_id` beside it, stamped by `whom_ids` (the trigger's
  arguments are its pairs) from the caller alone (an id a colleague's write gives is kept only where it is their own; the database's own writes keep theirs); a new one joins its
  table's trigger in the same push, and a page shows it through
  `ADspaceAdmin.whoIs(id, name)` (`whomidsql`). A page's own Activity line
  takes the caller's id whatever it wrote (`activity_log_stamp`; 2026-11-29,
  `audit1129sql`).
- A uuid column naming one record holds a foreign key stating its `on delete`:
  cascade only where the row cannot stand without its parent, set null where
  the history must survive, restrict where the delete is refused; added `not
  valid`, validated where no row points at nothing (2026-11-28, release 4;
  `idguard` counts the columns without one). A polymorphic id, a uuid array
  and an id a recorded decision keeps past its parent hold none.
- A text copy kept beside an id (`clients.industry`, `client_services.tax_code`) is a snapshot its stamp writes from the id alone, its column comment starting `derived:`; a value naming no row is refused or stored as not set, never kept as words linked to nothing (audit 1 release 7, 2026-12-09). A record's key to a list keyed by area references it by a generated area column (`clients.source_area`), never a trigger alone.
- A value that names the agency (its names, registration, address, domains, files) is read by `agency(key)` (`agency_profile`; the General mailbox as `email`), never typed in a function or its seed (`docs/rules/mechanisms.md`; release 6, 2026-11-28). Stored words keep its fields (AGENCY WORDING, 2026-11-30): a new wording table joins the band's list (its trigger and conversion), its senders fill with `agency_fill`, and `tests/agencytracesql.js` builds a new company's database and fails on any trace of this install.
- A function that counts a key or code (`key_try`) is volatile: a stable one is run read-only and cannot write its count (KEY TRIES 2, 2026-12-10; `tests/keytries2sql.js`).
- A function's home currency is the profile's: `agency('currency')` for the code, `agency('currency_sign')` for the sign, never RM or MYR typed (SGD stays a market; a creator's MYR payment rails in `creator_pay_check` alone); a function reading them is stable, never immutable (release 4, B2b, 2026-12-07; `tests/countrysql.js`).
- A generator of a unique code (`public_request_ref`) meets every code of a tier once in an order drawn each call (the month's held codes read once into a set), a full tier passed to the next (a random first code, a random step prime to the count) and answers no free number only once every code of the last tier is held; never a capped random retry, which refuses while codes stand free (2026-11-28, 2026-11-29, `reqrefsql`).
- A natural key a person reads as one thing (a name in a list, a registered company name, a code, an external system's id) is held by a unique index on its trimmed, case-free form, partial where a blank or a soft remove stands, and the write path refuses it in words before the index meets it (`billing_entity_name_guard`, `name-taken`); a person's name and a shared mailbox are no key (audit 2 release 11, 2026-12-09).
- A value that depends on a change is stamped by a trigger, never by a page. A
  trigger never forces a column back to its old value.
- Two releases restating one function merge in turn: the later one's
  restatement holds the other's change, and the schema's one definition is
  the later one's (2026-11-06: #925 restated `app_settings_set` without
  #924's `report_post_links`).
- PL/pgSQL: declared names never match a column, and lookups are qualified. A
  shadowed name fails at run time, not at create time. A `for a, b in select …`
  loop's targets are scalars alone: a row variable among them fails at run
  time, never at create time (2026-11-12, `review_revert_confirm`, caught
  live before it was applied).
- A function's today, and a column's default day, is the agency's, `(now() at time zone public.agency_tz())::date`,
  the zone read from the profile and never typed (`agency_tz()`, stable, never immutable: the profile's zone can change;
  `tests/countrysql.js` fails a last definition typing a zone; 2026-11-28, release 18; 2026-11-29), and
  never `current_date` or `now()::date` (`tests/sql.js` reads every
  column's default; 2026-10-22, BE-9) (the database runs on UTC: yesterday
  until 8am; 2026-10-17, `tests/sql.js` reads every function's last
  definition). The database's TimeZone stays UTC: PostgREST writes timestamps
  in it and the pages read them so. Months are taken off Malaysia's local
  time before it is made a moment (`(date_trunc('month', now() at time zone
  public.agency_tz()) - interval '3 months') at time zone public.agency_tz()`):
  `at time zone` binds before `-`, so the other order counts on UTC's
  calendar (2026-10-17, `portal_meetings`).
- A scheduled job runs every hour at its minute and acts at the agency's hour, `where public.agency_hour_is(h[, day])`, never a fixed UTC hour chosen for one zone (release 4, B3, 2026-12-07); a reminder to colleagues asks `in_work_hours()` instead.
- A day a function writes in words is `register_day` of its Malaysian day
  (`5 Sept 2026`), never `to_char(…, 'Mon')` (`Sep`, and the UTC day;
  2026-10-19, a moved date's notice).
- PostgREST cannot choose between overloads a call fits, so a changed signature
  drops the old one first.
- An embed between two tables joined by more than one foreign key, either
  way, names the key (`clients!sm_reports_client_id_fkey(name)`): a key
  added later makes every bare embed PGRST201 and fails the whole read
  (2026-11-28: release 4's `sm_reports_label_client_fkey` took down the
  Dashboard and Reports). `tests/embedguard.js` reads every select in `js/`
  and `supabase/functions/` against the schema's keys; a migration adding a
  second key to a pair names the key in every embed first, and is applied
  after those pages deploy. A refused read of who owns what fails the list;
  it never draws an unowned row.
- A check a later band widens (`wa_templates_purpose_check`,
  `id_formats_kind_check`) is added `not valid` in every earlier band, and
  each band restates it only while it lacks the band's own value (a `do`
  block reading `pg_get_constraintdef`), so a re-run of any band never
  narrows it under rows or kinds a later band allows (2026-11-11:
  `representative`; 2026-12-06: the /pos file, run twice, failed over the
  asset and damage numbers).
- A save of several rows checks every row before it writes any: a function
  returning a refusal commits what it wrote before it, so a loop never both
  writes and refuses (2026-11-24: candidate and creator emails, Reply-to
  mailboxes, a performance query and scripts published stood half saved;
  `tests/wholesql.js` reads every function's last definition).
- `schema.sql` is the database as it stands, each function once in its last form (tables, policies, triggers, grants, cron jobs and seeds keep the idempotent statements that build them); `supabase/migrations/` is the history (audit finding 14, 2026-11-29). A new band joins `schema.sql` after its last line, its own `select public.functions_tidy();` after it, never inside the band before it; then `node tests/schemafns.js --write` takes each function it restates out of where it stood (or puts the new form there, where something between needs it) and the file is proved by building it before and after (`pg_dump --schema-only` and the seeded rows equal). A migration's function equals its one definition in the schema, byte for byte, unless a later migration made it again; its other statements stand in the schema word for word (`schemafns.heldFile`, `tests/sql.js`). A seed that read a function's earlier form reads that form inline, never a second definition (the checklist and rate card seeds).
- `schema.sql` builds an empty database whole, in one transaction with `ON_ERROR_STOP`, once the profile's table and zone stand (`tools/new-company/setup.js` runs them first, cut from the file): a statement needs what it names made above it, a statement a migration holds is never edited for it: a first-run guard of its own stands before it (`newcompanysql`; 2026-11-30, a first run met six errors).
- The file runs with `check_function_bodies = off` (its head), so a function stands where it is first needed; `auditfix` checks every body once the file has run (2026-11-29).
- A seed is a first run, not a running list.
  - Catalogue rows (the rate card, `detail`, Marketing and Sales) seed only
    into an empty table.
  - Admin alone is ensured on every run.
  - `on conflict do nothing` does not protect a deleted row.
- A record whose rows are written only by security-definer functions takes
  no direct write policy (`with check (false)`): `reviews`,
  `option_reviews` and `creator_profiles` as `campaign_confirmations`
  (security audit 2026-11-09: a colleague at Work filed approvals as the
  client's and stored any profile link); a post's `round` moves only by
  the database (`posts_round_guard`, run as the caller).
- What an edge function files for a colleague (an AI result, a send's outcome, a Bukku invoice) is filed by a function closed to `authenticated` and granted to `service_role`, acting for them by `act_as(member id)`, the id read as the caller or from the press they made, never the page's word (SECURITY LOWS F, 2026-12-10).
- A trigger that calls a function closed to `authenticated` is security
  definer itself (2026-11-09: the creator and campaign ID triggers called
  `id_take` as the colleague, so adding either failed).
- A record a page hears live is never opened to the browser for it:
  Realtime is a private broadcast channel, pinged by a trigger through
  `realtime.send` (guarded by `to_regprocedure`, a failure caught), whose
  policies on `realtime.messages` ask a security-definer function of the
  topic and the caller; the ping names what moved, never a value
  (`perf_reviews_live`, `perf_live_for`, 2026-12-08). `postgres_changes`
  would need a select grant and policy on the table itself.
- Every `ops_`/`perf_` write goes through a security-definer function. The
  tables carry a select policy only, or no policy at all (`perf_`).
- Supabase grants EXECUTE on every new function to `anon` and
  `authenticated`. A helper no page calls (only other functions do) revokes
  itself from `public, anon, authenticated` in the file that creates it;
  one used by a policy, a view, a default or an invoker function keeps
  `authenticated`. A helper restated later keeps its revoke, never the
  grant of its first definition (2026-10-18: three were reopened so;
  `tests/sql.js` reads each helper's last word in the schema).
- Every table in public holds a primary key, one unique index a set of columns, and what Postgres keeps of its own (`extensions.pg_stat_statements`) is read by no page's role (AUDIT FOLLOW-UP TIDY, 2026-12-10; `followtidysql`).
- No table or view in public grants anon anything (`2026-11-15-database-safeguards.sql`,
  revoked on every pass, Supabase's default grants included; phase 2 audit
  19): a signed-out page reads through functions alone, and a table made
  later is revoked by the band's next run (`tests/sql.js`).
- Function hygiene (`2026-10-07-function-hygiene.sql`, `functions_tidy()`,
  the owner's alone): every function in public names its search path
  (`public`), and anon runs a security definer function only where a public
  page calls it: `open_to_anon`, exactly the functions `schema.sql` grants
  to anon (`tests/sql.js` holds the two equal). It revokes from `public,
  anon` and gives `authenticated` and `service_role` back what they had.
  `schema.sql` ends with `select public.functions_tidy();`, and so does every
  migration that adds or replaces a function. A new function a public page
  calls is granted to anon and joins `open_to_anon` in the same push.
  The hygiene file runs before that function's migration: the migration's
  own closing `functions_tidy()` closes to anon whatever the list does not
  yet name (2026-11-27, `link_hit`, re-granted live).
- A catalogue change (for example a rate card revision) ships as a migration
  guarded line by line on the seed's value. It comes with a `-preview.sql` that
  reads and writes nothing and reports per line `will change`, `already`, or
  `edited in the console, left alone`.
- A business figure the team may change (an amount, a threshold, a rate, a
  limit) is a setting an admin edits, effective from a date or period, read
  by the function that applies it; never a number typed into code (the user,
  2026-10-05: "what if i need changes the next quarter"). Every figure and
  default lives in one table, `settings` (section `app`, `performance` (a
  quarter's first day) or `personnel` (dated the day saved, the latest in
  force); key, from_date, value jsonb, set_by_id, set_at; RLS on, no policy,
  no grant; ONE SETTINGS TABLE, 2026-12-11); a new key's seed inserts into
  it. Outside Performance they are the `app` section: `app_setting(key, at)` for
  functions, `app_settings_read()` for pages (anyone the team does not hold
  is answered `sst_pct`, the term percentages, `fx_sgd`, `ad_prepay_pct` and `ad_credit_fee_pct` alone, what a client page
  prices with or prints (`2026-11-27-ad-spend-figures.sql`); `2026-10-19-settings-a-client-page-reads.sql`), `app_settings_set(p_from,
  p_values)` an admin's, from today (MYT) or later (`past`); a figure is the
  one in force on the day, the first row standing in for an earlier day
  only where the schema seeded it (`app_setting`, `setting()`; a figure
  planned for a later day is unset before it; 2026-10-22, BE-5), filed
  `team.changed` under Settings; a value saved for a planned day that equals
  the one in force the day before withdraws that day's row, filed "planned
  change withdrawn" (`2026-10-19-planned-setting-withdrawn.sql`). An edge
  function reads a setting in force from `app_settings_read` through one
  helper (`settingsAt`; `app_setting` is closed to a caller). One sheet edits a group of them
  (`ADspaceAdmin.editSettings`, open until the database answers, a refusal
  said in it with every figure kept (2026-11-10): From, then each figure, under its
  section's heading where a key names one, a change already set from a
  later day said under its field with its unit as the Settings row says it
  and Withdraw on it; each untouched figure shows the value in force on the
  From day, and only a figure differing from it is sent, so one typed back
  to the figure before a planned change withdraws it (2026-10-20, SET-1)):
  Follow-up limits, Tax and terms (`ADspaceAdmin.TAX_KEYS`, eight figures
  in three sections), Due dates (report and revision days, past dates on new tasks), each the
  Settings page's alone (2026-10-29), `team.settings`. Every sheet is
  `ADspaceAdmin.SETTING_SHEETS`, read by the Settings rows and every other
  door alike, so it asks and says the same from each (2026-10-22, SET2-4);
  it opens on its first figure at a desk and on its card under a finger
  (`ADspaceConfirm.ask` `focus`, SET2-6), and AI prices has its Settings
  row alone, never a button in AI usage (SET2-5).
- This install's values (a price, a prize, a rate, a threshold, agency wording) are written live through the connector (`app_settings_set`, a template publish, the Settings screen), never typed into a migration or `schema.sql`, which the public repo shows: a migration making a new key seeds only a neutral first value (off, zero, empty) a new company can keep, and the release states the live value for the coordinator to set (audit 1 release 9, 2026-12-09).
- A function reads a business figure through `app_setting_must(key, at)` or `perf_setting_must(key, at)`, never a number beside it (`coalesce(app_setting(…), n)`): a key with no row refuses, This feature is not available yet. Please contact an admin. (detail `not-set-up`, hint the key); `app_setting` alone stays where unset has a meaning of its own (`term_18_23`, `fx_sgd`); `tests/settingroute.js` restates a function another release brought back with a fallback (ONE COPY PER SETTING, 2026-12-08; `settingsql`).
- Row level security is stated one `alter table … enable row level security`
  line per table, never in a `do $$` loop.
- A trigger that stamps a column's change fires `before update` and compares
  old with new itself, never `update of {column}`: another trigger may set
  the column (`team_access_guard` sets `active`), and a stamp is set afresh,
  never kept with `coalesce` (`team_members_inactive_stamp`).
- A template version is never edited or deleted once live: a new version
  replaces it from a date, today (Malaysia) or later and never before the
  version in force or planned, and the one before stays for the days before
  it (`templates_guard` refuses the table's own update or delete of a live
  row, a colleague deleted clearing the id alone; `template_draft_save`,
  `template_publish`, `template_draft_delete` at Business settings Manage,
  filed `team.changed` under Templates; `templatesql`). A version's body may be empty (an email's cleared legal note or disclaimer, a subject-only key), its ceiling 20000: each writer holds its own floor (`templates_body_check`, release 13.2, 2026-12-10; `invoiceemailtplsql`).
- A function comparing a value the page read (`p_expected`) to the row
  reads a key or column never saved as empty, `coalesce(…, '')` on both
  sides, as the page draws it: a null against `''` is no change by
  someone else (`agency_profile_set`; `agencysql`).
- A table or column is retired only once nothing reads it: every function's last definition, every view and policy, and every scheduled job's command (`cron.job`, its schedule in a `do` block, not a function) are searched, live and in the schema (2026-12-11: r18 step 3's function scan missed `creator-mail-drain`, which read `creator_emails` every five minutes; `tests/emaillogreadersql.js`).
- A check reading a field it needs present asks it so (`jsonb_typeof(extra -> 'finance') is not distinct from 'boolean'`, `x is not null`): a check passes a null, so `= 'boolean'` takes a row without the field (2026-12-11: r18 step 4's drafted checks; `tests/emaillogdropsql.js`).
- A list a function answers is ordered to a unique key (`created_at desc, id`): rows written in one moment otherwise come out in storage order, which a restatement or a rewrite of the table changes (2026-12-11: r18 step 3 was applied and rolled back when `creator_pay_list` answered a booking's two emails the other way round; `tests/emaillogreadersql.js`).
