# Client-Facing CRM Portal Engineering and Design Standard

This file is the standing instruction set for all work on this project. Follow it before planning, coding, reviewing, or declaring a task complete.

> **How this sits with the other two files.** `CLAUDE.md` and `DESIGN.md` record what this portal has already decided and why, usually because something was got wrong once. This file is the general standard. Section 2 settles any conflict: documented product behaviour (priority 3) beats this standard (priority 4). Where the two genuinely differ, the difference is recorded in Project Memory at the foot of this file rather than left for somebody to trip over.

## 1. Mission

Build a reliable, polished, client-facing CRM portal that feels intentionally designed and remains correct after every change.

The product must satisfy both tracks below:

1. Functional quality: workflows, permissions, data, validation, states, integrations, and recovery behavior are correct.
2. Experience quality: hierarchy, spacing, typography, composition, responsiveness, accessibility, and visual consistency are correct.

A task is incomplete if either track fails. "Mostly done", "works on my screen", and "the happy path works" are not acceptable completion criteria.

## 2. Instruction Priority

When instructions conflict, use this order:

1. Security, privacy, authorization, and data integrity
2. Explicit user requirements and acceptance criteria
3. Existing product behavior that is intentionally documented
4. This project standard
5. Local implementation convenience

Never weaken security, permissions, data correctness, or accessibility to obtain a cleaner visual result.

## 3. Required Working Method

For every non-trivial task, use this loop:

1. Inspect the current implementation before editing.
2. Restate the requested outcome and identify affected workflows, pages, roles, data, and components.
3. Identify ambiguity, edge cases, risks, and likely regressions.
4. Define concise acceptance criteria for behavior and appearance.
5. Make the smallest coherent change that solves the root cause.
6. Test the changed path and nearby dependent paths.
7. Inspect the rendered interface at required viewport sizes.
8. Fix all issues introduced or exposed within the agreed scope.
9. Re-run validation after the final edit.
10. Report what changed, what was verified, and any genuine remaining limitation.

Do not repeatedly redesign or rewrite stable areas while completing a narrow task. Preserve working behavior unless a change is required by the request or necessary to fix a verified defect.

## 4. Plan Before Editing

Before implementation, write a short internal plan containing:

- User goal
- Primary workflow
- Affected roles and permissions
- Affected pages, components, services, and data entities
- Existing behavior that must remain unchanged
- Acceptance criteria
- Edge cases and failure cases
- Test and visual verification plan

If the request is ambiguous in a way that materially changes product behavior, ask a focused question. Otherwise, state a reasonable assumption and proceed.

Do not use broad phrases such as "improve the UI" as acceptance criteria. Convert them into observable outcomes, such as consistent card padding, no clipped text at the narrowest supported width, visible keyboard focus, and a successful retry after a simulated request failure.

## 5. Source of Truth and Product Memory

Treat the repository, schema, migrations, tests, design tokens, component library, and documented product decisions as the source of truth.

Maintain the `Project Memory` section at the end of this file when a durable fact changes. Record only facts that will help future work, including:

- Approved product decisions
- Stable design tokens and component conventions
- Important workflow rules and invariants
- Role and permission rules
- Known integration constraints
- Verified test commands and viewport matrix
- Accepted technical debt and known issues

Do not store secrets, credentials, access tokens, personal data, temporary debugging notes, guesses, or stale implementation details.

Before adding a memory item:

1. Verify it from the current code, documentation, or an explicit user decision.
2. Check that an existing memory item does not already cover it.
3. Update or replace a stale item instead of appending a contradiction.
4. Include the date and the reason the fact matters.

## 6. CRM Workflow Correctness

Model important workflows explicitly as states and allowed transitions. Do not scatter workflow meaning across unrelated UI conditionals.

For each workflow, define:

- Starting state
- Allowed actions
- Required inputs
- Validation rules
- Role or permission requirements
- Success state
- Failure state
- Retry behavior
- Cancellation behavior
- Duplicate-submission behavior
- Audit event
- Notification side effects
- Re-entry behavior after refresh or navigation

