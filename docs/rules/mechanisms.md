<!-- triggers: js/api.js js/money.js js/acts.js js/clock.js js/otp.js js/copy.js js/icons.js js/words.js js/captcha.js js/decide.js js/swipe.js js/chart.js js/tpl.js supabase/functions/_shared/prompts.ts -->
# Shared mechanisms

Moved from `CLAUDE.md` §2, One copy of each mechanism, on 2026-11-23. Each is the one copy of its mechanism: no page keeps its own.

- A feature built and never used is hidden at its entry points until
  somebody asks for it (simplicity audit, QR 2026-12-09): one list,
  `window.ADspaceHidden` in `js/config.js`, a key a feature. Its script
  reads the key where it draws the entry (a tab, a ⋯ item, a button, a
  Settings row, a deep link), and the console's access rule hides any
  element marked `data-hidden="{key}"`. What already exists still shows
  (a required file, a salary set, a work order made); nothing is deleted
  and the database is unchanged. Taking a key off the list brings it
  back. A suite that walks a hidden feature sets `window.__unhide` before
  the page loads; `tests/hidden.js` holds each entry hidden.
  The keys: `workorder` (Create and Preview work order, the Work orders part
  while none), `requests` (the client portal's Request change and a
  line's ⋯, the client's Requests part while none), `feedback` (Request
  feedback), `recognition` (My records › Recognition), `commission`
  (Performance › Commission), `perfquery` (Raise a query), `assetops`
  (an asset's Assign, Report damage, Send for repair; Loans, Deductions,
  Scan, the QR sheet and Damage and loss settings), `hrdocs` (a
  candidate's Offer tab), `salary` (Personnel's Salary, none set),
  `readreceipts` (Mark required), `onboarding` (a colleague's Onboarding
  tab, the Welcome Kit and its setting).
