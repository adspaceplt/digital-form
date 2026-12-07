<!-- triggers: tests/ -->
# Logged defects (STANDARD.md §24)

Moved whole from `STANDARD.md` §24, which keeps a one-line pointer here. Read when a suite fails in code a release did not touch, and add the entry here.

Found by a test in code a release did not touch; fixed in the next release
and removed here when it ships (`CLAUDE.md` §1, one request, one release).
None open (2026-11-17: the thirteen logged were fixed at their cause or
found already passing on main; the story is in `docs/DECISIONS.md`, The
verification loop); the five found on 2026-11-18 fixed 2026-11-19; the
demo quotation's ADspace lines (2026-11-20) fixed 2026-11-21.
- 2026-11-21, `demo` (found running switched-off acts, release B, which
  touches neither file): "no page error" once read `window.__demoSeed is
  not a function`, the engine (`demo/engine.js`) run on a page whose
  `demo/seed.js` had not arrived; the same run again passed. Its cause (a
  seed request cut off by the suite's next navigation, or a seed load that
  failed) is to be found; held here until it ships.
- 2026-11-24, `demo` (the audit function release, which touches neither
  Analytics nor the stand-in): at 390 `s=analytics&tab=clients` read
  Analytics could not be loaded while 44 suites ran, and passed alone at
  once; likely the same cause as the 2026-11-21 entry above. Held here
  until it ships.
