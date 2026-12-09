# Portal map

What the portal holds, how its records link, where the agency's identity and wording live, and the order of the restructure. Read-only survey at `ca7f5d0` (2026-11-27). Detail tables for A, C and D are in `docs/MAP-INVENTORY.md`.

## The five layers

| Layer | One job | Today |
|---|---|---|
| 1. Identity | Every record linked by its uuid; names, codes and numbers are display only | 289 uuid FKs; **117 non-uuid links** and **89 uuid columns with no FK** (A.2) |
| 2. Agency | One profile read through one path | Split across `ADSPACE_ORG` / `ADSPACE_CONFIG` (`js/config.js`), `mail_senders`, `mail_boxes`, `id_formats`; **1,180 visible values typed in code**, 491 of them bypassing a store that exists (C) |
| 3. Content | Agency wording as versioned templates with placeholders | **54 agency-IP blocks**: 11 editable in Settings, 4 versioned, 8 AI prompt sets in code only (D) |
| 4. Business chain | Lead → … → Performance, each link a uuid | Of 14 arrows: 4 held by an FK, 1 by uuid with no FK, 4 soft (a month string, dates, a computed offer), 5 not linked (B) |
| 5. Presentation | Tokens and components | Stabilised; exceptions are the brand files and fonts (C, logo/font rows) |

End state: one codebase, one agency per install, never multi-tenant.

## Headline counts

| Measure | Count | Where |
|---|---|---|
| Tables | 211 (206 live; 5 created then dropped) | A |
| Tables keyed on something other than a uuid | 65 (`bukku_links_gone` has no key) | A.3 |
| Non-uuid links | 117: 20 matched by name/email/code in SQL, 15 Bukku ids, 65 copied colleague names, 17 other copied values | A.2 |
| uuid columns with no FK | 89 (16 polymorphic) | A.2.3, A.2.4 |
| FKs with no stated `on delete` | 47 (36 to `team_members`) | A.3 |
| Visible agency values typed in code | 1,180 (2,082 with comments and notes) | C.4 |
| …by area (code) | schema and migrations 400, js 333, pages 186, demo 107, edge functions 73, css 29, PDFs 17, workers 17, manifest/site 11, CI 6 | C.4 |
| Bypasses of a central store | 491 (471 client side, 20 server mailboxes) plus 24 `|| 'ADspace'` fallbacks | C.2 |
| Values with no central store at all (server side) | 437 | C.2 |
| Internal identifiers (`ADspaceX`, `adspace.x` keys; not visible, left as they are) | 5,410 | C.5 |
| Agency-IP content blocks | 54 (letters/terms 11, email/WhatsApp 16, HR/consent/privacy 12, method/criteria 7, AI 8) | D.7 |
| Country-specific code spots | 20 grouped (about 1,316 Malaysia-time literals, 1,298 of them in SQL) | E |


## B. Business chain

Schema lines are `supabase/schema.sql` (last definition cited). Checked at HEAD `67a102c3` (2026-12-09); the previous check was `ca7f5d0` (2026-11-27).

**Lead and client are one row.** `clients.stage` defaults to `'lead'` (schema.sql:46). Stages lead/contacted/proposal map to `clients.leads` access (js/crm.js). No `leads` table. A website `/quote/` request still lands on a `clients` row (`quotations.client_id not null`, :19694).

**States.** LINKED: a uuid (or a list key) held by a foreign key. LINKED (no FK): a uuid with no constraint. EXTERNAL: Bukku's own id, which no FK can hold. VIA MONTH: no direct key; both records hold the same `engagement_id`. SOFT: matched by a name, a date or a month. NOT LINKED: nothing.