Examples include lead qualification, opportunity stages, task assignment, approval, invoice status, client onboarding, document collection, ticket escalation, and record archiving.

### Workflow invariants

- The server enforces authorization. Hiding a button is not access control.
- State transitions are validated on the server.
- Important writes are transactional where partial completion would corrupt data.
- Retried requests do not create duplicate records or repeated side effects.
- Destructive actions require explicit confirmation and communicate consequences.
- Long-running actions expose progress and do not invite repeated submission.
- Dates, time zones, currencies, locale formats, and rounding rules are explicit.
- Changes to sensitive or business-critical records are auditable.
- A failed action never displays a false success state.
- Refreshing the page does not lose a successfully persisted change.

## 7. Required Interface States

Every data-driven view and action must deliberately handle relevant states:

- Initial loading
- Background refresh
- Empty result
- Filtered empty result
- Partial data
- Success
- Validation error
- Permission denied
- Network or server failure
- Timeout
- Retry
- Offline or disconnected behavior, if applicable
- Disabled or unavailable action
- Unsaved changes
- Concurrent update or stale data
- Deleted, archived, or missing record

Do not leave raw exceptions, undefined labels, blank panels, infinite spinners, layout jumps, or silent failures in the client-facing interface.

Error messages must explain what happened, preserve the user's work when possible, and offer a useful next action. Do not expose stack traces, internal identifiers, database details, or sensitive information.

## 8. Design System First

Use shared tokens and reusable components. Do not introduce arbitrary one-off values when an appropriate token or established component exists.

At minimum, define and use tokens for:

- Color roles
- Typography roles
- Spacing
- Container widths
- Breakpoints
- Border radii
- Borders
- Elevation
- Motion
- Focus rings
- Layering and z-index

Prefer semantic names such as `surface`, `text-muted`, `border-subtle`, `danger`, and `focus-ring` rather than names tied to a specific color.

### Suggested spacing scale

Use a restrained base scale for local spacing:

- 4 px: icon or micro adjustment
- 8 px: tightly related items
- 12 px: compact control grouping
- 16 px: standard internal gap
- 24 px: card padding or related section separation
- 32 px: strong component separation
- 40 px: compact section rhythm
- 64 px: standard section rhythm
- 104 px: large editorial or landing-page separation

Use spacing to communicate relationships. Related items sit closer together than unrelated items. Avoid random values unless optical correction clearly requires one.

### Typography

- Use a limited type scale with named roles.
- Maintain a clear difference between page title, section title, card title, body, label, caption, and metadata.
- Keep body text readable, usually 16 px or larger for primary reading content.
- Use comfortable line height, usually 1.4 to 1.6 for body copy.
- Avoid very long line lengths. Aim for roughly 45 to 75 characters for reading-heavy content.
- Do not use font weight alone to communicate state or importance.
- Prevent clipped labels, orphaned headings, and awkward wrapping at narrow widths.

### Color and contrast

- Use color by semantic role, not decoration alone.
- Meet WCAG AA contrast for text and meaningful controls.
- Never rely on color alone to communicate status, error, or selection.
- Reserve saturated accent colors for meaningful actions and state.
- Use neutral surfaces and borders to create structure before adding shadows.

### Shape, borders, and elevation

- Use a small, consistent radius scale.
- Use shadows sparingly and consistently.
- Do not make every section a floating rounded card.
- Establish hierarchy with spacing, alignment, typography, and surface contrast before decorative effects.

## 9. Golden Ratio and Proportional Composition

Use the golden ratio as a compositional guide, not a rigid law.

Recommended applications:

- Primary and secondary page columns near 61.8% and 38.2%
- Hero copy and supporting visual proportions near `1.618fr 1fr`
- Main work area and contextual sidebar near `minmax(0, 1.618fr) minmax(280px, 1fr)`
- Large section rhythm using Fibonacci-like steps such as 16, 24, 40, 64, and 104 px
- Deliberate placement of a dominant focal element and a supporting element

Do not force golden-ratio math onto:

