<!-- triggers: js/agent.js supabase/functions/portal-agent -->
# The Assistant (`js/agent.js`, `portal-agent`, `2026-11-13-portal-assistant.sql`, `2026-11-13-assistant-actions.sql`)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-17 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- Ask in the console's head (`#agentOpen`, Ctrl + J; the user, 2026-11-13:
  "ok approve, all colleagues, build all phases") opens `#agentSheet`: beside
  the page at a desk, a card above the tab bar on a phone. Every active
  colleague is offered it; the conversation stays until Clear or the tab
  closes (R4: `sessionStorage` `adspace-agent:{colleague id}`, what was
  asked and answered and the conversation Claude reads, read back on the
  panel's first open, every read and write in try/catch; a card is not
  kept).
- The answer arrives as it is written (R4, 2026-11-30): the page asks with
  `stream: true`, the function answers `text/event-stream`, one JSON line
  an event (`start`, `text` pieces, `tool` as a read is asked for, `end`
  holding what the whole answer held), and a function before R4 answering
  whole is read as before. The dots name the step under way (`STEP`:
  Reading tasks, Reading the client; Preparing a change). While it is
  written the send button is Stop (the `halt` glyph, tonal): it cancels the
  stream, which stops the request to Claude (the press counted as
  incomplete, as a timeout is), and says Stopped. with Try again; a refusal
  that may pass on its own (busy, slow, failed, expired, not reached)
  offers Try again, which asks the same question again without writing it
  twice. Effort stays medium: `tests/prompts/bench.js` measures low against
  it (steps, seconds, tokens, answers) where the key is held, and a change
  waits on its numbers.
- The three starting questions fit the page (`chipsFor`): a client open,
  This client, Late for this client, Content sets waiting; Clients,
  Overdue follow-ups, Follow-ups this week, Clients by stage; Content Review,
  Reports, a task open and the team view each their own; else My day,
  Waiting for you, Due this week; each only where the colleague may read
  it.
- The page holds the conversation and posts it whole to `portal-agent`, which
  asks Claude (`AGENT_MODEL`, unset `claude-opus-5-5`; server-side fallback
  on) with a fixed list of tools and runs none of them: every tool runs on the
  page as the colleague. A tool belongs to one module or to none
  (`TOOL_MODULE`, `NO_MODULE`); a tool of a module switched off is not
  offered, and a result of one is passed on as `module-off`, read from the
  caller's `modules_read` (`modulefn`). A read (`find_clients`, `client_summary`,
  `list_tasks`, `waiting_on_me`, `list_reports`, `find_colleagues`,
  `client_months`, `list_sets`, `list_campaigns`, `find_contacts`, and
  every other section since 2026-11-19, the user: "some questions it doesnt
  answer"): `overdue_invoices` (bukku-sync `invoices`, `clients.billing`),
  `client_billing` (`client_billing()`, complete or the fields missing,
  never its numbers or addresses; `clients.billing`), `list_quotations`
  (`ADspaceQuotes.stateOf`; `clients.quotes`), `creator_payments`
  (`creator_payments_queue`), `find_creators`, `creator_bookings`
  (`creator_bills_list`; the three at `campaigns.creators`, an amount only
  where the function answers one and `campaigns.pay` is held),
  `find_suppliers` (`suppliers_list`, never bank details, an NRIC, a number
  or an email; `suppliers`), `dashboard_figures` (the Dashboard's own
  periods, rules and counts: `ADspaceOverview.span`, `.can`, `ops_reports`,
  `ADspaceSales.figures`), `find_documents` (`register.documents` or
  `register.hr`, HR Letters only at `register.hr`; Letters of Offer at
  `clients.documents`), `list_scripts` (`scripts`), `find_links` (`links`),
  `activity_record` (`sectionAllowed('activity')`, its policy answering the
  rest), `message_log` (`wa_messages`, `mail_log`; `whatsapp`), `handbook`
  (every colleague; a question's words matched in each current version's
  text, `handbook_texts`, and up to three 800-character passages a
  document answered, `doc_id` one document's words whole to 20,000; an
  archived file never; QR, 2026-12-08) and `search_portal` (console search's own reads,
  `ADspaceSearch.find`, each result opened as search opens it). Each makes
  the screens' own reads under their policies, asks `may()` first (refused,
  it answers `no-access` with `what` it would have read and the section
  as the rail names it, which Claude says as "You do not have permission
  to view {what}. Please ask an admin.", never a key or a level), and
  never sends a contact's email or number, bank details, an NRIC, a salary
  or a code; an email or number in a name, note or summary is masked on
  the page, and one typed into a question by the function. `list_tasks` with a `query` finds a
  task by its words as My Work's search does (every task the colleague may
  see, open, finished or cancelled; title, code, description, brief,
  client or number), every word matching and a platform by any of its
  names (xhs, rednote, 小红书; IG; FB; a short name a whole word), words
  such as the and task left out, task 1008 a number: one search,
  `ADspaceOps.taskSearch`, My Work's own, read whole before it is matched; the prompt tells Claude to search again
  in fewer words before saying a task is not there (the user, 2026-11-13:
  "find the xhs account renewal task" found nothing). A client's name and its work go to
  Claude (approved by the user for the assistant, 2026-11-13).