| Arrow | State | Mechanism | Evidence (file:line) | Note / on hold |
|---|---|---|---|---|
| Lead → Client | LINKED (same row) | `clients.stage` moves | schema.sql:46 | No conversion step |
| Client → Quotation | LINKED | `quotations.client_id` FK | schema.sql:19694 | — |
| Quotation → its versions | LINKED (2026-12-08) | `quotation_versions.quotation_id` FK (cascade), one row a saved edit (R0…Rn); `quotations.merged_into` FK to the quotation an old -Rn row folded into; `revision`, `revised_at` | schema.sql:104571-104592, :104599-104600; migrations 2026-12-09-quotation-one-number.sql, -revisions-folded.sql | One number for life; old -Rn refs kept in `quotation_refs_kept` |
| Quotation → Service line | LINKED | `client_services.quotation_id` FK, written by `quotation_offer` / `quotation_review` | schema.sql:19740; :70405 | Lines can be added by hand with `quotation_id` null |
| Quotation renews a Service line | LINKED (no FK) | A quotation line's `renews` holds the line's uuid inside `lines` jsonb, checked against the client's confirmed lines; on review the line takes the new `tenure`, `start_on` and **`quotation_id = q.id`** | schema.sql:40705-40707, :43020, :61188-61196 | The line leaves its first quotation (see Gaps, risk 1) |
| Service line → Month | LINKED (2026-11-28) | `ops_engagements.service_line_id` FK (set null); chosen in New month; backfilled by date overlap (`start_on` + `tenure`) | schema.sql:66030, :66233; js/ops.js:7873, :8369-8385 | A month may still hold none; nothing is refused (closed loop on hold) |
| Client → Month | LINKED | `ops_engagements.client_id` FK; `period` text `YYYY-MM`, unique (client_id, period) | schema.sql:4152-4175 | — |
| Month → Content Review set | LINKED (2026-11-28) | `batches.engagement_id` FK; `month_link_follow` copies the month's `period` onto the set, or finds the month by client + period when none is chosen | schema.sql:66032, :66048-66085 | The fallback is a date match |
| Month → Video Scripts | LINKED | `video_scripts.engagement_id` FK (set null) + its own `period` | schema.sql:16957-16959, :68597 | `period` is not held to the month (Gaps) |
| Month → Creator campaigns | LINKED (2026-11-28) | `campaigns.engagement_id` FK, chosen in the campaign sheet; cleared when the client changes | schema.sql:66034, :66076 | — |
| Month → Report | LINKED (2026-11-28) | `sm_reports.engagement_id` FK, stamped by `month_link_follow` from `to_char(period_start,'YYYY-MM')` on every write; a mismatch is refused (`month-client`) | schema.sql:66036, :66061-66071 | Stamped by date match, then held |
| Content Review → Report | LINKED (FK since 2026-11-28) | `sm_report_post_links` (post_id, report_id, task_id), each an FK; `sm_report_post_link` | schema.sql:35753, :61555-61598; :69171 | Was uuid with no FK on 27 Nov |
| Video Scripts → Report | VIA MONTH | Both hold `engagement_id` | — | No direct key |
| Creator campaigns → Report | VIA MONTH | Both hold `engagement_id` | — | No direct key |
| Report → Invoice (Bukku) | NOT LINKED | — | — | Closed loop, on hold |
| Quotation → Work order | LINKED (2026-12-04) | `work_orders.quotation_id` FK (cascade), `client_id` FK; period from `work_order_period(q)` | schema.sql:80634-80650, :80759-80775 | Internal only |
| Quotation → Invoice (Bukku) | LINKED + EXTERNAL | `quotation_invoices` (quotation_id FK, `cycle` int, kind, `bukku_id` bigint); cycles from `quotation_start` | schema.sql:44756-44770, :44775-44781; :88415, :88662 | — |
| Campaign → Invoice (Bukku) | EXTERNAL | `campaigns.bukku_invoice_id` bigint | schema.sql:57478, :57500 | — |
| Client → Bukku contact/docs | LINKED (no FK, polymorphic) | `bukku_links (kind, record_id)` → `contact_id`; `bukku_docs.contact_id` | schema.sql:26619 | `record_id` has no FK |
| Client → /pos payment → Invoice | LINKED + EXTERNAL (2026-12-04) | `pos_payments.client_id` FK; invoice by `invoice_doc_id` bigint and `invoice_no` text | schema.sql:80147-80160 | Paid only by HitPay's signed webhook |
| Invoice → Client feedback | NOT LINKED | `feedback_requests.client_id`, `manager_id` only | schema.sql:53532-53550 | — |
| Client feedback → Performance | SOFT | `perf_ops_rate(p_member, p_period)` averages answers by `manager_id` + MYT month; offered, the review's rate written by hand | schema.sql:101135; migrations/2026-12-08-performance-live-review.sql | Month match |
| Client feedback → Dashboard / client record | LINKED (read) | Newest score on Overview by `client_id` | js/crm.js | — |
| Content Review → My Work | LINKED | `ops_tasks.batch_id`, `ops_task_links.post_id`, `ops_post_follow` | js/ops.js | — |
| Creator booking → Bukku bill | LINKED | `creator_bills.option_id` FK; auto on Completed (`creator_bill_auto_ok`) | schema.sql:38061 | — |
| Short Links → client record | LINKED | `links.client_id`, `links.campaign_id` FK | schema.sql:60773-60774 | — |
| Asset register → Onboarding, My records | LINKED (2026-12-05) | `asset_assignments.asset_id`, `member_id` FK | schema.sql:82520 | — |
| Department → colleague, scores, grid, handbook | LINKED (2026-12-09) | `department_id` FK (restrict) on `team_members`, `perf_dept_scores`, `access_grid`, `handbook_docs`; `team_members.department` and `perf_people.department` dropped | schema.sql:95004-95014, :95074-95075 | — |
| Position → colleague, candidate, HR doc, scorecard, voice set | LINKED (2026-12-09) | `position_id` FK on `team_members`, `hiring_candidates`, `hiring_docs` (restrict), `hiring_scorecards` (set null); `voice_set_positions` (cascade) | schema.sql:93436, :93487-93489, :104185-104190 | Was `lower(position)` text match |
| Voice set → Scorecard | LINKED (2026-12-09) | `voice_sets.scorecard_id` FK (set null); a question's `criterion` is a name in jsonb | schema.sql:103348 | Criterion by name (SOFT inside the link) |
| Role → colleague | LINKED (by slug) | `team_members.role` FK to `team_roles.slug`; `reports_to` slug FK (on update cascade) | schema.sql:1389-1391, :45156 | Key is a slug, not a uuid |
| Colleague → colleague (hand over duties) | LINKED (2026-12-09) | `access_handovers.from_id`, `to_id` FK (cascade); `starts_on`, `ends_on` | schema.sql:103528-103540 | — |
| Platform → script, booking, service | LINKED (by key, 2026-12-09) | `video_scripts.platform` FK to `platforms.key`; `campaign_option_platforms.platform` FK (restrict); a service's `spec.platform` key checked by `services_spec_platform` (jsonb, no FK) | schema.sql:102136-102139, :94326-94331 | Quotation snapshots read through `platform_key` |
| Source → client, candidate | LINKED (by key, 2026-12-09) | `(source_area, source)` FK to `sources (area, key)`, restrict | schema.sql:102011-102016; migrations/2026-12-09-derived-copies-and-source-keys.sql | Was trigger only |
| Outstation → My Work | NOT LINKED | `outstation_stops.client_id`, `touch_id` only | schema.sql:51862 | On hold |
| Meta reports → Analytics | NOT LINKED | js/analytics.js has 0 `sm_report` references | — | On hold |