- Small controls
- Dense tables
- Form field heights
- Touch targets
- Mobile layouts that need one-column stacking
- Situations where accessibility or content legibility requires another proportion

For dashboards, prioritize task efficiency. Dense operational information may use balanced grids, while summary or executive views can use stronger proportional hierarchy.

## 10. Design Principles to Apply

Use these principles deliberately and explain the relevant ones when making significant design decisions:

- Visual hierarchy: the next important action or information is obvious.
- Proximity: related content is grouped together.
- Similarity: visually similar items behave similarly.
- Alignment: elements share clear visual axes.
- Repetition: tokens and components create consistency.
- Contrast: emphasis is meaningful, not everywhere.
- Common region: boundaries clarify groups without excessive boxes.
- Progressive disclosure: advanced or secondary controls appear when needed.
- Recognition over recall: users should not need to remember hidden rules.
- Jakob's law: follow familiar CRM and web interaction patterns unless there is a strong reason not to.
- Hick's law: reduce unnecessary choices at each decision point.
- Fitts's law: primary targets are comfortably sized and easy to reach.
- Error prevention: constrain invalid choices before relying on error messages.
- Content-first design: real content and realistic extremes shape the layout.

## 11. CRM Layout Guidance

### Navigation

- Keep information architecture stable and predictable.
- Clearly indicate the current location.
- Separate global navigation, workspace navigation, and record-level actions.
- Avoid hiding frequent desktop actions behind unnecessary menus.
- On mobile, prioritize the main task and collapse secondary navigation safely.

### Dashboards

- Start with decisions and actions, not decorative metrics.
- Give one area clear primary emphasis.
- Use consistent time ranges, units, and comparison logic.
- Label charts directly where possible.
- Provide empty, loading, error, and no-permission states.
- Do not use a chart when a number or compact table communicates the answer faster.

### Tables and lists

- Keep column alignment and formatting consistent.
- Provide useful sorting, filtering, search, and reset behavior.
- Preserve filter state when appropriate.
- Make row actions discoverable without creating visual clutter.
- Support long values, missing values, and narrow screens.
- Confirm bulk actions and clearly state the number of affected records.
- Use pagination or virtualization deliberately and preserve context after navigation.

### Forms

- Use a logical reading and tab order.
- Keep labels visible. Do not use placeholders as the only label.
- Group related fields and separate distinct tasks.
- Explain formatting constraints before submission.
- Validate at useful times without interrupting normal entry.
- Focus the first invalid field on failed submission and provide a clear error summary when the form is long.
- Preserve entered data after recoverable failures.
- Clearly distinguish save, cancel, delete, and secondary actions.

### Record detail pages

- Present identity, status, ownership, and primary action near the top.
- Separate stable facts from activity history.
- Make status changes explicit and auditable.
- Keep related records and contextual actions accessible without overwhelming the main task.

## 12. Responsive Design

Design from content constraints, not only named devices.

At minimum, inspect these viewport widths unless the project specifies another matrix:

- 320 px
- 375 px
- 768 px
- 1024 px
- 1440 px

Verify:

- No horizontal page overflow
- No clipped, overlapping, or hidden essential content
- Logical one-column stacking when columns no longer fit
- Touch targets are at least 44 by 44 px where practical
- Dialogs fit within the viewport and remain closable
- Tables have an intentional narrow-screen treatment
- Fixed or floating elements do not cover content or actions
- Focused inputs remain visible when the software keyboard appears
- Text remains readable at browser zoom up to 200%

Do not treat desktop shrinkage as mobile design. Reorder, collapse, or simplify based on task priority.

## 13. Accessibility Is a Completion Requirement

- Use semantic HTML and native controls where possible.
- Every interactive element is keyboard accessible.
- Focus order follows visual and task order.
- Focus indicators are clearly visible.
- Inputs have programmatic labels and useful error associations.
- Icons used as controls have accessible names.
- Dialogs trap and restore focus correctly.
- Status updates use appropriate live regions when needed.
- Headings follow a logical hierarchy.
- Reduced-motion preferences are respected.
- Color contrast meets WCAG AA.
- Critical workflows are usable without a pointer.

