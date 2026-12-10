<!-- triggers: supabase/ client/ admin/index.html js/passkey.js js/portal.js workers/ js/trace.js -->
# Security findings: what each audit found and closed (STANDARD.md §24)

Moved whole from `STANDARD.md` §24 Open security findings, which keeps the open items and a one-line pointer here; read before a security audit or a change to sign-in, policies or functions.

- The whole-portal audit of 2026-12-10 (2bed043; the security-audit skill's unit review, about 200 agents): 2 High closed the same day (`2026-12-10-link-reset-ends-devices.sql`, `js/admin.js`; `docs/DECISIONS.md` 2026-12-10); 5 Medium on access and sign-in closed (`2026-12-10-access-signin-holds.sql`, `_shared/caller.ts`, `js/passkey.js`; `docs/DECISIONS.md` 2026-12-10, Access and sign-in holds); 4 Medium closed the same day (Bukku links: a contact or invoice stored only as offered, a supplier that is also a client sent only with the client's permission; `2026-12-10-bukku-links-offered.sql`, `bukku-sync`); 6 Medium closed by Security mediums C (five fixed: `2026-12-10-security-mediums-c.sql`, `js/workorders.js`, `js/feedback.js`, `tests/secmedcsql.js`, `tests/whoesc.js`; one found already held, a report's delete kept to client access by `client_scope_removal`); 20 Low closed by Key tries (signed-out link keys, codes and sign-in: 19 fixed, `2026-12-10-key-tries.sql`, `portal-login`, `voice-start`, `hiring-mail`, `tests/keytriessql.js`; one found already held, a sign-in link never replacing a session already open), one Low left for QR's decision (sign-in's code request answered by the sign-in service itself), closed by Security lows I below; the last 2 Medium and 3 Low closed by area below, their details in QR's private report alone, never in this public repository. Closed by area: HR, Documents and Services, five Medium (`2026-12-10-security-mediums-d.sql`, `js/quote.js`, `js/hiring.js`, `doc-sign`, the creator sheet's seed; `tests/securitydsql.js`): a quotation is signed only at the figures its link showed; a document's signing email is read in the Email log as its document is; an HR letter takes Personnel's NRIC only for Personnel Work, filed as a reveal; an offer's or a contract's signed copy is HR's alone, sent back or not; no install's spreadsheet is seeded in the schema. Closed by area: creators, campaigns, content and devices, fifteen Low fixed and two found already held by the link reset (`2026-12-10-security-lows-g.sql`, `report-draft`, `js/admin.js`, `js/sheet.js`, `js/creator.js`; `tests/securitygsql.js`): a figures check kept by report-draft alone; a creator's changed file voiding its checks, an approved file fixed; a scene picture at the CDN in its client's folder; a creator's bills in the reader's scope; an ended booking reaching its creator as campaign and state; a booking's creator and campaign, and an agreed price, held by the price guard; a keyed-in confirmation filed as keyed in; a confirmation's snapshot read through functions alone; the retired content bucket closed to writes; a colleague's device ending with its sign-in; sign-out taking the tab's Assistant and drafts; a creator's kept code never replaced or erased by a link unasked. Two left for QR: the media pass's length, and a scoped colleague's pass, closed by Security lows I below. Closed by area: Clients, Services, Reports, Analytics, Messages and Bukku, 26 Low (`2026-12-10-security-lows-f.sql` and its `-close` file, `brand-analysis`, `analytics-read`, `bukku-sync`, `wa-send`, `js/reports.js`; `tests/lowsfsql.js`): what an edge function files is the service's alone, acting for the colleague by id; every write holds to the caller's client scope and level; Video Scripts' link shuts with the portal; a feedback link ends with its contact; stamps and reads are the database's. Left: the Christmas board's guest intake (removed in January) and a Bukku contact held by no record, offered by registration no. (QR's decision). Closed by Security lows I, 3 Low on QR's decisions of 10 Dec (`2026-12-10-media-pass-scope.sql`, `media-pass`, `portal-login`, `js/media.js`, `js/admin.js`, `js/portal.js`; `tests/mediascopesql.js`, `tests/mediapassfn.js`, `tests/mediapass.js`, `tests/portalloginfn.js`): every media pass ends within thirty minutes and is asked again before it ends, so a removal ends it at the next ask; a colleague's pass follows their client scope, the whole of `content/` kept for colleagues at every client; the console's and the client portal's sign-in code is asked through `portal-login`, sent to an address with a login alone and answered alike for every address (the sign-in service called directly stays with the owner, `STANDARD.md` §24). Closed by area: HR, hiring, documents, assets, outstation and team, eighteen Low fixed and one found already held (`2026-12-10-security-lows-h.sql`, `hiring-mail`, `outstation-geo`, `js/seal.js`, `js/admin.js`, `js/assets.js`, `js/suppliers.js`; `tests/securityhsql.js`): a busy place lookup and a colleague's lookups counted; candidate email outcomes and the link key kept by hiring-mail; the asset terms' status and /scan/ held to their reader; a colleague's own return, report edit and recommendation settled by another; a colleague's own review field refused; handed-over access from an active giver; a supplier's bank change approved by another; HR signing filed under HR; followers told while holding Hiring; a drawn signature held to its pad; every exported cell neutralised. Closed by Key tries 2 (its follow-up, 10 Dec), seven Low (`2026-12-10-key-tries-2.sql`, `sign-download`, `js/sign.js`, `js/card.js`; `tests/keytries2sql.js`, `tests/keylockpage.js`): every way in with a link key counts the keys matching nothing as the other links do, a sealed copy by its link, the signing page, a moved link, a client's device, a namecard and a Document ID by a link's key among them. Sign-out 2, the live settings pass (`2026-12-10-sign-out-2.sql` and its `-invoice-read` file, `sign-download`, `js/campaigns.js`; `tests/signout2sql.js`): one Medium and two Low fixed (a passkey saved only after a fresh code, by the database as well as the page, ending sessions already ending passkeys; a campaign's invoice file Campaigns finance's alone; an edge function's call relaying no country held as abroad); one Low found already held (the performance channel carries field names, status and who, never a figure, and the page re-reads through its checked unlock, locking at the first refusal; `tests/perflivesql.js`).
- The follow-up pass on the whole-portal audit of 2026-12-10 (8c1e366a): closed by Key tries 2, Dependencies 1 and 2, Sign-out 2 and Audit follow-up tidy (`2026-12-10-audit-follow-up-tidy.sql`; `tests/followtidysql.js`): the query statistics read by no page's role; a website quotation held to five a day from one connection as well as one contact; the access snapshot dropped, a department's id one unique index, every table in public a primary key; the test screenshots in the history read for personal data (QR's report alone). The API keys and libraries are closed by Keys and libraries (2026-12-11, #1918 and its library release): the pages hold the publishable key and every edge function reads the publishable and secret keys through `_shared/keys.ts` (`tests/fnkeys.js`), the user tokens already signed with ES256; QR codes are made by the maintained qrcode-generator through `js/qr.js` (`tests/qrlibs.js`); pdf-lib 1.17.1 and jsQR 1.4.0 stay, pinned by hash, as each maintained replacement failed its measure (the fork's fonts lose the sealed Record page's glyphs; ZXing misread clean codes), and neither ever parses a file from outside. Turning off the legacy keys and JWT secret is QR's (STANDARD.md §24).
- The audit of 2026-12-10 (b6eb94d; the releases since 24 Nov): two Medium and five Low, all closed in one release (`2026-12-10-security-audit-fixes.sql`, `js/api.js`, the agent's prompt; `docs/DECISIONS.md` 2026-12-10). Placing a colleague into a role at Team Full control was left as built (QR: intended).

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
