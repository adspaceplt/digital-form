# Client-Facing CRM Portal Engineering and Design Standard

This file is the standing instruction set for all work on this project. Follow it before planning, coding, reviewing, or declaring a task complete.

> **How this sits with the other two files.** `CLAUDE.md` and `DESIGN.md` record what this portal has already decided and why, usually because something was got wrong once. This file is the general standard. Section 2 settles any conflict: documented product behaviour (priority 3) beats this standard (priority 4). Where the two genuinely differ, the difference is recorded in Project Memory at the foot of this file rather than left for somebody to trip over.

Sections 1 and 3 to 23 (the general standard: the working method, planning, workflow correctness, interface states, design, responsive, accessibility, engineering, testing, visual QA, regression control, the completion gate and the final report) are in `docs/rules/standard.md`: read it whole when planning a non-trivial task and before the final report.

## 2. Instruction Priority

When instructions conflict, use this order:

1. Security, privacy, authorization, and data integrity
2. Explicit user requirements and acceptance criteria
3. Existing product behavior that is intentionally documented
4. This project standard
5. Local implementation convenience

Never weaken security, permissions, data correctness, or accessibility to obtain a cleaner visual result.

## 24. Project Memory

Verified, durable facts only. The dated history of every decision (formerly
this section) is in `docs/DECISIONS.md` Part 2, and new entries go in its Part
3. Engine rules are in `CLAUDE.md`, and design rules are in `DESIGN.md`. This
section holds only what is true of the project as a whole.

### Departures from this standard
- **Spacing** stops at 32 (4, 8, 12, 16, 24, 32). 40, 64 and 104 are editorial
  rhythms; in a dense console they read as a missing section. The front door
  alone is editorial and takes its own steps (`DESIGN.md`).
- **Body text** is 14px in the console, which is an operational tool read all
  day (§9 allows it). The four client-facing pages take 16px
  (`:root[data-face="client"]`).
- **Viewport matrix**: `uxaudit` walks every state at 1280 and 390, and the
  console in both themes. `tests/matrix.js` adds 320, 768, 1024 and 1440,
  the iPhone Duo's three screens, 200% browser zoom at 1280 and 1440, and a
  keyboard pass through every dialog. 375 is not measured on its own (320
  and 390 hold both sides of it; 2026-10-18, to keep the daily gate short).

### Open security findings
- The whole-portal audit of 2026-12-10 (2bed043): none open; every High,
  Medium and Low is fixed and merged. Its follow-up pass is closed by Key
  tries 2, Dependencies 1 and 2, Sign-out 2, Audit follow-up tidy and
  Keys and libraries (2026-12-11). Left with QR: the links Worker's key
  set to the publishable key in Cloudflare, then the legacy anon and
  service_role keys and the legacy JWT secret turned off in the
  dashboard. The details live in
  QR's private report alone.
- What every audit found and closed (2026-09-27, 2026-10-10,
  2026-10-16 and its second batch, 2026-11-07 and its 2026-11-09 run, the
  client portal's sign-in hunt of 2026-11-24, 2026-12-10), and what the user declined
  (2026-10-16: 6, 15, most of 20, and any change to the root pages):
  `docs/rules/security-findings.md`.
- Left with the owner: GoTrue answers an unknown address differently from a
  known one when called directly (captcha per probe; the portal's own pages
  ask the code through `portal-login`, which answers every address alike,
  2026-12-10), and the email code's length and expiry are dashboard
  settings. Held: the S3 lifecycle rule's storage-class half.

### Accepted known issues
- The letterhead is drawn on page 1 and on pages the services table spills
  onto, but not on pages created by other overflow. Cosmetic; changing it
  moves every letter's layout budget.
- No real screen-reader pass has been done. Keyboard, focus, names and dialogs
  are automated (`uxaudit`, `matrix`).
- Safari cannot run in the sandbox, so iPhone-only fixes (the phone mark, the
  status bar colour) are confirmed by the user.
- A Revert back into a review stage counts as a new round, because rounds are
  counted from the moves into that stage.

### Logged defects
Found by a test in code a release did not touch: `docs/rules/logged-defects.md` (held there until each ships).
### Not built, or waiting on the user
- Linking sections: on hold (the user, 2026-11-26) are Outstation → My
  Work and claims, Meta reports → Analytics, and the closed loop below.
  Built: quotation → Bukku invoices (`quotation_invoices`,
  `quotation_invoice_link`), and the four approved on 2026-11-27, Content
  Review → My Work, creator booking → Bukku bill, client feedback →
  Performance and the Dashboard, Short Links → client record
  (`docs/MAP.md` §B).
- The restructure (`docs/MAP.md` §G, approved 2026-11-27): release 0, the
  three guards, and release 4, foreign keys on single-target ids, are
  built; release 5, the month as the chain's hub, is built; release 6,
  the agency profile, is live; release 7, its page side,
  and release 8, the server's agency values, are built on their draft PRs;
  release 18, the country on the profile, is built (its queue in HANDOVER.md);
  the rest are open, in the map's order.
- Open at the handover of 2026-11-25 (the user moves to another account;
  a session opening here picks these up, oldest first, before new work):
  1. Tone sweep 9's findings (#1434 to #1461, every word on the 51
     files they touched, read by three fresh readers): fixed on branch
     `claude/tone-sweep-9-fixes`, merged as their own release. View quote and
     the copy review's wider reading are merged.
  2. The day's full gate on main (`bash tests/snap.sh all`, two-hour
     limit) after item 1 merges; its findings are the next batch.
  3. Waiting on the user's hand: rotate the Bukku token, then update the
     `BUKKU_TOKEN` Supabase secret.
  4. The Activity record's quotation sessions: a city on a live
     quotation link's visit is still to be seen once.
