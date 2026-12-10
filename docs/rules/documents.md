<!-- triggers: js/documents.js js/letters.js js/register.js js/verify.js verify/ js/docmail.js -->
# Documents (`js/documents.js`, `js/letters.js`, `js/register.js`, `js/verify.js`, `?s=register`)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-17 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- One pen (`ADspaceDocs.pen`) and one letterhead for every document. The PDF is
  never stored: a row holds the snapshot and the file is redrawn on Download.
- Every document issued in the portal has a Date, today until changed
  (`2026-11-12-documents-on-their-own-date.sql`; the user, 2026-11-12:
  backdated "as per client's request", "the reference number must match"):
  a quotation (Build quote's `#qbDate`, `p_sel.date`, a team's alone, never
  kept in the selection), a Letter of Offer issued before 2026-11-12
  (`p_deal.date`) and a client, HR or supplier letter (`#docDate`, `p_issued_at`), 14 Aug 2023
  to today (`doc_day_ok`, `bad-date`, `ADspaceWords.line.docDate`). Its
  reference takes the date's period (AQL, ADP/QT, ADHR and AD/SCA its
  month, ACL its day), and it is priced on it: the SST, terms and S$ rate in
  force, the quotation still standing (`quote_card(date)`,
  `quote_tax_snap(…, date)`), its validity from it. A quotation edited onto another month takes that month's
  reference, the one it held kept in `quotation_refs_kept`.
- Every PDF's properties are `ADspaceDocs.meta(pdf, title, subject)`: the
  title the name it is saved under (a reference keeping its slashes), author
  ADSPACE PLT, creator and producer ADspace Digital Portal (2026-11-12).
- Every PDF the portal hands over goes through `ADspaceDocs.save(blob, name,
  tab, zh)` under its own file name (Safari names a `blob:` address
  Unknown.pdf, and names a file after the last part of its address). The
  page's worker (`js/file-sw.js`, imported by `admin/sw.js` and
  `client/sw.js`) holds the drawn file an hour at `{scope}file/{id}/{name}`
  (the hour kept on every read; signing out lets go of the page's own,
  `ADspaceDocs.forgetFiles`; audit F6, 2026-10-10),
  and a tab opened at the press opens there: every Preview, and on an
  iPhone or iPad every save (`ADspaceDocs.tabFor()`, which opens no tab at a
  desk), so Save to Files keeps the name and nothing is asked. A download
  link never points at the worker's address (Chrome sends a `download` past
  the worker): a desk downloads the `blob:` under its name. With no tab (a
  blocked window) an iPhone's save takes the share sheet with a named File,
  asking File ready · Save (`ADspaceConfirm`; the client portal loads it)
  only when Safari refuses a stale press (`tests/savename.js`).