- Stored words name the agency by its fields, never its values (AGENCY
  WORDING, 2026-11-30): {agency}, {agency legal name}, {agency registration
  no}, {agency tax no}, {agency address}, {agency phone}, {agency email}
  (the General mailbox), {agency website}, {agency portal}, {agency link
  domain}, {agency short domain}; another mailbox is its name at {agency
  website}. One list a side: `agency_field_keys()` in the database
  (`agency_fill`, `agency_unfill`, the `agency_fields` trigger on every
  wording table), `AGENCY_KEYS` in `js/api.js` (every read a page makes is
  filled; the template store and the email families release 12 turned read
  the fields as they stand, `RAW_READ`; every other editor reads them
  filled and its save keeps the fields;
  `ADspaceAPI.agencyFill` for a page's own words, the stand-in calling the
  same), `FIELD_KEYS` in `_shared/agency.ts` (`fillAgency` where a function
  sends stored words on). A copy made from a wording table (a client's
  checklist, a signed quotation's cover) is filled as it is made.
- The agency profile (restructure release 6, 2026-11-28) is the one source
  of every value that names the agency: `agency_profile` in the database
  (`agency(key)` for a function, `agency_profile_read()` for a colleague
  and the edge functions through `_shared/agency.ts`), and on the
  page `window.ADspaceAgency` in `js/config.js`, the install's copy, held
  equal to the seed by `tests/agencysql.js`. The live site's copy is the
  build's output (2026-11-29, the user's option A): the Pages workflow
  reads `agency_profile_public()` (anon, a fixed list of public keys, a
  new key answered only once named there and in `agencysql`) and writes it
  into the built `js/config.js` before stamping (`.github/agency.js`),
  failing the run on a failed read or an empty value; a save in Settings ›
  Agency profile starts that workflow through `agency-deploy`
  (`GH_DISPATCH_TOKEN`, `GH_DISPATCH_REPO`, the owner's; unset, the save
  stands and says the pages update at the next deploy), a run started so
  waiting a minute, a later save cancelling the wait. `ADSPACE_ORG` and
  `ADSPACE_CONFIG`'s agency fields alias it (`ADspaceAgency.alias`), never a
  copy; a script reads them with no typed fallback (`brandguard` counts
  one). The General mailbox is `mail_boxes`, answered as
  `email`, never copied into the profile; a sender's address is held to
  the profile's `sender_domain`. A page script joins a profile value into
  its words (`var AGENCY = window.ADspaceAgency || {};` at the top of its
  IIFE, then `'Contact ' + AGENCY.trading_name`), never types it: a line,
  a filename, a PDF's author, a link's host, a pattern on the CDN
  (`js/media.js` builds its patterns from `cdn_base`); a field's example
  (an email, a website, a profile link) and the map's search are
  `ADSPACE_CONFIG.examples` and `mapSearch`. Words built so follow the
  demo's sample agency by themselves (its alias setters write the
  profile), so no script swaps names after drawing them.
  On the server (release 8, 2026-11-28) a
  database function reads `agency(key)`, an edge function
  `_shared/agency.ts` (the email layout's wordmark and company line, the
  sender's fallback, every link and name it sends; `layout` and
  `codeEmail` are async; read again once a minute old, a failed read
  keeping the last; `homeCode`, `homeSign`, `zoneOffset`, `zoneDay`,
  `placeName` from the profile as last read, the request reading the
  profile first; release 4, B2c, B3, B6), and the links Worker `agency_profile_public` (its four public keys, kept a
  minute at the edge; release 4, B5), its own settings (`PORTAL_URL`,
  `HOME_URL`, `AGENCY_NAME`, `WORDMARK_URL`) standing in while the read fails.
  The country is the profile's too (release 18, 2026-11-28): `time_zone`,
  `country`, `currency`, `currency_sign`, `locale`, `tax_label`. A
  function's day and hour read `agency_tz()` (`docs/rules/database.md`),
  `js/clock.js` its offset from `ADspaceAgency.time_zone` (`ADspaceClock.ZONE`,
  `OFFSET`, `SUFFIX`), `js/money.js` the home currency, locale, the tax's
  name and its zone (a tax's name in words, `incl. SST`, a template's
  name, the client record's line, is `tax_label`; an official form field,
  SST Registration No., keeps its own words; QR's B1, 2026-12-07), and a page never types the zone, `+08:00`,
  `8 * 3600000`, `GMT+8` or `en-MY` (it reads `ADspaceClock.SUFFIX`, `.OFFSET`,
  `.GMT` the label beside a time, `.PLACE` / `.PLACE_ZH` the country in "Malaysia time", `.ABBR` the zone's short name (MYT), `.dayNo(t)` a moment's calendar day as a
  count, `ADspaceAgency.time_zone`, `.locale`; 2026-11-29).
  A static file (a page's head and static markup, a manifest, robots.txt,
  the sitemap, `js/push-sw.js`) cannot read either (release 9,
  2026-11-28): it names a value as `%agency.<key>%` or `%config.<key>%`,
  written by the Pages build from `js/config.js` before any stamp
  (`.github/stamp.js`, which stops on a key the install does not hold or a
  value needing escaping), and `tests/serve.js` and a suite reading a page
  off the disk (`tests/published.js`) meet the same words. A browser-called
  edge function's own origin is the `PORTAL_ORIGIN` setting, `https://` and
  the profile's `portal_domain` (`_shared/cors.ts`, read at each call;
  unset, the portal is refused).
- Every prompt an edge function sends Claude (restructure release 17,
  2026-11-28) is a template in the store (`templates`, kind `ai-prompt`,
  English, key `ai.{function}.{part}`), read by `_shared/prompts.ts`
  (`prompts(db, keys)` through `template_render` as the colleague, before a
  press is counted; a prompt names another by `{ai.key}`), never a literal
  in a function. A key not live answers `ai-not-set-up` and sends nothing;
  the seed lives in the private tests repository (`prompts/`), never in
  this public one (`tests/promptstore.js`). Tool and schema descriptions
  stay with the code that reads their answers.
