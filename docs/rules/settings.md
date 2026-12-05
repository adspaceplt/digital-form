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
  Full Access (2026-10-22, SET2-11; 2026-10-29), or Suppliers at Full Access (Supplier email templates, 2026-11-25); its address falls back for anyone else. Five headings, each of
  three to five pages, and a sixth, System, for the System account alone (`HEADS`, `LAYOUT`; the Settings review, approved by
  the user 2026-11-29: "Settings as recommended", replacing the eleven
  groups of 2026-10-11 to 2026-11-26), Agency first, every page cards of
  five rows at most under short part headings, a row keeping the sheet it
  opened before, only its place in `LAYOUT`:
  - Agency. Agency profile (AGENCY PROFILE EDITOR, below): Identity (Names,
    Registration, Address, Phone), Brand (Wordmark, Icons, Fonts, Website
    and social), Contact (Reply-to mailboxes, Map link), Country (Country
    and time zone, Currency and number format, Tax name). Office: Working hours, Public holidays, Leave notice (`leave_notice_days`, the days ahead leave is applied for, named under the public holidays PDF), Departments
    (the row's prize count `2 in the performance prize`, the sheet's Status
    naming Inactive alone). Accounting: Tax and terms (a term reads its
    range, Under 3 months, 3 to 5, 6 to 11, 12 to 17 and 18 to 23 months,
    then 24 months, with one line under them, A positive figure adds to the
    price. A negative figure is a discount.), Tax codes, Bukku (named by
    its word and read as two counts, `2 of 3 contact ID fields set · 4 of 5
    bill details set`, its advertising budget account the bill account's
    select of Bukku accounts, Not set first).
  - Portal. General: Portal switches (AI, Email, WhatsApp;
    `portal_switch_set`, `team.settings`; then Morning watch, its sheet
    `SETTING_SHEETS.watch`: on, the time on working days at :11 or :41,
    a client with no contact after, a set waiting after, Refreshes a day),
    Pages and notices (Page
    availability, Require latest version (Edit, Off while none is
    required), Announcements, Notices). Messages: Automatic emails,
    Automatic WhatsApp, Repeat messages, Undo before sending, Quotation
    portal on WhatsApp (how many a day are told on WhatsApp), Team email
    reminders (`SETTING_SHEETS.teammail`: on, the time on working days on
    the half hour, Urgent email after, Default for each colleague; its line
    Working days at 8:30am · Urgent after 24 hours · Default: …), then Sent by
    colleagues (Send by email, Send on WhatsApp). Templates, Emails ends
    with Team email templates (the daily and urgent reminders). Access and security:
    Access (User groups, an admin's, opening Team's Groups; Delete
    requests, the count, each request waiting a row of Waiting for you for
    an admin; Demo access), Sign-in (Signed-in devices, Overseas approval,
    Hidden personal details), Data kept (Activity history, Health data
    kept). Usage and plan: Storage and plan (the database and files
    against the plan and what was sent, never the AI's cost), AI usage and
    limits (each limit read `10 per day`, Next batch runs among them), AI
    prices, Voice screening (the month's minutes against the cap, Off and
    Agent ID not set where so; its sheet the switch, Minutes per month,
    Wait for result, Transcripts kept (through `app_settings_set`, from
    today) and the Agent ID, `voice_settings_set`; `docs/rules/hiring.md`).
  - Work. My Work: Deadlines (Due dates, its first two Report due and
    Client revision due; Priority deadlines; Task reminders; Delivery
    targets), Tasks (Task templates at `ops.workflows`), Outstation (the
    office pin, filled from the device by a quiet Use this device's
    location under it, Location accuracy, trips kept). Reports: Meta
    checks, Posts linked to tasks, Reach allowance, Ad benchmarks.
    Clients: Details forms first (one figure for a client's and a
    supplier's link alike), Industries, Follow-up limits, Client feedback,
    Analytics. Creators: Creator payments, Creator payments sheet (read
    `On · 0 payments added`), Bill creators on Completed. Numbering (every
    number the portal gives: Task numbers, Outstation trip numbers,
    Creator and campaign IDs, Request and quotation numbers (a request's
    prefix and letters, every public submission's, a revision's prefix and
    digits), each sheet Prefix, Digits and, where a count runs, Next
    number, under one `Next:` preview).
  - People. Hiring: Time limits at `team.settings`, Interview scorecards
    at `team.hiring` (its row the Standard's criteria and how many
    positions hold their own, Standard: 5 criteria · 1 position with its
    own). Performance: Months, Quarters, Bonus and trip, Commission at
    `team.performance` View, behind the master code. HR and health:
    AutoCount HRMS (its Yes or No values switches under Contributions and
    claims, EClaim, ELeave and SKBBK exempted each with one line), Health
    check-ins.
  - Templates. Emails: Client, Supplier, Creator and Candidate email
    templates, Sign-in and codes, each drawn where `ADspaceMailTpl.may`
    lets its reader open it and opening that family alone
    (`docs/rules/messages.md`; every email's wording in one place, the
    user, 2026-11-29, replacing 2026-11-25's "Sorry inside Messages").
    WhatsApp: WhatsApp templates at WhatsApp Full Access, Meeting message.
    Documents: Document templates (`js/doctpl.js`, at Document types), Document types, Letter of Offer, Quotation terms, Rate Card
    wording at Services Full Access, HR documents. Forms and consent:
    Client feedback questions, Client checklists, Health agreement,
    Consent lines, Welcome Kit. Guides and AI: First-visit guides,
    Performance wording, Ad report wording, AI prompts, Voice screening (the
    part `team.hiring`, `#hvsSheet` in `js/hiring.js`: a row a scorecard,
    `n of N positions set up`, Edit a dated version). A templates row
    reads `n of N on`; a store kind's row `n wordings`, then English and
    中文 where it holds both, then its next change planned.
  - System (multi-company release 1, 2026-11-30; the user: each company
    runs its own copy and the code's keeper signs in to every copy with the System
    account): drawn only for a System account (`ADspaceAdmin.isSystemMe`),
    hidden, never disabled, for everyone else, admins included, its address
    (`tab=system`) falling back. Web addresses and deploy key: Web addresses (Web address
    editing, Unlock; Portal address, Short links, Sending domain, Files),
    Deploy key (Deploy key expires on). Release 2 adds the module switches and
    the plan limits here.
  An address naming a group from before lands on the page holding what it
  did (`OLD_TAB`: portal General, ai Usage and plan, company Office,
  partners Clients, templates Documents, money Accounting). No section's bar or ⋯ offers a template
  (#1419's Edit email templates, a misread, removed 2026-11-25). A row carries what a press opens (`open`); a switch acts at the
  press with Undo under its own row (Turned on. / Turned off.; the user, 2026-11-13). A search heads the list of pages (a
  phone's list of pages), finding a row by its name, page, heading, part or
  value across every page (a hit's line its heading, its page, then its
  part: Work · Creators) and opening its page on its control (Enter takes
  the first);
  each setting has this one place: no Tax and terms
  on the Services bar, no Templates, Task numbering or Due dates in My
  Work's ⋯, no Document types on Documents, no Templates tab in WhatsApp,
  no Wording tab in Services; a page with
  no row drawn is left out. One page at a time (the user, 2026-10-24:
  "the business settings are getting longer … categorize or structure it
  into a proper settings page"): at a desk the pages run down the left
  under their headings (`.stg-nav-h`, 12/600 mute, no glyph), a press
  showing that page alone under its title, the page at its top; on a phone
  Settings is the list of pages under the headings (`.stg-index`, each a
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
  `agency_profile_public`. An address naming a row (`tab=system&open=ag-deploykey`)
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
- Public holidays (`2026-10-14-public-holidays.sql`; the user, 2026-10-14:
  "prefill and let manually change and apply to my work"): the days the
  office is closed, `public_holidays` (day, name; RLS on, no policy, no
  grant), seeded once into an empty table with Johor's 2026 and 2027.
  Settings' Portal group, Public holidays (`team.settings`): the next one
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
| What changes the portal for everybody (Settings) | `#sectionSettings` (`js/settings.js`), reached from `#settingsOpen`, the gear beside the Activity record's mark at the rail's foot: one page at a time (`.stg-sec`: the 15/600 title, then its parts, each a 12/600 mute heading (`.stg-part-h`, none where the page holds one part) over an inset card (`.stg-card`) of five rows at most); at a desk the pages run down the left in a sticky card (`.stg-nav`, 208px: a search field, then each heading (`.stg-nav-h`, 12/600 mute) over its pages' names, the page shown the `--line-soft` fill), a press showing its card alone; on a phone the list of pages under the headings (`.stg-index`, a card a heading, each page a `.stg-hit`: its name over what it holds, the chevron), the search over it, a page opening alone with Back (`.stg-back`, a `.btn-quiet .btn-sm` with the back glyph) at its head; words in the search list the matching rows across pages (`.stg-hit`: the name over its heading, page and part, the chevron), a press opening the page on the row's control; a `.stg-row` a setting (the name 14/500 over its value in 12.5 mute, the parts of a value never broken inside one), its control at the right edge: a `button.switch` (acting at the press, Undo a shaded line of its card under its own row), Edit with the pen, Open with the chevron, an act's word (Unlock) or a locked value's lock glyph (`.stg-lock`), each opening the sheet that already edits it |
| A kind of the template store's wording (Settings › Templates) | `#tsSheet` (`js/tplstore.js`): the kind's wordings as a card of `.stg-row`s (a search over it past six), each its name from its key over its first line and a version planned; Edit (Open at Work) opens its words: Back to the list, a Language view strip where it holds 中文, the version in force, Title where it has one, Words (a `.textarea`, its fields named under it as a hint), Applies from (today or later); Save drafts and publishes a new version from that day, a refusal said in `#tsMsg` and the draft deleted |
| A short list kept in Settings (Industries, Public holidays, Tax codes, Departments) | One table in its sheet (`.ind-row`, `.is-hol`, `.is-tax`, `.is-dep`): the heads (12/600 mute) over its columns (English, 中文, Clients; Date, Holiday; Code, Rate, Name, Offered; Department, Colleagues, Prize, Status) and the pen (an icon button named Edit {name}); the pen turns its row into its fields with Cancel and Save on the line under them, Delete red among them only where nothing holds it (a tax code's and a department's in its ⋯, their edit asked in a question); the last row adds one (fields and Add); on a phone the heads leave, the name stands over its second fact and the figure takes its word. WhatsApp templates and Page availability are the same plain list in their sheet: no fold, the pen alone |
- Settings › System (multi-company releases 1 and 2) is the System
  account's alone (`ADspaceAdmin.isSystemMe`, `isSys()` here; re-checked by
  each function): Features (a switch a module, under Work, Partners,
  Company and People, then Always on; a module others need asks first and
  Undo puts back every module the press moved) and Plan limits (voice
  screening minutes per month, Assistant questions per month, active
  colleagues; blank is No limit; recorded and shown, never enforced yet).