**Counts (36 arrows).** LINKED by FK or key 25; LINKED with no FK 2; EXTERNAL (Bukku id) 2; VIA MONTH 2; SOFT 1; NOT LINKED 4. On 27 Nov, of 14 chain arrows: 4 FK, 1 uuid no FK, 4 soft, 5 not linked.

**Dates: where each business date lives**

| Date | Where | Status |
|---|---|---|
| A service line's start | `client_services.start_on` **text** (`YYYY-MM-DD`, older `YYYY-MM`) | One source, copied from the quotation line's `start` at offer and renewal. Two formats; readers disagree on which they accept (`quotation_start` takes both, `work_order_period` only the full date) |
| A service line's length | `client_services.tenure` | Copy of the quotation line's `months` / `totals.term` at offer; `quotation_cycles` re-reads the quotation, not the line, so a hand-edited tenure and the invoice cycles can disagree |
| A quotation's preferred start | `quotations.commence_on`; `clients.commence_on` | Copy: the client's value was copied once onto its latest website quotation; the client column stays, read by nothing, for a later drop. **Two copies** |
| A quotation's start for invoices | `quotation_start(q)` = earliest line `start_on` | Derived, not stored |
| A quotation's start for its work order | `work_order_period(q)` = `commence_on`, else line `start_on`, else review day | Derived, then **stored** as `work_orders.period_start/end` and editable. Can disagree with the invoice cycles' start |
| Invoice cycle | `quotation_invoices.cycle` int | No date stored; dated from `quotation_start` at read |
| A quotation's date | `quotations.issued_at` (moves to the last edit), `revised_at`, `valid_until`; each version's own in `quotation_versions` | `revised_at` is a copy of the latest version; the versions are the history |
| The month | `ops_engagements.period` text `YYYY-MM` | One source |
| A set's month | `batches.period` | Copy of the month's when `engagement_id` is set (held by the trigger); else the month is found by client + period (date match) |
| A script's month | `video_scripts.period` | Copy, from the month or a typed code period at create; **not held** to `engagement_id` |
| A report's period | `sm_reports.period_start/end` dates | One source; the month is matched by `to_char(period_start,'YYYY-MM')` and then held |
| Feedback month for Performance | `feedback_responses` answered day in MYT | Matched by month and `manager_id` |
| Join date | `personnel_records.join_date` | One source; confirmation date derived (`personnel_confirm_date`) |
| Leaving | `team_members.left_on` date (Former), `inactive_at` timestamptz (retention), `active` flag | **Three marks of one fact** that can disagree |
| Hand over | `access_handovers.starts_on/ends_on` | One source |

