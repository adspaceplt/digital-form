<!-- triggers: js/hiring.js js/careers.js js/hrdocs.js js/onboard.js careers/ supabase/functions/hiring-mail supabase/functions/voice-start supabase/functions/voice-tool supabase/functions/voice-hook -->
# Hiring (`js/hiring.js`, `?s=hiring`; `careers/`, `js/careers.js`, `js/hrdocs.js`; `2026-11-16-hiring.sql`, `2026-11-17-hiring-interviews.sql`, `2026-11-17-hiring-outcomes.sql`, `2026-11-17-hiring-offers.sql`, `2026-11-20-interview-held.sql`, `2026-11-20-hiring-emails-confirmed-cancelled.sql`, `2026-11-20-hiring-before-first-hire.sql`, `2026-11-22-interview-time-pending.sql`, `2026-11-22-interview-time-changed-email.sql`, `2026-11-26-interview-missed.sql`, `hiring-mail`)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-17 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- Release H2 (HR-SPEC.md in the tests repository, the user, 2026-11-16);
  steps A to D built. Hiring is Team's tab, never a rail section (the user,
  2026-11-16: "one section for people"): `?s=team&tab=hiring`, a candidate
  opened in place (`candidate=`, its pane `ctab=`, Team's strip stepping
  away) with Back to the list, an older `?s=hiring` address opening it.
  The tab and Team are drawn at the granted part `team.hiring` (the
  grid's Hiring job at Edit or Manage, an admin's by itself, held by `team_roles_admin_guard` with
  `team.personnel`) or for a colleague holding a place on a live candidate
  (`hiring_mine()`, read beside `me()`). Search lists Candidates after Team.
- A candidate (`hiring_candidates`, `hiring_people`, `hiring_events`; RLS on,
  no policy, no grant) is added at the part alone (`hiring_add(p_values,
  p_idem)`: name, email, phone, position (a row of Settings › People › Positions by its id, `position_id`, its name the words; an offer's, a contract's and Make colleague's likewise, `hiring_doc_terms`, `hiring_make_colleague`), source, CV link; one live candidate
  an email, `taken` naming it; the same key twice one candidate), its Owner
  chosen in the sheet: the colleague adding it unless another or none is
  chosen (`hiring_add` `owner`, `bad-colleague`; the user, 29 Nov 2026:
  the portal suggests, the person decides). A colleague on a candidate sees that candidate alone
  (`hiring_role`), added with Undo where it happened (`hiring_person_set`,
  told in the bell with no candidate's name; `hiring_person_remove`).
- Who does what on a candidate (`2026-11-29-hiring-roles.sql`; the user,
  29 Nov 2026: "the Owner is built wrongly"), withheld in each function's
  payload, never only on the page (`hiringrolesql`):
  - Every admin is HR, with or without the part (the user, 29 Nov 2026:
    "all admins should also have full HR rights in Team > Hiring"): the one
    predicate is `ops_granted`'s (the admin mark or the admin group), read
    by `hiring_role` and `hiring_hr_is` alike (`hiringrolesql`).
  - Hiring at Edit (the part `team.hiring` at Work, `hiring_role` `admin`):
    Edit (`hiring_save`, over the row as read, `stale`), the link and
    Reset link (`hiring_link`; `hiring_get` `link_key`, `link_ends`), the
    decision and its email (`hiring_decide`), Close application, Remove,
    any file but the CV, and adding or removing an Owner; never an offer,
    contract, salary, the hire or onboarding.
  - HR is Hiring at Manage (`hiring_hr()`, `team.hiring` at Manage;
    `2026-12-07-hiring-full-control.sql`; QR, 2026-12-07: "leads no
    salary"): everything Edit does, and alone every offer, contract,
    salary and onboarding step and the hire. Each such function asks it
    (`hiring_role_hr` reads Edit `edit`, refused `denied`; `hiring_pay_check`,
    `onboarding_may`), `hiring_get` and `hiring_list` answer `hr`, and at
    Edit the history holds no document or hire line, the list and Waiting
    for you no offer's answer, the files no signed scan, stamp or sealed
    copy, and the bell no offer's answer or expiry (`hiring_offer_is`); the
    page draws the Offer tab, Make colleague and Onboarding at Manage alone
    (`hiringhrsql`).
  - The Owner (`owner`, the manager judging team fit): arranges the
    interviews (invite, approve, change the time, cancel, Interview
    completed, Did not attend with Offer a new time, the decision date),
    adds and removes Interviewers (Add interviewer, no role to choose), and
    recommends on their scorecard; arranges every voice screening round as
    HR does (Send, Cancel and its Undo, Email candidate; 29 Nov, 10:10pm);
    reads the email, phone and note, every score and sheet, the voice
    screening's results (never the health declaration, the name check or
    the recording)
    and the history without its
    document, link and hire lines; never an offer, salary, document or the
    link.
  - An Interviewer (`interviews`): the name, position, CV and what is
    arranged, and their own sheet and scorecard; the others' scores and
    sheets once their own scorecard is saved (`locked`, the Scores tab
    saying so); each screening round's state, dates and results always,
    scorecard saved or not (the user, 30 Nov), never the health
    declaration, the name check or the recording, read-only; the decision
    without its note;
    no email, phone, note, history or list step.
- The candidate's reference is their application's request reference
  (`request_ref`, `ADP/REQ{YYMM}-{AAA}`, stamped on every insert by
  `request_ref_on_add`, the ones added before it given theirs by
  `2026-11-29-hiring-roles.sql`; the user, 29 Nov 2026: no separate
  candidate code), display and search alone, the uuid the key: the record's
  head, the list, the Interview sheet, a document's Application line (read
  from the record by its id, never copied onto the document), /careers/
  and, once hired, the colleague's Onboarding (Hired from, `onboarding_get`
  `hired_from`), whose own code is their Employee ID.
- The candidate's step (`2026-11-21-candidate-step.sql`; the user,
  2026-11-21): while the candidate's latest step on their page waits on the
  team (`hiring_step`: a time chosen, other times asked for, an offer
  accepted, a contract signed, an offer declined with no offer made since),
  the list's state reads it in amber (`STEP`: Time chosen, New times
  requested, Offer accepted, Contract signed, Offer declined) in place of
  the stage, the record's head keeping the stage; it waits in the
  Dashboard's Waiting for you (`hiring_waiting()`, never an email or a note)
  for whoever may act: HR and the Owners a time chosen or new times asked
  for, an offer accepted or declined and a contract signed HR alone. An invitation's New
  times requested is amber in the record too, as everything waiting on the
  team.
