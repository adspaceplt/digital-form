# Christmas 2026 board: teardown

The board is used for one evening (Fri 4 Dec 2026) and then removed whole.
Guests' download links (/xmas26/mine) work until 31 Dec 2026 (the host's
setting): do steps 3 onwards after that day.

1. **Export every drawing.** /xmas26/host/ › Download all.
2. **Send the thank-you receipts.** /xmas26/host/ › Email thank-you notes.
   Each guest's email address is deleted once their receipt is sent. Before
   that, delete the load test's drawings: Load › Delete test data.
3. **Delete the data.** /xmas26/host/ › ⋯ › Delete event data (the event admin).
   This deletes every drawing, code, music file, name and email address.
4. **Apply the teardown migration** `supabase/migrations/2026-12-05-xmas2026-teardown.sql`
   (held until now). It drops the schema `xmas2026`, its policies, the beat's pg_cron job `xmas2026-beat` and the bucket
   `xmas2026`. The YouTube link and the music list are stored in the schema and
   go with it.
5. **Remove `xmas2026` from the API's exposed schemas** (Supabase › Settings › API,
   or the Management API's postgrest config), leaving `public,graphql_public`.
6. **Delete the edge function** `xmas2026`.
7. **One PR removes the code:** the folder `xmas26/`; in the tests
   repository `xmassql.js`, its row in `affected.json`, its line in `STATUS.md`
   and the `xmas2026.` block in `stub2.js` (then `node tests/demo-build.js`); the
   `xmas26/` line in `docs/rules/chrome.md`; the `xmas2026` row in
   `docs/rules/messages.md` and its name in `docs/rules/release.md`; and the
   XMAS2026 section of `supabase/schema.sql` up to its Email log reading.
   Kept on purpose: the Email log's `xmas_thanks` rows and `mail_log`'s reading of
   them (Messages' history, no addresses) and the "Christmas thank-you" label in
   `js/whatsapp.js`.
8. **The short link**, if one was made for the TV (Short Links, for example
   `hi.adspace.me/tree` → /xmas26/screen/): pause or delete it in Short Links.

The addresses: digital.adspace.me/xmas26 (phones), /xmas26/screen (the TV),
/xmas26/host (the event admin, signed in to the portal), /xmas26/mine (guests'
downloads).