Automated accessibility checks are useful but do not replace keyboard and screen-reader-minded inspection.

## 14. Motion and Feedback

- Motion must explain change, preserve context, or confirm an action.
- Keep routine interface transitions subtle and short.
- Avoid decorative motion in dense operational workflows.
- Show immediate feedback after user input.
- Use optimistic updates only when rollback and error recovery are clear.
- Prevent repeated submission while a write is pending.
- Respect reduced-motion preferences.

## 15. Engineering Quality and Change Safety

- Understand the existing architecture before adding a new abstraction.
- Fix the root cause instead of layering compensating patches.
- Prefer small, typed, testable functions and clear data boundaries.
- Reuse established components when their behavior fits.
- Do not duplicate business rules in multiple layers without a defined source of truth.
- Validate untrusted input at system boundaries.
- Never trust client-provided roles, record ownership, pricing, or status.
- Avoid global style changes for a local visual problem.
- Avoid high-specificity CSS and unexplained overrides.
- Remove temporary logging, test data, dead code, and debugging UI before completion.
- Do not silently suppress errors to make tests or the interface appear clean.
- Do not replace a stable subsystem merely because a rewrite feels simpler.

When changing a shared component, identify and inspect all important consumers.

## 16. Data, Security, and Privacy

- Apply least privilege to every role.
- Test both allowed and denied actions.
- Separate authentication from authorization.
- Avoid exposing sensitive fields in responses, logs, analytics, or client state.
- Protect against common injection, request forgery, cross-site scripting, insecure direct object references, and unsafe file handling.
- Use secure defaults for sessions, cookies, password flows, and tokens.
- Define data retention, archive, restore, and deletion behavior.
- Use audit logs for security-sensitive and business-critical actions.
- Confirm destructive or irreversible operations.
- Never use real client data in screenshots, fixtures, demos, or logs without explicit authorization.

## 17. Testing Strategy

Use the appropriate combination of:

- Unit tests for business rules, formatting, and pure logic
- Integration tests for database, authorization, APIs, queues, and third-party boundaries
- End-to-end tests for critical user journeys
- Accessibility checks for semantics, contrast, and keyboard flow
- Visual regression checks for stable client-facing screens
- Manual exploratory checks for edge cases and visual quality

Critical end-to-end journeys should include, when relevant:

- Sign in, sign out, session expiry, and recovery
- Role-based access and denied actions
- Create, read, update, archive, restore, and delete
- Search, filter, sort, pagination, and empty results
- Assignment, approval, and workflow transitions
- Duplicate submission and retry
- Network failure and recovery
- Unsaved changes and navigation
- Concurrent edits or stale records
- Notification and audit-log side effects

Never change a test merely to make a failure disappear unless the required behavior has intentionally changed. Explain why the old expectation is no longer correct.

## 18. Visual QA Protocol

Code inspection alone is not visual verification.

For every meaningful interface change:

1. Render the affected screens with representative, empty, loading, error, long-content, and permission-restricted data.
2. Capture or inspect the required viewport matrix.
3. Compare alignment, spacing, typography, wrapping, contrast, component states, and responsive behavior.
4. Check nearby pages that share changed components or tokens.
5. Fix visible defects.
6. Repeat the render after the final code change.

Inspect specifically for common "AI-generated UI" symptoms:

- Too many rounded cards
- Excessive gradients, glow, glass effects, or shadows
- Repeated identical layouts without information priority
- Large empty areas beside dense content
- Arbitrary spacing and inconsistent alignment
- Too many accent colors
- Oversized headings in operational screens
- Generic marketing copy inside working product flows
- Decorative charts or metrics without a decision purpose
- Inconsistent icon styles or control shapes
- Placeholder content that hides real layout constraints

If rendered inspection is unavailable, say so explicitly. Perform all available structural and automated checks, but do not claim that visual quality was verified.

## 19. Regression Control

Before editing, establish a baseline for affected behavior and screens.