- In the installed app on a touch screen (`ADspaceDocs.installed()`:
  display-mode standalone or `navigator.standalone`, on iOS or Android) no
  window is opened for a PDF: a window on the app's own address opens inside
  it with no Share, Done or Back (the user, 2026-10-22). `tabFor()` and
  `previewTab()` (every Preview's one opener, Drawing the PDF…) open no
  window there: a Preview is read in a sheet with Close and Download
  (`#pdfViewSheet`; `previewTab()` answers a stand-in tab, `viewer`, that
  `save` reads; the user, 2026-11-07: no download asked for a Preview), its
  pages drawn one under another at the sheet's width by pdf.js 6.5.438's
  legacy module build (fetched at the first viewing as a module script,
  pinned by hash, its worker read and hashed before it runs, every open
  with `isEvalSupported: false`; `paintPages`): an iPhone's frame drew page 1
  alone at its own size, cut at the right; a frame only where pdf.js
  cannot be had; its Download hands the share sheet the named file alone
  where files can be shared (a link to it opened a browser window over
  the app, offering the dead `blob:` address beside the file), else it
  downloads; a
  save goes to the share sheet as a named File (a stale press asks File
  ready · Share), and with no share sheet for files it is shown in the same
  sheet; a window on another origin
  (the Handbook's signed link, an invoice) is left as it is (`tests/pwapdf.js`).
- pdf-lib and fontkit are fetched on the first drawing (`ADspaceDocs.lib()`,
  waited on by every render: letters, reports, performance records); no page
  loads them in its head (1.1 MB, about 600 ms of a phone's load). A
  refusal names what failed: a file that arrives and fails its hash has
  changed at its source (Please contact ADspace: client pages draw PDFs
  too), anything else is the connection
  (fetched once more and hashed; `tests/pdflibhash.js`).
- Letter of Offer (kind `offer`; older rows `intent`, `cover`):
  - Retired (2026-11-12, the user: the quotation is the one contract): no new
    letter is issued. Since 2026-11-26 the console holds no way to issue one
    (its sheet, `ADspaceDocs.issue`, `preview`, `quoteOf`, `quoteTerms` and
    `validLine` removed; the coordinator, the user approving); a letter
    issued before keeps Download, Void, Delete, Verify, its sends and
    /verify/. `issue_letter` and its serial stand in the database for its
    history and the suites (`tests/issueletter.js` seeds a letter through
    it).
  - Billing first (2026-10-26): trigger `client_documents_billing` refuses a
    letter while the registered name, BRN or billing address is empty or no
    billing contact stands (`needs-billing`, as Active holds).
  - Serial `AQL/{client_code}/{YYMM}{NN}` from the lowest free slot. The
    counter's row lock serialises; the scan is capped (`no-serial`); two
    digits is a floor, not a width.
  - The file name swaps `/` for `-`.
- Letter content:
  - Only To quote lines.
  - Terms of its own (one point a line, ten at most, 400 characters each;
    `bad-terms`): kept in the snapshot as `bill_to.terms` and printed under
    TERMS after the term (`2026-10-23-letter-terms.sql`); such a letter carries
    `bill_to.terms_own` and prints no validity of its own, one issued
    before redraws its 30 days (the user, 2026-10-23,
    `2026-10-23-letter-validity-in-terms.sql`).
  - Priced by the month when every line of more than a month shares a term
    (the amount reading per month; the summary ending Monthly incl. SST in
    bold, as a quotation's does); a one-month line beside them is a one-time
    item (reading one-time) billed with the first month: one summary of
    Monthly subtotal, One-time subtotal, one SST line, First month due in
    bold, then Monthly incl. SST (the user, 2026-10-15: "just provide first
    month due total"; `2026-10-15-letter-one-time-items.sql` prices it).
    TERMS states the term once, with the whole term's total incl. SST; the
    acceptance lists Monthly incl. SST, Minimum term, First month due (with
    a one-time item) and Total for the term incl. SST, under no Item / Value
    head and never "including SST" after a figure. Lines on two terms of
    more than a month: Total incl. SST; a quoted letter so keeps its
    quotation's term (2026-10-18): the row `12-month commitment (5%)`,
    First month incl. SST under the total as the quotation gives it, TERMS's
    minimum term with the total over the months stated for each line, and
    the acceptance's First month incl. SST, Minimum term and Total for the
    term. Wherever a monthly line runs months other than the term, the
    month's figures are the first month's, named First month (excl. SST,
    incl. SST; 首月 on `/quote/`), and the first month holds the one-time
    items (the one-time subtotal before SST, one First month incl. SST, no
    One-time incl. SST of its own), on the letter, the quotation's PDF,
    `/quote/` and Build quote alike; Monthly where every line runs the term
    (the user, 2026-10-18). Where SST does not apply (an exempt client,
    0%), all four read SST not applicable on its row, name no SST on a
    total (Monthly, First month, One-time total) and leave out the excl. SST
    row; the quotation's remarks say once what the amount includes (the
    one-time items, SST at 8%), naming no SST at 0% (`ADspaceMoney.sstApplies`,
    `SST_NONE`; review item 17).
  - `priceOf()` computes the snapshot and the drawing. A letter whose every
    line came from one quotation is priced as `quote_price` priced it: the
    term percentage once on the subtotal, SST at the quotation's rate
    (`quote_sst` on each snapshot line; 2026-10-17), exactly as
    `quote_adjust` totals it: a line the quotation bills by the month is
    monthly whatever months Build quote gave it, and where they differ the
    whole span takes the percentage and SST once, the one-time apart
    (`quote_term` on each snapshot line; one without it redraws as
    issued), and prints each line
    at its rate before the term with the term as a summary row a
    percentage (`6-month term discount (5%)`), so its rows add up to the
    subtotal. Its lines are grouped by tax rate and term percentage as
    `quote_totals` groups them, each group's adjustment rounded once, and
    each line hands `quote_totals` its own percentage in `issue_letter`, so
    a letter on several rates or percentages is never refused as stale
    (2026-11-24, `2026-11-24-letter-priced-by-rate-and-percentage.sql`).
    `issue_letter` works
    the same price from the stored lines (the term's rate rounded to the
    cent, by the month where every line of more than a month shares a
    term with a one-month line its own one-time subtotal, SST at today's rate
    unless exempt) and keeps the page's figures only within a sen, else
    refuses `stale` with its own (audit S4, 2026-10-10). A colleague at
    Clients: Letters who cannot list quotations reads the quotation's rate
    and term through `letter_quote_terms` (2026-10-26); a line with no code
    is priced at the client's rate in the same group as a coded line at
    that rate, and every total is rounded by `cents()`, never `Math.round`.
  - `verify_letter` confirms only the lines as printed: a line removed since
    (`archived-line`) or one whose quantity, rate, term or adjustment moved
    since the letter (`changed-terms`) is refused, and the letter reissued.
  - `client_documents` keeps its read policy alone: every write is a letter
    or register function.
  - `legalName` is resolved once.
  - Every line wraps.
  - A body is drawn as typed (QR, 2026-12-06, item n): a blank line parts paragraphs, a single break stays a break, and a line opening `1.`, `2)`, `-` or `•` is a list item, its mark at the margin (a dash a bullet) and its words, wrapped lines too, at an 18pt hanging indent; one copy, `ADspaceDocs.bodyBlocks` / `bodyRows` / `bodyRow`, read by every letter, Standard document, quotation cover and so every preview (`tests/pdfcases.js`, line breaks).
  - A body carries bold, italic and underline (QR, 2026-12-06, item m): kept in its text as `<b>`, `<i>`, `<u>` inside a line and nothing else (no migration; `template_fill` passes them), written one way (b outside i outside u, a {field} whole inside or outside a format, a list mark outside the tags; `ADspaceRich` `tidy`) and read by the same pen alone: bold the heading face, italic the body face slanted 12° with the next words leaning clear of it, underline a 0.5pt hairline; a line holding no tag draws as before (`tests/pdfcases.js`, rich text). Every body box the pen draws is the one editor, `js/rich.js` (`tests/richtext.js`); a body shown as words anywhere else reads `ADspaceRich.plain`.
  - The contact is addressed with their salutation (`bill_to.contact_salutation`,
    `2026-10-14-letter-salutation.sql`): Attn: Ms Jane Doe and Dear Ms Jane
    Doe; the Billing pane and its contact select, and a client letter's Attn,
    read it the same way.
- Letter layout:
  - The closing is reserved on its own. The acceptance opens under the
    letter's grey hairline across the column with room either side (never
    ink: it read as a heavy black bar), and carries the
    sentence naming the reference and date, then the figures; the page
    count is the signed sheet's foot (Page n of n), never a sentence again.
  - The execution block is one table in the grey hairline (the user,
    2026-10-23: smaller, tabular): the signing and stamp cell at the left
    spanning Name, Designation and Date, a label cell beside each value.
  - The signing cell a PDF signature field, the other three transparent
    text fields in Helvetica (`ADspaceDocs.formFields`).
  - The reference and initials on every page but the signed one; the monogram
    only top right on page one.
- `issuer_name_ok`: the signatory is a real team name. It is never blank, never
  an email, never a role word.
- Void (verified letters only, with a reason) and Delete (the serial typed back
  and a reason) are Clients Manage, re-checked. Both revert only the lines that
  letter alone held (`letter_sole_services`).
  - A deletion row keeps no content.
  - A deletion frees its serial (`serial_taken()` ignores deletions); voided
    and superseded letters keep theirs.
- The Register lists `documents` and `client_documents` (`asOffer()`, family
  `offer`), banded Quotation Covers / Letters of Offer / Client Letters / HR
  Letters / Other, a band drawn only while it holds any; and every
  quotation once confirmed, whether or not it was sent (the user,
  2026-11-26: "issued means created", then a draft until confirmed:
  `confirmed_at`), a removed one reading Void once it
  was sent or signed, else Removed, as the client's quotations say it
  (`quoteRows`).
  - A Quotation Cover is never issued on its own (2026-11-25): every
    quotation's PDF opens with it. Issue (the Register's and a client
    record's, `families: ['client']`) offers no `quote_cover` type, and
    `issue_document` and `document_reissue` refuse one (`not-issuable`,
    `2026-11-25-quotation-cover-not-issued-alone.sql`). Covers already
    issued stay under Quotation Covers, read only: Download, the record,
    Void and /verify/ as before, no Reissue. The `quote_cover` type stays
    built in and undeletable, listed in Document types as First page of
    every quotation, and New type offers no Quotation group.
  - Nor is one added (the user, 2026-11-26: "Quotation Cover: remove it"):
    Add offers no Quotation Cover kind, but keeps it for an existing cover
    being edited, and `register_add` refuses one (`not-issuable`), as
    `register_update` refuses moving another document into it
    (`2026-11-26-quotation-cover-not-added.sql`).
  - Rows: Document · Brand · Recipient · Issued · ⋯ (a phone leaves Brand
    out). The HR card heads Team in place of Brand (`teamOf()`: `member_id`,
    else an Employee ID in the reference). The search reads a dash as a slash,
    as `/verify` does, so a file name finds its row.
  - An offer row answers to `clients.documents` and offers Open client record,
    never Void/Delete/Reissue.
- Serials per family:
  - a quotation cover issued before 2026-11-25 kept the accounting
    portal's, typed;
  - a client letter `ACL/{client_code}/{YYMMDD}{NN}` (ADspace Cover
    Letter; the letter's date; the lowest number free for that client that
    day from 01, under an advisory lock); older `AD/[SA/]…` letters keep
    theirs;
  - an HR letter `ADHR/{staff_code}/{code}{YYMM}`, under an advisory lock
    as a client letter's (2026-11-24).
  - `-2`, `-3` where an HR base is spent. `serial_taken()` spans both tables.
- HR is its own part:
  - `register_may(family, level)` is the read policy and the check in every
    write;
  - an HR row never arrives without `register.hr`;
  - the activity record logs the kind alone, under subject `HR`.
- An HR letter's colleague (Issue document's `#docMember`, Create document's
  `#ndMember`) is chosen from `ADspaceAdmin.letterable`: every colleague, a
  Former one included and marked `· Former` (a service or release letter
  names somebody who left; QR, 2026-12-08), never a system account; the
  signers stay `choosable` (`former`).
- A template's optional part is `{?field}…{/field}` (kept where the field has a value) or `{!field}…{/field}` (where it has none), `template_blocks` in the database and `ADspaceTpl.blocks` on the page; a field that opens a part may be left empty at issue, and a paragraph that does sits behind Include {field}, off, each line printed as a point. Create document prefills a date field named `join date` from Personnel and `last day` from the day the colleague left, both changeable (QR, 2026-12-09; `empack`).
- An HR letter is shared with the colleague it names
  (`2026-10-06-hr-letters-shared.sql`, `documents.shared_at` / `shared_by`):
  Issue's Share with {first name} tick (`#docShare`) is on by default and
  off for a letter not yet theirs (a reissue keeps the earlier choice); the
  row's ⋯ Share with {first name} / Stop sharing (`document_share`, HR
  Letters at Work, `not-hr`, `no-member`). Shared, the colleague is told once
  (kind `hr.letter`, its kind and never its words; the bell and a push open
  Letters) and reads it in My records, Letters (`my_letters()`, behind
  `perf_mine_gate()`, their own alone, a replaced version left out, a voided
  one marked Void), its PDF drawn in their browser: no Documents access is
  needed. Filed under HR with the kind alone.
- Log document (`register_add`, formerly Add existing document / `register_update`, ten arguments with
  `p_member` and `p_supplier`; opened on a colleague or a supplier from
  their record):
  - an HR entry names a team member and no client;
  - the document type is picked from the types already used for the family,
    with `__new` to type one, saved through `ADspaceForm.title`;
  - the date may be blank;
  - Edit applies to manual rows only.
- The client picker offers every record in the directory's bands, each A to Z
  by Client ID (`ADspaceForm.named`). A pick fills the recipient with the registered name,
  editable, and never replaces a typed one.
- Reissue (Work level, `document_reissue`):
  - voids the earlier version as Reissued and keeps it;
  - the new version keeps the serial and points back (`documents.replaces`);
  - the unique index covers standing documents only;
  - `/verify/` answers the standing version as Valid and never says reissued.
- `/verify/` (VERIFY DETAILS, `2026-11-20-verify-details.sql`; the user
  approved mockups A1 to A6) answers in two steps, in English and Chinese,
  with `?s=` prefilled, light and white to the edge, every cover's 440
  column. `verify_find` (no caller's) is the one lookup and the one state:
  a reference compared in one form (upper case, a slash as a dash, held by
  an index on each table it reads: `*_verify_idx`), an exact match first;
  the standing version first; never the recipient, a term or a figure. It
  holds each document's names (`names`, compared, never answered): a
  Document's recipient, client, colleague and supplier; a Letter of
  Offer's billed company, name and contact and its client; a quotation's
  brand, contact, billed company and client; an offer's or contract's
  candidate; a performance record's colleague.
  - The first answer (`verify_serial`, anon): found, the reference, the kind
    (HR is "HR Letter"), the state (Valid, Void, Replaced for a superseded
    Letter of Offer or a revised quotation, Expired for an unsigned
    quotation or an offer past its validity, Withdrawn, Declined), `sealed`,
    `more`, `by_name` and, only where the name may not stand for the
    Document ID, the month of issue (`issued_month`, drawn Nov 2026; a
    reference may carry its day, 2026-11-24); no day and no Document ID. The page reads it as a shaded card
    (Reference, Issued by from `ADSPACE_ORG`, Document, Issued, Status) over
    "This result confirms that ADSPACE PLT issued a document under this
    reference. It does not confirm the copy you hold.", then More details
    (Show details) and, for a sealed copy alone, File check (Check a file),
    side by side (one over the other on a phone). A reissued document answers its standing
    version as Valid and never says reissued.
  - Every document /verify/ answers (`documents`, HR letters among them,
    `client_documents`, `quotations`, `hiring_docs`, `perf_reviews`) holds a
    Document ID (`doc_code`): eight characters of the link alphabet in upper
    case from `gen_random_bytes`, stamped on insert (`doc_code_stamp`,
    `doc_code_new`), unique in its table, printed XXXX-XXXX on every page
    through the one pen (`pen({ code })`, `foot(i, n, code)` where one PDF
    holds several: an ACL letter's verify line ends ` · Document ID
    XXXX-XXXX`; an AL document's row reads `Document ID XXXX-XXXX · Verify
    document authenticity: digital.adspace.me/verify`, DESIGN.md Print); a report version and a
    video script hold one too (`sm_report_versions`, `video_scripts`;
    2026-11-24) and, holding no reference, are found by it typed as the
    reference (`verify_find` `by_code`, the page opening the details at
    once, never a name in the answer); the page asks it by the id
    it holds (`ADspaceDocs.codeOf`), never a preview's or a draft's:
    `doc_code_of` answers a colleague, and a client's portal login its own
    Letter of Offer's; a page outside the team names its own key
    (`doc_code_of_key`: /quote/ its quotation's link, /careers/ its
    candidate's for an offer or contract sent); anybody else no code
    (2026-11-24). A copy sealed from 2026-11-20 prints it on its
    Record page; one sealed before printed its uuid, which still opens the
    details of a sealed quotation or offer.
  - The details (`verify_details(p_serial, p_code, p_day)`, anon) answer
    the day of issue, the Document ID, the state and the steps by Malaysian
    day (issued, sent, signed by the recipient, confirmed by ADspace, sealed
    copy stored, acknowledged, finalised, declined, withdrawn, void, replaced,
    expired; drawn with the status's dot, no weekday) only for the Document
    ID (any case, with or without its dash) or, for a document issued before
    `verify_code_from` (a Business setting, YYYYMMDD, seeded 20261120) or
    holding none, the name it is addressed to (`verify_details_name`, case
    and spaces set aside; the fold "No Document ID on your copy?", Recipient
    name; the user, 2026-11-24: the day of issue, which a reference may
    carry, proves nothing and is read no more). Five wrong names a
    reference, from any connection, lock its name for 24 hours
    (`verify_name_tries`, closed to every page; `locked`, `reference`: Too
    many checks were made for this reference. Please try again in {wait},
    or contact ADspace at {contact}.); a Document ID still answers it. A
    wrong code, a wrong name and an unknown reference read the
    same (`no_match`): "No document matches these details. Please check the
    details entered, or contact ADspace at {contact}.", `contact` the Legal and
    compliance mailbox (`mail_boxes` `legal`).
  - Checks counted (VERIFY CHECKS COUNTED, `2026-11-21-verify-checks-counted.sql`; the user, 2026-11-21, no "since"): a `verify_serial` lookup that finds a document is kept once an address a Malaysian day a document (`verify_check_note`: `verify_checks`, the address only as the SHA-256 of `app_secrets` `verify_check_salt`, the day and `request_ip()`; a miss, a repeat, a colleague and a session with no request never), raising `verify_check_totals`, which never drops; `privacy_retention` lets go of a row 30 days after its day. `verify_details` answers `checks` (one at least) to a colleague alone, never the public answer (the user, 2026-11-24), drawn as one 12px mute line under History (Checked once, Checked 5 times; 已查验5次), never in the first answer or a PDF; the team reads it on the opened record (`verify_checks_of`, `ADspaceSeal.open` `checks`): a quotation's and an HR document's Record (under Verify), a portal letter's ⋯ Record, a performance record's head line; never on a list row; none at 0.
  - A QR code's pass (VERIFY QR PASS; the user, 2026-11-21): the code holds
    `/verify/?s={ref}#d={Document ID}` (`ADspaceSeal.scanUrl`; a copy with no
    Document ID the address alone, the printed line never the ID); the page
    takes `d=` out of the address and history before it asks anything, keeps
    it as this tab's pass for that reference (sessionStorage
    `adspace-verify-pass:{REF}`, `verify.passMinutes` from the scan, 30) and
    opens the details through the same `verify_details` call, a refused ID
    falling back to the typed step with its refusal, the field empty, the
    pass let go; a shared address, another tab or a pass run out meets the
    first answer (`tests/verifydetails.js`).
  - Check a file: the PDF hashed in the browser, never uploaded, its SHA-256
    asked of `verify_file` (anon): Matches the sealed copy or Does not match
    the sealed copy.
  - Counts: anyone the team does not hold is answered 30 references and
    file checks an hour a connection (`verify_count()`, `verify_tries`) and
    10 detail checks (`verify_detail_count()`, `verify_detail_tries`), each
    by `request_ip()`, RLS on, no policy, no grant, then `locked` with the
    minutes left before anything is read (Too many checks: Too many checks
    were made from this network.); a session with no request is not counted; `privacy_retention`
    removes a row whose hour began over 30 days ago.
- The Chinese face (`ADSPACE_ORG.fontCjk`):
  - It is Noto Sans SC as TrueType in the repo (`css/NotoSansSC-Regular.ttf`,
    `css/NotoSansSC-NOTICE.txt`), embedded with only the characters used.
    The CDN's CFF face, embedded whole, made every Chinese PDF 8 MB and drew
    garbled in strict viewers. fontkit's subsetter needs every glyph's data
    at an even length, so the face is saved with its glyphs padded.
  - A CFF face is embedded whole, never subset (`isCff()`).
  - An unreachable face refuses the letter by name.
  - `fontMed` falls back to Slate Regular.
- Issue document (`#docSheet`):
  - The kind decides the fields.
  - The type seeds the title, salutation and body, with `{first name}` and
    `{role}` filled. A body somebody has edited is never overwritten.
  - The signatory is the signed-in person and their `designation`.
  - To be signed (`#docSigned`, sent as `p_signed`) is a tick prefilled
    from the type and fixed on a reissue: ticked, the letter leaves space to
    sign and needs a signatory; unticked, the name and designation follow
    ADSPACE PLT with no space and the foot reads No signature required.
  - The sheet runs in the letter's own order.
  - Preview (`#docPreview`, a `.btn-sm` under the letter's fields, never in
    the foot; DOC-6, 2026-10-22) draws the letter from the sheet
    on the same pen without issuing it: no row, no number spent, the
    reference reading PREVIEW (a reissue keeps its own), every page under
    DRAFT (INTERNAL USE ONLY) (the report's watermark, one copy:
    `ADspaceDocs.watermark`); a new tab, else a download.
  - A letter's foot is its template's (ACL_SIGN or ACL_NOSIGN, by To be
    signed; DESIGN.md, Print; 2026-11-20): the verify line centred
    (`ADSPACE_ORG.verifyUrl`, digital.adspace.me/verify, the page itself; go.adspace.me phased out
    2026-11-26) and the page count; the reference stands in the body (Our
    Ref) and, on a lettered document of two pages or more, on every page
    in the bottom margin's left (Slate Book 6.5pt, `#a1a1a1`, level with the
    Client initials, `pen()` `ref` or `letterFoot`'s serial; 2026-11-20,
    the anti-swap reference restored; `pdfreal`). The inks are the pen's
    alone (DESIGN.md, Print): the wordmark and body `#515151`, titles
    `#1a1a1a`, every mark of the head and the foot `#a1a1a1`.
  - The register's sheets (`#docSheet`, `#regAddSheet`, void, delete)
    close on an outside click only while untouched, as `js/sheet.js` holds.
  - `doc_types` is seeded once and is the team's to edit: Document types
    in Settings' Templates alone (2026-10-29), `register.types`
    (`2026-10-07-document-types.sql`). `#dtSheet` lists them by group, as
    My Work's Templates; `#dtEditSheet` edits one: Group (fixed once made),
    Name (unique), an HR letter's Reference code (required, its own among
    the HR letters offered; the sheet and the list spell the whole
    reference, `ADHR/{Employee ID}/{code}{YYMM}`, never "Code E"), To be signed, Offered
    on Issue (`doc_type_set_active`; never removed, an issued document names
    its type), the wording, and Fields. Saved by `doc_type_save`, filed
    `team.changed` under Document types from and to.
    A type's words are the template store's alone (kind `doctype`:
    `doctype.<id>` the title and body in `en`, `zh`, `ms`, `.salutation`
    and `.closing`), each save the next version of the part that moved,
    live from today; `doc_types` keeps the type's identity, fields and
    schedule; every page reads `doc_types_read()`, never the table
    (DOCUMENT TYPE WORDING ON TEMPLATES, 2026-12-11; `doctypewordssql`).
    A type a standing template upgrades (`doc_templates.type_id`) is that
    template's and is listed, and counted, in Document templates alone
    (`doc_types_on_template()`, 2026-12-06); its row stays for the
    documents issued under it.
    A type set inactive by hand stays among the standard documents for an
    admin, faded with its Inactive mark, its ⋯ Set active (Set inactive on
    an active one), and is never offered by Create document
    (`doc_templates_list` `active`, 2026-12-07, #1809).
  - A type's fields are the words its wording holds in braces ({intern
    name}, {from}); {first name}, {role} and {client} fill themselves, and
    on an HR letter {name}, the colleague's full name; a client picked in
    the Register's sheet brings its main contact (else its first), and
    Issue refuses any word still in braces in the title, salutation or
    letter, naming it (2026-10-27, DOC-7).
    `doc_types.fields` says how each is asked: Text, Date or Paragraph (a
    name holding "date" is a date until set). Issue groups the kinds
    (Quotation, Client letters, HR letters) and asks for them under Details,
    filling each into the title, salutation and body as it is typed (a date
    as `16 September 2026`; words typed over are filled on Issue); Issue
    refuses a field still in braces ("Fill in From."), Preview draws it as
    it stands, and `body.fields` keeps what was typed. A reissue keeps its
    words and asks nothing.
  - The Register sorts newest first, with Oldest first and By reference in the
    bar.
