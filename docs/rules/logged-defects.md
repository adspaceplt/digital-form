<!-- triggers: tests/ -->
# Logged defects (STANDARD.md §24)

Moved whole from `STANDARD.md` §24, which keeps a one-line pointer here. Read when a suite fails in code a release did not touch, and add the entry here.

Found by a test in code a release did not touch; fixed in the next release
and removed here when it ships (`CLAUDE.md` §1).

On 2026-12-09 (MYT) the cleanup sweep ran every suite logged here on main
9c2d15c: 36 of 40 passed (the schema re-run, platforms, CORS, guards,
weight, month-turn and Settings entries all fixed by then), and the four
left (`adminparts`, `depts`, `work`, `xmashost`) were fixed at their cause
(`xmashost` a race in the draw board's Find, `xmas26/host.js`). What stays
below was seen only under a full run's load or at one hour of the day, so a
single quiet run cannot clear it; the day's full gate reads each again.

- Load-time stalls, each passing alone at once: `demo` at 390 reading
  Analytics, Settings, Documents or Handbook could not be loaded (2026-11-21
  to 2026-12-08); `crm` "the Clients list's Last seen" and "a written next
  action still wins" (2026-11-24, 2026-11-27); `hiringsql` "an interview
  never moved is refused the time-changed email" (2026-11-25); `quotes` at
  390 after the outside-Contacts code check (2026-11-25); `outstationsql`
  the second photo on a stop (2026-11-25); `reports` a `.skel` left after the
  role switch (2026-11-28); `countrysql` "no zone on the profile refuses"
  (2026-12-07); `savename` `#signCode` not visible (2026-12-07); `settings`
  `#setList [data-a="tpl-ai-prompt"]` (2026-12-06). Each cause (a wait the
  page outruns under load) is to be found.
- 2026-12-07 (MYT), `work` run at 23:30 MYT: "a new meeting opens on the
  next free half hour…" and "the time is a select of quarter hours from
  8:00am to 10:00pm…" fail after the day's last slot (10:00pm) and pass
  earlier the same day. The suite reads the real clock; its cause is in the
  suite, not the page.
- Found reading code (audit 2 release 12c, 2026-12-10), no suite yet: a work order whose person in charge has left cannot be saved again. `js/workorders.js` still offers the former lead in the list, and `work_order_save` refuses a lead who is not active (`bad-lead`). To fix with the live-copy release that reads `work_orders.lead_name` from the colleague's row.
- 2026-12-10, `levels`, found by the Bukku links release: "it runs twice, seeding 30 days once" and the 30-day sign-out checks fail on main since #1882; the suite's cut-down `job_beats` holds no `partly` column, which `job_beat` now writes. Its cause is in the suite's fixture, not the schema.
- 2026-12-10 (MYT), `ops` (Security mediums C's run, and again on main at
  7c8605a): "a post with only its post date is made…" and "a date typed
  stands…" answer `no-tasks`; a later run of the same commit passed both.
  Not reached by that release (it touches no My Work function); its cause,
  a run-order or clock dependence in the suite or the post's template, is to
  be found.
- 2026-12-10 (MYT), `levels` (Security mediums D's run, on main's
  fc8c2db merged): "it runs twice, seeding 30 days once" fails, the
  sign-out job's run meeting a `job_beats` without `partly` and no
  three-argument `job_beat`. Brought by the nightly Bukku retry (#1882),
  which this release does not touch; the suite's replay of the older band
  is to be brought up to that release.
- 2026-12-11 (MYT), `newcompanysql`, `agencytracesql` (r15.2's run, and again on main at 1016761): a new company's database now stops earlier, at `column x.body_en does not exist` (a statement after DOCUMENT TYPE WORDING COLUMNS DROPPED, r14.1, still names a dropped `doc_types` column on a first run). Not reached by r15.2.
- 2026-12-10 (MYT), `newcompanysql`, `agencytracesql`, `idguard`, `guardself` (invoice emails release 13.2's run, and again on main at b277a7b): a new company's database fails at `relation "auth.sessions" does not exist` (the push band's trigger on `auth.sessions`, #1887, needs a first-run guard), and idguard counts `push_subscriptions.session_id` as a new uuid column with no reference (a key to `auth.sessions`, or its comment as a polymorphic or external id). Brought by #1887, which 13.2 does not touch.
- 2026-12-10 (MYT), `affected.js --run` on `claude/daily-reminder-fields` (the release changes only the email editor's field lookup in `js/mailtpl.js`), the suites at tests c11b58b against main 406cc05: `settings` (Settings' page layout: Clients and Creators rows, seven pages, `numbers` row never drawn), `suppliers`, `whatsapp` and `overdue` (a Settings row click timing out) fail the same on main without the change; `guardself` and `idguard` (`department_save` lower(name), three uuid columns with no references), `policies` (`campaign_option_platforms`, `handbook_texts`), `sql` and `auditfix` (the platforms band), `voicesql` (`2026-12-09-voice-scorecard-link.sql` not on main), `sendguard` (`js/crm.js fbUrl`), `payanfn` and `words` (`js/notice.js:33`, `js/team.js:119`, `:1290`) read schema, copy or files the change does not touch: the suites ahead of main. The change's own checks live in `mailfields` (passes). Held here until each ships.
- 2026-12-10 (MYT), `weight` (Security mediums B's run, its client pages equal to main at 5d539c6): content review is 0.1 KB and video scripts 0.2 KB over their budgets and the creator page at its own; a client page's script grew on main past its budget without the budget's reason. Not reached by that release (no script a client page loads).
- 2026-12-10 (MYT), `weight` (security lows I's run, and again on main at d43268c): thirteen pages over their byte budget by 0.0 to 0.2 KB (console, content review, creator page, video scripts, quotation, details form, supplier form, verify, namecard, careers, feedback, payments, scan), from the day's earlier merges; security lows I leaves every page it reaches at or under main's weight.
- 2026-12-10 (MYT), `confirmonce` (Security lows H's run, and again on main at fc8be83): "the old selection path section is the migration, byte for byte" fails; the suite reads a band a later release restated. Not reached by Security lows H.
- 2026-12-10 (MYT), `sendpreview` (Security lows H's run, and again on main at fc8be83): supplier-mail's load fails at `Cannot find module '/tmp/_shared/caller.ts'`; the suite's loader does not copy the shared file Access and sign-in holds (#1896) added. Not reached by Security lows H (its hiring-mail cases pass).
- 2026-12-10 (MYT), `weight` (Security lows H's run at main fc8be83): details form, supplier form, namecard, feedback, payments and scan sit 0.1 to 0.2 KB over their budgets, beside content review, video scripts and the creator page above; none loads a file Security lows H changed (its own pages' budgets raised with their reason).
- 2026-12-10 (MYT), `quotelinksql`, `sendpreview`, `weight` (feedback emails release 13.6's run, and again on main at fc8be83): `quotelinksql` reads a new lead's request detail as `undefined`; `sendpreview` cannot find `_shared/caller.ts` beside the function it copies; `weight` finds content review, the creator page and video scripts 0.1 KB over their budgets. Not reached by 13.6 (SQL only); for the test-repair train.
- 2026-12-10 (MYT), `ndkeep` (release 13.11's affected run): "New document 390: the fields run as the document prints them" failed once under the full run's load and passes alone on main (5810a80) and on the branch; a layout measured before the sheet settles. Not reached by 13.11 (SQL and a comment in `js/mailtpl.js`); for the test-repair train.
- 2026-12-10 (MYT), `signupseal` (Key tries 2's run, and again on main at 5810a80): sign-upload's load fails at `Cannot find module '/tmp/_shared/caller.ts'`, as `sendpreview`'s above: the suite's loader does not copy the shared file. Not reached by Key tries 2.
- 2026-12-10 (MYT), `sql` (Key tries 2's run after merging main at 85b65d0, and on main itself): `2026-11-24-tone-sweep-8.sql` reads as not held by the schema, its `update public.feedback_email_templates` naming a table #1906 dropped. Not reached by Key tries 2.
- 2026-12-10 (MYT), `idguard` and so `guardself` (`affected.js --run` on `claude/creators-card-fit`, main 253fc9e; the release touches no `supabase/` file): "A uuid column with no references: schema.sql push_subscriptions.session_id 0 → 1" and the baseline still holding a copied-name hit that is gone (15 → 14, `--write`). Held here until it ships.
- 2026-12-10 (MYT), `lowsfsql` (Audit follow-up tidy's run, and again on main at 85b65d0): "both files run twice over the schema" fails at `type "public.feedback_email_templates" does not exist`, a table #1906 dropped that the security lows F file still names. Not reached by Audit follow-up tidy.
- 2026-12-10 (MYT), `idguard`, `guardself` (Dependencies 1's run, and again on main at 368352d): "every hit removed is taken off the baseline" fails beside the `push_subscriptions.session_id` line above: a copied-name match in schema.sql left the code without leaving the baseline. Not reached by Dependencies 1 (no SQL).
- 2026-12-10 (MYT), `loop`, `signupseal` (Sign-out 2's run, and again on main at 5810a80): `loop` fails "the creator reads where to go and whom to meet" and "with no note the creator is asked to revise"; `signupseal` cannot find `_shared/caller.ts` beside sign-upload (its loader does not copy the shared file Access and sign-in holds (#1896) added, as `sendpreview` above). Not reached by Sign-out 2. `signupseal` fixed by Dependencies 2 (its loader stands in `caller.ts`).
- 2026-12-11 (MYT), `feedbackwasql` (audit 2 r14.1's run, and again on main at b901183): "the migration runs twice over the schema" and "the later band that restates it runs after it" fail on NOTICE lines read as failures, and "a message already holding the link keeps it where it was written" fails; the release touches no feedback file.
- 2026-12-11 (MYT), `securitydsql` (Dependencies 2's run, and again on main at 7286462): "Messages and Documents without HR's register read no HR signing email, nor one filed without its document" and "an admin reads every one" fail. Not reached by Dependencies 2 (no SQL).