- The list is a card a stage (New first, Removed last and shut); a record
  is Overview (Details, the CV, Candidate page with Copy link and Preview),
  People and Activity (`hiring_events`, never the Activity record: a
  candidate's details reach only the people on it).
- A CV is a link (https) or a file in the private Storage bucket `hiring`
  (20 MB, PDF or Word, `{candidate id}/{time}-{name}`), read by anyone on the
  candidate through a 60-second signed link opened at the press, added and
  removed by HR alone (`hiring_file_ok`).
- Remove (the part) hides a candidate from everyone else and its page, Undo
  where it happened, Restore in its ⋯; Delete once removed, the name typed
  back, takes its people, history and CV file.
- `/careers/?k=` (`careers_read`, anon): at Received, with no interview,
  document or decision, the shared received page (DESIGN.md §4, 2026-11-25:
  Application received, the track to Interview and Decision, Your
  application, Contact ADspace with the careers mailbox and Chat on
  WhatsApp); after it, Your application, the candidate
  greeted by their whole name, the position, the day received and Application
  received; never a colleague, a note or an email; English alone. The link
  ends `hiring_link_days` (30, 7 to 90) after the last step.
- Interviews (step B, decision 2; no slots system): the part or the Owner
  invites from the record's Interview tab with one to three times, all
  within `hiring_invite_days` (14, 1 to 14; the user, 2026-11-17: times on
  several days) of each other, an hour ahead at
  least and 60 days at most, a length (30, 45, 60 or 90 minutes), Google
  Meet or At the office and a note (`hiring_invite`, one key a question;
  `slot-window` naming the days); its question names the online meetings
  already on the shared calendar, by time alone, one row under the times
  (`meet-create` `busy`, 15 days at most, `hiring_busy_may`). A new invitation replaces one still
  open. The candidate picks a time on their page, or None of these times
  with a note (`careers_pick`, `careers_none`, anon, the link's own key,
  refused `not-open` once the candidate is past New, Invited or
  Interview; any decision, Proceed included, cancels an invitation still
  open or answered with other times, 2026-11-24;
  the Owners told in the bell, `hiring.picked`, `hiring.none`, never the
  name). An invitation is answered by its reply-by date (`reply_by`,
  stamped as it is made: the earlier of `hiring_reply_days`, 3, 1 to 14,
  after it and the last time offered; the user, 2026-11-19), which the
  invitation email and the page state; past it, `careers_pick` and
  `careers_none` refuse `reply-passed`, the page reads that ADspace will
  contact the candidate, every read draws it Expired, and
  `hiring_interviews_expire()` (pg_cron `hiring-interview-expire`, every
  fifteen minutes) files it and tells the Owners (`hiring.expired`); the
  console reads Expired with its reply-by and Invite again, an expired card
  holding no ⋯. Approve (`hiring_interview_approve`, the part or the Owner) books
  an online interview's Google Meet (`meet-create` `interviewId`, the event
  `adhire{id}` titled Interview · {position}, never the candidate's name),
  and the candidate moves Invited → Interview. Each step emails the
  candidate (`hiring-mail`: the invitation with a button to their page, the
  confirmation with the Meet or the office's address; from the careers
  sender; filed by `hiring_mail_done`, Email again where it failed). Cancel (asked) takes the Meet off; on a confirmed interview it asks
  Email {name}, ticked (the user, 2026-11-20: "yes fix the 3 hiring issues
  too"): `hiring-mail` `cancelled` (Interview cancelled: {position}, the
  time it held, the earlier Google Meet link no longer applies, ADspace will
  contact them; `cancel_mail`, `not-cancelled` for an interview never
  confirmed, `replaced` once new times are sent), Email candidate on the
  card where it failed; the candidate's page then reads Status Interview
  cancelled and ADspace will contact you to arrange another time., never
  the time or the link (`careers_read` answers `{state: cancelled}` alone),
  until new times are sent.
  A cancel moves the candidate where their interviews now leave them
  (`hiring_interview_stage`, the one derivation a cancel, new times and a
  reopened decision share; the user, 2026-11-26: "when cancelled
  interview, it still stucked at interview"): Interview while another
  confirmed interview stands (a held round), Invited while one waits on
  the candidate, else New, their page still reading Interview cancelled;
  Send new times moves Interview to Invited the same way.
  The page reads the times offered, then the time chosen, then the
  confirmed time with Join Google Meet or Get directions, never the times
  not chosen. A time chosen and not yet confirmed (`2026-11-22-interview-time-pending.sql`;
  the user, 2026-11-22: "It looks like it is already confirmed") reads
  Status Interview time pending confirmation, Time chosen with its weekday
  and Duration alone, never where: no address, Get directions, Meet link or
  note, `careers_read` answering `picked` with the state, the time, the
  length and online or at the office alone; then This interview time is
  pending confirmation by ADspace. and You will receive an email once it is
  confirmed. Please do not visit the office until then. (online: You will
  receive an email with the Google Meet link once it is confirmed.). To
  change the time, please contact ADspace on WhatsApp. with Chat on
  WhatsApp (`.btn-sm`, the chat mark, `quoteWhatsApp`, never the number)
  stands under a pending and a confirmed interview alike, until it is held.
  Change interview time (the interview's ⋯, group 2, before Cancel; the
  part or an Owner; a time chosen or confirmed, not held) asks one new date
  and time, refusing in place one over an online meeting already on the
  shared calendar (`meet-create` `busy`, this interview's own event
  aside), and `hiring_interview_move` moves it and confirms it (an hour
  ahead to 60 days, `slot-past`, `slot-far`, `held`, `closed`,
  `not-picked`), filed in the candidate's history (never the Activity
  record); online, `meet-create` `update` moves the interview's own event
  (`adhire{id}`, never a second; `create` where only a time was chosen),
  and a move the calendar refuses puts the earlier time back (moved back
  before any email told the candidate, the earlier record returns whole:
  `moved_from_before`). Interview time changed
  (`2026-11-22-interview-time-changed-email.sql`; the user, 2026-11-22: a
  candidate "would have thought the date is the same and maybe missed
  it"): once the move (and the calendar's) succeeds, `hiring-mail`
  `rescheduled` is sent by itself, no tick: Interview time changed:
  {position}, Previous time (no longer applies) and New time, each with
  its weekday (`hiring_when`), where it is held at the new time
  (`{place}`), then, as Interview confirmed now closes too (where its
  template still reads as seeded), If you are unable to attend at this
  time, please contact ADspace to reschedule: with WhatsApp
  (hi.adspace.me/whatsapp, the Short Link to wa.me/adspace) and the careers mailbox (`{contact}`, the database's); its Resend key carries the new time and the move's own moment
  (`moved_at`), so a retry never doubles and a second move emails again;
  sent, it stands as the confirmation (`confirm_mail`) and is filed in
  the candidate's history and the Email log (`hiring_rescheduled`);
  not sent, the card offers Email candidate (the time change, by hand).
  Its template off, the question offers Email {name} for the
  confirmation, as before. The page reads the new time with Rescheduled
  from {previous time} under it (`careers_read` `was`: the time before
  the last move, while confirmed and not held). An office interview holds
  no calendar booking.
  No email before the confirmation names the place: hiring-mail fills
  `{place}` in the confirmation alone, whatever a template holds. Settings, Hiring: Time limits holds the figures
  (`team.settings`) and Interview scorecards the scorecards (the part).
- Interview completed (`2026-11-20-interview-held.sql`; the user, 2026-11-20;
  read Interview held until 2026-11-26, its keys `held_at`, `held` and
  `hiring_interview_held` kept): a confirmed interview whose time has
  begun offers Interview completed (the part or an Owner, the card's one
  blue, Did not attend beside it; `hiring_interview_held`,
  `not-yet`, `decided`), asked first with the decision date and time
  prefilled from `hiring_decide_by_suggest()` (`hiring_decision_days`, 7,
  1 to 30 working days, Settings, Hiring: Time limits; Monday to Friday,
  never a day on `public_holidays`, at 6:00pm MYT; `hiring_workday_add`,
  `hiring_decide_by_at`) and Email {name} ticked; the candidate is emailed
  (`hiring-mail` `held`: Thank you for your interview: {position}, the
  date in full, View your application). The interview keeps `confirmed`
  with `held_at`, and is then never cancelled (`held`). The decision date
  is the candidate's (`decide_by`): Change decision date on the card (the
  part or an Owner; never past, 30 working days at most, `past`,
  `too-far`; a note to the candidate, 500) emails the new date
  (`hiring-mail` `moved`, its key carrying the date) and is filed in the
  history; Email candidate stands on the card while its email did not go.
  The candidate's page reads Status Interview completed, the interview's date
  and ADspace will inform you of the outcome by {date in full}., never the
  way to join. `hiring_decide_remind()` (pg_cron `hiring-decide-remind`,
  8:30am MYT) tells HR and the Owners two working days before and on the day,
  each once (`hiring.decide_soon`, `hiring.decide_due`, the position
  alone); any decision clears the date and its reminders, and Reopen keeps
  them cleared.
- Did not attend (`2026-11-26-interview-missed.sql`; the user, 2026-11-26:
  "interview flow ok"): beside Interview completed, the part or an Owner
  (an Owner offers a new time alone; Close application and its Undo are
  HR's)
  (`hiring_interview_missed`, `not-yet`, `held`, `decided`, `bad-next`);
  one question, What next?: Offer a new time (the interview `missed`,
  `missed_at`, the candidate where their interviews now leave them by
  `hiring_interview_stage`, else New, and the new times opened at once)
  or Close application (Do not proceed at the same moment through
  `hiring_decide`, Email {name} ticked under it alone, queued as a
  decision's email: `hiring-mail` `missed`, We missed you at your
  interview for {position}, the time and the careers mailbox, no button;
  `hiring_closed_missed` names the miss whose moment is the decision's).
  The card reads Did not attend and Marked by, with no act or ⋯; the
  history files each miss and counts a second (Interviews missed: 2.),
  and the Scores tab states Interviews missed beside the decision. A
  missed interview is never completed or cancelled (`missed`); Undo where
  it happened, two minutes at most, while no newer interview was sent and
  no email went (`hiring_interview_missed_undo`: `too-late`, `moved-on`,
  `mail-sent`; a close reopened first). The page reads Interview missed
  and its date, then the new times, the closing line (As you did not
  attend, your application has been closed.) or ADspace will contact you
  to arrange another time. (`careers_read` `missed`: its time, and
  `closed`). Candidate emails are English alone, as the page is.
- The Interviewer's Sheet (`2026-11-17-hiring-interview-sheet.sql`; the
  user, 2026-11-17, the team's paper sheet: "a slide window or so so the
  record could stay right"): the Scores tab's Interview sheet opens a panel
  at the right with no scrim (`#hivSheet`, `.sheet-side.is-beside`), the
  record in sight and scrolling beside it: Rating (out of 10), Internal
  remarks, MBTI and the sheet's questions, each saved as it is left
  (`hiring_sheet_save`, one a colleague, filed once when started;
  `hiring_sheet_keys()` the fields, the page's `sheetQs` held equal by
  `tests/hiringsql.js`), then the scorecard and the recommendation, saved by
  Save; `hiring_sheets` (RLS on, no policy, no grant) goes with its
  candidate. Each colleague's scores and sheet are one card on the tab
  (`hiring_sheets_of`), an Interviewer's own alone until their scorecard
  is saved.
- Scores and the decision (step C): everyone on a candidate scores them on
  the Scores tab against their position's scorecard (`hiring_scorecards`,
  3 to 8 criteria, one a position by its id, chosen from Settings'
  positions and matched by the candidate's `position_id`, never words
  (`position_id`, on delete set null: a deleted position's card keeps its
  words and matches nobody); Standard for any other and never deleted;
  `hiring_scorecard_save` / `_delete` the part's), each criterion
  1 to 5 with a recommendation and a note (`hiring_score_save`, one a
  colleague, `incomplete` naming the criterion; Remove with Undo); the tab
  reads every score, its total and each criterion's average
  (`hiring_outcome_of`; an Interviewer's own alone until it is saved). HR
  decides (`hiring_decide`), the Owner recommending on their scorecard:
  Proceed (stage Offer), Keep in talent pool (the candidate asked on their
  page, `careers_pool`, anon: agreed kept `hiring_pool_months`, 12, from
  then; declined closed) or Not proceed (closed); Reopen is the way back,
  Undo where it happened. Close: no response (QR, 7 Dec 2026), HR's alone
  in the candidate's ⋯ at any stage short of Hired or Closed, is the outcome
  `noreply` (`hiring_decide`): Closed, filed Closed: no response, no email,
  the candidate's page reading it as any closed application; a candidate is
  never closed for silence by itself. The decision's note stays with the team; Keep in
  talent pool and Not proceed email the candidate (`hiring-mail`
  `outcome`, a tick in the question, Email the candidate where it did not
  go). `hiring_retention` (pg_cron `hiring-retention`, 03:50 MYT) removes a
  pool agreement past its end, a pool question unanswered within the link's
  days, and a closed or removed candidate after `hiring_keep_months` (12),
  PDPA 2010; their CV files wait in `hiring_files_gone` for the part's
  console to take out of Storage once a visit.
- Offer and contract (step D, decisions 4, 5, 10, 14): the record's Offer
  tab (HR alone) drafts the Employment Offer once the
  candidate is to proceed, and the Employment Contract once an offer is
  confirmed, one live of each (`hiring_doc_save`: position, employment
  type, commencement, an end for a contract or internship, probation
  months, days to reply prefilled 3 and 7, the offer's scope, the
  contract's nature of works and place). The salary is `hiring_doc_pay`'s
  alone (RLS on, no policy, no grant), set and read only by the part
  behind the master code (`hiring_unlock`, the Performance unlock's token,
  15 minutes) and the caution step (Sensitive information follows /
  Proceed with caution., Continue); the record reads it Set, never a
  figure, and no list, notice, email, history or search holds it. Send
  numbers it (`ADHR/OFR{YYMM}{NNN}`, `ADHR/EMP{YYMM}{NNN}`, under the
  kind's lock) and emails the candidate (`hiring-mail` `doc`: the
  reference and the day to reply, never the terms). The candidate's page
  lists each by its reference; Read asks a six-digit code emailed to the
  candidate (`hiring-mail` `code`, no sign-in; `hiring_doc_code`, the
  service role's, hashed, 15 minutes, five an hour, the address
  Cloudflare saw; ten wrong codes a document a Malaysian day, over any of
  its codes, answer `locked-today` to both until the next day,
  `hiring_doc_wrong_today`, 2026-11-24), then the caution step, then the terms and salary for
  30 minutes (`careers_doc_open`, a view token hashed); an offer is
  accepted (name typed, the confirmation ticked) or declined (a reason
  optional), a contract signed (name, NRIC or passport number, a
  signature drawn in a 300 by 100 box), the code's email, address,
  country, device and the document's fingerprint kept
  (`careers_doc_answer`), HR told (`hiring_hr_is`). Signed outside the page: Mark
  signed (by scan or on paper, the PDF in the candidate's private folder,
  `hiring_doc_mark`); Send back with a reason keeps the signing in its
  history; Withdraw / Restore while the days run; Replace drafts a copy
  that takes the reference on Send, the earlier one void; Void (the
  part, a reason); Delete a draft, or a void one with its reference typed
  back. Confirm (countersign) is the part's (`hiring_doc_confirm`, a stamp
  certificate number optional, Email {name} ticked: `hiring-mail`
  `confirmed`, {Document} confirmed: {ref}, confirmed and countersigned by
  ADSPACE PLT, read on the candidate's page, no attachment and no salary;
  `confirm_mail`, Email candidate where it failed; 2026-11-20, the page
  having promised it), and the confirmed copy is drawn once
  behind the master code with its Record of this Document
  (`ADspaceHrDocs.seal`, `js/seal.js`), stored at
  `{candidate}/sealed-{document}.pdf` and kept with its SHA-256; an offer's
  or a contract's signed copy (Mark signed) is uploaded as
  `{candidate}/hr-{ms}-signed-{kind}.pdf`, and `hiring_file_ok` refuses
  Hiring at Edit, read and remove alike, the `sealed-` and `hr-` prefixes
  and any path a document names, now or in its `history` (SECURITY
  MEDIUMS D, 2026-12-10; `securitydsql`)
  (`hiring_doc_seal`), never drawn again. The PDF (`js/hrdocs.js`) is the
  user's templates in substance, their typos and grammar put right,
  ADspace in place of we and our, the candidate greeted by their whole
  name (no NRIC), Yours sincerely on both, one declaration
  (`hr.declare` through `ADspaceHrDocs.declare(wording)`, the contract's
  and the page's tick alike; the offer's tick `hr.offer.accepted`),
  the signing block's NRIC or Passport Number, the salary in words and
  figures, the intern and part-time paragraphs only for those types; the
  page and emails read Read offer and Read contract. Every sentence of
  the Offer and the Contract is the template store's (kind `hr-document`,
  a clause a template, its heading the subject; restructure release 14,
  `2026-11-28-hr-wording.sql`, `hrwordingsql`), the version in force on the
  Malaysian day the document went out (today for a draft), read by
  `hiring_doc_wording` (HR) and `careers_doc_json`
  `wording` (behind the code), filled on the page by `ADspaceTpl.fill`;
  `js/hrdocs.js` keeps the order of the clauses and which apply, never a
  sentence, and refuses to draw where a key is missing. Its
  documents' files are queued for the console to take out of Storage when
  it goes (trigger `hiring_docs_files_gone`). /verify/ answers an offer's
  or contract's reference once sent as HR Letter (Valid, Void, Withdrawn,
  Declined, Expired), its days and, sealed, its Document ID and Check a
  file, never the person (`2026-11-17-hr-documents-verify.sql`); a
  confirmed one is listed under HR Letters (`hiring_register()`, HR Letters
  at View) and on the colleague's Documents, its ⋯ Download opening the
  sealed copy through a 60-second link (`hiring_file_ok` lets HR Letters at
  View read that file alone).
- Make colleague and onboarding (step E1, `2026-11-17-hiring-onboarding.sql`,
  `js/onboard.js`): a candidate whose contract is confirmed offers Make
  colleague (HR, `hiring_hire_state`): one question of
  sign-in email, Employee ID, user group, department, position, first day
  and direct manager, the terms read from the contract and never retyped
  (`hiring_make_colleague`: `not-ready`, `taken` by field, `again` once
  made), writing the colleague, their Personnel record's start, their
  Welcome Kit and their onboarding at once, the candidate Hired
  (`hiring_candidates.member_id`), never a salary. A colleague's record
  draws Onboarding (Personnel or Hiring at Work): the checklist, a row a
  step, what the portal knows ticked by itself (offer, contract, employee
  record, NRIC, Welcome Kit, Handbook files) and the rest ticked by hand
  with who and when (`onboarding_tick`); Assets, each kind, detail, issued
  and returned (`onboarding_assets_save`, over the row as read); Entry and
  exit, each step its own tick. `team_welcome`, `welcome_kit` and
  `team_onboarding` have RLS on, no policy, no grant. A new colleague's
  first sign-in meets the Welcome Kit before the Handbook's files
  (`welcome_kit_mine`, read beside `handbook_due`, holding the gate):
  their first day, Employee ID, department, position, direct manager and
  company email, then the team's sections, the Wi-Fi password and door
  PIN always Please check with your direct manager., and last Working
  hours, the Business setting in force on their first day (Settings,
  Portal: Working hours, `team.settings`; `work_start` and `work_end`
  HHMM, `work_lunch_min`, `work_weekend` 0 Closed, 1 On demand, 2 the
  weekday's hours; `bad-hours` for an end not after its start;
  `ADspaceAdmin.workHours`; `2026-11-20-working-hours.sql`; the user,
  2026-11-20: "Give working hours a setting"), its PDF the same at today,
  never typed into a section; Acknowledge (`welcome_kit_ack`, filed). The
  Employment Contract's Working Hours clause (8 hours a day, five days a
  week, a one-hour lunch, `js/hrdocs.js`) never reads the Working hours
  setting: it stays as written (the user, 2026-11-20: "Maintain employment
  contract", its own sentence allowing the hours to change with business
  needs). The sections are Settings, Hiring: Welcome
  Kit (`team.settings`, `welcome_kit_save`: 1 to 12 sections, `secret`
  refusing a line naming a password, passcode or PIN with a value).
- The candidate emails are automatic emails (`2026-11-21-candidate-emails.sql`;
  the user, 2026-11-21: "the interviews emails ... should all be automatic
  emails", "the process should be continued, just to show an alert"): the
  invitation, confirmation, time changed, cancellation, thank-you and new decision date,
  both outcomes, an offer or contract sent and sent again, its confirmation
  and its expiry. Their words are `templates` rows `candidate.<kind>`, a
  save adding the next version live from today, each switch kept in
  `hiring_email_templates` until r16 (release 13.4, 2026-12-10; Settings,
  Messages: Candidate email templates; `team.settings`; fields `template_fields('candidate')`; seeded with hiring-mail's
  words, byte for byte, `tests/hiringmailfn.js`), filled by hiring-mail
  (`fill`: a field left empty on its own paragraph leaves with it). A step's
  email goes only while `hiring_mail_gate` reads the portal's Email,
  Automatic emails and its template on; else the step stands, nothing is
  sent and the email is filed Not sent (`off: Automatic emails are off.`,
  the card then offering Email candidate). Each step's question says so
  first, in a warn line in place of its Email {name} tick (`mailFields`).
  Email candidate on a card and Send again in the Email log are sends by
  hand (`byHand`, `againOf`: the portal's Email, Send by email and the
  group's Send email; `data-gate`). The verification code goes whatever
  the switches.
- No candidate data goes to an AI service, ever (decision 10's rule for
  salary covers every candidate field), with one exception: the voice
  screening (ElevenLabs; the user, 2026-11-29), by the candidate's consent,
  sends their voice and the transcript alone, never their name, email, CV,
  phone or salary (`voice_start` and `voice_tool` answer none;
  `voicesql`, `voicefn`); the title of the position applied for goes in
  the warm-up alone (`{position}`, the user, 1 Dec; `voicewarmsql`).
  Setup: `docs/VOICE-SETUP.md`.
- Voice screening (release 1, `2026-11-29-voice-screening.sql`, the user's
  decisions of 29 Nov): in the browser on /careers/ alone (no phone
  provider, number or outbound call), English alone. HR (the part
  `team.hiring`) sends it by hand at any live stage, a later round
  included (New, Invited, Interview, Offer: `voice_candidate_live`;
  `voice_screen_send`: `not-live`, `open`, `pick-set`, `no-set`, `bad-due`;
  one open at a time, each round its own set, date and email; Cancel with
  Undo where it happened, the earlier rounds' results standing), never by
  itself; a screening open ends when the candidate is closed, hired or
  removed (read `ended`, `voice_start` `not-open`), at its Complete by, or
  by Cancel; the candidate's page reads the latest open round at any live
  stage, else the latest finished one (an expired one at New alone). Voice is the default: written answers only by
  the candidate ticking I'm choosing written answers for a health reason.,
  stored as its time alone (`health_at`, PDPA: never a detail), read by HR
  alone as Reason: Health reason declared on the screening part, never in
  a score, list, history line or export, and deleted with the transcript.
  Written answers come from the health tick alone (release 3): a technical
  fault never moves to them (`written_why` stands on rows before it). Once
  the interviewer has served a question (`asked_at`, stamped by
  `voice_tool` `next_question`, or a voice answer recorded) written answers
  are refused (`asked`) and the page draws no Answer in writing
  (`careers_screen_of` `asked`; QR, 10 Dec 2026).
  A screening's calls stop at its own cap (`hiring_screens.call_cap`, a
  column default of 6, no setting): a further start is refused
  (`tries-used`), the page saying every call has been used and drawing no
  Next (`used`); HR sends a new screening to go again.
  What the candidate says is an answer, never an instruction: the agent's
  prompt and each data collection item say so (`docs/VOICE-SETUP.md`).
  The advisory score (the agent's 1 to 5 ratings averaged) and the English
  assessment (fluency, clarity, grammar and vocabulary, comprehension, 1 to
  5 each and a note, from ElevenLabs' data collection, weighted by the
  set) read on the Scores tab beside the scorecards and the sheets
  (`voice_screens_of`, `#hirVoiceRes`, each finished round newest first):
  by everyone on the candidate, an Interviewer before their scorecard
  included, so the interview builds on them (the user, 30 Nov,
  `2026-11-30-voice-results-everyone.sql`), on Scores alone; the
  screening itself is the first round on the Interview tab, with the
  interviews (`#hirVoice`: Send screening, each round's set, state, sent
  and Complete by dates, the email with Email candidate, Cancel with Undo;
  the user, 29 Nov, 10:08pm), no results there, read by everyone on the
  candidate and arranged by HR and the Owner; the health declaration, the
  name check and the recording HR's alone; nothing passes or rejects by itself. Transcripts and answers are kept `voice_keep_months`
  (6, `voice_retention` from `privacy_retention`), the summary and scores
  with the candidate. The month holds `voice_month_minutes` (70) at most,
  calls in flight reserved at their limit, no overage (Settings, Usage and
  plan: Voice screening, `team.settings`, with the switch, the wait, the
  months (`app_settings_set`) and the Agent ID, `voice_settings_set`). A set
  is its own named record (`voice_sets`, release 2b,
  `2026-11-29-voice-sets-free-standing.sql`), never a scorecard's: Settings,
  Templates: Guides and AI, Voice screening (the part's) holds Add set, edit,
  Duplicate, Rename and Remove with Undo (soft; never deleted, a past
  screening keeping its version), the Standard the default and never
  removed; a set may be suggested for Settings' positions, ticked by id
  (`voice_set_positions`, one live set a position, `suggest-taken`), a
  suggestion only. HR chooses the set at Send
  screening: the set suggested for the candidate's position, else the
  Standard, preselected (`voice_set_suggested`), any other set selectable;
  the choice is recorded (`hiring_screens.set_id`) and Send refuses no set
  (`pick-set`). Its versions are the template store's kind `voice`, key
  `voice.{set id}`: the opening line, the tone, the
  interviewer's instructions, the time limit (3 to 30 minutes, 10 by
  default), 1 to 10 questions in order each with an optional follow-up and
  good-answer guidance, and the four English weights adding to 100
  (`voice_set_check`); each save a new dated version (`voice_set_save`),
  each screening recording the version it used (`template_id`). A set may
  inform one interview scorecard (`voice_sets.scorecard_id`, on delete set
  null; Link scorecard in its ⋯, `voice_set_scorecard`), each question one
  of its criteria (`criterion`, kept only where chosen); the score sheet then
  reads under each criterion the latest screening's ratings on its
  questions (Voice screening: 4/5 on Q2; `hiring_outcome_of` `voice`),
  advice only, never a score (VOICE SCORECARD LINK, QR, 9 Dec). The seed
  is the tests repository's (`seed/voice-sets.json`), never the schema's.
  The agent takes no client override (all off, Text only included: the
  browser cannot skip the voice, the English assessment or the declaration
  rule); the browser holds the signed link and the call's token alone.
- End call on /careers/ asks first (QR, 9 Dec): End the screening?, End in
  red, Keep talking the way back to the call untouched (`js/confirm.js`,
  lazy with `js/voice.js`); a call that ends by itself takes the question
  down. No Pause (`voicecand`).
  The edge functions: `voice-start` (anon by the page's key; the signed
  link minted server-side), `voice-tool` (the agent's `get_screening`,
  the set's words server-side, `next_question` and `record_answer`, by
  the call's hashed token and the tools' secret header) and `voice-hook` (HMAC-verified, once a conversation,
  `voice_calls`); each fails closed until its secret is set. The hiring
  team (the part, as `ops_granted` reads it) is told in the bell and on
  their phone (`hiring.voice`, `hiring_screens_notice`) when a screening
  finishes, moves to written answers or ends without a result: the
  candidate's name and the state alone, never a score, an answer or why
  (the declaration), opening the candidate's Scores tab for a result and
  the Interview tab for a state change (written answers, no result,
  expired; 29 Nov, 10:08pm).
  `voice_calls`); each fails closed until its secret is set.
- Voice screening, release 2 (`2026-11-29-voice-candidate.sql`): the
  candidate's page reads its screening in `careers_read` `screen`
  (`careers_screen_of`: `open`, `written` with the questions' words and a
  technical `why`, `done`; never a score, assessment, summary, transcript,
  follow-up or guidance); every write is voice-start's (`voice`, `written`
  with `health`, `no-mic`, `answer` → `voice_answer`: every question, 2,000
  letters, once), never a function open to anon. The call is `js/voice.js`
  alone (a WebSocket, no SDK or widget; the start carries `screen_token`
  alone), its screens in the same file (`ADspaceScreening`), fetched by
  `#lazyScripts` only when a screening is open or waits on written answers
  (the page's weight budget stands). A call still
  open within its limit and two minutes, started again, is a drop
  (`voice_start`); the page reconnects once, the second drop asking the
  candidate to try again (release 3). Send screening emails the invitation by hand at once
  (hiring-mail `screen`, template `screen`, no switch, never queued;
  `voice_mail_prepare`, `voice_mail_done`, the card's Email and Email
  candidate; `voicecand`, `voicesql`, `hiringmailfn`).
- Voice screening, Complete by and the written answers' time
  (`2026-11-29-voice-due-and-written-limit.sql`, the user, 29 Nov): Send
  screening asks Complete by, prefilled `voice_complete_days` (7, 1 to 30,
  Settings › Hiring › Time limits) from today, never before today nor past
  the candidate's link (`bad-due`), ending 23:59:59 on the agency's clock
  (`voice_due_end`); the email (`{reply by}`), the invitation and the part
  read it. Past it a screening not taken reads Expired everywhere, derived
  on every read (`voice_screen_state`): voice-start `not-open`, the page's
  cover (`hourglass`), the part's Expired with the date; `voice_expire`
  files it once (`voice_screen_expire`, the bell to the owners through
  `hiring_tell_once`) and Send goes again with a new date. Written answers
  take `voice_written_minutes` (18, 5 to 120, Usage and plan) from
  voice-start's `begin`, which alone answers the questions; the page shows
  the time left and at zero sends what was typed (`at_limit`, empty answers
  taken); `voice_answer` refuses an answer later than the limit and two
  minutes (`late`), and HR reads Submitted at time limit. The name check
  (29 Nov): the agent asks once for the full name, for the record;
  voice-hook keeps `name_given` and the database compares it with the record
  (`voice_name_match`: case, spaces and punctuation aside, any word in
  common; nothing given reads not given), HR's part alone reading Name given
  and, red, Does not match the record; nothing is rejected by itself, the
  bell says name to check and never the name, retention takes it with the
  transcript; the page asks a tick, This screening is for {first name}.
  Continue only if this is you. Initiative and engagement (`initiative`,
  1 to 5, and its evidence) is HR's alone, beside the English assessment,
  never in the advisory score or the English weights. The agent's
  gentle-tone tags (`[warm]`) are taken out of its lines before the
  transcript is stored (`voice_hook`). No word a person
  reads names the screening provider: the consent points to the Terms of
  Service (`contentguard`).
- Voice screening, release 3 (`2026-11-30-voice-recording.sql`,
  the user's decisions of 29 Nov):
  - Recording, by consent, for quality, coaching and assessment review by
    the hiring team, never AI training: live only once consent version 4
    (`consent.careers-voice`, a draft until then) is published
    (`voice_recording_live`); the page then says the screening is recorded
    and starts only with the consent, and sends it (`record`, the database's
    `voice-record`; a page that showed the earlier consent reads
    `consent-changed`). voice-hook (`voice_call_after`) keeps a result
    call's audio at `private/voice/{screen id}.mp3` (`voice_audio_filed`)
    and deletes the provider's copy of every call (`voice_purged`). HR alone
    plays it (Scores, Recording, Play recording: sign-download `voice`,
    `voice_recording_key`, five minutes, each play in the history), never
    the Owner or an Interviewer, whose reads hold nothing of it; the key is
    never in a payload. Kept `voice_keep_months`: `voice_retention` clears
    the key (Recording, Deleted {day}); the bucket's rule on private/voice/
    expires the file (docs/S3-STORAGE.md §8).
  - Declining it (I do not consent) is `declined`, never a way to written
    answers: one open at a time, the candidate may come back and consent
    until its Complete by (Consent needed, Give consent), Cancel takes it
    back; HR and the Owner are told in the bell (`hiring_screens_notice`,
    the name alone); the decision names it on Scores and preselects Do not
    proceed, decided by HR alone.
  - A technical fault (no microphone, a call dropped twice, the month's
    minutes used, voice off or no agent, no result within
    `voice_wait_minutes`) keeps the screening open (`voice_trouble`:
    `trouble`, `troubles`), the page asking the candidate to try again, on
    another device or later, until its Complete by; HR and the Owner are
    told when voice cannot run (cap, off, no result) or fails again (the
    second fault), once a reason; the part reads Problem and how often. A
    late result is the call's result.
  - HR's summary is the agent's `hr_summary` (Strengths, Concerns,
    Initiative, English; no name, no provider wording), else the provider's
    summary with the candidate's name taken out (`voice_name_strip`). Scores
    draws it in its parts (`summaryParts`, read at the draw, nothing stored
    changes): a short capitalised label and a colon at the start or after a
    sentence's end is a row of its own under the summary's own label, in
    order; words before the first label, or a summary with none, one
    Summary row.
- Voice screening's emails after the invitation (`2026-11-30-voice-reminders.sql`, the user, 29 Nov): a screening still open (sent, or written answers not begun) `voice_remind_days` (2, 1 to 6, Settings › Hiring › Time limits) before its Complete by is emailed one reminder (`screen_reminder`, Start screening; pg_cron `voice-remind` at 08:37 Malaysia time queues it once, `voice_remind_due`, never one sent on or after its reminder day; the drain claims it again only while open, `voice_remind_claim`); a screening `voice_expire` files expired is emailed once that it closed, with the careers reply-to (`screen_expired`, trigger `hiring_screens_expired_kick`, `voice_expired_mail_claim`, filed within the day alone); never for a removed or closed candidate. Both automatic emails with their own switch, sent by hiring-mail's drain from Careers' sender, filed `hiring_screen_reminder` and `hiring_screen_expired`.
- The call's end (`2026-12-01-voice-wrap-up.sql`, the user, 1 Dec): the interviewer cannot see the clock, so at Call wrap-up starts at (`voice_wrap_s`, 30, 15 to 120 seconds left) and Call ends at (`voice_close_s`, 10, 5 to 60, fewer than Wrap up at; Settings › Hiring › Time limits) the candidate's page sends it one `contextual_update` each (`js/voice.js` `NUDGE`; voice-start answers `wrap_s` and `close_s`); the limit's hard stop stays behind them. From Wrap up at `next_question` answers done with `wrap`, counted from `call_started_at`, and each question not asked is recorded `unreached` (no answer, no rating), HR reading Not completed under it; an answer recorded later takes one back as voice. Cutting questions short is fine.
- An email the portal sends a candidate by itself (the screening's
  reminder and closed notice, an offer's or contract's expiry notice) is
  filed in the history with its kind (`hiring_events.mail_kind`, one of
  `auto_send_kinds()`), its detail what became of it
  (`hiring_mail_said`), and drawn as its label by Automatic
  (`ADspaceWords.autoSent`, AUTOMATIC SENDS NAMED, 2026-12-07).
- Every candidate email names the candidate's request reference on its own line before the sign-off (`Reference: {reference}`, `request_ref` read through `hiring_mail_ref`; a candidate with none reads no line, `fill` dropping a labelled line of one empty field); an Offer's or Contract's own number is `{document reference}`, never `{reference}` (`voicemailsql`, `hiringmailfn`).
- The screening is a warm conversation, never an interrogation (the user,
  29 Nov, 8:40pm): the agent welcomes the candidate as the agency's
  screening assistant (an AI if asked, no other company named), one light
  exchange of small talk, the candidate's own introduction, then the set's
  questions in its own conversational words with their meaning kept, a
  varied acknowledgement specific to the answer and a natural transition,
  the candidate's own questions welcomed (answered where they concern the
  screening, else passed to the hiring team), never addressed by name, then
  a warm close that asks for their questions;
  every set's rules say the same (`seed/voice-sets.json`), the agent's text
  in `docs/VOICE-SETUP.md` §2.
- Every screening opens with one warm-up, never a set's own copy
  (`2026-12-01-voice-warmup.sql`, the user, 1 Dec): the template
  `voice.warmup` (kind `voice`, English, dated versions through
  `voice_warmup_save`; its words the tests repository's
  `seed/voice-warmup.json`), its interviewer steps, reassurance words and
  allowance (`minutes`, 0 to 10, 2 seeded), with {agency} and {position}
  (the application's title, filled by `voice_tool`). Settings › Templates ›
  Guides and AI › Voice screening draws it as Warm-up, every set above the
  sets (`#hvsWarm`). `get_screening` answers it first; the agent completes
  every step before `next_question` for question 1. The allowance is added
  to the call's limit (`voice_start` `limit_s`: the cap, the clock and the
  drop read it), never to the set's answering time; the version used is
  `hiring_screens.warmup_id`, kept on a reconnect. A set's opening says
  nothing the warm-up says (`prompts/2026-12-01-voice-warmup.sql`).
- Hiring records held (`2026-11-17-hiring-records-held.sql`; the review
  since #1134): the Owner and an Interviewer read a candidate's CV alone in Storage
  (`hiring_file_ok`), never a sealed contract, scan or stamp; a hired
  candidate, or one holding a signed or confirmed document, is never
  deleted (`hiring_delete` `has-contract`); any outcome but Proceed, Reopen
  included, withdraws the documents still `sent`; a deleted document's
  reference is kept (`hiring_serials_kept`) and never given again; Make
  colleague asks Team at Full Access as Add member does (`team-access`,
  `hiring_hire_state` `may`).
- The Interview Sheet and the Welcome Kit download as PDFs for an admin
  alone, behind the emailed code (`hr_form_pass`, `docs/rules/personnel.md`):
  Download on a candidate's Interviews (the decision, the averages, each
  colleague's rating, scores and answers) and beside Add section in the
  Welcome Kit's sheet.
- Decision dates (2026-11-20, the coordinator's review): a decision date
  is a working day (`is_working_day`, the one rule: Monday to Friday and never
  a day on `public_holidays`, as the front door's Service hours read the
  same table; `not-workday`, Choose a working
  day.); the morning reminder counts the working days left (due tomorrow,
  on the next working day, in 2 working days), and past the date with no
  decision tells HR and the Owners each working morning, once (`hiring.decide_over`,
  `decide_over_on`), until a decision or a new date; the candidate is never
  told it is overdue: their page keeps the date and, once it has passed,
  adds If you have not heard from ADspace by then, please contact ADspace at
  {the careers reply-to mailbox} (`careers_read` `contact`, from
  `mail_sender('careers')`, never typed; the user, 2026-11-20). The
  new date's email reads Decision date updated: {position}, apart from the
  outcome emails. A hiring email sent by a system account (the super
  admin) closes Yours sincerely, ADspace Hiring Team, never the account's
  name over ADspace (`system` from each prepare; no prepare answers the
  colleague's own address).
- Hiring times (2026-11-20): every time a candidate or the team waits on
  (the times offered, a reply-by, the interview, the decision date) reads
  as `ADspaceClock.due` writes it, 21 Nov 2026 (Saturday), 10:00am:
  `hiring_when` in the emails, the bell and the history, the console's
  card and `/careers/`; a time gone by (sent, approved, held) reads without
  its weekday.
- Internship and Part-time contracts carry no statutory contributions (the
  user, 2026-11-20: "intern and part time contracts, all no statutories
  epf, socso eis"): their Deductions clause names no EPF, SOCSO or EIS, and
  reads The Employee shall not be entitled to contributions under the
  Employees Provident Fund Act 1991, the Employees' Social Security Act 1969
  or the Employment Insurance System Act 2017.; a full-time contract is
  unchanged. No template bracket or field mark is left in print (the
  items [a], [b] … aside).
- Before the first hire (2026-11-20, the user: "Check before the first real
  hire: these parts, fix all"):
  - every reply-by, an invitation's and an offer's or contract's, ends at
    6:00pm Malaysia time on its day (`hiring_day_end`; an invitation never
    past its last time offered), written with its weekday and time;
  - every line on the candidate's page asking them to contact ADspace names
    the careers mailbox (`careers_read` `contact`, on every answer, a
    refusal's too; `mail_sender('careers')`, never typed), and every
    candidate email replies to it: the HR mailbox (hr@adspacestudios.com,
    Settings, Agency profile: Reply-to mailboxes; the user, 2026-11-20);
  - Keep in talent pool and Not proceed email the candidate only once the
    Undo window passes (`send_undo_seconds`, the one queue every email a
    colleague sends waits in, `docs/rules/messages.md` Undo send; the
    page asks hiring-mail `outcome`, which queues it, never timed in the
    tab; read Queued, the Undo bar naming it the whole window,
    `ADspaceWords.line.sendsIn`: Outcome email to {name} will be sent in
    1 minute.); Reopen (Undo, filed only once the database holds it)
    cancels it, the drain never sending a decision reopened meanwhile, and a
    decision reopened is refused the email (`no-email`); the decision is
    asked first, and the
    Google Meets of the interviews it cancelled (`hiring_decide` `meets`)
    are removed after it, never before;
  - Proceed promises no offer: the page reads ADspace will contact you
    about the next step. (Status Application in progress) until an offer is
    sent; a candidate who declined the talent pool reads ADspace will not
    keep your details on file.;
  - Send new times on a confirmed interview not yet held asks first and
    cancels it, its Meet taken off where the calendar allows (else the team
    is told to remove it; the candidate's email says the link no longer
    applies) and the candidate emailed; Keep in talent pool and Not proceed
    cancel it too, its Meet with it (`hiring_invite`, `hiring_decide`);
  - an offer or contract past its reply-by with no answer is filed once
    (`hiring_docs_expire`, every fifteen minutes) and the candidate emailed
    by `hiring-mail`'s drain (woken by the database with the wake secret;
    `hiring_expire_mail_claim` takes each row once), and HR told once
    (`hiring.doc_expired`, An offer or A contract expired with no reply); a
    declined offer tells HR once too (`hiring.declined`): each through
    `hiring_tell_once` (who is told: the candidate's Owner, their interview
    panel and whoever follows them, never everyone at Hiring; ROLES AND
    ACCESS, 2026-12-09), `dedupe_key` `{kind}:{document}:{colleague}`,
    the notice opening the candidate, never its name
    (`2026-11-21-offer-declined-or-expired-told.sql`; the user, 2026-11-21:
    "yess", reversing 2026-11-20's email alone);
  - Make colleague carries the confirmed contract's salary into Personnel
    (trigger `hiring_candidates_pay_to_personnel`; never a figure on screen
    or in a history line; a salary already set is left alone);
  - the employment type reads in words (Permanent, full-time), and a
    document sent back carries its reason in the email.

- A colleague's interview sheet and scores are one card and are taken off as one (`hiring_sheet_remove`, 2026-11-23, the user: "interview sheet couldnt be deleted"): one's own from its ⋯, Remove with Undo where it happened (the sheet and the scores written back); another colleague's by HR alone (2026-11-29), Delete, asked first; never once the candidate is hired or closed. Filed on the candidate.
- Every notice, email, update and summary about a candidate reaches the candidate's Owner, their interview panel and whoever follows them alone (`hiring_tell`, `hiring_tell_once`; QR, 8 Dec 2026); anyone else at Hiring reads the candidate without being told. Follow or Unfollow is the candidate's ⋯ at Hiring Edit for a colleague not on it (`hiring_follow_set`, `hiring_follows`, `hiring_following()`).
- Hiring is its own section, after Team in the Company group (`?s=hiring`, `#sectionHiring`, its glyph a magnifier over a person (`hiring` in `js/icons.js`, Team's a clipboard holding a person; QR's choice, 9 Dec); HIRING SECTION, 2026-12-09; QR), drawn where `hiringOk()` reads (the granted part or a place on a live candidate); `?s=team&tab=hiring` and its `candidate=` and `ctab=` open it (`restoreView`), and every link a page writes reads `?s=hiring`.
- A candidate email's outcome is filed by hiring-mail as the service role once its prepare passed as the colleague, the step asked again (`hiring_mail_done`, `hiring_outcome_mail_done`, `hiring_doc_mail_done`, `hiring_confirmed_mail_done`, `voice_mail_done`, the service role's alone; `hiring_mail_open` the interview email's one check); the candidate's link key is read by hiring-mail alone (`hiring_mail_key`), never in a colleague's prepare nor a preview. A follower is told only while they hold Hiring at Work (`hiring_tell`, `hiring_tell_once`; SECURITY LOWS H, 2026-12-10, `tests/securityhsql.js`).
