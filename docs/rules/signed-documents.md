<!-- triggers: js/seal.js, js/sealpdf.js -->
# Signed documents (`js/seal.js`, `2026-11-17-signed-seal.sql`; specs/SEAL-SPEC.md)

Rules for this area, moved from CLAUDE.md §2 on 2026-11-17 and read before the area is changed (a hook names this file on the first edit of a matching path). One place per fact, as CLAUDE.md §0.

- One mechanism for every document a client or candidate signs (quotations
  now, the Employment Offer and Contract next): `ADspaceSeal` (`device`,
  `sha256`, `pagesFor`, `addRecord`, `rows`, `panel`, `open`), the
  `signing_steps` table (`doc_kind`, `step`: `opened`, `code`; RLS on, no
  policy, no grant) and `seal_device`. Never quotation-only code.
- A signer's steps keep the time, address, country and the device as the
  browser reports it (browser, system, screen, time zone, language; never a
  MAC address): the link read (`quote_opened`, anon, once in six hours an
  address and device, a hundred a document, never a colleague's or an unsent
  website quotation's), the code (`quote_sign_code`), the signature
  (`signed.record.device`).
- Approving a signed quotation seals it once (`quotation_review` ok, then
  the reviewer's page): drawn with its Record of this Document as the last
  page, version B from 2026-12-05 (`js/sealpdf.js`, the console's alone,
  on demand after `seal.js`, so a client page reading `device()` or
  `sha256()` carries none of it; `ADspaceSealPdf.record(rec, o)`: the
  rows, the parties and Completed from the record's own steps, one copy
  for every signed document; a caller adds only what the record lacks:
  the issuer's company, the signer's company, the signature, the agency's chop,
  whether a paper signing came with its scan, and a paper signing's entry
  time). A card a party: who confirmed for the issuer, each who signed;
  the issuer card's Prepared by only where another colleague prepared it;
  the name once over the title alone, the company on the card's first
  line; no line names a chop (the user, 2026-12-05: the agency's chop
  image is drawn only where one is kept, none today, and a client signing
  online gives none); a fact printed only where recorded ( Printed for signing only from a recorded
  `printed` step, none yet). A signing on paper reads Signed on paper,
  Scan Uploaded by {colleague} on {day} (Recorded by {colleague} on {day} with no scan), and no email or
  device; its timeline step is Marked as signed
  on paper at the colleague's entry, the day signed in its small line.
  The QR code of `/verify/?s={ref}#d={Document ID}` (Documents, A QR
  code's pass) is 84pt with a 5pt white margin, never a module under
  0.34mm (`QR`, `QR_MODULE`; the square grows first), and the signed
  pages' SHA-256 shortened over its whole. A copy sealed before stays as
  it was drawn (never redrawn); `docs/rules/print.md`), every foot
  counting the Record page, stored private
  (`sign-upload` `seal`), kept by `quotation_seal` (Quotations Work, once;
  `not-reviewed`, `bad-key`, `bad-sha`, a second answering `kept`) with the
  whole file's SHA-256 beside the pages'. Never drawn again: every Download,
  send and Preview hands that file over (`sign-download` `quotation`); one
  confirmed before, or whose keep failed, is sealed at its next Download by
  a colleague at Work. Gated on `s3.privateInvoices`.
- A sealed copy holds what was signed (2026-11-24, the review): its
  SHA-256 is signed into its upload (`sign-upload` `seal` takes `sha256`,
  signs `x-amz-checksum-sha256` and records the key and hash through
  `quotation_seal_intent`, the service role's), so S3 keeps that file or
  none and `quotation_seal` files only that key and hash (`bad-sha`); it is
  drawn in the words the quotation was signed in, never today's: the
  Quotation Cover's kept by trigger at signing (`signed_words.cover`), the
  agency's name and Service Terms address kept once at submit
  (`quotation_words_keep`).
- A sealed copy is print only (2026-11-21; the user: "no annotation, no
  edits etc. except printing only to the pdf"): `ADspaceSeal.finish`
  writes it with PDF standard security, AES-256 R6, no user password
  (it opens freely), printing (high quality) and accessibility reading
  allowed, changes, notes, form filling, page assembly and copying
  refused; the owner password is 32 random bytes made in the browser for
  that one file (`crypto.getRandomValues`) and never stored, sent or
  logged. The library is `@pdfsmaller/pdf-encrypt` 1.2.0 (jsDelivr,
  pinned by hash), fetched with `js/sealprotect.js` at the seal alone,
  after pdf-lib, never by a page (a client page's weight is unchanged);
  `seal.js` fetches that file under its own `?v=`, so a change to it
  bumps `seal.js`'s stamp. The whole
  file's SHA-256 is of the encrypted bytes, so Download and /verify/'s
  file check meet the file kept; the signed pages' hash on the Record page
  is of the pages before the Record and the protection. Every other PDF is
  unprotected, and a copy sealed before stays as it was.
- The quotation's ⋯ Record (`#sealSheet`, `quotation_record`, Quotations
  View): State (Confirmed · sealed with the padlock), Document ID, SHA-256,
  Verify, and every step to the second (issued, sent on the link, WhatsApp
  or email, opened, code sent, signed, submitted, sent back, confirmed,
  sealed).
- The client's link reads Accepted · awaiting ADspace confirmation with who
  signed to the second, then Confirmed by ADspace on its day with the
  Document ID (`quote_seal_state`, anon) and Download signed copy
  (`sign-download` `quoteKey`, the service role's `quote_seal_key`), the
  main Download then gone.
- /verify/ offers a sealed copy's file check against the whole file's
  SHA-256, and its details for the Document ID (from 2026-11-20 the short
  code the Record page and every foot print; before, its uuid) (Documents,
  `/verify/`).
- Ways out (`2026-11-17-quotation-ways-out.sql`, decision 8): before
  signing the team cancels (Cancel) and the client declines on the link
  (Decline, under Accept, an optional reason of 300: `quote_decline`, anon,
  the quotation then Cancelled to the team and Declined to the client and
  on the row, the Declined step in its record, who prepared it and the
  person in charge told, `quote.declined`); once signed it is never
  deleted: the ⋯'s Mark withdrawn (Clients: Quotations Full Access;
  `quotation_withdraw`, a day from its signing to today and a reason, the
  lines its approval confirmed back to To quote where ticked, each line's
  state kept; `not-signed`, `withdrawn`, `bad-date`, `bad-reason`) with Undo
  where it happened (`quotation_withdraw_undo`), the sealed copy kept, its
  record, /verify/, the Register and the client's link reading Withdrawn
  from that day.
- Documents lists every quotation sent out or signed as its first family,
  Quotations, read from `quotations` (no copy): the reference, its state as
  the record says it, the brand, the company that signed, the day; its ⋯
  Download (the sealed copy, where sealed) and Open client record.
- A drawn signature is one pen (`ADspaceSeal.drawSig`, `sigPath`): kept only as the pad writes it (M then L, absolute points), each point held in its 300 by 100 box and the drawing clipped to its cell, on a letter, a quotation, an HR document and a sealed copy's Record page alike; the database keeps only such a path (`sign_path_ok`, read by `quote_sign_signer` and `careers_doc_answer`). An HR document's signing, paper signing, revert and seal are filed under HR naming no address or signer (`doc_subject`). SECURITY LOWS H, 2026-12-10.