- One read for a question asked whole (R2, 2026-11-30; audit 2026-11-29:
  2.9 model steps an answer, a question across clients one call a client):
  `list_clients` (every client the colleague may see, a stage, `leads`,
  a colleague in charge or Sales by, industry, market, `past_follow_up`,
  by the Clients list's own limits in Settings; how many in each stage),
  `client_overview` (`client_summary` and the client's months, sets,
  campaigns, billing, quotations and unpaid invoices, each part at its own
  access, a part refused named in place), `sets_waiting`
  (`review_sets_waiting`, as the Dashboard reads it), `follow_ups` (leads
  past their follow-up time and calls' next actions due within seven days
  or late; me, everyone or a person), `my_day` (`ADspaceOps.mine`, the
  Dashboard's Me tab, with the asker's meetings this week and follow-ups;
  a candidate waiting is A candidate, never a name), `task_detail` (the
  task, others on it, its remarks through `ADspaceOps.commentsOf`, its
  extension requests) and `team_workload` (`ops.all`: each colleague's
  open, late, due this week and without a due date, delivered this month
  by `ops_reports` where the Dashboard's figures are allowed). The prompt
  (version 4) names which read answers which question and asks for every
  read a question needs in one turn; the page runs a turn's reads
  together.
- No bare "unable to answer" (the user, 2026-11-19): a question no tool
  answers is met by naming the section that holds it and `open_page` to it
  (`kind` section: every route, a section's tab such as Overdue invoices,
  Payments, the Email log or Hiring, and the Activity record's sheet; or a
  record, or a `search_portal` result); a button is drawn only where
  `sectionAllowed` (bridged as `ADspaceAdmin.sectionAllowed`) and the
  tab's key let the colleague open it, else Claude is told no-access.
- A change is a `propose_*` tool, drawn as a card of what will be written,
  from and to (`.ag-confirm`, its act Confirm, else the screen's own word:
  Book, Create, Publish, Unpublish, Send); nothing is written until it is
  pressed, through the function the screen uses (`ops_create_task`,
  `ops_assign_task`, `ops_request_due_change`, `ops_add_comment`, a Calls
  and visits row with the lead moved to Contacted, `sm_report_sent`); Undo
  where the screen offers one (Reassign, the call, Mark as sent); filed
  `assistant.task`, `assistant.call` or `assistant.report` (… confirmed
  through the Assistant) beside the section's own line; what was confirmed,
  cancelled or undone is told to Claude with the next question. `open_page`
  draws a button to the record on its own screen (`client_month` the
  client's Months). The assistant never deletes, sends to a creator or
  supplier, writes an email, or changes money, billing, quotations, access
  or performance: no change among its tools does (it reads them where the
  reads above allow). Captions, scripts, checklists
  and commentary stay their own screens' Write with AI.
- Actions behind their card (the user, 2026-11-13: "approve build both",
  the mockups "Assistant · actions with Confirm" and "Assistant · phone"):
  - `propose_meeting` books a client month's meeting as its Meeting sheet
    does (`ops_engagement_set_meeting`, then `meet-create` for a Google Meet,
    the default; On site takes a Google Meet off): the month must be the
    client's and open, a Google Meet from the next half hour; the card reads
    Client, Month, When (to when, MYT), Channel, Led by; done, the link joins
    it with Copy message (`ADspaceOps.meetingMessage`) and Open month; a slot
    the calendar holds (`slot-taken`) is refused in the card and the month
    put back; Undo moves an earlier event back or takes this one off;
    filed `assistant.meeting`.
  - `propose_campaign` makes a creator campaign as New campaign does (a
    draft, its creators, its person in charge, a link key; Active clients;
    Creators: Campaigns at Work), filed `campaign.created` and
    `assistant.campaign`; no Undo (its way out is Delete, never the
    Assistant's).
  - `propose_publish_set` / `propose_unpublish_set` as the set's head does
    (Content Review: Sets at Work, an empty set never published), Undo the
    other way, filed `set.published` / `set.withdrawn` and `assistant.set`.
  - `propose_whatsapp` sends an approved template to a client's contact
    through the composer's path (`wa_compose_prepare`, the purpose's own
    template read afresh, else one named for a plain message; never a
    Document header; `wa-send`, which files it before Meta is asked;
    `ADspaceWhatsApp.may`): the card reads To (greeting and number),
    Template and its category, Sent recently, and the message as it will
    read; sent within `wa_repeat_hours`, it says so in warn and its act
    reads Send again (`again`); filed `assistant.whatsapp`.
  - `propose_schedule` keeps any of a reminder, Mark as sent, Add task,
    Publish or Unpublish set and a WhatsApp approval reminder, feedback
    request or representative for later (`agent_schedules`, RLS on, no
    policy, no grant; `agent_schedule_add` with `bad-time` (a minute to 92
    days ahead), `bad-kind`, `bad-condition`, `too-many` past 50 waiting,
    and the kind's own refusals at the colleague's access now;
    `agent_schedule_cancel`, `agent_schedule_list`), with an optional
    condition (`set_undecided`, `report_not_sent`, `task_open`); Undo
    cancels it; filed `assistant.schedule`. A Google Meet is never
    scheduled. pg_cron `agent-schedules` runs `agent_schedules_run()` every
    five minutes: each row due as the colleague who confirmed it
    (`request.jwt.claims`, as `ops_recurring_daily`), their access asked
    again (a Mark as sent filing the day it wrote), a condition no longer holding Skipped, a refusal or a fault
    Failed and told to them (`assistant.failed`); a reminder is a notice to
    the bell and the phone (`assistant.reminder`, opening its task, report
    or client); a WhatsApp is queued through `wa_enqueue` under the
    colleague's name after Sent recently is asked; `jobs_watch` counts the
    failed runs for the admins' morning notice.
  - Release 3 (the user, 2026-11-30), each through its screen's own
    function, the database asking again at Confirm, checked on the page
    (`LOOSE`): `propose_decide_extension` (Approve or Decline, the request
    asked of the colleague, an admin at Manage; `ops_decide_due_change`;
    filed `assistant.extension`, key); `propose_next_stage` (Move, the step
    My Work's step card offers, `ADspaceOps.nextStage`;
    `ops_transition_task`, a step needing the draft's link left to My
    Work; Undo where the workflow goes back; `assistant.stage`);
    `propose_edit_task` (one of title, brief or priority a card;
    `ops_set_content_desc` the words after a code, `ops_update_task` the
    rest, a priority only its setter's or at Manage; Undo;
    `assistant.task`); `propose_take_task` (Take, a task offered to the
    team, its owner named as told; `ops_take_task`; no Undo, as the screen;
    `assistant.taken`); `propose_tick_item` (Tick, an item named by its
    words or id, unclear words listing the checklist to Claude;
    `ops_set_checklist`; Undo unticks; `assistant.checklist`);
    `propose_followup_done` (Mark done, a client's open follow-up by its
    `follow_up_id` or words, as the Clients list's Done, filed
    `client.action_done` beside `assistant.followup`; Undo reopens it);
    `propose_meeting_not_needed` (a month as needing no meeting,
    `ops_engagement_set_meeting` with `p_na`; a month on the shared
    calendar left to its Meeting sheet; Undo brings back the meeting it
    had; `assistant.meeting`). Labels and sections:
    `2026-11-30-assistant-r3-activity.sql`.
  - `propose_client_stage` (QR, 2026-12-08: the Assistant suggests, the
    colleague moves it with one press): a lead's stage among Lead,
    Contacted and Proposal sent alone, at `clients` and `clients.leads`
    Work, as the record's select moves it (`clients` update guarded on the
    stage it had, filed `client.stage` worded by `ADspaceCRM.movedWord`
    beside `assistant.client`); Active, Paused and Past stay on the record,
    which asks for billing, a Client ID or a reason; Undo moves it back.
    `2026-12-08-assistant-handbook-stage.sql`.
  - A card is drawn from elsewhere on the page by `ADspaceAgent.propose(name,
    input)` (MORNING WATCH, 2026-12-01: the Dashboard's Needs you today):
    the panel opens on the same card, checked, written, filed and undone
    as Claude's; a name that is not a change draws nothing.
  - The sheet's head holds Scheduled n (`#agentSched`, drawn while the
    colleague has any, n those waiting) opening the list (`#agentSchedBox`:
    each run's name, when and kind, Cancel while it waits, else its state
    and what happened); the empty conversation lists what the Assistant can
    do, Find and Do, after you confirm, then what waits (`#agentSchedHome`).
    The stand-in runs due rows through `window.__agentRun()`.
- A question is an AI use of its own (`ai_drafts.purpose` `agent`, 30 a
  person a day, AI usage's Assistant column): counted before Claude is asked
  (`ai_agent_claim`), each later step naming it (`ai_agent_turn`, the
  caller's own, under 30 minutes, twelve steps at most), its tokens added
  (`ai_agent_tokens`). The stand-in answers `portal-agent` from
  `window.__agentReplies` (`tests/agent.js`).
- A strict tool's field that may be one of a list or null is `anyOf` a
  string enum and null (`optEnum`), never an enum on a type list; strict is
  kept to the change cards and `open_page` but `propose_schedule` and
  release 3's seven (`PAGE_CHECKED` in `tests/agent.js`), each card on the
  page checking its own input; every
  read is `LOOSE`, since Claude's
  API takes 20 strict tools, 24 optional and 16 nullable fields a request
  and refuses every question past them (2026-11-13; `tests/agent.js` reads
  the function's tool list and counts them). The stand-in never sends the
  schemas to Claude, so only a live question proves them.
- What a read answers is decided by the colleague's group access alone
  (the user, 2026-11-19: "team group permissions is the master control
  access"): a creator's default rate at Creators List access, as the list
  shows it; Dashboard figures only by the Dashboard's own rules (no work
  figures, their own included, without `ops.reports`). How many rows a
  read lists (25 to 40) and the Activity record's days (14, up to 90) are
  display bounds in `js/agent.js`, not settings (the user, 2026-11-19).

## Components

Moved from DESIGN.md §4 on 2026-11-22.

| Need | Component |
|---|---|
| Asking the portal in words (the Assistant) | `#agentSheet` (`js/agent.js`): the task card's side sheet, 420px, at a desk; a card above the tab bar on a phone; a head (the AI mark in the action ink, Assistant at 600, Clear, the close mark), the conversation (`.ag-log`: the colleague's words right on the field's ground, the Assistant's left in ink, a list as a list, a word in weight, an Open button `.btn-sm` with the chevron), a change as `.ag-confirm` on `--raised` (its title 13/600, `.ag-facts` label beside value, from → to, Confirm the one blue at the right, Cancel quiet; then the green dot and its word with Open and Undo, the card on `--sunk`), a refusal led by the amber rule, the writing as three dots and the step under way in 12.5px mute, Stopped. or a refusal with Try again (`.btn-sm`); the foot: three starting questions that fit the page as tonal pills while empty, the box on the field's ground with the round blue send (Stop on the tonal ground while an answer is written), the count left in 12px mute |
- Every question carries, as a text block of its own after the words
  typed, today and the time (the zone as `ADspaceClock.GMT`), the colleague asking with their
  `person_id`, and what is on screen (`onScreen()`: the section as its head
  names it, a record's id from the address, `client`, `campaign`,
  `creator`, `open`/`task`, `report`, `set`, `script`, `supplier`, an id
  alone, and `tab`, `pane`, `view`); kept in the conversation, so a trim
  never loses it (audit 2026-11-29). The prompt says "this client" is the
  record on screen.
- A list read answers `shown` and `found` (`listed()`: up to `READ_CAP`
  200 rows read, the display bound listed, `found_more` at the cap); a
  tool's answer over 28,000 characters is cut by whole rows (`fit()`: the
  longest list loses its last rows, its `shown`, `found` and `cut` said),
  never mid-JSON; the function refuses one over 30,000 as too long rather
  than cut it.
- Every day the Assistant reads or writes is the agency's (Settings, Agency
  profile's time zone, through `ADspaceClock`): late (`past_due`) is before
  today's start (`dayStart`), Due this week from it to the eighth day's, a
  due written is that day's start, a due read is its day (`dayOf`), never
  its first ten characters; no `Z` midnight, offset or zone is typed in
  `js/agent.js` or `portal-agent` (`tests/agent.js` fails one; the
  coordinator, 2026-11-30).
- The prompt is `ai.portal-agent.system`, the store's version in force,
  held five minutes in the function's instance and sent as a cached block
  after the tools; the answer names its version (`prompt`). A new version
  is a seed in the tests repository (`prompts/2026-11-30-portal-agent-v2.sql`,
  its text `prompts/portal-agent-v2.txt`), applied through the connector.
- The conversation sent is kept to its last forty messages and to
  `TRIM_CHARS` (100,000) characters, the oldest whole questions dropped
  first; a 400 (`bad-request`) reads This conversation is too long. Press
  Clear, then ask again. `portal-agent`'s scrub sets a date, a time, a
  moment and an id aside before masking a phone number or an email, in a
  question and in a tool's answer alike. A card that makes a row
  (`propose_log_call`, `propose_campaign`) inserts it under an id the page
  chose once (`rowId`), so a second Confirm after a lost answer meets
  23505 and goes on as made; what follows the row never fails the act
  (review 2026-11-24, `tests/agent.js`).
- Every function that asks Claude with an effort level and a submit tool asks with `tool_choice: auto` and the prompt naming the tool; a forced tool (`type: 'tool'`) with an effort level is refused by the API (`morning-watch`, 2026-12-01).
