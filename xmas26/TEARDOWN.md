# Christmas 2026 board: teardown

The board is used for one evening (Fri 4 Dec 2026) and then removed whole.
Guests' download links (/xmas26/mine) work until the event data is deleted
by hand (the user, 2026-12-01: deleted straight after Christmas; `links_until`
is set to 2027 so nothing ends by itself). The user removes the whole board
about a month after the party: everything below goes, nothing is kept.

1. **Export every drawing.** /xmas26/host/ › Settings › Event data › Download all.
2. **Send the thank-you receipts.** /xmas26/host/ › Settings › Event data › Email thank-you notes.
   Each guest's email address is deleted once their receipt is sent. Before
   that, delete the load test's drawings: Settings › Load › Delete test data.
3. **Delete the data.** /xmas26/host/ › Settings › Event data › Delete event data (the event admin,
   with the portal's master code).
   This deletes every drawing, code, music file, name and email address.
4. **Apply the teardown migration** `supabase/migrations/2026-12-05-xmas2026-teardown.sql`
   (held until now). It drops the schema `xmas2026` (with `top_log`, `seen` and every table),
   its policies, the beat's pg_cron job `xmas2026-beat`, and the buckets
   `xmas2026` and `xmas2026-music`. The YouTube link and the music list are stored in the schema and
   go with it.
5. **Remove `xmas2026` from the API's exposed schemas** (Supabase › Settings › API,
   or the Management API's postgrest config), leaving `public,graphql_public`.
6. **Delete the edge function** `xmas2026`.
7. **One PR removes the code:** the folder `xmas26/` (with `img/sample-1..6.png`, the test receipt's sample ornaments); in the tests
   repository `xmassql.js`, its row in `affected.json`, its line in `STATUS.md`,
   `mailfn.js`'s count of browser-called functions (25 back to 24)
   and the `xmas2026.` block in `stub2.js` (then `node tests/demo-build.js`); the
   `xmas26/` line in `docs/rules/chrome.md`; the `xmas2026` row in
   `docs/rules/messages.md` and its name in `docs/rules/release.md`; and the
   XMAS2026 section of `supabase/schema.sql` up to its Email log reading.
   Also removed (the user, 2026-12-01: everything Christmas goes): the Email
   log's `xmas_thanks` rows and `mail_log`'s reading of them, the "Christmas
   thank-you" label in `js/whatsapp.js`, every `supabase/migrations/2026-12-0*-xmas2026*.sql`
   file (the teardown one last, once applied), the tests repository's
   `xmashost.js` and `load/xmas2026/` with their `affected.json` rows, and
   this board's line in `STANDARD.md`. The host's own browser keeps one
   setting, `xmas26-host-settings` (whether Settings was open): it goes when
   that browser's site data is cleared, and nothing reads it once the folder is gone. `docs/DECISIONS.md`'s dated entries
   stay as history.
8. **The short link** `hi.adspace.me/xmas26` (→ /xmas26/screen/): delete it
   in Short Links (row `xmas26` in `public.links`).
9. **Branches:** delete `claude/xmas-2026`, `claude/xmas-unslop`,
   `claude/xmas-teardown-list`, `claude/xmas2026-pacing` and any other
   `claude/xmas-*` or `claude/xmas2026-*` in both repositories, and the
   tests repository's `claude/xmas-load` and `xmas-host-strip`.
10. **The mockups** (Design canvas "Christmas Draw Board" and the screenshot
   pages, "Christmas Host Console Release" among them): Claude lists them for the user, who confirms each delete.

Git keeps removed files in its history; deleting them takes them off the
site and out of the working tree, not out of past commits. Rewriting history
to shrink the repository is not done (it breaks every open branch).

The addresses: digital.adspace.me/xmas26 (phones), /xmas26/screen (the TV; /xmas26/screen-safe its fallback, as it ran on 2 Dec),
/xmas26/host (the event admin, signed in to the portal), /xmas26/mine (guests'
downloads).
