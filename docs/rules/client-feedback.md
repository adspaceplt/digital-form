<!-- triggers: js/feedback.js js/fbform.js feedback/ -->
# Client feedback (`feedback/`, `js/feedback.js`, `js/fbform.js`)

Rules for this area (CLIENT FEEDBACK, 2026-11-24; the user approved the
mockups as version 3, "go feedback"). One place per fact, as CLAUDE.md §0.

- Two forms, fixed in the database (`feedback_questions`, English and
  Chinese; their words, never their order or scales, changed in Settings,
  Templates, Client feedback questions at Business settings Manage,
  `feedback_questions_save`, the manager's question keeping `{name}`;
  release 15, 2026-11-28): the Service rating (`quick`; never "monthly", the user,
  2026-11-24: "dont make it monthly recurring") and the Performance review
  (`review`, the recommendation 0 to 10 first). Each scale names its own two
  ends. `{name}` is the account manager: the client's Person in charge when
  the request was sent, stored on the request; a client with none is not
  asked about one. No page types a question, a scale or a band.
- A request exists only when a colleague makes one (Clients at Work, the
  client Active, Paused or Past and in scope, never a lead; 2026-11-27,
  the user: "what if clients ended and the following month i wanna get
  feedback"): emailed to the client's primary
  contact, or copied for the client's WhatsApp group and pasted by hand
  (the user, 2026-11-27, widening 2026-11-24's email alone); never on a
  schedule, never by itself, never sent by the portal on WhatsApp. Its
  `channel` (email, whatsapp) says how it went, on the record's row and in
  the Activity record. A new request of the same form closes the open one
  (`replaced`), whichever way either went; another form stands beside it.
  Sending and Sent recently hold across both ways, but for one case
  (FEEDBACK ON A SECOND CHANNEL, 2026-11-30): an email of the same form by
  the same colleague to the same primary contact within
  `feedback_reuse_minutes` (10, 0 to 120, 0 off; Settings, Client
  feedback: Same feedback request by email within) of a WhatsApp copy never emailed sends that request (its row
  and link, `channel` both, `reused`), queued with Undo as any email and
  asking nothing; its email failed or cancelled leaves the copy open as it
  was (`feedback_mail_done`, `mail_queue_settle`, `mail_queue_mark`). One
  request, one row: the figures count it once (`tests/feedbackreusesql.js`).
- Request feedback is the Feedback part's head act, and the client record's
  ⋯ on every other tab (Clients at Work, Send email or Send WhatsApp
  for this colleague, a client never a lead; drawn only where one way can
  be made: an email needs the primary contact's address, a copy a primary
  contact): it asks the form (a segment),
  then `supplier-mail` `{ feedback: true }` makes the request
  (`feedback_mail_begin`, refused `send-off` or `email-off` before anything
  is made), emails its words in the primary contact's language with the link
  as its one button, and closes it (`feedback_mail_done`); a failed send
  withdraws the request. One still going out is refused `sending`, and one
  of the same form within the repeat hours (`wa_repeat_hours`) asks first
  as a possible duplicate (`ADspaceConfirm.dup`: the channel, how long ago
  and when, by whom, to whom), sent on Send again
  (`again`, `p_again`; RETENTION AND JOBS HELD, 2026-11-25). Copy for WhatsApp stands beside Send in the same
  sheet (where this colleague may send WhatsApp by hand, `send_ok('whatsapp')`;
  alone as the primary where they may not email): `feedback_wa_copy` makes
  the request (a primary contact needed, not their email: `no-primary`),
  answers the form's Email template in the contact's language as plain text
  with its button's words and the link under it, and the page copies it at
  the press (`ADspaceCopy.later`); a copy that failed asks Copy again,
  replacing the request it made. A copied request closes as an emailed one
  does. The WhatsApp feedback template is not offered from the record.
- Its words are Clients' Email templates, Feedback (`templates` rows `feedback.<kind>` and `feedback.<kind>.button` in `en` and `zh`, a save adding the next version live from today; release 13.6, 2026-12-10;
  2026-11-24): each form in English and 中文, a subject, a message and a
  button (Copy for WhatsApp takes the message and the button's words), its fields {contact name}, {client name} and {link}
  (`template_fields('feedback')`), seeded with the words the function wrote;
  `feedback_email_template_save` at `team.settings` (`bad-subject`,
  `bad-body`, `bad-button`, `unknown-field`), filed `team.changed` under
  Email templates; `feedback_mail_begin` fills the contact's language's
  template, a form missing one refused `not-found` before a request is made
  (`tests/feedbacksql.js`).
- The record's Feedback part (Interactions' second, under Calls and visits;
  `tab=feedback` opens it there) lists every request newest first:
  Sent, Opened, Answered, Follow-up open (a low score whose task is not done),
  Withdrawn or Closed; a row opens its answers read only, and a low one
  offers Create follow-up task (My Work at Work), linked by
  `feedback_followup`. Its rows are the phone row on a narrow pane.
- An answer is the client's: a colleague signed in files none
  (`feedback_submit` `colleague`), /feedback/ saying Signed in as a
  colleague; the colleague still copies, sends and resends the link
  (SECURITY MEDIUMS C, 2026-12-10).
- An open request keeps its link on the record until it is answered or
  closed (LINKS STAY ON THE RECORD, QR 2026-12-08;
  `2026-12-09-feedback-link-stays.sql`): its row unfolds to the address,
  Copy link, Copy message (`feedback_mail_words` on its own key, through
  `ADspaceAdmin.waCopyAsk`, purpose `feedback`), Send email or Send again
  once emailed (`supplier-mail` `{ feedback: true, request }`,
  `feedback_mail_again`: the same request and key, to its contact else the
  primary with an address, the colleague its sender from then, a copied one
  then both; `closed`, `sending`, `no-contact`) and Withdraw
  (`feedback_withdraw`), asked first; who sent it and to whom read from
  `sent_by` and `contact_id`, the stamped names standing in. The key reaches the record
  (`feedback_client` `key`) at Clients Work in scope alone: the link
  answers as the client. A send again that fails or is cancelled leaves a
  request emailed before open, its first email's time kept; a first email
  alone that fails is withdrawn as before (`tests/feedbacklinksql.js`,
  `feedbackui`).
- Settings, Clients: Client feedback holds `feedback_quiet_months` (1 to
  24), the months since a client was last asked before the Dashboard counts it.
- Once sent, the link draws the shared received page (DESIGN.md §4,
  2026-11-25): Feedback submitted, Review by your account manager, Your
  feedback read back (`ADspaceFeedback.read`, a score as 9 of 10), Follow
  ADspace (the social links and Visit website).
- A link stays open when its client moves to Past, whatever the client's
  portal access (`portal_client_open` is not asked; `tests/feedbackpastsql.js`).
- One answer a request, whoever answers first (the link or a signed-in
  contact); the request then reads Already submitted to everyone. The link
  (`/feedback/?k=`, 16 characters) answers that one request alone and names
  no contact, email or other client. No identity fields: the link is the
  client; a signed-in contact of that client is recorded by the database.
- The public path is counted a caller's address an hour (`feedback_hits`:
  120 calls, 20 unknown keys), answered `busy`, read as Unable to load.
