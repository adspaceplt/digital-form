<!-- triggers: js/pos.js pos/ supabase/functions/pay-create supabase/functions/pay-hook supabase/functions/_shared/pos.ts -->
# Payments at /pos (`pos/`, `js/pos.js`, `pay-create`, `pay-hook`, `_shared/pos.ts`, `2026-12-04-pos-payments.sql`)

Rules for this area (the user approved the mockup and said "go /pos", 2026-12-04). One place per fact, as CLAUDE.md §0.

- Who: Finance access is Clients: Billing at Work, an admin always
  (`pos_may`); every `pos_*` function re-checks it and the client's scope
  (`pos_seen`: `client_seen`, and a link naming no client only where
  every client is seen, `client_scope_free`), never the page alone. `pos_payments` has RLS on, no
  policy, no grant. The page is behind the sign-in gate (`js/gate.js`,
  `docs/rules/security.md`): signed out, the console's sign-in and back;
  below Finance access, the gate's cover titled POS. The page's own
  markup (the list and its sheets) is drawn by `js/pos.js` only once
  `pos_list` answers, so neither the refused page nor its head names
  what it does (title ADspace POS, kicker POS, the description the
  portal's).
- Money: the amount and currency are fixed by the database at creation
  (`pos_open`): an invoice's amount is its balance in Bukku's copy
  (`bukku_docs`), never the page's figure; a custom amount is RM 1.00 to RM
  999,999.99 at two decimals; MYR alone. An invoice with a waiting or paid
  link takes no second (`busy`) and leaves the picker.
- Paid is decided once, by `pos_paid` alone, called by `pay-hook` only when
  the `Hitpay-Signature` header is the hex HMAC-SHA256 of the raw body under
  `HITPAY_SALT` (constant-time compare), and HitPay's own record of the
  request, fetched back with the key, reads completed with a succeeded
  payment whose amount and currency are the stored ones. Any other amount or
  currency reads Amount does not match (`mismatch`), filed, never paid. A second
  webhook changes nothing. The payer's return page marks nothing.
- The secrets are Supabase's alone: `HITPAY_API_KEY`, `HITPAY_SALT`,
  `HITPAY_MODE` (`sandbox` unless `live`). Without the key and salt,
  pay-create answers `not-set-up` and asks HitPay nothing. HitPay's own id
  never reaches a colleague's payload (`pos_row`).
- A new link is filed `creating` before HitPay is asked; HitPay refusing
  takes it back (`pos_unmade`); HitPay's id and link are filed by the
  service role (`pos_attach`), the Activity record naming the colleague.
  Expiry is 24 hours, 7 days or 30 days, sent as HitPay's `expires_after`;
  a waiting link past it reads Expired on every read (`pos_state`).
- Cancel deletes HitPay's request first, then the database cancels as the
  colleague; a request HitPay will not delete was paid meanwhile and is not
  cancelled. Undo opens it again under the same reference with a fresh
  HitPay link (`reopen`), before payment alone.
- A cancelled or expired link's ⋯ holds Remove (`pos_remove`): it leaves
  `pos_list`, Undo brings it back, and `pos_check` refuses every act on it;
  a waiting or paid link is never removed.
- On paid: an invoice's payment goes to Bukku as a draft (`/sales/payments`,
  `link_items` to the invoice, `deposit_items` into the account Settings,
  Accounting, Payments deposited to names, `bukku_settings.pay_account`),
  claimed once for two minutes (`pos_bukku_take`); a failure reads Not
  recorded in Bukku on the row, with Record in Bukku again in its ⋯. The
  receipt goes by itself where the payer's email is known and Automatic
  emails is on.
- The two emails (link, receipt) are templates (`templates` rows
  `pos.link`, `pos.link.button` and `pos.receipt`, English, release 13.8,
  2026-12-10; Settings, Templates, Emails, Client email templates, Payments; fields
  `template_fields('pos')`), filled by `pos_mail`, sent from the finance
  sender through `_shared/mail.ts` and filed in Messages (`system_emails`
  kinds `pos_link`, `pos_receipt`, read at Clients: Billing View). The link
  sent by hand is held by the colleague's own send switch.
- WhatsApp opens a chat holding the link alone, no words of the portal's
  (not a send, `docs/rules/messages.md`). Copy link copies the link.
- Show to client is a white page over everything: the wordmark, the client,
  the amount, the QR and Scan to pay; it reads the payment again every three
  seconds (`pos_get`) and turns into the green tick, Payment received. Thank you. (中文 under it), with
  the method, time and reference, without a reload.
- The reference is `ADP/{prefix}{YYMM}-{n}` (`id_formats` `payment`, PAY, 4
  digits, counted a month; Settings, Agency, Identity: Numbers and references, Payment numbers).
- Fee and net are HitPay's (`fees` on the succeeded payment); none reported
  leaves the net blank, never guessed.
- Ways to pay: HitPay's API lists none of a business's methods, so the ones
  switched on are Settings, Accounting, Payments (its second part, beside
  the account; `bukku_settings.pay_methods`, `pos_methods`, `pos_methods_set`; none set
  is all three). New payment offers only those, `pos_open` refuses any other
  (`method-off`), and Undo asks HitPay only for those still on. A 422 on
  `payment_methods.{n}` switches that method off by the service role
  (`pos_method_refused`, filed under Bukku) and names it to the colleague;
  any other refusal is `hitpay-refused` (2026-12-06, card refused live).
- A refused webhook signature logs its reason alone (salt not set, header
  missing, header not 64 hex characters, mismatch), never the salt, the
  header or the body (`signatureOk`; 2026-12-06: three live 401s).