- A bank, a country and an employment type are the database's lists
  (`banks`, `countries` by ISO code, `employment_types`; RLS on, no grant),
  read by every page through `ADspaceAPI.lists()` (`reference_lists()`,
  open to anon, read once a page; `payout` the payout banks' words), never
  typed in a script, a function or a check: a record links by the row's id
  (`suppliers.bank_id`, `creator_pay_requests.bank_id`,
  `personnel_records.employment_type_id`, an employee record's country
  code and bank id), a hiring document keeps its type's words in its terms
  as made, and a failed read is the page's failure, never an empty list
  (audit release 6, 2026-12-08).
- `js/api.js` is the only Supabase client. Demo content is only for a copy
  with no database configured: a configured page whose database library
  failed to load reads Unable to load and records nothing, and a review
  decision is shown only on the database's own `ok` (audit F5, 2026-10-10). It retries a GET once when the
  connection drops before the answer (`steadyFetch`); a write is never sent
  twice. Every request it sends is counted: one out `showAfter` (300ms)
  draws the loading line (`.loadbar`, appended inside its host on each
  request so whatever is laid over the host draws over it, 2px under the page's own bar across
  its width, under an open sheet's head across its card while one is open; the minute's `page_pulse` never shows it) until the last
  answers; a read (GET) unanswered at `giveUpAfter` (20s) is given up,
  never tried again, so the page says it could not load with Try again; a
  write is never cut off; a skeleton past `slowAfter` (8s) reads Still
  loading… (`ADspaceState.stillLoading`), and a dropped connection reads
  `W.offline`, never the browser's words; the three from
  `ADSPACE_CONFIG.loading` (the user, 2026-11-10: "is it really loading?";
  `tests/loadbar.js`). Refresh app and pull to refresh turn their ring and
  run the line until the page reloads.
- `js/money.js` is the only money formatter and the only place a price is
  adjusted.
  - The home currency is the profile's, never typed (release 4, B2a,
    2026-12-07; `tests/curguard.js`): its code `homeCode()`, its sign
    `homeSign()`, a field's unit `unit()` (` (RM)`), a figure in a currency
    named by its code as it came with the data `byCode(n, code, d)` (S$ for
    SGD, the home sign for the home code or none, else the code), a typed
    figure read back `unsign(s, sgd)` and its pattern `signRe(sgd)`; a page
    with the profile at hand joins `AGENCY.currency` / `.currency_sign`, and
    static markup names `%agency.currency%` / `%agency.currency_sign%`.
  - RM, or S$ for a Singapore client billed in S$ (`curOf(c)`: a payload's
    `bill_market`, else `market` SG with `bill_sgd`; the market alone never
    picks the currency); a Singapore client billed in RM reads its total's
    S$ beside it (`approx(n, c, at, fx, zh)`, ` (approximately S$ 952.38)`,
    in Chinese `（约 S$ 952.38）`, at a record's `fx`, else `fx_sgd` on `at`).
  - SST at the rate in force on the document's own day (`taxOf(sub, m,
    applies, at)`, `taxLabel(m, at)`; a letter passes its `issued_at`, a
    campaign's booked creators the client's last confirmation (`kind`
    client), a selection still to confirm none)
    unless `sst_applies` is false.
  - Two decimals on every total, each charged figure (`rateFor`, `taxOf`)
    rounded by `cents()`, a half away from nought as Postgres rounds, the
    float nudged first (1,234.50 × 0.95 is 1,172.7749… in a float).
  - `TERMS` holds the older factor table (used when `term_pct` is null).
  - `ADspaceMoney.load()` reads the business figures (`app_settings_read()`,
    anon too), never for the page's life: a load() five minutes on asks
    again, so does a return to the page or its focus a minute on, a new
    Malaysian day, and another tab's `load(true)` (a save) through the
    `adspace-settings-at` stamp; nothing on a timer; every read dispatches
    `adspace-settings`, and a screen holding a figure from it (Build quote's
    S$ rate) prices again on it (2026-11-26, F4; `tests/sgd.js`) and `setting(key, at)` answers them;
    the console waits for it beside `me()`, and asks it again with the rest when `me()` needed a fresh session (2026-12-02: read before it, the team's figures were missing), the client portal beside
    `get_portal`, the selection page beside `get_campaign`. The settings
    row is the one copy (ONE COPY PER SETTING, 2026-12-08): a key with no
    row answers null, the seed's row standing in for an earlier day as
    `app_setting` reads it, and no page types a figure in its place; a
    failed read is not kept, so the next `load()` asks again. A figure is read at the day it applies to, as the database reads
    it (a report's deadline at its period's end).
- `js/decide.js` records a client decision.
  - The name grows out of Approve (`.namebox`), key `adspace_reviewer`.
  - While a name is held, the review and selection pages' name card ends in
    one line, Deciding as {name} · Change · Forget (`.decide-as`,
    `ADspaceDecide.whoLine`, words in `js/words.js`): Change edits it in
    place, Forget removes it from this device and the name field returns to
    a request. Decisions already made keep the name they were made under.
    The selection page's Confirm opens its name on it (2026-10-27, SEL-4).
  - Request changes steps aside while it asks (`.approve-row.is-asking`).
  - An open note box carries `.changebox-who`.
- `js/swipe.js` is the only swipe: on touch, a sideways swipe inside a
  `data-swipe` region presses the tab beside its strip's chosen one (nearest
  region wins). It is left alone within 24px of an edge, on a field, select,
  editable text, drag grip or `data-noswipe`, inside anything that scrolls
  sideways, with a ⋯ menu or the rail drawer open, over selected text, in a
  sheet without its own region, and unless plainly sideways (across 1.5 times
  the down), at least 56px or a fifth of the width, within 0.8s. A region may
  name a pair of buttons instead (`data-swipe-prev` / `data-swipe-next`, the
  Review Canvas): the finger moving left presses Next, a disabled one is left
  alone, and `data-swipe-media` lets a swipe start on a video above its
  controls.
- `js/chart.js` (`ADspaceChart.draw(host, spec)`) is the only chart, in the
  page's tokens: bars (label and figure over the bar, a mark for a limit),
  columns, a line (one of zeros is data, never No entries.; 2026-10-20; a `level` series, a target, spans the plot when one month holds it, 2026-11-28), and a ring only for two to five parts of a whole (else
  bars), and a `meter` ring for one share of two parts (2026-10-12). Options:
  bars `inline` (label, bar and figure on one line; a row's `part` red at
  the bar's end), pie `total` (the whole in the middle) and status `tone`s
  on its slices, columns `labels` (the figure over each) and a category's
  `tone`; a row of columns or a line keeps every label its own width holds,
  else every second, else every third, counted back from the last, measured
  on the chart (`fitLabels`), never on the pane, so months never run
  together in a narrow card beside another (2026-10-27, the iPhone Duo). `ADspaceChart.spark(values, tone)` is a tile's trend, an image its
  words already state. The figures fold under every chart as a table; a
  column, a point and a slice give their figure on hover or a tap. No chart
  library.
- `js/acts.js` (`ADspaceActs`) is the one table of act glyphs and the one
  pending state (the user, 2026-10-10): every console `.btn` whose words are
  an act carries its mark (Publish the plane, Unpublish the struck eye,
  Edit the pen, Download the file, Copy the copy mark, Preview and Preview
  PDF the leaving mark after the words, Add and New the plus, Issue Letter of Offer the letter, Invite, an email sent and Send code the envelope, Use passkey the key, Open in Bukku the leaving mark after, Open {a console page} and View the chevron after; a quiet button as a filled one), given as the
  button is drawn where a screen wrote words alone; a form's own commit
  stays words; a way out (Preview, Download, Copy) and another way in (a
  passkey, a code sent) are never a commit, keeping the mark inside a form
  or beside a field. A press whose write disables its button shows, after 150ms,
  a turning ring in the button's ink at the button's width until it is let
  go. A new act joins the table, never a screen (`tests/acts.js`).
- `js/clock.js` (`ADspaceClock`: `day`, `today`, `parts`, `start`, `at`,
  `time`, `addDays`, `addMonths`, `between`, `weekday`; the words `date`,
  `clock`, `month`, English and Chinese) is the agency's clock (2026-10-12; its zone the profile's since 2026-11-28),
  loaded by the console and every client page: every page reads a day, a
  month, a weekday, a time of day and "today" from it, never from a Date's
  own getters, `setHours`, `new Date(y, m, d)`, `toLocaleDateString`
  without the zone (each the device's zone) or `toISOString().slice(0,
  10)` (the UTC day, yesterday before 8am here). A day alone (`2026-10-12`)
  is that Malaysian day; a date and time with no zone (a date field and a
  time field) is Malaysian time; a stored day keeps its form
  (`YYYY-MM-DDT00:00:00Z`). A client page writes a time 10:00am, no
  space (`clock(v)`; 上午10:00 with `zh`). Days are counted on the calendar, never by a
  device's midnight. Left as they are: calendar arithmetic in UTC on day
  strings, the report PDF's days (`dateOf`: the Malaysian day held as a
  local midnight), and the spreadsheet and CSV importers' own date reading
  (the user, 2026-10-12: never touched). `tests/myclock.js` holds Tokyo and
  Los Angeles across a month's end.
- `js/otp.js` (`ADspaceOtp`) is the code from an email typed as a box a
  digit (the user, 2026-11-11): the console's sign-in (`#authCode`), the
  client portal's (`#signCode`) and My records' lock (`#mineCode`), each an
  `input[data-otp-boxes]` kept as the value and laid unseen over
  `ADSPACE_CONFIG.signCodeDigits` boxes (8, Supabase's Email OTP length), so
  a paste, the iPhone's code from Mail and a screen reader meet a plain
  field; a whole code arriving presses the field's Enter once until it changes, never while an input method composes, the page's one check (2026-11-22: /creator/'s own second check sent each code twice).
- A function's file answer (a trip photo, an employee record file) comes
  as `application/octet-stream` or a PDF, the only types supabase-js hands
  over as a file (an image/jpeg answer arrives as text), and the page names
  it by its first bytes through `ADspaceAPI.fileOf` (JPEG, PNG, PDF or
  null), the one copy (2026-11-24). The stand-in answers as the library
  does.
- `ADspaceAPI.phoneWord` (`js/api.js`) is how every phone number reads,
  on every page (+60 12-345 6789, +60 7-123 4567, +65 8123 4567), whatever
  was typed (2026-11-18, the user: one portal showed 60120000001,
  0120000002 and +60 12-000 0003); a `tel:` link dials `+{waNumber}`. The
  stored value keeps what was typed; no page draws it raw (`tests/phones.js`).
- A platform is a key of `platforms`, Settings' one list (Work, Platforms;
  PLATFORMS, 2026-12-08, audit release 5; by key, 5b, 2026-12-09):
  `ADspaceAPI.platforms()` reads it once a visit through `reference_lists`
  (client pages too, signed out), `platformWord(v, lang)`, `platformKey(v)`,
  `platformList(kind, held)` and `platformGlyph(v)` read it, a client page
  reading it before it draws; an edge function reads it through
  `_shared/platforms.ts`, a function through `platform_key`,
  `platform_name` and `platform_pos`; no script types a platform's name or
  a list of them (rednote is `xhs`; an issued card or quotation holding
  `rednote` is read as `xhs`). The database writes a name or an alias as its
  key (`platform_held`, `services_spec_platform`) and refuses another word
  (`bad-platform`); a booking's platforms are rows of
  `campaign_option_platforms`, written by `campaign_option_platforms_set`
  alone (`tests/platforms.js`, `tests/platformssql.js`). Drawn per key and
  kept in code: a platform's mark (`ADspaceIcons.mark`), a report chart's
  colour, the four a profile link or a prospect's account is read for, a
  placement's mockup.
- `ADspaceAPI.openStored(bucket, path, secs)` (`js/api.js`) is the one way
  a file kept in Supabase Storage opens: the tab at the press, a signed
  link, no opener, the tab shut on a refusal (the Handbook, a candidate's CV
  and documents, an HR document's sealed copy; 2026-11-19: Documents held a
  fourth copy, `tests/pwapdf.js`).
- `ADspaceAdmin.live(topic, {key, onPing, onPresence, onState})` (`js/admin.js`,
  the console's alone: no client page carries its weight) is the one way a
  page listens to Supabase Realtime, through `js/api.js`'s one client: a private channel
  whose policy on `realtime.messages` decides who joins, a ping (`changed`)
  carrying what moved and who and never a value (the page reads the record
  again through its own function), presence while it is open; answers
  `{track(meta), close()}`. The stand-in fakes it under the same shape
  (`stub2.js`, `__rtOut`, `__rtIn`). First use: Performance (2026-12-08).
- `js/copy.js` says Copied one way. The fallback is `execCommand('copy')` over
  an off-screen textarea. Words the server makes at the press are copied by
  `later(btn, promise)`, the write begun inside the press (a ClipboardItem
  holding the promise), never after the answer alone (Safari refuses it).
  A reference a person comes to copy is the control itself:
  `ADspaceCopy.ref(text)` draws it (`.serial-copy`) and one capture-phase
  listener copies it without opening the row (the Register, quotations).
- `js/icons.js` is the one glyph set of every page, console and client
  alike (the user, 2026-11-26), and its drawing the standard: 24 grid,
  stroke 1.8, round ends, outline in ink, never filled or coloured; a new
  glyph is drawn the same way, never copied from elsewhere. One thing, one
  glyph, everywhere: a section, a record or a part of one is asked for by
  its meaning (`MEANS`: `scripts`, `review`, `campaigns`, `meetings`,
  `invoices`, `edit`, `send` …), so the rail, tab bar, search, bell and
  records draw what the client portal, /quote/ and the creator pages draw.
  A script asks `ADspaceIcons.glyph(name, cls, attrs)` where its place
  sizes the glyph (the console) or `svg(name, cls)` for the 15px `.ic`;
  a page's markup writes `<svg data-ic="name"></svg>` and the set draws it
  on load; a ring of progress, a signature and a plotted line are
  `ring()` / `drawing()`; `js/acts.js` names its acts' glyphs from the set.
  No script writes an `<svg>` but the set, `chart.js`, `frames.js` and
  `mockups.js`; a name it does not hold draws nothing (`tests/glyphs.js`).
  `platform(key)`, `journey(words, at)`: the platform glyphs and the booking's one step track (`.cx-journey`), drawn
  alike on the selection page and the creator's page, its words `W.journey`
  in `js/words.js` (Booked, Shoot visit or Delivery, Draft due, Client
  review, Post date, Results; never a bare verb or a word that could read
  as one, the user, 2026-10-15), each breaking at its space, never cut;
  with discs, each step's column is its part's width, so a name wider than
  its part never moves its disc off the centre its lines are placed from
  (`demo` measures every line clear of both discs).
  `mark(key)` is a platform's own mark beside the platform's name where a
  prospect chooses platforms (/quote/): single colour in ink, never a brand
  colour fill, the cut-outs in the card's ground (`.ic-cut`), Meta drawn as
  Facebook and Instagram together (the user, 2026-11-24).
- A Malaysian NRIC reads XXXXXX-XX-XXXX wherever it is shown or printed through `ADspaceWords.nric` (12 digits alone; a passport, a Singapore NRIC or a masked number stays as given; never on a BRN, which is 12 digits too, so a field holding either formats by its kind); a console box taking one carries `data-nric` (`js/admin.js` lays it out as typed and on leaving; never in `js/words.js` or `js/form.js`, which client pages load at their weight budget), or `data-shape="######-##-####"` where it takes an NRIC alone. Stored as typed (`tests/nric.js`).
- `js/words.js` holds every word two pages share (covers, statuses, actions) in
  English and Chinese, plus the tones (`W.TONE`, `W.tone`). A department is never a word here: its name is the Departments list's (`ADspaceAdmin.deptName`).
  - Pages merge with `ADspaceWords.of({en, zh})`; `/review/` takes
    `ADspaceWords.en`.
  - A `W.line` only the console says lives in `admin/index.html`
    `#consoleLines` (joined to `ADspaceWords.line` right after
    `js/words.js`, no comments), never in `js/words.js`, which every client
    page loads; a line a client page reads stays in `js/words.js`
    (`tests/words.js`).
  - The console's `STAGES`, `SV_STATE`, `RQ_STATE`, `RQ_KIND`, `OPTION_WORD`
    and `STATE_WORD` are built from it, never typed again.
  - `ADspaceWords.brnCheck(value, market, kind)` is the one reading of a
    business registration number, and `brn_check` its one copy in SQL
    (ONE BRN RULE, 2026-11-28): spaces and dashes dropped; Malaysia 12
    digits, a year from 1900 to this year, the entity code 01, 02 or 04 a
    company and 03 Sole / Partnership (`kind` holds the code to the choice);
    a Singapore client (`market` SG) bills through either country's
    company, so a UEN or a BRN; no market in SQL takes the same.
    Its refusals are `brnBad` and `uenBad`. /quote/'s intake and signing,
    the details form, Billing, the supplier form and a creator's payment
    details read it; no form types its own pattern.
- `js/captcha.js` is Turnstile (`interaction-only`, `flexible`, `theme` from
  `data-theme`).
  - One box per `[data-cf]` card; otherwise after the button's row (grid or row
    flex), else after the button.
  - The site key is `ADSPACE_CONFIG.turnstileSiteKey`. A token rides every
    emailed sign-in; where Cloudflare is unreachable the email still goes.
- A short month is `Sept`, never the browser's `Sep` (Safari): every English
  short-month format ends `.replace(/\bSep\b/, 'Sept')`, and My Work builds
  its dates from `MON_SHORT`.
- A placeholder's name is stored lower case (`template_norm`, `js/tpl.js` `norm`); a page script passing a value writes its key with the official term's capitals (`'Rate Card version'`), which `tests/words.js` reads as words.
- The template store (`templates`, `2026-11-28-template-store.sql`; restructure
  release 11, layer 3): agency wording a person reads is one row a version,
  a key in a language (`en`, `zh`), its `kind` naming the sender's field
  list (`template_fields`). The database renders what is sent
  (`template_render(key, lang, record, values, at, strict)`: the version in
  force on the Malaysian day, 中文 going out in English where none is live
  and saying so, a record's fields bound at the reader's access by
  `template_values`, a value given never overriding a record's); `js/tpl.js`
  holds the readers a page loads (`fill`, `texts`, `lines`, `line`, `set`)
  and `js/tpledit.js` the editor's half (`names`, `render`, `said`), loaded
  by no page until an editor lists it as its own on-demand script (a client
  page's weight is every visitor's); each previews what is typed the same
  way, and `templatesql` holds the two equal case by case. A value is
  escaped where it is inserted (`ADspaceWords.esc`); a field with no value
  is kept as `{field}` and named in `missing`, refused `missing-field` where
  `strict`, never sent blank. A page that prints a set of templates (the HR documents) reads
  them in force on the record's own day through its area's function and
  fills them with `ADspaceTpl.fill`, a field left empty printing nothing.
  A signed-out page's wording (the quotation's terms, kind
  `quotation-terms`, release 13) is read by `template_texts(keys, lang,
  at)`, open to anon and answering the public kinds alone, every key in
  force on the day asked or `not-found` naming the first missing;
  `ADspaceTpl.texts` keeps it for the page's life, and the page refuses to
  draw without it (the PDF refused, the quotation page Unable to load),
  never draws a term left out (`tplterms`).
- The agency's name in saved words is a field, never typed: `{agency}` (the
  profile's `trading_name`) and `{agency legal name}` (`legal_name`), in the
  lists of the kinds whose senders fill them (client, supplier, free,
  invoice, creator-details, creator-booking), filled from the profile by
  `supplier_email_fill`, `creator_mail_fill`, `template_values` and
  `js/invoices.js` wherever the sender gives none. A family whose sender
  fills by its own loop (feedback, quote, candidate, code, meeting) takes
  them only once it moves onto the store (`2026-11-28-client-emails-in-store.sql`).
- A family moved onto the store is read by its sender through
  `template_in_force(key, 'en', today)`, its Settings save adding the next
  version live from today: the client family (`client.quotation`,
  `client.offer`, `client.letter`); its old table is kept for the rollback
  and read by nothing. A migration moving a family copies its words from
  the live table, never types them (the repository is public).
- A consent or privacy line a person agrees to is a template of kind
  `consent` (fields `agency`, `agency legal name`, `months`, `date`; release 15,
  2026-11-28), never words in a script: a page reads its keys once through
  `ADspaceTpl.lines(keys)` (`consent_lines`, open to a signed-out page, the
  agency's names filled from the profile) beside its own read, an open form
  without them its failure cover, and draws `ADspaceTpl.line(key, lang,
  values).html` (`consent.supplier` a line an item, `consent.personnel` a
  paragraph a blank line; `consentsql`).
- A page's set of words (the guides, the performance words, the ad
  report's notes) is read once a page through `ADspaceTpl.set(name, lang)`
  (`wording_read`: the set in force today, the language asked where live,
  else English; a colleague reads all three, a portal client `ad-report`
  alone), a refused read never kept and never drawn as blanks.