- The lead score's band chooses the note asked (low, mid, high); the page
  shows it once the lead is answered and the database keeps only that one.
- /client/: Rate your experience is the Overview's first card only while a
  request is open (the lead question, the rest under it once a score is
  chosen); the Feedback tab holds past answers, read only, once there is one.
- An account manager's own score is read by the colleague, a colleague of the
  group theirs reports to (`team_roles.reports_to`), Clients at Manage and an
  admin (`feedback_sees_manager`); anyone else reads the answer without it.
- A low score (the lead in its low band) tells the account manager (else the
  sender) on the bell, `client.feedback`, opening the client; its follow-up
  is a My Work task linked by `feedback_followup`, the score open until that
  task is done.
- The record's Overview holds Client feedback (after Calls and visits, where
  the Feedback part is readable): Latest score, the newest answer's score in
  the part's own words (`fbScore`), its form and day, red in the low band,
  or Not answered; Last sent, the newest request's day, with {n} months ago
  in red past `feedback_quiet_months`; View all opens Feedback; none reads
  `ADspaceWords.line.noFeedback`, as the part does. Read from
  `feedback_client` once a record is opened (`tests/feedbackui.js`).
- The figures (`feedback_figures(p_from, p_to)`, one read a span, at
  Clients Full Access; nothing is drawn or read below it): the Dashboard's
  Team tab, Client feedback after Sales (`#ovwFb`, the lead row's tiles,
  three across, one over the other when narrow): Service rating (the mean
  of the Service rating's lead, `4.0 of 10`), Net Promoter Score (promoters
  less detractors over the Performance reviews answered), each with its
  answers and its change on the period before, and Open low scores (red
  with the oldest's date, whatever the period); under them, only while any,
  `N active clients have not been asked for feedback in M months.` (the
  Business setting). Analytics' Clients tab, This week: Client feedback by
  person in charge (the account manager named on each request when sent):
  Requested, Answered, Service rating, NPS and Account manager score (the
  manager's own score, a dash where `feedback_sees_manager` withholds it);
  on a narrow pane the two counts give way.
- `tests/feedbacksql.js` holds the database, `tests/feedbackui.js` the record's tab, Request feedback and the figures; the walk seeds Example Gardens's
  Service rating open (`fbwalkopen234567`), its Performance review answered
  and an earlier low Service rating.

## Components

- A score asked of a client is `.rate` (`js/fbform.js`): a radio group of
  numbered options (`.rate-opt`, tonal, `--tap` high, the small corner, the
  chosen the ink fill), ten across at a desk, two rows of five (six for 0 to
  10) on a phone, the arrows moving along it; its two ends named under it
  (`.rate-ends`, 12.5px mute, `1 · Very poor`). Each question is a `.fbq`
  (16/600, its number mute, Optional mute after an optional one), a
  `--line-soft` hairline and 24px between. A past answer reads as `.fbread`
  (the question 13px mute over the score at 500 and its scale).