- The reference on a row is a copy control (`.serial-copy`).
- A hand-added row's second line is its kind alone.
- The old list is imported by a SQL file handed to the user, never committed
  (real names).

## Components

Moved from DESIGN.md §4 on 2026-11-22.

| Need | Component |
|---|---|
| A document checked on /verify/ (2026-11-20; the approved boards, 2026-11-25) | `#vOut.is-answer` in the cover's 440 column: a shaded card (`.verify-card`, `--sunk`, the card corner, no edge) headed by the document's glyph in a white disc (`.verify-disc`, `js/icons.js`), its kind over its reference and its status at the right (each label said to a screen reader), then under a hairline `.verify-facts` (label 104px beside value: Issued by, Issued, Document ID), one 13px mute line under the card; a notice (Not found, Unable to check, Too many checks) the same card, its glyph's disc beside its title and line; each way on (`.verify-pick`) led by its disc, Check a file with its upload glyph; History a timeline (a disc a step on the hairline joining them, the step over its day; Signed and Confirmed filled green); the ways on as shaded blocks (`.verify-pick`: the title 14/600 over one 12.5 mute line and its `.btn-sm`: More details · Show details, File check · Check a file), two side by side at one height, one over the other on a phone; Show details asks in place on the same shaded ground (`.verify-ask`, fields white with the control's edge), the issue date in a fold, the refusal a `.msg.err` under the fields, Cancel and the blue Show details as equal halves on a phone; the details add History as dated rows (`.verify-history`, the day 104px mute and tabular, 124 in Chinese, the step's dot and word, a `--line-soft` hairline between) |
| A client's document sent by email | `#dmSheet` (`ADspaceDocMail.compose`): a `.formsheet` of Recipient (From and Replies go to as `.readfield`s, To a select of the contacts holding an email, Copy the finance email a `.tickline`) and Message (Subject a one-line box, Message a box of lines, the attachment named at the left with Preview PDF a `.btn-sm` at the right edge, `.dm-attach`), Sent recently a `.msg.warn` line; Send asks first. The record's row reads its last email as one more mute line under its reference (`.dm-line`, red where it failed or bounced) |
- A document type is deleted from its row's ⋯ (Edit, Delete; `doc_type_delete`, `register.types`, 2026-11-23) while no document was issued under it (`in-use` with the count, set inactive instead); the types the portal reads by name (`quote_cover`, `supplier_letter`, `supplier_sca`) offer no Delete and are refused `built-in`.
- The Letter of Offer's sentences are the template store's (kind `letter`, `letter.offer.*`), read by `letter_wording(p_at)` on the letter's issue day (a colleague or a portal client) and filled by `ADspaceTpl.fill`; `drawDoc` keeps which sentence applies and every label, and a letter whose words cannot be read is not drawn (`W.line.pdfFail`, said whole). A client letter's words are its template's.
- A document type opened from its standard document row in Document templates goes back to that list on Save or Cancel (`ADspaceRegister.openType(id, opener, back)`), never to the list of types (`#dtSheet`), which nothing opens since Settings in seven pages (2026-12-07).
- Document templates (2026-12-02, `js/doctpl.js`): a company's own documents on three formats, kept in Settings › Templates › Documents at Document types (`register.types`, `doc_template_save`, `doc_template_remove` soft with Undo) and issued from Documents › New document (`doc_template_issue`, Documents or Clients: Documents at Work): the words the template store's (kind `document`), filled from the version in force on the document's date; the layout in `doc_templates`; the row in `documents` naming `template_id` and `template_version`; the reference from the template's series, shown and taken only at Issue; a field the words hold and nothing fills refused `missing-field`, no number spent. An Official letter draws as a client letter (ACL by its signature block), Standard on AL, internal on ALP (`drawStandard`).
- Every document is made from a template; admins manage templates and name who can use each; Create document issues, Log document records one made elsewhere (the user, 2026-12-02). Settings › Templates › Documents lists the company's templates and the standard documents (the document types, the Letter of Offer, the employment letters) side by side by format, who can use it and last used; create, edit, duplicate, remove and who can use it are an admin's (`team.settings` at Manage, re-checked at the press); who can use it is a section at a level, preselected from the kind (HR letters HR, client letters Clients) and stored on the template (`doc_templates.use_*`, `doc_types.use_*`, `doc_builtins`); Create document (`#regCreate`, `js/doctpl.js` `pick`) lists only what the colleague may use and `doc_template_issue` and `issue_document` refuse `denied` otherwise; an HR row still never arrives without `register.hr`. A standard document opens its own Issue sheet; its wording moves onto the template editor in later releases.
- Document template signing (2026-12-05, `2026-12-05-document-template-signing.sql`; the user approved mockup v2 on #1691 and the signing page on 5 Dec): a template runs in four steps (Format and language, Content with the fields filled at issue, Signing and chops, Numbering), every option a switch hidden where it cannot apply, the preview following it. Client signs (online with an email code, or on paper with a scan), our signature with a fixed Signed by or one chosen at issue, the company chop (`agency_profile` `chop_url`, Settings › Agency profile, Brand, with Upload picture; refused `no-chop` while the profile holds none), the sealed copy. A client's chop comes only on paper, on the scan; online signing is the signature alone and no screen, email or label names a chop (the user, 5 Dec). Nothing signs or seals an internal form (`doc_templates_signing_check`).
- The fields filled at issue (`doc_templates.issue_fields`, ten at most): a name in lower case never one the document fills, a list or a line of text; the words holding one are refused `unknown-field` until the template asks for it; New document asks each the words hold (a list an item at a time, read as `a, b and c`, 中文 `a、b和c`, `doc_list_words`) and Issue names one left empty and spends no number. The template's options, its chop's address and the company are kept in the document's snapshot (`body.template`) as issued.
- New document shows the document before Issue (QR, 2026-12-06, item k): at a desk drawn beside its fields by the editor's pen (`ADspaceLetters.render`, `paintPages`) half a second after a change, PREVIEW for its reference and the draft mark over it, each drawing in a box of its own (`paintInto`) so one still painting never lands beside a newer one; on a phone a Preview step (`.nd-previewing`) left by Back, Issue in the foot throughout. Its fields, and the template editor's Content step, run in the order the document prints them: Date, the recipient, the subject, the body's fields, then Signing (item l; `tests/ndkeep.js`).
- New document never redraws a field holding typed words: the fields asked at issue are drawn once a template (`paintOwnFields`), a change of Date, Client, Colleague or Signed by leaves them as typed, a change of template keeps a field of the same name and kind (`tests/ndkeep.js`; QR, 2026-12-06).
- A document from a template has a record (`#drSheet`, `doc_record`, Register ⋯ Open document; Issue opens it): its facts, its next step and its status track (`ADspaceIcons.stepList`, the one track): Draft, Issued, then Awaiting signature and Signed where the client signs, Sealed where a sealed copy is kept. Send for signature is blue where the template signs online, Mark as signed on paper where it signs on paper; both stay offered. `document_signing` holds the times, the signature and the files (RLS on, no policy, no grant).
- Mark as signed on paper (`#dpSheet`, `doc_sign_paper`): the scan (PDF, JPG or PNG, 20 MB) private under `private/documents/{id}/` (`sign-upload` `docscan`, `doc_file_may` as the caller), who signed, the day from issue to today, the chop on the scan where the template asks; Undo where it happened and Clear signature (`doc_sign_revert`) until the sealed copy is kept, the scan kept.
- The sealed copy (`ADspaceLetters.seal`, Make sealed copy): the pages as issued, hashed, then the shared Record of this Document (`ADspaceSeal.addRecord`, its design unchanged here), print only, its whole SHA-256 signed into its upload (`sign-upload` `docseal`, `doc_seal_intent`) and kept once (`doc_seal`); Download hands over that file (`sign-download` `document`), /verify/ answers it sealed with its steps and checks its file (`verify_find`, `verify_file`). The execution block draws both parties side by side (`drawParties`): For and on behalf of the agency (signature space, the chop in the cell) and Acknowledged and agreed by the client (the online signature drawn in the cell).
- Letters on templates (2026-12-05, `2026-12-05-letters-on-templates.sql`): each client and HR letter type active at the migration is a template (`doc_templates.type_id`, series `type`), its type set inactive and refused `on-template` when turned on; it keeps the type's reference through `doc_type_serial`, the one copy `issue_document` also calls (ACL, ADHR, AD/SCA, ASL), stays an Official letter and HR's section for an HR letter. An HR document names its colleague (`p_member`): addressed by name, role and Employee ID, `{name}`, `{first name}` and `{role}` filled from them, filed under HR with its kind alone, shared by default through `document_share`; it carries the colleague's NRIC after the Employee ID (`recipient.ic`, required: typed at issue, else Personnel's for a colleague at Personnel Work alone, filed `team.revealed` as Personnel files a reveal, kept in the document alone; Issue learns only whether Personnel holds it, for that colleague, and its last four through `doc_member_nric`; SECURITY MEDIUMS D, 2026-12-10). What the record lacks and the sheet typed (the NRIC, the join date) is saved to the record at Issue while the Save to Profile (`saveToProfile`, the console's lines; the employee record is a part of Profile) under its field is ticked (ticked by default, drawn at Personnel Work alone, through `personnel_save` and `personnel_terms_set`), so it is typed once; a failed save says Not saved to Personnel. A client letter greets `{greeting}`: Dear {attention}, else Dear Sir/Madam,. A template's closing line (`closing_line`) prints before ADSPACE PLT; a field asked at issue is a line, a list, a date (written 1 December 2026) or a paragraph. A client's record and a colleague's open Create document's picker with that record fixed (`ADspaceRegister.create`), listing only what fits it.
- Online signing (`/sign/?k=`, `js/sign.js`, `doc-sign`): Send for signature makes the link's key once (12 letters and digits), and a new one with every unused code spent when sent again to another address and emails the request in the template's words (`doc_sign_send` as the colleague, `doc_sign_mail`; the words `templates` rows `docsign.request`, `docsign.copy` and each `.button`, English, release 13.9, 2026-12-10); the page reads the document by its key alone (`doc_sign_read`, anon, the address masked, the first opening an hour a step), asks full name, designation and the signature (the one pad, `ADspaceSeal.pad`, drawn or typed) and the agreement, sends the code to the address the link went to behind Turnstile (`doc_sign_code`, the service role's, five a document and ten an address an hour) and signs with it (`doc_sign_finish`, against every unused live code, the matched one's signer kept; five tries counted on the newest, 15 minutes), the time, address, country and device kept; the link then reads Signed, and Sealed with Download sealed copy (`sign-download` `docSignKey`; none once voided). Email signed copy sends the link once sealed. No sentence repeats what the head or another line already says (the user, 5 Dec).
