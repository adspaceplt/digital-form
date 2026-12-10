<!-- triggers: supabase/ workers/ -->
# Release: applying a migration and deploying an edge function (CLAUDE.md §3)

Moved whole from `CLAUDE.md` §3 Git and delivery, which keeps a one-line pointer here; read whole before applying a migration or deploying an edge function.

- A migration is applied by Claude through the Supabase connector (project
  `hwwuigvdfubuymchsvyx`, the user, 2026-09-28), or through the Management
  API (`api.supabase.com/v1/projects/{ref}/database/query`, the token never
  printed) in a session whose connector belongs to another organisation
  (2026-11-20); never a connector on another organisation, in the order the release
  states (commonly after the Pages deploy, so the page stops asking before
  the database stops answering), and verified on the live database
  afterwards. The report names what was applied.
  - The migrations stand in the order they were applied, never their
    file names' order: a rebuild replays them as applied (the live
    `supabase_migrations` list), and a file named after its predecessor
    that it replaces says so in its header. Standing case: `quote_opened`
    is `2026-11-25-quotation-copier-opening.sql`'s, applied after the two
    later-named files (`-link-activity`, `-sent-when-opened`) that also
    define it.
  - Just before applying, every function the migration restates is read
    live (`md5(prosrc)`) and compared with its last definition on
    `origin/main` fetched that minute; a difference means another release
    restated it since the branch merged main, and the migration is rebuilt
    from that definition before it runs (release 12 dropped release 14's
    `hr-document` field list for minutes, 2026-11-28).
  - A statement holding `drop` or `delete` (a function body included) is
    run through the connector like any other (the user, 2026-11-26: "Run
    all sql dont care if its drop delete or what"), in small `execute_sql`
    pieces where one would time out, and verified live; it is never left
    for the SQL Editor. A storage policy goes in a run of its
    own, since the editor may not alter `storage.objects` and a failure rolls
    back the whole run.
- An edge function (`sign-upload`, `sign-download`, `media-pass`, `invite-member`,
  `portal-login`, `meet-create`, `push-send`, `s3-sweep`, `report-draft`,
  `meta-import`, `caption-draft`, `script-draft`, `wa-send`, `wa-hook`, `brand-analysis`, `quote-request`, `checklist-draft`, `supplier-mail`, `bukku-sync`, `analytics-read`, `creator-mail`, `portal-agent`, `hiring-mail`, `outstation-geo`, `agency-deploy`, `voice-start`, `voice-tool`, `voice-hook`, `morning-watch`, `team-mail`, `xmas2026`, `pay-create`, `pay-hook`, `doc-sign`, `mail-preview`) is
  deployed by Claude through the
  Supabase connector from the repo copy, keeping its Verify JWT setting, and
  the live source is read back (the user, 2026-09-30) and compared with the
  repo file before anything else; a file is always sent whole, never in
  part (2026-10-16: a half file broke `report-draft` for three minutes),
  its content pasted in the call itself, never a placeholder to fill later
  (2026-10-19: `meet-create` served a placeholder for 50 seconds).
  Before a deploy, `main` is fetched and merged into the branch, and the
  live version compared with `main`'s file: sessions run at once, and a
  deploy from a branch behind `main` takes away what another session
  deployed (2026-10-29: `bukku-sync` v12 removed #814's button for five
  minutes).
  The connector turns a `\u` escape into its character, so a function file
  writes such characters as themselves, keeping the read-back byte for byte.
  A function that imports `../_shared/` is sent with that file in the same
  call (`wa-send`, `supplier-mail`: `_shared/pdfref.ts`; `supplier-mail`,
  `bukku-sync`, `team-mail`: `_shared/mail.ts`, the one email layout and Resend send (`team-mail` with `_shared/agency.ts`); every sender of a template family (`bukku-sync`, `supplier-mail`, `team-mail`, `creator-mail`, `hiring-mail`, `doc-sign`, `pay-create`, `pay-hook`) and `mail-preview`: `_shared/mailrender.ts`, the one renderer of each email, with `mail.ts` and `agency.ts`; `pay-create`, `pay-hook`: `_shared/pos.ts` and `_shared/mail.ts`, `agency.ts`; the eight AI
  functions: `_shared/prompts.ts`, the one read of their prompts; `script-draft`, `caption-draft`, `report-draft`: `_shared/platforms.ts`, the one read of the platforms; every function a
  browser calls: `_shared/cors.ts`, the one list of origins and the one
  answer's headers, `tests/mailfn.js`; every function acting for one
  module: `_shared/module.ts`, the switch, `tests/modulefn.js`; every
  function making a client with the caller's Authorization:
  `_shared/caller.ts`, the caller's country, `tests/callerfn.js`; every
  function or shared file reading a project key: `_shared/keys.ts`, the
  one read of the publishable and secret keys, `tests/fnkeys.js`), and both
  read back. The function
  setting `PORTAL_ORIGIN` (`https://` and the profile's `portal_domain`) is
  set before the first deploy of a `cors.ts` that reads it (release 9,
  2026-11-28): without it every browser call is refused.
- Every function deploy also sends `supabase/functions/deno.json` and
  `deno.lock` (named `deno.json` and `deno.lock`, beside the function's
  folder): the deploy then refuses a package whose integrity differs from
  the lock's (Dependencies 2, 2026-12-10). A new package or version is
  locked first (`deno install --frozen=false --entrypoint */index.ts` with
  Deno 2.1, lock version 4) and the lock committed with it (`tests/fnpins.js`).
