<!-- triggers: js/handbook.js -->
# Handbook (`js/handbook.js`, `?s=handbook`)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-17 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- A mark at the rail's foot before Settings' (`#handbookOpen`, in More on a
  phone; 2026-11-11), never a section of the rail. The company's internal files: Employee Handbook, SOPs, Policies, Templates
  and forms, Other (`handbook_docs`, `handbook_versions`,
  `2026-10-01-handbook.sql`). Every colleague reads (`is_team()`); `team.handbook`
  alone adds, edits, versions, archives and deletes (`handbook_save`,
  `handbook_add_version`, `handbook_archive`, `handbook_delete`, each
  `allowed('admin')` and filed `handbook.*`).
- Required reading (`2026-11-11-handbook-acknowledged.sql`; the user,
  2026-11-11: read and agreed before anything else opens): an admin marks a
  file required from its ⋯ (Mark required / Mark optional,
  `handbook_required_set`, filed `handbook.edited` Required reading: Off →
  On); every active colleague but an admin and the system account opens
  each required file's current version (`handbook_opened`) and
  acknowledges it (`handbook_ack`, `not-opened` before), kept in
  `handbook_reads` (RLS on, no policy, no grant); a new version asks again.
  `handbook_due()` is read beside `me()`, and while it holds anything the
  console holds the colleague on the Handbook's onboarding (`body.hb-gate`:
  the rail's sections, its foot's marks, search, its keys, the bell and the
  tab bar away; a read of it that fails holds the gate with Unable to load
  and Try again, never opening the portal; audit 2026-11-11;
  `#hbGate`, the Handbook's bar and list hidden): Welcome to ADspace, {first
  name}, n of N acknowledged over a track, a step a file (Open, then
  Acknowledge), then Every file is acknowledged with Continue onto the
  first section held. The ⋯'s Show who acknowledged lists each colleague against
  the current version (`handbook_acks`). The gate is the page's; the
  database refuses no read to a colleague with a file due, and Opened is
  the page's word that it asked for the file's link.
- A file's Department (`#hbAudPick`; DEPARTMENTS BY ID, 2026-12-08) is
  All departments or one department from the one list, by its id
  (`handbook_docs.department_id`, `handbook_audience_set` at
  `team.handbook` Work, `bad-department`, filed `handbook.edited`
  Department: All departments → {department}); its row reads For {department}. A
  required file for one department asks its colleagues alone
  (`handbook_due`, `handbook_acks`); every colleague still reads it.
- A file lives in the private Supabase Storage bucket `handbook` (50 MB a
  file), never in S3 or behind the CDN, at `{doc id}/{time}-{name}`. It is
  opened only through a signed link of 60 seconds made at the press
  (`createSignedUrl`), the tab opened before the link returns; nothing
  stores an address to a file. The bucket reads at `is_team()`, writes and
  removes at admin.
- A file is never overwritten: New version adds an object and a row, and
  Versions opens every earlier one. A document may be a link (https only)
  instead of a file.
- Archive (asks) hides a file from everyone but an admin; Restore never
  asks. Delete takes the title typed back, removes the rows, then the
  files (`paths` returned by `handbook_delete`).
- A colleague who is not an admin sees no Add file, no archived file, and
  a ⋯ only where there are Versions.
- Public holidays, read only (`#hbHolSheet`, 2026-12-01): `#hbHolOpen` on
  the Handbook's bar and `[data-cal="hols"]` on My Work's calendar bar
  (`ADspaceHandbook.holidays`) open every colleague's list of this year and
  the next, Year as a segment, Date · Day · Holiday (`.ind-row.is-hol.is-holread`),
  the next one a grey Next tag and a day gone by mute; read through
  `public_holidays_between` alone, nothing written. Edit in Settings
  (`team.settings`) goes to Settings › Office on its row; editing stays there.
- Download (`#hbHolPdf`, English or 中文 by `#hbHolLang`) draws the year
  shown as a PDF in the browser, never stored, on ALP (`templateOf('holidays')`):
  List of public holidays {year} over a hairline, the rows numbered,
  consecutive days of one holiday (its name without the bracket) a row,
  the days observed counted, then the note `hr.holidays.note` (Settings ›
  Templates, hr-document) with Leave notice (`leave_notice_days`, Settings ›
  Office). It replaced the old typed document (2026-12-01).
- A current PDF's or text file's words are kept for the Assistant
  (`handbook_texts`, read at `is_team()` as `handbook_versions`, written by
  `handbook_text_set` at `team.handbook` Work alone; QR, 2026-12-08): read in
  an admin's browser after each load (`fillTexts`: a new version as it is
  added, every earlier file on the first visit; once a visit, one file at a
  time, a failure silent and left to the title and summary), a PDF through
  `ADspaceDocs.pdfText`, the viewer's own pinned pdf.js.
