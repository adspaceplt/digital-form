# Company assets: the approved plan

Approved by the user on 2026-12-05 from the mockups in the tests repository
(`walk/assets/`, screens 1 to 18 at 1280 and 390, `walk/assets/assets-mockup.js`
redraws them). Build from those screenshots; this file says what they hold.
Releases 1, 1b (2026-12-05) and 2 (2026-12-06) are built: their rules are `docs/rules/assets.md`. This
file keeps what is still to build.

## Where it lives
- **Team › Assets**, a tab after Hiring, with four views: Register, Loans,
  Deductions, Yearly check. Reached by Team access (admins, management, a
  department head given Team). A new access part `team.assets`
  (view < work < manage) guards it.
- **My records › Assets**, a view between Personnel and Health: what the
  colleague holds, what waits on them (acknowledge, accept or dispute, the
  yearly check), their loans, damage reports and assets returned.
- **Colleague › Onboarding › Assets** reads the register (replaces the
  `team_onboarding.assets` jsonb list, whose rows are moved into the register);
  Exit is not ticked while the colleague holds anything.
- **Settings › Assets** (People group, after HR and health).

## Records
- **Asset**: reference (`id_formats`, `AST-0001`), type, name, serial,
  location, condition (New, Good, Fair, Damaged), photos; purchase: supplier
  (`suppliers.id`), purchase date, cost, warranty end, receipt file (S3
  `private/assets/`), optional Bukku bill link. Current value is straight line
  over the type's useful life from cost, worked out monthly. Status is derived,
  never typed: Available, Assigned, On loan, Overdue, In repair, Lost,
  Disposed.
- **Assignment**: asset, colleague (`team_members.id`), handed over on, by,
  condition and photo, optional due back, the terms version acknowledged and
  when; return: received on, by, condition (Good, Fair, Damaged, Missing
  parts), photos, what is wrong, optionally a damage report started from it.
- **Loan**: one or more shared-gear assets, colleague, out, back by, for
  (purpose); one-tap acknowledge; returned on. Overdue past back by.
- **Repair**: asset, why (Warranty, Wear and tear, Damage report and which),
  repairer (`suppliers.id`), sent on, back by, cost, quote or invoice file,
  done on. The asset's record totals what repairs cost.
- **Damage report** (`DMG-0001`): asset, colleague, kind (Damaged, Lost,
  Stolen, Stopped working), happened on, what happened, photos, a police report
  for a theft; reported by the colleague or by HR or an admin for them.
- **Decision**: HR recommends (outcome, cause, cost capped at current value,
  % the colleague pays, amount, one payment or salary deduction over N months,
  note); an admin confirms or changes it (the final). Outcomes: Colleague pays,
  No charge, Company repairs, Insurance claim, Write off. The colleague accepts
  (a consent tick and their typed name, kept as the written consent) or
  disputes with a reason inside the dispute window, which returns it to HR.
- **Deduction lines**: one per month per accepted salary deduction; the
  Deductions view lists a month's lines for payroll (Copy for payroll,
  Download) and each is ticked once deducted in AutoCount. The report closes at
  nothing owed.
- **Disposal**: Sold, Scrapped, Lost for good, Donated; on, value received
  against current value, note, proof. History kept; Revert brings it back.
- **Yearly check**: opened each year; each colleague ticks what they still hold
  and says what is different; HR sees confirmed, waiting, difference.

## Settings (all editable; these are the defaults the user kept)
- Types and useful life (Laptop 4 years, Phone 3, Camera and gear 5; Access
  card, Key, Parking bay no value).
- Colleague pays, by cause: Fair wear, Accident, Negligence, Loss, each 100%,
  capped at the current value; changeable at each decision and by typing the
  amount.
- Who decides: HR recommends, an admin confirms or changes it.
- Dispute window: 7 days from the decision.
- Salary deduction: at most 12 months and RM 500.00 a month. Never above 50%
  of monthly wages with every other deduction (Employment Act 1955): checked by
  the database against the salary in force (`personnel_salaries`), never shown;
  this limit is not a setting and cannot be raised. Written consent required.
- Loans: overdue after 3 days unless set (release 1b); overdue tells the colleague and HR.
- Yearly check: every December, 30 days to answer.
- Asset terms: a template (English and 中文), versioned; a new version is
  acknowledged again.

## Notices (no email of its own)
Every step that needs a colleague is a bell notice (`ops_notifications`); the
team email digest (its own release) reads the acknowledge items. Kinds:
`asset.issued` (acknowledge), `asset.terms` (acknowledge), `asset.loan`
(acknowledge), `asset.loan_overdue` (colleague and HR), `asset.return_due`,
`asset.returned` (receipt), `asset.decided` (accept or dispute, open until the
window ends), `asset.reported` (HR), `asset.recommended` (admins),
`asset.disputed` (HR), `asset.check` (acknowledge), `asset.check_difference`
(HR). Whichever of the two releases merges second wires these into the digest.

## Releases
1. Built 2026-12-05: register, purchase details, assign, acknowledge,
   return, My records › Assets, Onboarding reading the register (the jsonb
   rows moved), Settings › Assets (types, terms), Asset numbers.
1b. Built 2026-12-05 (`docs/rules/assets.md`). Shared-gear loans by QR sheet (the user, 2026-12-05, replacing the loan
   sheet and its one-press acknowledge): Settings › Assets › Print QR sheet
   (items or a location, one A4 sheet an equipment area: a header printed
   once with the area name, a larger All gear here QR and "Scan to take out
   or return"; then a plain grid of cells, each the item's QR, name and code
   alone, no cut lines; the print rules; mockup `walk/assets/scan-6-label-sheet-a4.png`);
   `/scan/?a={asset code}` and `/scan/?l={location}` behind `js/gate.js`,
   the link granting no access (a new page: Page availability, the walks,
   chrome); one code read by the phone's camera opens the item, one press
   Take out or Return (anyone may return; the record names who) with Undo
   (scan-1 to 3); Scan mode in the page reads codes into a list (a tick or
   haptic, never twice, × to remove), then Take out all or Return all, each
   line stamped with who and when, then Undo (scan-4, 5); All gear here a
   tick list doing the same; overdue after N days (optional setting, 3):
   the bell to the colleague and HR, and the team digest; Team › Assets ›
   Loans who holds each item since when, the asset's scan history (19 to 21).
   A loan row an asset: out_at, out_to, back_at, returned_by; shared gear is
   a type in the `gear` group. Its acknowledge kinds join `team_mail_ack_kinds`
   once the team reminders have landed.
2. Built 2026-12-06 (`docs/rules/assets.md`): damage reports, decision (HR then
   admin), accept or dispute, deduction list, repairs, disposal, yearly check,
   the rest of Settings.

Every record has add, edit, its ⋯ and Select for several; delete only where
nothing names it (an asset with history is disposed, never deleted); every act
is filed in the Activity record.