- Platforms, one list (audit release 5, 2026-12-08; 5b, 2026-12-09): built; every page, edge function and the catalogue read it by key, `campaign_options.platforms` dropped for its rows.
- Voice screening for candidates: release 1 (tables, the three functions,
  the console's part, the sets, Usage and plan), release 2 (the candidate's
  /careers/ screens, `js/voice.js`, the screening email,
  `2026-11-29-voice-candidate.sql`, #1646) and release 2b (free-standing
  sets, the set chosen at Send, HR's notices, #1647) are live (2026-11-29);
  their follow-up (glyphs, Complete by, the written answers' time, later
  rounds, the name check, initiative and engagement,
  `2026-11-29-voice-due-and-written-limit.sql`) is built on its draft PR,
  waiting on the user's go; the optional scorecard link (a set referencing
  a scorecard, a question a criterion, an advisory line on the scorecard)
  is built (`2026-12-09-voice-scorecard-link.sql`). The reminder, the closed email and the
  request reference in every candidate email
  (`2026-11-30-voice-reminders.sql`, #1653) are live. Release 3 (recording
  by consent, declining it, retry in place of written answers on a
  technical fault, HR's summary; `2026-11-30-voice-recording.sql`) is
  approved (30 Nov); recording stays off until the S3 rule, the agent's
  Privacy settings and consent version 4 published (docs/VOICE-SETUP.md
  §0b). Waiting on the user: the agent set as
  `docs/VOICE-SETUP.md` says (every override off, Zero Retention Mode on),
  the three secrets and the Agent ID.
- Modules and plan limits (multi-company release 2, 2026-11-30): built and
  recorded; the server side (release 3 part C: the Assistant's tools, a
  colleague's own pages, the Handbook, the edge functions) is built.
  Enforcing the limits is the next release; public and client pages'
  functions still answer while their module is off (the user's call).
- New-company setup (multi-company release 4, 2026-11-30): built (`tools/new-company/`, `docs/NEW-COMPANY-SETUP.md`). Open: applying each release's migrations to every copy (by hand, per copy, today).
- The Christmas 2026 draw board (`xmas26/`, schema `xmas2026`, function `xmas2026`, short link `hi.adspace.me/xmas26`): built for Fri 4 Dec 2026 and removed whole about a month later on the user's word, every part listed in `xmas26/TEARDOWN.md`.
- Document templates, signing (2026-12-05): built. Today's client and HR letter types issue from their templates (LETTERS ON TEMPLATES, 2026-12-05); the Supplier Service Agreement, the Employment Offer and Contract keep their own drawings. Every PDF already draws its head and foot with the one pen. Our own signature is a signing space, not an image a colleague keeps.
- Company assets (Team › Assets, My records › Assets; the user, 2026-12-05): releases 1, 1b (shared equipment by QR sheet, `/scan/`) and 2 (damage, decisions, deductions, repairs, disposal, yearly check) built (`docs/rules/assets.md`); plan in `docs/ASSETS-PLAN.md`.
- A payment page, /pos (the user, 2026-12-04): built (`docs/rules/payments.md`). Waiting on the live sandbox check: one link paid with HitPay's test card, read Paid, its Bukku draft and receipt; then live mode and one RM1 FPX payment refunded. Not built: Tap to Pay (HitPay's own app), a number pad of the page's own (a phone's decimal keypad stands in).
- Access by department and level (QR, 2026-12-06; #1768): releases 1 (the
  grid's data) and 2 (Team › Access: the grid, a colleague's place,
  exceptions, Reports to) built, and 4 `campaigns.rate` (the client's price
  on a booking, Billing and invoices; access release C), and 3 View as {name}
  (read only, 2026-12-10) and 5 the `can_*` columns dropped (2026-12-10;
  `clients.reports` and `perf_people.department` went earlier); the empty
  Intern and Team groups were retired by the roles release (9 Dec). Done.
- Overdue reminders on WhatsApp: built (2026-12-08, `docs/rules/messages.md`);
  waiting on QR to submit `invoice_payment_overdue` in WhatsApp Manager
  (`docs/WHATSAPP-SETUP.md`) and choose it in Settings once Meta approves.
- A supplier's approval email sent by itself on Approve: held until the
  portal's flows are settled; Approve asks
  and the sheet sends at its Send.
- The closed loop, from quotation to report: held until the team has
  worked in the portal past its first month. To build
  then: a signed quotation is Activated, each plan or package one service
  line over its period; content months made within that period (and
  refused outside it, an admin excepted); a monthly report opened only once
  the month's work is posted. Until then the links stay soft: New month
  warns No service line and refuses nothing, and a report needs its month
  and planned content alone (`docs/rules/services.md`, `docs/rules/reports.md`).
- S3 (`docs/S3-STORAGE.md`), built 2026-09-28. The daily report
  (`s3-sweep`, 03:17 MYT) is deployed and scheduled, and nothing is ever
  deleted. The user's part is done (2026-10-12: the
  sweeper's list-only policy, the old upload key retired, the lifecycle
  rule's housekeeping half). Held: the storage-class half, until storage
  nears 100 GB or the Free Tier ends.
- Documents:
  - Expiring links: built for a campaign's invoice PDF (`sign-download`,
    five minutes, 2026-10-02), on since 2026-10-03
    (`docs/S3-STORAGE.md` §5 done). Letters are never stored (redrawn on
    Download); each published version of a report keeps its PDF as it went
    out, read back only through `sign-download`. Content Review media and creator drafts open only with
    the media pass (`media-pass`, twelve hours, 2026-10-03), carried by the
    pages since 2026-10-03; required by CloudFront since 2026-10-09
    (`docs/S3-STORAGE.md` §6b done by the user).