**Gaps (soft or unlinked, by risk)**
1. A renewal re-points `client_services.quotation_id` to the renewing quotation (schema.sql:61193). The first quotation's `quotation_start` and invoice cycles no longer see the line; an invoice cycle not yet made there can meet `no-start`. The line's `start_on`, rate and tenure are overwritten in place, so months already tied to it by `service_line_id` fall outside its new dates and the old term is kept only as a note.
2. One quotation, two starts: the work order reads `commence_on` first, the invoices read the lines' `start_on`. The stored work-order period can drift from both.
3. `client_services.start_on` is text in two formats, filtered by regex in every reader; a `YYYY-MM` line is dropped by some readers and kept by others.
4. `video_scripts.period` beside `engagement_id` with no trigger: the code's month and the linked month can disagree.
5. Leaving is three fields (`left_on`, `inactive_at`, `active`).
6. Months matched by date: a set with no month chosen, every report's month, the service-line backfill, feedback → Performance.
7. Bukku links by Bukku id: `campaigns.bukku_invoice_id`, `quotation_invoices.bukku_id`, `pos_payments.invoice_doc_id`; `bukku_links.record_id` polymorphic with no FK.
8. By name inside a link: a voice question's `criterion`; a service's `spec.platform` key in jsonb (checked, no FK); `clients.commence_on` copy.
9. Not linked: Report → Invoice, Invoice → feedback, Outstation → My Work, Meta reports → Analytics (the last two on hold, the first two with the closed loop).

## E. Country-specific logic