After editing, verify:

- The requested change works
- Existing critical paths still work
- Shared components did not change unexpectedly
- Permissions still deny unauthorized access
- No new console errors, failed requests, or runtime warnings appear
- No unexpected layout shift or horizontal overflow appears
- Build, type, lint, and relevant tests pass
- The final diff contains no unrelated cleanup or accidental generated files

When a new issue appears near completion, stop feature expansion. Classify it as:

- Introduced by this change
- Previously existing but exposed by this change
- Unrelated existing issue

Fix the first category before completion. Fix the second when it blocks the requested outcome or is safely within scope. Record the third clearly without pretending it was resolved.

## 20. Completion Gate

Do not say "done", "complete", "fixed", or "production-ready" until all applicable checks below pass.

### Functional gate

- Acceptance criteria are satisfied
- Happy path passes
- Relevant error and edge paths pass
- Permissions pass for allowed and denied roles
- Data persists and reloads correctly
- Duplicate actions and retries behave safely
- Integrations and side effects are verified or explicitly mocked

### Visual gate

- Rendered interface was inspected after the final edit
- Required viewport widths pass
- Loading, empty, error, success, disabled, and long-content states pass
- No overlap, clipping, overflow, broken wrapping, or unexplained layout shift
- Spacing, typography, color, icons, borders, and radii are consistent
- Primary action and information hierarchy are obvious
- The result looks intentional, not template-generated

### Technical gate

- Build passes
- Type checks pass
- Lint passes
- Relevant automated tests pass
- No new console errors or failed network requests
- No secrets, debug code, temporary fixtures, or unrelated changes remain
- Database changes include safe migration and rollback considerations

### Accessibility gate

- Keyboard-only path passes
- Visible focus passes
- Labels and error associations pass
- Contrast passes
- Dialog focus behavior passes
- Reduced-motion behavior passes when motion is present

If a check cannot be run, report exactly which check was not run, why, and the resulting risk. Do not convert "not tested" into "passed".

## 21. Definition of a High-Quality Final Report

At the end of a task, report:

1. Outcome
2. Main changes
3. Workflows and roles verified
4. Viewports and visual states inspected
5. Automated checks run and their results
6. Any unverified area or remaining risk

Use precise language. Example:

> Implemented opportunity-stage validation for Sales Manager and Sales Rep roles. Verified create, permitted transition, denied transition, retry, and refresh persistence. Inspected the opportunity board at 320, 768, and 1440 px in populated, empty, and request-error states. Build, type checks, targeted tests, keyboard flow, and console checks passed. Email delivery was mocked, so live provider delivery remains unverified.

## 22. Rules Against Superficial Completion

- Do not stop after the first successful render.
- Do not validate only the screen that was directly edited.
- Do not assume a responsive layout works because CSS contains media queries.
- Do not assume a workflow works because the button triggers a request.
- Do not hide an error instead of resolving or clearly handling it.
- Do not create broad redesign churn late in a task.
- Do not polish only the happy path.
- Do not mark known introduced defects as future improvements.
- Do not claim visual verification without inspecting the rendered result.
- Do not call a task complete while required checks are failing.

## 23. Recommended Project Artifacts

Maintain these artifacts as the project matures:

- Design tokens and component documentation
- Role and permission matrix
- Workflow state-transition diagrams or tables
- Critical user-journey test list
- Viewport and browser support matrix
- Error-message and status-language conventions
- Architecture decision records
- Database migration and rollback notes
- Known-issues register with severity and ownership
- Release checklist and rollback procedure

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
- The audit of 2026-11-07 (run 1, 0a858d0) and its scoped second run of
  2026-11-09 (5bd5452, the seven areas run 1 left): every confirmed finding
  of both closed the day it was found (`docs/DECISIONS.md`). Closed
  2026-11-21: `private/` trusts only its own key group
  (`adspace-portal-private`, `cf_private_files_key_id`); checked live, a
  media pass is refused there, by its own path and by a dot-segment one. The eight AI functions' `npm:@anthropic-ai/sdk` import is
  pinned to 1.10.0 and deployed (2026-11-21); `tests/fnpins.js` fails any
  `npm:`, `jsr:` or esm.sh import without an exact version. A creator's signed uploads are counted a
  booking a day since 2026-11-09; an AWS Budgets alarm is set (the owner,
  2026-11-21); the S3 lifecycle rule's storage-class half stays held. The client portal's sign-in, hunted
  2026-11-24 (`portal-login`, `portal_clients`, `get_portal`,
  `portal_work`, `portal_link_pass`, the stamp, sign-out, media-pass and
  sign-download for a contact, every function `authenticated` may run):
  nothing a client can reach crosses to another client; checked live,
  sign-ups are off and Auth's captcha refuses an emailed sign-in without
  a token. A Past client's contacts, and an inactive client's, are
  refused by every portal function, media-pass and portal-login as a
  stranger is, unless the team keeps the client's access on from its
  record (finding 3, closed 2026-11-24, `portal_client_open`,
  `tests/portalpastsql.js`). Left with the owner: GoTrue answers an unknown
  address differently from a known one (captcha per probe), and the email
  code's length and expiry are dashboard settings.
- None open from the audit of 2026-10-16's five must-fix findings: 1
  (`delete_client` refused no one), 2 (a creator's file address drawn
  unescaped in the console), 3 (a post link holding a quote) and 4
  (`sign-upload` signing any extension, type and size for a day) closed
  and live on 2026-10-17; 5 (three internal helpers open) was already
  closed by `2026-09-27-internal-helpers-stay-internal.sql`.
- The same audit's second batch (A to N) closed and live on 2026-10-17:
  Malaysia's day in every function (A), a team send-back holding against
  the client's link (B), a WhatsApp send never repeated by itself (C), the
  review settings held to their columns (D), admin made only by an admin
  (E), a quoted letter priced as quoted (F), every AI run that reached the
  model counted (G), the legacy bucket unlisted (H), the backup's CLI
  pinned (I), the CDN scripts pinned by hash (J), the portal's unused
  weight shed (K), creator codes from a strong source (L), every stored
  link held to the web (M) and three guard suites (N). Declined by the
  user: 6, 15, most of 20, and any change to the root pages. The three
  helpers restated with a grant after INTERNAL HELPERS STAY INTERNAL
  (`ops_due_decider`, `option_qc_count`, `ops_owner_may_move`) closed again
  on 2026-10-18 (`2026-10-18-internal-helpers-closed-again.sql`);
  `tests/sql.js` holds every helper's last word in the schema a revoke.
