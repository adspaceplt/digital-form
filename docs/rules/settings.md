<!-- triggers: js/settings.js -->
# Settings (`?s=settings`, `js/settings.js`) and Public holidays

Rules for this area, moved from CLAUDE.md §2 on 2026-11-22 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- Settings (`?s=settings`, `js/settings.js`, 2026-10-10; the user,
  2026-10-09: the account menu grew long and AI usage hid under Reports):
  a mark at the rail's foot beside the Activity record's (`#settingsOpen`,
  the gear, `is-on` while the page is open; 2026-10-11), offered to
  a colleague holding any of `team.upgrade`, `team.announce`,
  `team.notice`, `team.settings`, `reports.ai`, `register.types`,
  `ops.numbering`, `ops.workflows`, `team.performance` (View), or WhatsApp or Services at
  Full Access (2026-10-22, SET2-11; 2026-10-29), or Suppliers at Full Access (Supplier email templates, 2026-11-25); its address falls back for anyone else. Seven pages, the last, System, for the System account alone (`LAYOUT`; the Settings train, QR, 2026-12-06, replacing the five headings of 2026-11-29), so every setting is Settings › Page › Row: each page a few titled cards (a card a page of before, its sub-parts folded in, its rows listed directly, eight at most but Features), Agency first, a row keeping the sheet it opened before, only its place in `LAYOUT`:
  - Agency: Identity (Company and registration, Address and map, Phone, Country, currency and tax, Numbers and references: its sheet listing Reference prefixes and every number format, Task, Outstation trip, Creator and campaign, Request and quotation, Document, Payment, Asset, Damage report, each row opening its own sheet over it, QR's change 2's one place), Brand (Logos and icons, Website and social, Company chop; Fonts under Advanced), Office (Working hours, Public holidays), Accounting (Tax and terms, Tax codes, Bukku with the accounts left out as its sheet's last part at Manage, Payments: the account and the ways to pay).
  - Portal: Switches (AI, Email, WhatsApp), Security and privacy (Sign-in and devices: the idle sign-out and the overseas approval; Data kept: every retention period, the Activity record's, health data's, candidates' and trips'; Demo access; Hidden personal details under Advanced), Pages and notices, Usage (Storage and plan, its sheet editing the database plan; AI usage and limits; AI prices under Advanced, each price named by its unit: per million tokens read, per million tokens written, per 1,000 web searches).
  - Messages: Sending (Automatic emails, Automatic WhatsApp, Send by email, Send on WhatsApp, Quotation portal on WhatsApp; Repeat messages and Undo before sending under Advanced), Wording (Reply-to mailboxes, Email templates, WhatsApp templates, Meeting message).
  - Work: My Work (Deadlines: the due dates and the priority deadlines; Reminders: the task reminders and the team's email of them; Delivery targets, Outstation), Reports (Platforms, Meta checks, Posts linked to tasks, Ad benchmarks holding the reach allowance), Clients (Follow-up limits, Client feedback, Industries and lead sources, Morning watch, Analytics; Details forms under Advanced), Creators (Creator payments: its days and the payments sheet; Bill creators on Completed).
  - People: Roles and access first (an admin's alone: a row a role with who holds it, then Add role; `docs/rules/access.md`), Organisation (Departments, Positions and levels), Hiring (Time limits, Candidate sources, Voice screening: its minutes against the plan's limit (`voice_usage` `plan_min`, shown, never enforced), switch, limits and agent over its timings, one sheet; Welcome Kit), HR (Performance rules, the sheet's strip picking the part; Leave notice; Health check-ins; AutoCount HRMS), Assets (Asset types, Loans and yearly check, Damage and loss, HR recommendation first a switch acting at the press, `asset_decide_two` from today).
  - Templates: Documents (Document templates, Quotation terms, Rate Card wording, Asset terms; the Letter of Offer, HR documents and Document types live under Document templates' standard documents, decision 2026-12-05), Forms and consent, Guides and AI.
  - System: Web addresses and deploy key (Document IDs printed from under Advanced), Features (Always on a locked row among Company's modules), Plan limits.
  The cards as the Settings review laid them out (R2, QR 2026-12-09): an address naming a card of before (`card=`, `OLD_CARD`) lands on the card holding its rows now.
  One sheet a subject (the Settings review R1, QR 2026-12-09): rows that edit one subject are one row, its sheet holding each part under its heading (`SETTING_SHEETS` keys with their sections; an agency row's keys with theirs; a part saved by its own function rides as `editSettings`' `more`), every key keeping its function, permission and Activity filing; two short lists one row opens head their sheet with a view strip (`PAIRS`: Industries and Lead sources, Positions and Levels; the Email templates' families); an address naming a row merged away (`open=`, `OLD_ROW`) lands on the row holding it. A card's rows set once and rarely changed fold under Advanced at its foot (`LAYOUT`'s fourth part; `.stg-adv`: a line naming them, the chevron turning, the fold running their height), open for the visit once pressed and opened by itself for a row a search or an address goes to; search finds them as any row.
  An address naming a page from before (`tab=`, `OLD_TAB`: every page of 2026-11-29 and every group before it) lands on the page holding it, its card scrolled into view; `card=` names a card the same way. A section's ⋯ holds Settings (QR's change 3; `data-set-card="page:card"`, one handler in `js/admin.js`), opening its own card, drawn by its `data-need` only for who may edit it: Clients, Reports, Creators, Hiring, Performance (People › HR), Documents, Messages' WhatsApp and Email (both its Wording card), and Team › Assets. No section's bar or ⋯ offers a template
  (#1419's Edit email templates, a misread, removed 2026-11-25). A row carries what a press opens (`open`); a switch acts at the
  press with Undo under its own row (Turned on. / Turned off.; the user, 2026-11-13). A search heads the list of pages (a
  phone's list of pages), finding a row by its name, page, heading, part or
  value across every page (a hit's line its heading, its page, then its
  part: Work · Creators) and opening its page on its control (Enter takes
  the first);
  each setting has this one place: no Tax and terms
  on the Services bar, no Task numbering or Due dates in My
  Work's ⋯, no Document types on Documents, no Templates tab in WhatsApp,
  no Wording tab in Services; a working tool is its section's, never a
  Settings row (the Settings review R3, QR 2026-12-09): Task templates on
  My Work's ⋯, Interview scorecards and Voice questions on Hiring's (its own section since #1852), Print
  QR sheet on Team › Assets' (each a `data-tool` button, one handler in
  `js/admin.js`, drawn by its `data-need`), Delete requests the rail's own
  mark; an old Settings address naming one (`open=`, `TOOL_HOME`) goes to
  its section and opens it there; a page with
  no row drawn is left out. One page at a time (the user, 2026-10-24:
  "the business settings are getting longer … categorize or structure it
  into a proper settings page"): at a desk the pages run down the left
  with no headings over them, a press
  showing that page alone under its title, the page at its top; on a phone
  Settings is the list of pages in one card (`.stg-index`, each a
  `.stg-hit` naming what it holds, `PAGE_SUM`), the search over it, a press
  opening that page alone with Back to Settings at its head (`.stg-back`;
  the user, 2026-11-29, replacing 2026-10-22's view strip and 2026-10-11's
  "never a drill-down": a setting is Settings, its page, then its sheet,
  three presses at every width); the page shown is in the address (`tab=`;
  at a desk the first left out; replaced, never pushed), so a refresh
  lands on it; with fewer than three pages every page shows, with no list.
  Each row drawn only for its
  part, its value under its name, a switch, Edit or Open at the right edge
  opening the one sheet that already edits it. A sheet of figures
  (`editSettings`, `SETTING_SHEETS`) asks each figure by a noun alone
  (`SET_FIELD`: Office radius, never Office radius (metres, 20 to
  1,000)), its unit inside the box, what 0 does one line under it (0
  turns this off.), its range in the refusal (Enter a whole number from
  20 to 1,000 m for Office radius.) from `SET_BOUND`, which names every
  bound a sheet uses (`tests/settings.js`; 2026-11-25: Outstation, Client
  feedback and the hiring limits named none, and their Save threw); a
  section's figures pair only while every label of it fits a column (24
  characters, three across at 14), a latitude always beside its
  longitude; a numbering sheet's example is its preview, the number
  the next record takes (Next trip: #OS261102, this month's count and
  one from `id_formats_list`, never a 1 typed by the page; 2026-11-26);
  every figure sheet asks Applies from (every key it
  holds is dated in `app_settings`); a figure changed from a
  later day reads `From 14 Nov 2026: SST 6%` under the value
  (`ADspaceMoney.next`), and a press answers on its own row (`.stg-said`),
  never on a line out of view (2026-10-14, ux-audit SET-1, SET-2). An Open
  row states what it holds (Team n live · Clients n live, Last sent, Next
  #WT…, Used today n of N, n of N on, n types offered), each from its
  section's own read once a visit, filled in place and read again when
  its sheet hands focus back (asked a tick later, so a sheet swapping for
  another is read once both shut; 2026-10-27, SET-2); a value line is a value, never a sentence
  (SET-6, SET-7). The list of pages is drawn only with three pages or
  more (SET-5). The
  account menu reads, in compact rows at a desk (a control's height; 48px
  docked on a phone): who you are; You (My records, My namecard);
  This device
  (Theme, Passkeys, Notifications); Sign out. The Reports bar
  holds no AI usage (`tests/adminparts.js`, `tests/run.js`).
- Saved settings = every display (QR, 2026-12-06): a value an admin saves is shown and used from its one store wherever it appears (a page, a client page, a PDF, an email, an edge function, a database function, a scheduled job), never a typed copy, a page-local default, a value held past its save, or read on a day other than its record's; a setting saved is either read or removed; the sweep of 2026-12-06 and its fixes are in `docs/DECISIONS.md` Part 3.
- Working hours (Settings › Agency › Office, `work_start`, `work_end`) and the working day (`is_working_day`: weekdays, no public holiday) hold every reminder to a colleague: the task reminders in their function, and the Health, Asset, Outstation and Overseas access jobs by their command's `where public.in_work_hours()` (hourly or every 15 minutes, the functions unchanged and deduped by key, so what fell due outside the hours is sent at the next working hour; QR's A12 (a), 2026-12-07, `2026-12-07-reminders-in-working-hours.sql`).
- The Agency profile (AGENCY PROFILE EDITOR, 2026-11-29,
  `2026-11-29-agency-profile-editor.sql`): read once a visit through
  `agency_profile_read`, drawn from `ADspaceAgency` until it answers; each
  row opens one `ADspaceConfirm` sheet of its keys (`AG` in
  `js/settings.js`), saved through `agency_profile_set(p_values,
  p_expected)` at Business settings Manage with the values read as
  expected (`stale` repaints the profile as it stands), every value checked
  before any is written (`bad-key`, `bad-value` naming its field), filed
  `team.changed` under Agency profile from and to, the answer the profile
  read back; Saved. with Undo where it happened, Undo a save back expecting
  what was saved. The web addresses (portal, short links and the cookie
  domain, sending domain, files, the verify, Service Terms and Privacy
  Policy addresses) are the System account's (`system-only`, re-checked in
  the function against `team_members.system`; Settings › System,
  `2026-11-30-system-settings.sql`): locked rows read their value with the
  lock, Web address editing's Unlock asks first (Unlock web addresses?, naming the DNS
  records and the email provider's domain check done outside the portal)
  and lasts the visit; a changed sending domain moves every section's
  sender to it in the same transaction. A save (and its Undo) asks
  `agency-deploy` to rebuild the pages and says when they follow: Pages
  update in about 2 minutes., or, with no deploy token set or GitHub
  refusing, Pages update at the next deploy. (`docs/rules/mechanisms.md`).
  Deploy, its last part, holds Deploy key expires on (`deploy_key_expires`,
  a day or empty; DEPLOY KEY EXPIRY, 2026-11-29): the System account's
  alone (`system-only`), never behind Unlock, its value the day and, once GitHub refused a start (401 or
  403, noted by `agency-deploy` through `agency_deploy_note` as
  `deploy_refused_at`, cleared by a start accepted), Refused on and its day.
  The token is never stored or shown. Both keys are internal: never in
  `agency_profile_public`, kept in `app_flags` (the pages' running state,
  r16a) and answered by `agency_profile_read` as the profile's. An address naming a row (`tab=system&open=ag-deploykey`)
  focuses it.
- The template store's editors (2026-11-29): Settings › Templates holds a
  row for each kind with no editor of its own (`STORE_KINDS`: Letter of
  Offer `letter`, Quotation terms `quotation-terms`, HR documents
  `hr-document`, Consent lines `consent`, First-visit guides `guide`,
  Performance wording `performance`, Ad report wording `ad-report`, AI
  prompts `ai-prompt`), each opening `js/tplstore.js` (fetched on the first
  press) on that kind: read at Business settings Work, saved at Manage as
  a new version from a day (`template_draft_save`, then `template_publish`;
  a refused publish deletes its draft); a live version is never edited.
  `template_fields('ai-prompt')` names the four fields its versions hold.
- A wording the database holds and Settings changes (release 15,
  2026-11-28: the Health agreement, the client feedback questions, the
  client checklists) opens one sheet, `#wdSheet`, its words read at
  Business settings Work as `.readfield`, changed at Manage with Save; a
  stale save repaints the words as they stand; a Health agreement changed
  asks first (Ask everyone to agree again?, naming who agreed). Each list
  heads its columns once (`.wd-grid`: English and 中文 over a question's
  Question, Lowest score and Highest score; Item and Detail over a
  section's rows), a section's title box its head (no heading saying it
  again), a note drawn only where held (Add note), a term a one-line box
  with its × and Add term; the checklist switch a view strip with no label
  (unslop, 2026-11-29). Activity history reads a whole number of years in
  years.
- A row that governs a whole group heads it, in a part with no heading
  above the group's parts (the user, 2026-11-22: "if a button is applied
  throughout all parts then be at the top of the tab, similar as Portal,
  but Portal is even higher control master switch"): Portal opens on Portal
  switches, Messages on Automatic emails, Automatic WhatsApp and Sent again,
  Partners on Details forms; a row for one part stays in its part, and
  Portal's switches are never repeated in a group (a group's row reads Off for
  the whole portal while Portal's is off).
- Sources (`2026-12-07-sources.sql`): a candidate's and a lead's Source is a key of its area's list (`sources`, areas `hiring` and `clients`), never typed in a page or a check: Settings › People › Hiring, Candidate sources, and Work › Clients, Industries and lead sources' Lead sources tab, open `#srcSheet` (add, rename keeping the key, Move up and down, Set inactive, Delete where no record holds it, `source_*` at Business settings, Delete at Manage, filed `team.changed` under Candidate sources or Lead sources); `source_held` refuses a key the list does not hold when a source is written and `sources_guard` a held one's delete; every page names a source by `ADspaceAdmin.sourceName(area, key)` and a picker offers `sourceOptions` (the active ones and the one held), read once beside `me()` and again on a change (`sourcesReload`); a new area joins the check, `source_used` and `SRC_AREA` in one push.
- Positions and Levels (`2026-12-09-positions-levels.sql`): two lists of Settings › People, one row and a view strip, each row a uuid, an admin's alone (`position_*`, `level_*`, filed `team.changed` under Positions or Levels), served by `#srcSheet` (`SRC_AREA` `positions`, `levels`, `byId`); a colleague's, a candidate's and an offer's or a contract's position is `position_id` (on delete restrict), its words stamped from it, a rename carried onto every record and draft holding it (a letter sent keeps its words); a level's key is what a role (`team_roles.level`) holds, never typed in a check or a function, one a colleague stands at never set inactive, one a role holds never deleted (the access grid retired, ROLES AND ACCESS, 2026-12-09); pages read both through `ADspaceAdmin.jobLists()` on first need, never at boot.- Public holidays (`2026-10-14-public-holidays.sql`; the user, 2026-10-14:
  "prefill and let manually change and apply to my work"): the days the
  office is closed, `public_holidays` (day, name; RLS on, no policy, no
  grant), seeded once into an empty table with Johor's 2026 and 2027.
  Settings › Agency › Office, Public holidays (`team.settings`): the next one
  under the name; Open lists a year at a time (`#holSheet`, Year as a
  segment) as Industries' table (Date · Holiday · the pen; revamp A,
  2026-11-04): the pen opens its row as the date and name fields (Enter
  saves, Escape leaves), the last row adds one
  (`public_holiday_save(p_day, p_name, p_was)`: `taken` naming the holiday,
  `bad-name`, `bad-day`), Delete in the open row (`public_holiday_delete`,
  asked, no restore); each filed `team.changed` under Public holidays, from and
  to. `public_holidays_between(p_from, p_to)` (anon, 800 days at most) is
  the one read: the front door, Settings (this year and the next), My
  Work (once a visit) and the Handbook's read-only list (`docs/rules/handbook.md`) ask it. My Work's calendar names a holiday on its
  day (`.cal-hol`, the day shaded; on a phone a holiday shows in a month
  with no tasks), and a My Work date set on one is told so under its field
  (`.hol-note`, "8 Nov 2026 is a public holiday: Deepavali."); the noon
  reminder and the task reminders skip a holiday (their cron commands ask
  `public_holiday_on`). Due dates are not moved.

## Components

Moved from DESIGN.md §4 on 2026-11-22.

| Need | Component |
|---|---|
| What changes the portal for everybody (Settings) | `#sectionSettings` (`js/settings.js`), reached from `#settingsOpen`, the gear beside the Activity record's mark at the rail's foot: one page at a time (`.stg-sec`: the 15/600 title, then its cards, each titled by a 12/600 mute heading (`.stg-part-h`) over an inset card (`.stg-card`, `#stgC-{card}`), its rows listed directly); at a desk the pages run down the left in a sticky card (`.stg-nav`, 208px: a search field, then the pages' names, no headings, the page shown the `--line-soft` fill), a press showing its card alone; on a phone the list of pages (`.stg-index`, one card, each page a `.stg-hit`: its name over what it holds, the chevron), the search over it, a page opening alone with Back (`.stg-back`, a `.btn-quiet .btn-sm` with the back glyph) at its head; words in the search list the matching rows across pages (`.stg-hit`: the name over its page and card, the chevron), a press opening the page on the row's control; a `.stg-row` a setting (the name 14/500 over its value in 12.5 mute, the parts of a value never broken inside one), its control at the right edge: a `button.switch` (acting at the press, Undo a shaded line of its card under its own row), Edit with the pen, Open with the chevron, an act's word (Unlock) or a locked value's lock glyph (`.stg-lock`), each opening the sheet that already edits it |
| A kind of the template store's wording (Settings › Templates) | `#tsSheet` (`js/tplstore.js`): the kind's wordings as a card of `.stg-row`s (a search over it past six), each its name (`LABEL`, a colleague's words for what it is; a key added to the store is named in the same push, `tests/tplnames.js`; one not yet named reads from its key) over its first line and a version planned; Edit (Open at Work) opens its words: Back to the list, a Language view strip where it holds 中文, the version in force, Title where it has one, Words (a `.textarea`, its fields named under it as a hint), Applies from (today or later); Save drafts and publishes a new version from that day, a refusal said in `#tsMsg` and the draft deleted |
| A short list kept in Settings (Industries, Public holidays, Tax codes, Departments, Sources, Positions, Levels) | One table in its sheet (`.ind-row`, `.is-hol`, `.is-tax`, `.is-dep`): the heads (12/600 mute) over its columns (English, 中文, Clients; Date, Holiday; Code, Rate, Name, Offered; Department, Colleagues, Prize, Status) and the pen (an icon button named Edit {name}); the pen turns its row into its fields with Cancel and Save on the line under them, Delete red among them only where nothing holds it (a tax code's and a department's in its ⋯, their edit asked in a question); the last row adds one (fields and Add); on a phone the heads leave, the name stands over its second fact and the figure takes its word. WhatsApp templates and Page availability are the same plain list in their sheet: no fold, the pen alone |
- Settings › System (multi-company releases 1 and 2) is the System
  account's alone (`ADspaceAdmin.isSystemMe`, `isSys()` here; re-checked by
  each function): Features (a switch a module, under Work, Partners,
  Company and People, then Always on; a module others need asks first and
  Undo puts back every module the press moved) and Plan limits (voice
  screening minutes per month, Assistant questions per month, active
  colleagues; blank is No limit; recorded and shown, never enforced yet).