- Access: client scope (built 2026-10-03) leaves the Activity record
  unscoped, so a group seeing its own clients only holds no Activity access
  (refused by the Team panel and the database, 2026-10-10).
- Console search (`js/search.js`, built 2026-09-28) reads names, codes,
  references, task briefs and remarks and call notes; not a document's
  body.
- Performance rewards are worked out and confirmed in the portal; the
  payment itself is made outside it.
- A flat, edge-to-edge register without a bounded panel would be a
  portal-wide decision. It has not been made.
- Growth: a private My growth page (approved first
  time, revision rounds, quality check first time, on time, by format,
  shared only by the member) and a monthly AI read of a colleague's own
  client change notes are held until about December 2026, once My Work
  holds two to three months of real work (on 2026-10-04 it held one task).
  An AI check before AQC review is dropped (AQC review happens on
  WhatsApp); Wins and client words on an internal board are not wanted;
  Want to try is kept in view.
- Business figures: every figure the user chose is a setting
  (follow-up limits, SST, term percentages, report deadline, grade bands,
  breach points and cap, dispute window). Left in the words on purpose:
  the taxes Meta charges on an ad account, printed in the ads report (WHT,
  SST, DCC, GST: statutory, not ours); the scorecard and department
  criteria maxima (the form's shape). The Creators List price bands stay
  fixed.
- Backups: the Supabase project is on the Free plan, which
  keeps none; the nightly encrypted dump to `private/backups/db/` stands in
  (`workers/db-backup/README.md`), running since 2026-10-11 (the owner's
  key and secrets set; the first scheduled run succeeded), its Supabase CLI
  pinned (2.121.0, 2026-10-17). Not covered: Handbook files in Supabase
  Storage. Bucket versioning on the backups: turned on by the user, so a dump overwritten or removed is kept.
  A restore rehearsal from a dump into a scratch project: kept for later
  (KIV, the user, 2026-10-19).
  Each dump expires 90 days after it is made (S3 rule `backups-expire` on
  `private/backups/db/`, set by the user 2026-10-18, PDPA), since it keeps
  the personal data the database has since cleared (`privacy_retention`);
  an Object Lock added later must hold a dump for less than 90 days.
- Retention (2026-10-18, Team audit 12, PDPA 2010): health check-ins are
  kept 24 months and a leaver's health data 6 months after they left
  (removed, expired or set inactive: `inactive_at`, 2026-11-25), each
  a Business setting the monthly `privacy_retention` reads; WhatsApp
  messages' personal fields 12 months; a caller's address against a link's
  passcode 30 days after it was last used (audit 2026-10-18, item 14), and
  against /verify/ 30 days after its hour began; where a
  colleague copied a quotation's link 30 days after the copy;
  an account's last sign-in (`signin_last`: the latest and the one before
  it alone, replaced at each sign-in, removed with the login; 2026-11-29);
  the Activity record by kind, a routine entry 3 months and an important
  one 3 years, and the scheduled jobs' history 7 days, each a setting
  (Activity history, 2026-11-28).
- Not started without the user:
  - the UX brief's batch 2 (colour, 16px fields, toasts, a floating button,
    icon and font changes);
  - onboarding organised around the team's procedures.