- The audit of 2026-10-10 closed in five batches (the last, F3:
  a media pass per client folder). Checked live on 2026-09-27: every public table has row level
  security on, no policy reads `true`, and every policy asks `allowed()`,
  which answers false for anybody who is not an active colleague. The
  internal helpers the API could still reach are closed
  (`2026-09-27-internal-helpers-stay-internal.sql`). A client's billing
  columns, readable by every section that reads clients, are withheld from
  the table and answered by the Billing part (2026-09-28,
  `2026-09-28-client-billing-columns.sql`).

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
- 2026-11-26, `hiringiv` (the five list fixes, which touch neither
  Settings nor Hiring's settings): "its Edit opens the figures, the reply
  time among them" fails at 1280 and 390, and failed the same on the
  branch's base (c881fdb, main with #1479, Settings sheets on one line):
  the Time limits sheet no longer reads its three figures' words as the
  suite asks. Held here until it ships.
- 2026-11-26, `waapprove` (review fixes S3, which touches no Settings sheet): Settings › Due dates' sheet
  holds no field labelled Remind after, so the suite times out; it fails
  the same on main a6157c5, likely from #1479's relabelled sheets. Held
  here until it ships.
- 2026-11-26, `hiringheld` (the unslop pass, which touches no Settings
  sheet): "its Edit asks the decision time" fails at 1280 and 390, as
  `hiringiv` and `waapprove` do, from #1479's relabelled Settings sheets.
  Held here until it ships.
- 2026-11-26, `weight` (review fixes S4, whose always-loaded scripts are
  108 bytes smaller than main's by gzip): the console reads 1328.8 to
  1328.9 KB against its 1328.8 KB budget on main 2800345 itself; the
  hiring Settings sheets (`hiringheld`, `hiringiv`: no decision or reply
  time field under its old label) fail the same on main, likely with
  `waapprove` from #1479's relabelled sheets. Held here until they ship.
### Not built, or waiting on the user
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
- Overdue reminders on WhatsApp (a template of our own, sent by hand beside
  the email): mocked up and approved, held (the user, 2026-10-28: "dont
  build the whatsapp first"). The email reminders are built.
- A supplier's approval email sent by itself on Approve: held until the
  portal's flows are settled (the user, 2026-10-27, SUP-11); Approve asks
  and the sheet sends at its Send.
- The closed loop, from quotation to report: held until the team has
  worked in the portal past its first month (the user, 2026-11-25: "this
  is our first month … I don't suggest to build to lock it entirely yet …
  we will be building it so that it closes the loop entirely"). To build
  then: a signed quotation is Activated, each plan or package one service
  line over its period; content months made within that period (and
  refused outside it, an admin excepted); a monthly report opened only once
  the month's work is posted. Until then the links stay soft: New month
  warns No service line and refuses nothing, and a report needs its month
  and planned content alone (`docs/rules/services.md`, `docs/rules/reports.md`).
- S3 (`docs/S3-STORAGE.md`), built 2026-09-28. The daily report
  (`s3-sweep`, 03:17 MYT) is deployed and scheduled, and nothing is ever
  deleted (the user, 2026-09-28). The user's part is done (2026-10-12: the
  sweeper's list-only policy, the old upload key retired, the lifecycle
  rule's housekeeping half). Held: the storage-class half, until storage
  nears 100 GB or the Free Tier ends.
- Documents:
  - Expiring links: built for a campaign's invoice PDF (`sign-download`,
    five minutes, 2026-10-02), on since 2026-10-03
    (`docs/S3-STORAGE.md` §5 done). Letters are never stored (redrawn on
    Download); each published version of a report keeps its PDF as it went
    out (2026-10-07), read back only through `sign-download`. Content Review media and creator drafts open only with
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
- Growth (the user, 2026-10-04): a private My growth page (approved first
  time, revision rounds, quality check first time, on time, by format,
  shared only by the member) and a monthly AI read of a colleague's own
  client change notes are held until about December 2026, once My Work
  holds two to three months of real work (on 2026-10-04 it held one task).
  An AI check before AQC review is dropped (AQC review happens on
  WhatsApp); Wins and client words on an internal board are not wanted;
  Want to try is kept in view.
- Business figures (2026-10-05): every figure the user chose is a setting
  (follow-up limits, SST, term percentages, report deadline, grade bands,
  breach points and cap, dispute window). Left in the words on purpose:
  the taxes Meta charges on an ad account, printed in the ads report (WHT,
  SST, DCC, GST: statutory, not ours); the scorecard and department
  criteria maxima (the form's shape). The Creators List price bands stay
  fixed (the user, 2026-10-05: not needed).
- Backups (2026-10-10): the Supabase project is on the Free plan, which
  keeps none; the nightly encrypted dump to `private/backups/db/` stands in
  (`workers/db-backup/README.md`), running since 2026-10-11 (the owner's
  key and secrets set; the first scheduled run succeeded), its Supabase CLI
  pinned (2.121.0, 2026-10-17). Not covered: Handbook files in Supabase
  Storage. Bucket versioning on the backups: turned on by the user
  (2026-10-19), so a dump overwritten or removed is kept.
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
  against /verify/ 30 days after its hour began (2026-10-19); where a
  colleague copied a quotation's link 30 days after the copy (2026-11-25);
  the Activity record three years.
- Not started without the user:
  - the UX brief's batch 2 (colour, 16px fields, toasts, a floating button,
    icon and font changes);
  - onboarding organised around the team's procedures.