| Topic | Location | Kind | Setting or code | Note |
|---|---|---|---|---|
| SST rate | `app_setting('sst_pct', day)` schema.sql:101929, :110121, :110648, :143851, :146344 (261 `'sst_pct'` hits); js/money.js:23-31, :151 | Tax % by date | SETTING (`app_settings`) | money.js `FIRST.sst_pct: 8` is the fallback when the read fails (CODE) |
| SST per client | `clients.sst_applies`, `sst_no` schema.sql:44-47; js/crm.js:3548, :4163 | Per-record flag | Record | — |
| SST tax codes | `tax_codes_list` js/money.js:120-150; bukku-sync `SV8` (3 hits) | Codes (SV8) | SETTING (table) | `SV8` appears as a literal in 3 bukku-sync and 2 money.js spots (CODE) |
| SST wording | js/money.js reads `tax_label` from the profile (release 18); other screens, PDFs and SQL text still type "SST" | Label "SST n%" | SETTING (money.js) / CODE (rest) | Rate read from the setting |
| SST no. format | js/supplierform.js:234 `^[A-Za-z]\d{2}-\d{4}-\d{8}$` | Validation | CODE | Supplier form only |
| Issuer SST/BRN | js/config.js:14-17 `ADSPACE_ORG` | Issuer facts | CONFIG | — |
| e-Invoice (MyInvois) | bukku-sync/index.ts:897, :1031, :1067 `myinvois_action:'NORMAL'`; :238 LHDN list | Draft invoice flag | CODE | — |
| e-Invoice mailbox | schema.sql:128874-128885 `mail_boxes` 'einvoice' | Reply-to | SETTING (seeded) | — |
| TIN | schema.sql:47765, :51842 (uppercased, spaces removed); js/details.js:22, :123 (maxlength 24) | Field | CODE (normalise only) | No format check |
| BRN / SSM 12-digit | `brn_check` (schema.sql, ONE BRN RULE) and `ADspaceWords.brnCheck` (js/words.js): 12 digits, year 1900..now, entity code 01/02/03/04, a Singapore client's UEN | Validation | CODE | One rule since 2026-11-28 (draft); the country's shapes become profile settings with item 18 |
| SG UEN / reg. no. | js/quote.js:1751-1752 | Validation | CODE | — |
| NRIC / IC / passport | js/supplierform.js:232 (`^\d{12}$`); js/personnel.js:49-51, :290 (masked fields); schema 124 hits | Field / validation | CODE | Masked in the DB (#1580) |
| EPF / SOCSO / EIS / PCB | js/personnel.js:86-87, :866-886 (payroll export header) | Fields, export | CODE | Stored and exported only; no calculation |
| Currency RM/S$ | js/money.js: the home market from the profile (`country`, `currency`, `currency_sign`, `locale`), SGD/S$/en-SG typed as the second market; `clients.market` MY/SG; `clients.bill_sgd` | Formatter | SETTING (profile) + CODE (SG) + Record | Release 18 |
| FX RM→S$ | `fx_sgd` schema.sql:53124 (397 hits); js/money.js:307-322 | Rate | SETTING | — |
| Market literals | schema.sql `'MY'` 163, `'SG'` 138 | Branching | CODE | — |
| Bukku doc currency | schema.sql:132203 default `'MYR'` | Default | CODE | — |
| Locales | `ADspaceAgency.locale` (release 18); `en-SG` in money.js's SG market | `toLocale` | SETTING (profile) | — |
| Malaysia time (SQL) | `agency_tz()` (the profile's `time_zone`) in every function's last definition, three defaults and two jobs; the literal stays only in bands before 2026-11-28 | `at time zone` | SETTING (profile) | Release 18, 2026-11-28: 214 functions restated (`tests/tzroute.js`, `countrysql`) |
| Malaysia time (JS) | js/clock.js reads `ADspaceAgency.time_zone` (`ZONE`, `OFFSET`, `SUFFIX`); the 17 scripts that typed `+08:00`, `8 * 3600000` or the zone read them | Clock | SETTING (profile) | Release 18. Open: a zone that moves for summer (the offset is held at load); demo/engine.js still types it |
| Malaysia time (functions) | meet-create reads the profile's `time_zone`; brand-analysis maps a client's market to a zone | TZ | SETTING / CODE | Release 18 |
| Public holidays | `public_holidays` schema.sql:47131; edited in js/settings.js (21 hits); read by js/ops.js (8) | Table | SETTING | Seed is Johor 2026-2027, schema.sql:47223-47229 (CODE seed). No per-state column |
| Phone | js/api.js:359-378 (`waNumber`, `phoneWord`: 0→60, 8 digits→65, +60/+65 formats); SQL `wa_number(p_raw, p_market)` schema.sql:39656 | Normalise / format | CODE | — |
| Malaysian states | bukku-sync/index.ts:235-236 (16-state list); address parse :244-282 | Address split for Bukku | CODE | — |
| Postcode | bukku-sync/index.ts:244-282; js/personnel.js (3) | Parse / export | CODE | — |
| PDPA | schema.sql 10 (comments); js/health.js, crm.js, admin.js 1 each | References | — | Retention periods are Business settings read by `privacy_retention` (STANDARD §24) |

**Counts per topic (rows / code spots)**
- SST: 6 rows; code 4 (fallback 8, SV8 literals, wording, SST-no regex). Issuer facts sit in config.
- e-Invoice/TIN: 3 rows; code 2 (`myinvois_action`, TIN normalise).
- BRN/SSM/UEN: 2 rows; code 2 (one validator a side since 2026-11-28; four until then).
- NRIC/IC/passport: 1 row; code 1.
- EPF/SOCSO/EIS/PCB: 1 row; code 1.
- Currency/FX/locale: 5 rows; code 4 (FX is a setting).
- Malaysia time: 3 rows; code 3 (about 1,316 literal sites in all).
- Holidays: 1 row; setting, Johor seed in code.
- Phone: 1 row; code 1 (JS plus SQL).
- States/postcode: 2 rows; code 2.
- PDPA: 1 row; settings.

**Code spots in total: 20 grouped spots** (SST 4, e-Invoice 2, BRN 2, NRIC 1, statutory 1, currency 4, time 3, phone 1, states/postcode 2). Settings: SST rate, tax codes, FX, holidays, e-Invoice mailbox, retention.

## F. Guards to build

Each guard is a suite in `digital-form-tests` with a **baseline file that only shrinks** (as `cssguard`): today's hits are listed, a new hit fails, a removed hit must be taken off the list. Scope for all three: the repository minus `.git`, `tests/`, `.claude/`, `node_modules`, `docs/DECISIONS.md`, `docs/DESIGN-NOTES.md`, `drafts/`, `ap01.html`, `accv-new.html`. Patterns are PCRE (`rg -P`, Python `re`).

### F.1 brandguard: agency values outside the profile

Allowed homes once layer 2 is built: the agency profile's seed and the install's own config file. Until then the baseline holds every hit.

| Kind | Pattern | Matches / files today |
|---|---|---|
| Name | `\b(?i:adspace)\b(?![.\-][A-Za-z0-9]\| PLT)` | 1,081 / 214 |
| Legal name | `ADSPACE PLT` | 142 / 66 |
| Registration | `202304002162` | 9 / 7 |
| Tax number | `J31-2401-32100002` | 2 / 2 |
| Address | `(?i)Mutiara Emas\|Mount Austin\|81100 Johor` | 45 / 14 |
| Phone | `762[ -]?5233\|60187625233` | 12 / 9 |
| Domain | `(?i)(?<![@\w.-])(?:[a-z0-9-]+\.)*adspace\.me\b\|(?<![@\w.-])adspacestudios\.com\b` | 375 / 103 |
| Mailbox | `(?i)[A-Za-z0-9._%+-]+@(?:[a-z0-9-]+\.)*(?:adspace\.me\|adspacestudios\.com)\b\|adspacestudios@gmail\.com` | 128 / 35 |
| Logo files | `(?i)adspace-brandname\|adspace-mark` | 16 / 9 |
| Fonts | `(?i)\bslate(?:rg\|book\|medium)?\b\|\boptima\b` | 151 / 36 |
| Social / map | `(?i)(?:facebook\|instagram\|linkedin\|tiktok)\.com/[\w./@]*adspace[\w.]*\|wa\.me/adspace\|google\.[a-z.]+/maps\|maps\.app\.goo\.gl` | 39 / 13 |
| Cloud ids | `\bmyadspace\b\|ap-southeast-5\|hwwuigvdfubuymchsvyx` | 82 / 22 |
| Fallback | `\|\|\s*'ADspace'` and `\|\|\s*'ADSPACE PLT'` | 24 |

Pipes are escaped for the table. Not caught on purpose: internal identifiers (5,410; C.5). Comments count: an install must ship none of them.

### F.2 contentguard: agency-IP wording typed in code

Allowed homes once layer 3 is built: the template store and its seed, `js/words.js` (neutral UI), `js/mailtpl.js` until its templates move.

| Pattern | Today |
|---|---|
| String literal of 20+ words in `js/*.js` (excluding `words.js`, `mailtpl.js`) | 149 in 28 files (921 at 12+ words: too broad to gate; use 20) |
| `para('` with a literal of 40+ characters (PDF body typed in code) | 51 (`documents.js`, `hrdocs.js`, `perf.js`, `quotepdf.js`) |
| Contract register `\bshall\b` inside a JS literal | 18 (`hrdocs.js`, `quotepdf.js`, `supplierform.js`) |
| Top-level template-literal constant in `supabase/functions/*/index.ts` (``const X = ` ``) | 17 (every one a prompt) |
| Literal of 12+ words in `supabase/functions/**` | 84 |
| Schema `E'…'` line of 150+ characters (seeded wording) | 55 |

Known gap: the literal scanner under-reads `js/crm.js` (9,119 lines); the test must tokenise with a real JS parser, not a regex.

### F.3 idguard: lookups by name or code instead of uuid

| Pattern | Where | Today |
|---|---|---|
| `\.eq\('(name\|code\|slug\|email\|ref\|reference\|serial\|client_name\|company)'` | `js/` | 10 |
| `\.ilike\('(name\|code\|slug\|email\|company\|client_name)'` | `js/` | 2 |
| `\.in\('(name\|code\|slug\|email)'` | `js/` | 1 |
| `(?i)lower\([a-z_.]*name\) *= *lower` | `supabase/schema.sql`, migrations | 14 |
| `(?i)\.name *= *p_[a-z_]*name` | same | 4 |
| `(?i)\.slug *= *p_` | same (a slug is an address, allowed where it is the public key: list them) | 4 |
| `(?i)[a-z_]*_name *= *[a-z_.]*\.name` | same | 19 |
| A column ending `owner`, `made_by`, `actor`, `subject`, `industry`, `brand_name`, `tax_code`, `stage_key` read in a `where` or `join` | same | the 20 rows of A.2.1 |
| A uuid column named `*_id` with no `references` and not in the polymorphic list (A.2.3) | `supabase/schema.sql` | 73 (89 less 16) |

SQL counts are over the re-runnable file, so repeated definitions count more than once; the test reads the last definition of each function (as `sql` already does).

## G. Order

One area per release. Sizes: **S** under half a day, **M** a day, **L** two or more days or a security path. *Ride-along* means it waits until the area is next touched for business reasons and goes in that release.

| # | Release | Layer | Size | When |
|---|---|---|---|---|
| 0 | Guards (F.1 to F.3) with today's baselines, so nothing new is added while the rest is done. Also: STANDARD §24 brought up to date (quotation → Bukku and the four queued links are built) | all | S | First |
| 1 | Colleague and client identity by auth user id: `team_members.auth_id`, `client_contacts.auth_id`, `allowed()` and `portal_clients` by uid with the email kept for invitation only | 1 | L | Alone, own PR; walked in both orders (sign-in, change of email) |
| 2 | Owners by id: `campaigns.owner_id`; `clients.owner` name fallback removed; `activity_log.actor_id` / `subject_id`; the 65 copied colleague names kept as display snapshots only | 1 | M | Next |
| 3 | Lookups by id: `industries`, `tax_codes`, `ops_workflow_stages` keyed and referenced by uuid; `sm_reports.brand_id`; `campaign_options.earlier_job_id` | 1 | M | Next |
| 4 | Foreign keys on the 73 single-target uuid columns (`not valid`, then validated after a clean-up read); `on delete` stated on the 47 | 1 | M | Next |
| 5 | The month as the chain's hub: `ops_engagements.service_line_id`; `batches`, `campaigns`, `sm_reports` carry `engagement_id` (the `period` text kept for display) | 1, 4 | L | Built 2026-11-28 (`2026-11-28-month-hub.sql`): all four links in one release, backfilled by client and period, the unmatched listed on the Dashboard (DECISIONS, 2026-11-28) |
| 6 | Agency profile: one table, one read (`agency()` in SQL, `_shared/agency.ts` in functions, `ADspaceAgency` on the page), seeded from `ADSPACE_ORG`, `agencyName`, `serviceTermsUrl`, `brandLogo`, `mail_boxes`, `mail_senders`, `id_formats`; Settings › Agency › Agency profile edits it (2026-11-29) | 2 | L | Built 2026-11-28 (`agency_profile`; `id_formats` holds no agency value and stays); the Settings view waits on the user (DECISIONS, 2026-11-28) |
| 7 | Client-side bypasses (471) and the 24 fallbacks onto the profile | 2 | M | Area by area, ride-along allowed |
| 8 | Server side (437): edge functions, SQL email and PDF text, workers onto the profile | 2 | M | Built 2026-11-28 on its draft PR: 20 functions, 12 edge functions, the links Worker (DECISIONS, 2026-11-28); seeded template words wait on 12, AI prompts on 17 |
| 9 | Static heads (titles, share cards, manifest, favicons; 186 page hits): one install file and a stamp script, since a static head cannot read the database | 2 | M | Built 2026-11-28 on its draft PR: `%agency.<key>%` written by the Pages build from `js/config.js`, the push worker, CORS from `PORTAL_ORIGIN`, `short_domain` and `facebook_url` on the profile (DECISIONS, 2026-11-28); brandguard 1,548 → 1,366 |
| 10 | Brand files and fonts per install; a free default face; Slate and Optima only where the agency holds a licence | 2, 5 | S | With 9 |
| 11 | Template store: versioned, placeholders, EN and 中文, one engine a side (`templates`, `template_render`, `js/tpl.js`). Built 2026-11-28 ahead of 6, no wording moved; its editor in Settings and Settings › Messages onto it go with 12 | 3 | L | After 6 |
| 12 | Letter of Offer and client letters (`documents.js`, `letters.js`); with it Settings › Messages onto the store a family at a time | 3 | M | Built 2026-11-28: the client family's emails and `{agency}` / `{agency legal name}` in saved words (part 1, `2026-11-28-client-emails-in-store.sql`); the Letter of Offer's sentences (part 2, `2026-11-28-letter-of-offer-wording.sql`; a client letter's words were already `doc_types`'). Open: the other email families, the store's own editor |
| 13 | Quotation and rate card terms (`quotepdf.js`, `ratecardpdf.js`, `quote.js`) | 3 | S | Built 2026-11-28 on its draft PR: 57 versions of kind `quotation-terms` (31 PDF keys in English, 13 page keys in English and 中文), read signed out by `template_texts` in force on the quotation's day of issue; `ratecardpdf.js` held none (its words are `rate_card_text`'s); output byte-identical (`termshots`) |
| 14 | HR documents and contract clauses (`hrdocs.js`, `hiring.js`, `onboard.js`) | 3 | M | Built 2026-11-28 on its draft PR: 35 templates of kind `hr-document`, read by the day a document went out; `onboard.js` held none (DECISIONS, 2026-11-28) |
| 15 | Consent and privacy lines (careers, supplier, details, personnel); Health agreement, feedback questions and checklist template get their editor | 3 | S | Built 2026-11-28: six `consent` templates read by `consent_lines`; the three editors in Settings (DECISIONS, 2026-11-28) |
| 16 | First-visit guides (`admin.js` GUIDES), performance categories (`perf.js`), ad-report explainer (`smreport.js`) | 3 | S each | Built 2026-11-28: 63 templates, `wording_read`, `ADspaceTpl.set` (DECISIONS, 2026-11-28) |
| 17 | AI prompts (8 functions) into the store, read by `_shared` | 3 | M | Built 2026-11-28: 18 prompts as `ai-prompt` templates, seeded live from the private tests repository, read by `_shared/prompts.ts`; tool descriptions stay in code (DECISIONS, 2026-11-28) |
| 18 | Country: time zone, currency, locale, tax labels and registration formats as profile settings; one BRN validator (one since 2026-11-28) | 2 | M | Built 2026-11-28 (the user: "build it together just in case"): the profile's country keys, `agency_tz()` in every function, the clock and money; registration formats, the "SST" words outside money.js, cron hours and summer time queued (HANDOVER) |

Releases 1, 5, 6 and 11 carry migrations and are major releases on their own PR (CLAUDE.md §3). Everything else is a train item.

## Top risks

1. Identity by email: a colleague's and a client contact's access is found by `lower(email)` from the token (`allowed()` schema.sql:126476; `portal_clients` :150203). An address changed or reused moves access with it.
2. Owners by name: `campaigns.owner` has no id at all; `clients.owner` falls back to the name (`client_rep` :164091). Two colleagues of one name, or a rename the trigger misses, route work and access to the wrong person.
3. Closed 2026-11-28 (release 5): the month holds its service line, and the set, the campaign and the report row hold the month, each by id.
4. 89 uuid columns hold no FK, including all of `sm_report_post_links`: a delete leaves rows pointing at nothing.
5. Report → Invoice, Invoice → feedback, Video Scripts → Report and Campaigns → Report are not linked: the closed loop has no keys to stand on.
6. 491 values bypass a store that already exists, so a change to `ADSPACE_ORG` or `mail_boxes` does not reach every screen.
7. 437 server-side values (edge functions, SQL text, workers) have no store to read from.
8. Legal wording (Letter of Offer, quotation terms, contract clauses) lives in code: a change of terms needs a deploy, and an install inherits ADspace's.
9. AI prompts, eight functions, are code only and unversioned.
10. Country logic: 1,298 `Asia/Kuala_Lumpur` literals in SQL, one BRN validator (four until 2026-11-28), and commercial fonts whose licence does not pass to another agency.
