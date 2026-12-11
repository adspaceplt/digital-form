<!-- triggers: supabase/ js/settings.js -->
# Numbering (DESIGN.md §7)

Moved whole from `DESIGN.md` §7 Architecture, which keeps a one-line pointer here; read whole before adding or changing a number or reference (Settings numbering, `id_formats`).

- Numbering:
  - Letter of Offer `AQL/{client_code}/{YYMM}{NN}` (ADspace Quotation Letter): no longer issued since 2026-11-12, the quotation being the one contract; letters issued before keep their numbers;
  - campaign invoice `AINV` plus six digits, typed;
  - tasks `#WT00001`;
  - task codes `YYMMW{week}{NN}`;
  - HR `ADHR/…`;
  - client letters `ACL/{client code}/{YYMMDD}{NN}` (ADspace Client Letter);
  - Creator ID `ADC0001` (ADspace creator), Campaign ID `CC001` (creator campaign), a booking's Job reference
    `ADC0001/CC001`, a creator's payment details `ADC0001/R001`, each
    prefix, width, next number and the references' shape a setting
    (`id_formats`);
  - a request `ADP/REQ{YYMM}-{AAA}`, three random letters, never a
    running count, so nobody can read how many requests came in;
    a month whose codes of one tier are all held steps up by itself, with
    no alert, from the Settings width: letters, then letters and digits 2
    to 9 (no 0 or 1), then one wider, to 6 letters and digits; each month
    starts again at the first tier, the deny list holding a word read
    through its digits too (`2026-11-29-request-ref-tiers.sql`, `reqrefsql`);
  - every request that reaches ADspace from a public page or the client
    portal takes one ADP/REQ reference at submission (a website quotation
    request, a details form, a supplier form, a careers application, a
    client's request, a feedback answer; the user, 2026-11-26: "all
    outward incoming requests carry one REQ"); decisions on work ADspace
    sent (Content Review, Video Scripts, creator selection) take none; a
    new public form joins it when built: its table's `request_ref` stamped
    by a trigger through `public_request_ref` (which checks every table
    holding one), the reference on its received page as `received()`'s
    `reqRef` line, on its record, in its Activity entry and in
    `request_ref_find`; a team's quotation reads `ADP/QT{YYMM}-DRAFT` until
    confirmed, and keeps that number for life: an edit after issue is its
    next revision, kept in its history, never -R1 (QR, 2026-12-08;
    `docs/rules/services.md`; the `request` row of `id_formats`, set in
    Settings, Agency, Identity: Numbers and references, Request and quotation numbers).
  - a document from a template `ADP/{prefix}{YYMM}-{n}` in its series
    (Letters `LTR`, Internal forms `INT`, Documents `DOC`; `id_formats`
    `doc_letter`, `doc_internal`, `doc_standard`, 3 to 6 digits, Settings,
    Work: Numbering, Document numbers), counted a month, taken only at
    Issue (`doc_series_ref`; 2026-12-02);
  - a work order `WO-` and its quotation's serial (ADP/QT2612-C01 gives
    WO-2612-C01), no sequence of its
    own, so the two always match, one a quotation (`work_order_ref`; the
    user, 2026-12-04: "WO-{quotation serial}");
  - an asset `AST-0001` (`id_formats` `asset`, 4 digits, 2 to 6, a running count, the next number above every one in use, its separator Hyphen or None, `id_ref_next`; Settings, Agency, Identity: Numbers and references, Asset numbers; `docs/rules/assets.md`; the user's approved mockups, 2026-12-05);
  - a payment link at /pos `ADP/{prefix}{YYMM}-{n}` (`id_formats` `payment`, PAY, 4 digits, 3 to 6, counted a month, taken at creation; Settings, Agency, Identity: Numbers and references, Payment numbers; `docs/rules/payments.md`);
  - a document's prefix is a setting (audit 2 U2, QR 2026-12-11): a client letter's `ACL` (`id_formats` `client_letter`), a supplier letter's `ASL` (`supplier_letter`), a Supplier Service Agreement's `AD/SCA` (`service_agreement`, the one kind of a letter's three whose prefix may hold one slash), an offer's `OFR` (`hr_offer`), a contract's `EMP` (`hr_contract`) and a performance review's `PR` (`perf_review`), Reference prefixes, read by `doc_type_serial`, `hiring_doc_serial` and `perf_release` through `ref_head(kind)`; an issued reference keeps its text (`2026-12-11-document-prefixes.sql`, `docprefixsql`);
  - the house heads are settings (D1, QR 2026-12-07): `ADP` (`id_formats` `portal`), `ADHR` (`hr`) and a quotation's `QT` (`quote`), Settings, Agency, Identity: Numbers and references, Reference prefixes, read where a reference is made by `ref_head(kind)` and on a page by `ADspaceAdmin.refHeads(rows)` from `id_formats_list`, never typed; what reads or checks a reference reads any head of 1 to 6 capitals, so one already issued keeps its form (`2026-12-07-reference-prefixes.sql`, `possql`, `reqrefsql`);
  - a Client ID `AC001` and a Supplier ID `AS001` are two series, unique per kind (`id_formats` `client` and `supplier`, the prefix alone, Settings, Agency, Identity: Numbers and references, Reference prefixes), the next one past the highest held, offered by `client_code_next()` and `supplier_code_next()` and the team's to change; a code in the other kind's series is refused where it is given or changed (`party_code_guard`, `code-kind`); a company that is a client and a supplier keeps two records, each its own code, never one shared. The one kept exception: one client keeps the supplier-series code it held before 2026-12-08, by QR's decision (documents and invoices were issued under it); the guard never re-reads a code standing untouched (audit 2 release 11, 2026-12-09);
  - two kinds never share a prefix (`id_formats_prefix_uidx`, `prefix-taken`); a document type's code is its own (`doc_types_code_uidx`; GL the HR Letter's, the client and supplier letters printing none);
  - A new reference follows the house scheme (the user, 2026-11-26):
    the shortest prefix is the top of the structure and the longer ones
    hang under it. `ADP` names what the ADspace Digital Portal issued;
    `AD` a team member, `AC` a client, `AS` a supplier, each with an
    `NNN` serial; `ADHR` HR use (employment, `EMP`, files under HR);
    `ACL` a letter to a client. Every other reference is
    built from the record it belongs to, as a booking's
    `ADC0001/CC001` is: references link into one loop, never stand
    alone. References already issued keep their form.