- 2026-11-24, `crm` (the audit database release, which touches no page):
  "the Clients list's Last seen" timed out waiting for `.crm-c-seen` on
  Example Gardens's row while 44 suites ran, and passed alone at once. Its
  cause (a wait the list's first paint outruns under load) is to be
  found; held here until it ships.
- 2026-11-25, `hiringsql` (the section email templates release, which
  touches neither hiring nor its functions): "an interview never moved is
  refused the time-changed email" failed once while 40 suites ran
  (`hiring_mail_prepare` answered other than `not-moved`, then
  `careers_read` answered no interview), and passed alone at once and in
  the same release's earlier run. Its cause (the interview's slot or a
  read meeting the suite's next step under load) is to be found; held
  here until it ships.
- 2026-11-25, `quotes` (the forms in steps release, which touches no
  console page): at 390 "a page ready … not reached in 10s" after "the
  check names a code sent to an address outside Contacts" while 35 suites
  ran, and passed alone at once; likely the load cause of the entries
  above. Held here until it ships.
- 2026-11-25, `outstationsql` (the trip card's stop mark release, which
  touches no SQL): while 17 suites ran, the second photo on a stop
  (`outstation_photo_add`) answered without its trip, so the suite threw
  reading `stops` at line 302; it passed alone at once. Its cause (the
  answer under load, or a refusal the suite does not name) is to be
  found; held here until it ships.
- 2026-11-27 (05:50 MYT), `sql` (the interview missed release, which
  touches neither `quote_wa_allowed` nor its migration): "the day's
  Quotation ready messages to website quotations are held to the setting"
  read a third send the same day as still allowed (`a2` true). Run inside
  the 00:00 to 08:00 MYT window; likely the day counted on UTC's
  calendar. Held here until it ships.
- 2026-11-26, `sql` (the received page's centring, which touches no
  function): "the schema's last wa_compose_prepare is this one, refusing
  feedback to a lead…" fails since F8 (#1504) redefined
  `wa_compose_prepare` after that band. Held here until it ships.
- 2026-11-27, `quotesite` (the ad budget hotfix): a /quote/ start date
  before today is refused twice, `js/form.js`'s date note ("Choose a date
  from …") under the field and `#qsStartOnMsg` ("Choose a preferred start
  date from today onwards.") under that, one fault said twice. Held here
  until it ships.
- 2026-11-27, `copyscan` (the same release): a word-table line holding a
  semicolon (`fullBrand` in `js/quote.js`) is not listed, so the copy
  review never reads it. Held here until it ships.
- 2026-11-27, `crm` (QUOTE INTAKE's affected run, 112 suites at once):
  "a written next action still wins" failed once under the full run's load
  and passes alone on the same commit; the check reads the next step before
  the record repaints from the seeded touch. Held here until its wait is
  fixed at the cause.
- 2026-11-28 · `demo` (390, `s=analytics`, release 13's branch after merging
  main 2e1112c): "every route reads on sample data" failed once with
  Analytics' own give-up line (a read unanswered at 20s) while three suites
  shared the machine; the suite passed alone on the same commit. Analytics
  is untouched by release 13. For the daily full gate: read whether the
  demo engine's analytics read can take 20s under load. Release 13 rebuilt
  `demo/engine.js` from the merged stand-in (`demo-build --check` ok, `demo`
  ok), which also takes in tests #354's change named above.
- 2026-11-28, `reports` (release 16, whose only Reports change is the ad
  report's notes in `js/smreport.js`): `ready()` after the role switch at
  "and downloads it" saw a visible `.skel` for 10 s with no request,
  timer or frame pending while 25 suites ran; it passed in the release's
  50-suite run and alone. Its cause (which skeleton outlives its draw on
  a report opened from its address under load) is to be found; held here
  until it ships.
- 2026-11-29, `brandguard` on `claude/settings-gate-fixes` with main a4fbe3c merged in (the release touches no email, doc or migration): Domain (`docs/SIGN-IN-EMAILS.md` 11 → 35, `2026-11-29-email-redesign.sql` 0 → 9, `schema.sql` 30 → 39) and Social or map (the migration 0 → 2, `schema.sql` 9 → 11) are new hits from the email redesign (#1639), and its baseline still holds `docs/SIGN-IN-EMAILS.md`'s Registration and Logo files hits that are gone (`--write`); `guardself` fails with it. Held here until it ships.
- 2026-11-29, the full gate on `claude/schema-compact` (main 11ef506 merged in; the release changes no page): `words` (js/settings.js:1062 reads 'Registration number' and 'Tax registration number', not the official terms), `cmdbar` ("Settings' groups start at 390 where every section starts": top null) and `billdone` ("Settings › Accounting holds Bill creators on Completed": the click times out) fail the same on main 11ef506 with its suites (8171017), all from Settings in five headings (#1634); `uxaudit` timed out in the same run. Held here until each ships.
- 2026-11-29, `affected.js --run` on `claude/last-signin` (each also failing on main bb9439a, which the release does not touch): `brandguard` and `guardself` (docs/VOICE-SETUP.md adds one agency name and one cloud id hit); `iprelay` (supplier-mail asks `quotation_link` on a client carrying no `x-adspace-ip`). Held here until each ships.
- 2026-11-29, `affected.js --run` on `claude/voice-screen-r2b`: `weight` fails on main 937b4f9 itself ("console within its budget of 1351.0 KB: 1351.0 KB, 0.0 KB over"); release 2b's `js/hiring.js` (the set picker and the sets sheet) adds about 0.8 KB compressed to it. The budget is not raised: the console's first load is to shed a file it does not use (as /quote/ shed `js/state.js`), its own release. Held here until it ships.
- 2026-11-29, `weight` (voice screening release 2's affected run): the
  console stands 17 bytes over its budget on main 937b4f9 itself; release
  2 adds about 150 bytes to the console (the screening card's Email line
  and Email candidate, the template row, the Email log name, after one
  mail helper took back about 220), so the branch reads 0.2 KB over. The
  budget is not raised by the release; the user decides (PR #1646).
- 2026-11-29, `affected.js --run` on `claude/hiring-roles` (485f58b): `settings` read `.stg-row[data-row="ag-deploykey"] .stg-meta` once after `go('settings&tab=agency')` without waiting for the row, and met null while a screenshot walk loaded the same machine; it passed alone (147 checks) and in the run before. The suite is to wait for the row before reading it. Held here until it ships.
- 2026-12-01 (MYT), `smsql` (found by `affected.js --run` on `claude/agency-wording`): a seeded report breaks `sm_reports_period` once the month turns; the database's clock is Postgres's, out of reach of `tests/walkclock.js`, which fixed the four browser suites logged with it. Its seed is to be dated from the database's today. Held here until it ships.
- 2026-12-01 (MYT), `affected.js --run` on `claude/morning-watch` (1e2aeb8; each also failing on main 54e1e01, which the release does not touch, all on the month's turn): `smsql` (as above, `sm_reports_period`); `outstationsql` ("the month turns at Malaysia's midnight, each month counting from 01": #OS261204|#OS270101|#OS270102, the database's clock again); `reports` ("Published shows only the last three months … only the newest open": 25 rows, open 0); `work` (on the branch "Show completed lists the finished work": 0; on main the meeting's next free half hour and the quarter-hour select). Held here until each ships.
- 2026-12-01, `smsql` (FEEDBACK IN THE EMAIL LOG, which touches no
  report): after "Publish is refused until the period has ended" the suite
  inserted a report from 2026-12-01 to 2026-11-30, refused by
  `sm_reports_period`: a period built from today that ends the day before
  it starts on a month's first day. A date fault in the suite or its
  fixture, to be fixed at its cause; held here until it ships.
- 2026-12-01, `phonerow` (found running Payments by client, then the tab
  bar hotfix): its first crash, `window.__signIn is not a function`, was the
  walk's WhatsApp seed (`uxaudit.js` `WHATSAPP`, the feedback email's body)
  writing `\n` in a template literal, a line break inside a quoted string
  that stopped the stand-in parsing; fixed (`\\n`) with the tab bar
  hotfix. Left: Messages' Email rows (`wam-row.eml-row`) are neither the
  phone row nor on `phonerow-baseline.json`. Held here until it ships.
- 2026-12-01, found by the Cash flow release's affected run and failing the
  same on `main` (3bf3704), in code it did not touch: `supbills` (Paid this
  month reads RM 0.00 on the 1st), `reports` (Published shows 25 rows, none
  open, for the last three months), `creator` (the emails are queued:
  received to the creator, to review to finance), `smsql` (`sm_reports_period`
  refuses a row the suite seeds) and `phonerow` (the Email rows above).
  Held here until each ships.
- 2026-12-01, `glyphs` (the Christmas board's music hotfix, which does not
  touch the page): `xmas26/index.html` (#1692) draws its undo, clear and
  other marks as inline SVG that are not exact copies of the set's glyphs
  (lines 20, 33, 66, 69, 105). Fixed in the board's round 3, which edits
  that page.
- 2026-12-01, found by VOICE WRAP-UP's affected run and failing the same on
  `main` (35db941), in code it did not touch: `mailfn` (every browser-called
  function takes its CORS from `_shared/cors.ts`: 25 now, the suite expects
  24; the Christmas board's function joined, the count not raised) and
  `outstationsql` (the month turns at Malaysia's midnight: `#OS261204`,
  `#OS270101`, `#OS270102`, a date fault on the month's turn). Held here
  until each ships.
- 2026-12-02 (MYT), `segkind` (found by `affected.js --run` on
  `claude/xmas-unslop`, which touches only `xmas26/`; failing the same on
  `main` e3400f0): it crashes at its console walk with `window.__signIn is
  not a function` after its file checks pass, so the stand-in's sign-in
  hook is not reaching the page. Held here until it ships.
- 2026-12-01, `reports` (the PDF head and foot release, which does not
  touch it): on main `35db941` Reports' Published shows 25 rows where the
  walk wants the last three months (the seeds are November's; the month
  turned). Held here until it ships.
- 2026-12-02, `outstationsql` (the Analytics switch release, which does not
  touch it): on main `150b6f4` "the month turns at Malaysia's midnight,
  each month counting from 01" reads `#OS261204|#OS270101|#OS270102` (the
  seeded December trip counts from 04, likely the date the suite runs on).
  Held here until it ships.
- 2026-12-02, `xmashost` (the host layout hotfix, which does not touch
  Find): "1280: Find #0012 reads on until it is loaded, then shows it"
  failed once by hand and passed in the gate and the next run; its 8-second
  wait for `.is-found` is the likely cause. Held here until it ships.
- 2026-12-02, `affected.js --run` on `claude/document-templates` (the
  release touches neither): `outstationsql` "the month turns at Malaysia's
  midnight" reads `#OS261204` where it wants `#OS261201` (trips the suite
  made earlier this month took 01 to 03 now the calendar reads December);
  `phonerow` "messages: every list row is the phone row" names
  `wam-row.eml-row` (Messages' Email log). Held here until each ships.
- 2026-12-02, `affected.js --run` on `claude/document-templates`, after main
  `abd126b` merged in (the release touches no edge function or supplier
  bill): `mailfn` "every browser-called function takes its CORS from
  _shared/cors.ts (25)"; `supbills` "the tallies read owed, overdue, due in 7
  days and paid this month" (Due in 7 days and Paid this month read RM 0.00
  in December's calendar). Held here until each ships.
- 2026-12-02, `weight` on `claude/document-templates` with main `abd126b`
  merged in (the release adds nothing /careers/ loads): careers 0.2 KB over
  its budget, after the voice screening's expired words (#1707). Held here
  until it ships.
- 2026-12-02, `affected.js --run` on `claude/outstation-remind-repeat` (the
  release touches no creator email): `creator` "the emails are queued:
  received to the creator, to review to finance" fails on portal main
  16fe792 with the tests repository's main exactly as on the branch. Held
  here until it ships.
- 2026-12-02 (MYT), `affected.js --run` on `claude/team-passkeys` (4c0b1ce), each also failing on main fb0820a1, which the release does not touch: `phonerow` ("messages: every list row is the phone row, or a kind on the baseline": `wam-row.eml-row`, the Email log's row); `outstationsql` (as logged 2026-12-01). Held here until each ships.
- 2026-12-02 (MYT), `affected.js --run` on `claude/app-shell` (5d92988), each failing the same alone on main 7a6313e, which the release does not touch: `phonerow` (as logged above); `reports` ("Published shows only the last three months": the suite seeds months up to August 2026, so on 2 December none of the last three has a report, 0 open); `demo` ("demo/engine.js is the stand-in of today", as logged 2026-11-27 and 2026-11-28). Held here until each ships.
- 2026-12-05 (MYT), `affected.js --run` on `claude/document-templates-signing` (08b876bc), in code the release does not touch: `xmashost` ("1280: the grid reads 60, then the rest near the end") failed under the full run's load and passes alone; `quoteconfirmsql` (`id_formats_list` and `id_format_set` read against DOCUMENT TEMPLATES when PAYMENTS AT /POS restated them after; the suite now reads the later band, mended in this release). `xmashost` held here until its timing is fixed. It failed again on 595ba33a under the full run's load, on another check ("1280: Find #0012 reads on until it is loaded, then shows it"), every other of the run's 180 suites passing.
- 2026-12-05, `demo` (Company assets 1b, which adds two Settings rows and
  no load path): at 390 `s=settings` read Settings could not be loaded
  while the release's 163 suites ran, and passed alone at once; likely the
  same load-time cause as the Analytics entry above. Held here until it
  ships.
- 2026-12-06 (MYT), on `claude/scan-every-code` (f146eb7, which adds one Agency profile row and touches no template): `settings` timed out waiting for `#setList [data-a="tpl-ai-prompt"]` once, while the agency suites ran beside it, and passed on the next run on this branch and on main 1c8b14c; the same load-time cause as the `demo` entry above. Held here until it ships.
- 2026-12-06 (MYT), the affected run on `claude/gate-fixes-1206`, in code the release does not touch (#1766's email previews, `mail-preview`), each of the first three failing the same on main 03ec108: `mailfn` ("every browser-called function takes its CORS from _shared/cors.ts": `mail-preview`), `contentguard` and so `guardself` ("Edge-function literal of 12+ words": `supabase/functions/mail-preview/index.ts` 0 → 1), `payanfn` ("nothing is written to Bukku by the history", its end marker `const money` gone with #1766: the suite fixed, shipping with this release); and, not yet run alone on main, `docmail` ("no page errors": Chrome's "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed", the preview frame) and `overdue` ("Send invoice opens the review sheet on that invoice alone, in the invoice's own words", the review sheet #1766 redrew). Held here until each ships.
- 2026-12-06 (MYT), `affected.js --run` on `claude/preview-before-send`, failing the same alone on main 915d54e, which the release does not touch: `payanfn` ("nothing is written to Bukku by the history") (`payanfn` and `possql`, logged here too, ships with `claude/gate-fixes-1206`). Held here until each ships.
- 2026-12-06 (MYT), `affected.js --run` on `claude/preview-before-send`, failing the same alone on main 915d54e, which the release does not touch: `payanfn` ("nothing is written to Bukku by the history"); `possql` ("the migration runs twice on the database it built": `id_formats_kind_check` violated). Held here until each ships.
- 2026-12-06, `contentguard`, `guardself`, `mailfn` (found running the access-by-level release, which touches no edge function): `supabase/functions/mail-preview/index.ts` (#1766) holds an edge-function literal of 12 or more words (contentguard 0 → 1) and takes its CORS outside `_shared/cors.ts` (mailfn, every browser-called function). Held here until the email renderer's next release fixes it.
- 2026-12-06 (MYT), `affected.js --run` on `claude/preview-before-send`, each failing the same alone on main 915d54e, which the release does not touch: `contentguard` and `guardself` ("Edge-function literal of 12+ words: supabase/functions/mail-preview/index.ts 0 → 1", #1766's sample list); `mailfn` ("every browser-called function takes its CORS from _shared/cors.ts (28)"); `payanfn` ("nothing is written to Bukku by the history"); `possql` ("the migration runs twice on the database it built": `id_formats_kind_check` violated). Held here until each ships.
- 2026-12-06 (MYT), `affected.js --run` on `claude/settings-train` (73ec45c), each failing the same alone on main 2ecff32, which the release does not touch: `contentguard` and `guardself` ("Edge-function literal of 12+ words: supabase/functions/mail-preview/index.ts 0 → 1"), `mailfn` ("every browser-called function takes its CORS from _shared/cors.ts (28)"), both from ONE EMAIL RENDERER's `mail-preview`. `demo` at 390 read Documents could not be loaded under the run's load and passed alone at once (the load-time cause above). Held here until each ships.
- 2026-12-07 (MYT), `weight` (tone sweep 10's database words release, main 01979eb merged in): the console reads 1405.1 KB against its 1402.9 KB budget, 2.2 KB over, from main's Settings in seven pages (#1770) and Needs you today (#1777), which raised no budget; this release makes the console 15 bytes lighter compressed. Not raised here: the release that grew it states its reason. Held here until it ships.
- 2026-12-07 (MYT), `possql` (tone sweep 10's client words, main 4576e5d merged in): "the migration runs twice on the database it built" fails: re-running `2026-12-04-pos-payments.sql` over the whole schema meets `id_formats_kind_check`, which the later Company assets bands widened past the kinds that file's constraint names. The release touches neither file. Held here until it ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/tone-sweep-10-client` (main 4576e5d merged in): `docs` opens `settings&tab=documents` and waits for `#setList [data-a="types"]`, which Settings in seven pages (#1770) moved; the release touches no Settings file. `countrysql` ("no zone on the profile refuses, never a silent UTC day") failed once inside the full run and passes alone, on this branch and on main 4576e5d: a check that depends on the load, its cause to be found, never re-run until it passes. Held here until each ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/creators-train-1207` (a tab's label in `admin/index.html` alone): `contentguard` and `guardself` ("JS literal of 20+ words: js/pos.js 0 → 1", from #1778's /pos payment methods on main 317437c). Held here until the /pos release that fixes it ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/documents-train-1207`, failing the same alone on main 0da15a5, which the release does not touch: `docs` ("--- document types ---": `#setList [data-a="types"]` never drawn, 30s timeout; Settings' Document types row since the Settings and Templates releases). Also `contentguard` and `guardself` on `js/pos.js` (above). Held here until each ships.
- 2026-12-06, `guardself` (found gating #1784, which touches neither file): contentguard reads a new JS literal of 20 or more words in `js/pos.js` (0 → 1), so the guard's own self-test fails on main as it stands. Its words go to a template or the line is shortened; held here until it ships.
- 2026-12-07 (MYT), the affected run on `claude/auto-sends-noreply` after main ffab502 merged in, in code the release does not touch: `whatsapp` ("Settings offers WhatsApp templates under Templates, WhatsApp to a colleague who sets them", the Settings in seven pages release); `contentguard` and `guardself` on `js/pos.js` (above). Held here until each ships.
- 2026-12-07 (MYT), `teamrec` (found by the settings sweep's release 1 affected run, which touches no Team pane): "an admin reads every pane" reads Overview|Work|Personnel|Onboarding|Documents|Health, no Performance tab, failing the same alone on main 140bd52. Held here until it ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/letter-rich-text` after main a358d19 merged in, in code the release does not touch: `demo` ("demo/engine.js is not the stand-in of today": tests main's stand-in moved past the portal's `demo/engine.js`; fails the same on a clean checkout of main, fixed by `node tests/demo-build.js` and committing the engine) and `fit` ("messages: words stay inside their boxes from 1440 to 900": the Email log's `.wam-sep` in `small.wam-parts` clips 16px at 900, the longer automatic-send names of #1788 in `js/whatsapp.js`).
- 2026-12-07 (MYT), `adminparts` (found by the settings sweep's release 2 affected run, which touches no Settings layout): "with AI usage, Page availability, Business figures, Document types and Task numbering" waits for `#setList .stg-go[data-g="usage"]`, a group key from before Settings in seven pages; `teamrec` now also times out filling `#ndOwn [data-own="letter"]`, the box the rich-text letter release hid. Both fail the same alone on main 5e6e122. Held here until each ships.
- 2026-12-07 (MYT), the affected run on `claude/auto-sends-noreply` after main ffab502 merged in, in code the release does not touch: `idguard` (".slug = p_…: schema.sql team_member_place(uuid, text, text, text) 0 → 1", #1781's `2026-12-06-access-grid-edit.sql`); `whatsapp` ("Settings offers WhatsApp templates under Templates, WhatsApp to a colleague who sets them", the Settings in seven pages release); `contentguard` and `guardself` on `js/pos.js` (above). Held here until each ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/console-plain-act` (console message words alone), each failing the same alone on main 7702a63: `teamrec` ("an admin reads every pane"), `whatsapp` ("Settings offers WhatsApp templates under Templates, WhatsApp"), `caption` ("Edit prices asks Applies from…", "a price saved from today is filed and read back") and `demo` ("demo/engine.js is not the stand-in of today": `node tests/demo-build.js`); `docs`, `contentguard` and `guardself` as logged above.
- 2026-12-07 (MYT), `work` run by hand at 23:30 MYT on `claude/console-plain-act`: "a new meeting opens on the next free half hour…" and "the time is a select of quarter hours from 8:00am to 10:00pm…" fail after the day's last slot (10:00pm) and pass earlier the same day (the affected run at 20:50). The suite reads the real clock; its cause is in the suite, not the page.
- 2026-12-07 (MYT), `lettersql` (found by release 4 B3's affected run): "the suite ran" stops on a psql error read as JSON after "a letter issued before keeps the figures it was issued at"; fails the same alone on main 8554aca. Held here until it ships.
- 2026-12-07 (MYT), `affected.js --run` on `claude/quote-line-edit-acts` (`js/quotes.js`, one `css/console.css` rule), in code the release does not touch: `contentguard` and `guardself` on `js/pos.js` (failing the same alone on main 240bb31), `demo` (engine behind the stand-in) and `fit` (`.wam-sep` at 900), all as logged above. Held here until each ships.
