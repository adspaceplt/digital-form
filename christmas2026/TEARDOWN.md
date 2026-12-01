# Christmas 2026 board: teardown

The board is used for one evening (Thu 4 Dec 2026) and then removed whole.
Do these in order, after the party.

1. **Export every drawing.** /christmas2026/host/ › Download all.
2. **Send the thank-you receipts.** /christmas2026/host/ › Email thank-you notes.
   Each guest's email address is deleted once their receipt is sent.
3. **Delete the data.** /christmas2026/host/ › ⋯ › Delete event data (an admin).
   This deletes every drawing, zip, code, music file, name and email address.
4. **Apply the teardown migration** `supabase/migrations/2026-12-05-xmas2026-teardown.sql`
   (held until now). It drops the schema `xmas2026`, its policies and the bucket
   `xmas2026`. The YouTube link and the music list are stored in the schema and
   go with it.
5. **Remove `xmas2026` from the API's exposed schemas** (Supabase › Settings › API,
   or the Management API's postgrest config), leaving `public,graphql_public`.
6. **Delete the edge function** `xmas2026`.
7. **One PR removes the code:** the folder `christmas2026/`; in the tests
   repository `xmassql.js`, its row in `affected.json`, its line in `STATUS.md`
   and the `xmas2026.` block in `stub2.js` (then `node tests/demo-build.js`); the
   `christmas2026/` line in `docs/rules/chrome.md`; the `xmas2026` row in
   `docs/rules/messages.md` and its name in `docs/rules/release.md`; and the
   XMAS2026 section of `supabase/schema.sql` up to its Email log reading.
   Kept on purpose: the Email log's `xmas_thanks` rows and `mail_log`'s reading of
   them (Messages' history, no addresses) and the "Christmas thank-you" label in
   `js/whatsapp.js`.
8. **The short link**, if one was made for the TV (Short Links, for example
   `hi.adspace.me/tree` → /christmas2026/screen/): pause or delete it in Short Links.

The big screen's address: digital.adspace.me/christmas2026/screen/
