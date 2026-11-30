# New-company setup

Each company runs its own copy of the portal: its own Supabase project, its
own Pages site and domain. The code owner keeps the code and signs in to
every copy with the System account (`team_members.system`). This is the
whole order, from an empty Supabase project to a copy that works.

**Who does what.** Each step is marked:

- **[Owner]**: the code owner (holder of this repository and the System
  account).
- **[Company]**: the company (its domains, mailboxes and accounts).
- **[Both]**: the company supplies, the owner sets.

Never point any step at the code owner's own install: the setup script
refuses the project this repository's `js/config.js` serves, and every other
step is done in the new company's own accounts.

Secrets are named here, never written: each is pasted into its own settings
page and nowhere else (not the config file, not a chat, not the repository).

---

## 1. Collect the company's values [Company]

Fill a copy of `tools/new-company/company.example.json`, kept outside the
repository. Every `REPLACE` is refused by the script.

| Field | What |
|---|---|
| `project_ref` | The new Supabase project's reference (step 2) |
| `profile` | Trading and legal name, registration and tax numbers, address, phone, website, country (ISO 3166), time zone (IANA), currency (ISO 4217), currency sign, number format, sales tax name. Any other agency profile key may be added (`facebook_url`, `service_terms_url`, …) |
| `domains` | `portal` (the site), `link` (short links), `short` (file access), `sender` (email), `cdn_base` (files, `https://`) |
| `mailboxes` | `general`, `hr`, `payables`, `finance`, `einvoice`, `legal`: the Reply-to mailboxes |
| `modules_on` | The Features the plan includes; every other is switched off. A Feature on needs what it depends on (My Work, Content Review, Video Scripts, Reports, Creators, Services and Bukku need Clients; Outstation needs My Work) |
| `plan_limits` | `voice_minutes_month`, `agent_questions_month`, `active_colleagues`: a whole number, or `null` for no limit |
| `system_account` | The System account's name and sign-in address [Owner] |
| `first_admin` | The company's first admin: full name and work address |

## 2. Create the Supabase project [Owner]

1. Create a project in the company's Supabase organisation, in the region
   nearest its people. Keep the database password in the owner's password
   manager.
2. Database › Extensions: switch on `pg_cron` and `pg_net` **before step
   3**, so the schema writes its schedules.
3. Project Settings › Vault: add `project_url` (the project's URL) and
   `s3_sweep_token` (a long random value; the same value goes into the
   `S3_SWEEP_TOKEN` function secret in step 4). The daily storage report is
   scheduled only where both stand.
4. Note the connection string (Project Settings › Database, Session pooler
   or direct) for step 3.

## 3. Run the setup script [Owner]

```
export NEW_COMPANY_DB_URL='…'                       # the connection string, never typed on a command line
node tools/new-company/setup.js company.json --dry-run
node tools/new-company/setup.js company.json
```

In one transaction it runs `supabase/schema.sql` on the empty database,
writes the agency profile from the config (every value the code's own seed
holds is cleared, but the install's file paths and tokens), sets the six
mailboxes and each section's sender on the sending domain, switches the
Features, sets the plan limits, and adds the System account and the first
admin as active admins. A failure writes nothing; fix the cause it names
and run again. It refuses a database that already holds an agency profile
or a team list.

With `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` of the new project in
the environment, it also sends both invitations. Without them, each person
signs in with the code emailed to their address once step 4 is done.

The full schema file is run only here, once. Every later change reaches the
copy as a migration (`supabase/migrations/`), applied in each release's
order.

## 4. Edge functions and their secrets [Owner]

Deploy every function from the same commit the schema came from, whole,
with its `_shared/` files (`docs/rules/release.md`). Keep each function's
Verify JWT setting as its file's header states it.

Set `PORTAL_ORIGIN` (`https://` and the portal domain) before the first
deploy: every browser call is refused without it. `PORTAL_URL` is optional
(the profile's portal domain stands in).

| Functions | Needed for |
|---|---|
| `portal-login`, `invite-member`, `media-pass`, `sign-upload`, `sign-download`, `push-send`, `agency-deploy`, `s3-sweep` | Every copy |
| `quote-request` | Services |
| `report-draft`, `meta-import`, `analytics-read` | Reports, Analytics |
| `caption-draft` | Content Review |
| `script-draft`, `script-pictures` | Video Scripts |
| `brand-analysis`, `checklist-draft` | Clients |
| `meet-create` | My Work, Clients (calls) |
| `wa-send`, `wa-hook` | Messages |
| `supplier-mail` | Suppliers |
| `creator-mail` | Creators |
| `bukku-sync` | Bukku |
| `hiring-mail`, `voice-start`, `voice-tool`, `voice-hook` | Hiring |
| `outstation-geo` | Outstation |
| `portal-agent` | The Assistant |

A Feature switched off still needs no function removed: each refuses while
its Feature is off.

**Function secrets** (Edge Functions › Secrets; names only):

| Secrets | For | Who supplies |
|---|---|---|
| `PORTAL_ORIGIN`, `PORTAL_URL`, `CDN_BASE` | Every function | [Owner] |
| `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | Every email | [Both] |
| `TURNSTILE_SECRET` | Sign-in and public forms | [Both] |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_REGION`, `S3_PREFIX` | Files (step 5) | [Both] |
| `S3_SWEEP_KEY_ID`, `S3_SWEEP_SECRET`, `S3_SWEEP_TOKEN` | The daily storage report | [Both] |
| `GH_DISPATCH_TOKEN`, `GH_DISPATCH_REPO` | The deploy key (step 9) | [Owner] |
| `ANTHROPIC_API_KEY` and each function's `*_MODEL` | The AI functions | [Both] |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_SHEETS_REFRESH_TOKEN` | Google Meet and Sheets | [Company] |
| `META_SYSTEM_TOKEN`, `META_APP_SECRET`, `META_GRAPH_VERSION` | Reports from Meta | [Company] |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_VERIFY_TOKEN` | Messages | [Company] |
| `BUKKU_TOKEN`, `BUKKU_SUBDOMAIN`, `BUKKU_API` | Bukku | [Company] |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_TOOL_SECRET`, `ELEVENLABS_WEBHOOK_SECRET` | Voice screening | [Both] |
| `ORS_API_KEY` | Outstation | [Both] |

The voice screening agent at the provider (ElevenLabs) is the company's
own: its system prompt, first message and voice name the company and are
set on the company's agent, never copied from another copy's
(`docs/VOICE-SETUP.md`); the portal sends the set's words, which name the
agency by its fields, filled from the profile.

Each area's own setup page says where a value comes from:
`docs/S3-UPLOAD-SETUP.md`, `docs/SUPPLIER-EMAIL-SETUP.md`,
`docs/GOOGLE-MEET-SETUP.md`, `docs/GOOGLE-SHEETS-SETUP.md`,
`docs/META-SETUP.md`, `docs/WHATSAPP-SETUP.md`, `docs/BUKKU-SETUP.md`,
`docs/VOICE-SETUP.md`, `docs/REPORT-DRAFT-SETUP.md`,
`docs/CAPTION-WRITER-SETUP.md`.

**Authentication** (Supabase dashboard):

- Site URL: `https://` and the portal domain; Redirect URLs: its `/admin/`
  and `/client/`.
- SMTP: the sending domain's sender through Resend (step 8).
- Email templates: as `docs/SIGN-IN-EMAILS.md` lays them out, written with
  the company's own name, addresses and pictures.
- Email OTP length and expiry, the captcha and rate limits: as
  `docs/SIGN-IN-SECURITY.md` sets them.

## 5. Files: bucket and CDN [Both]

The bucket and its region are also `js/config.js`'s `s3.bucket` and
`s3.region` (the nightly backup reads them), and `S3_BUCKET` on the video
copier's Lambda (`workers/video-convert`).

A bucket of the company's own (or a prefix of its own in a shared bucket,
if the owner hosts files), private, served through a CDN on `cdn_base`'s
domain with the media pass required: `docs/S3-STORAGE.md` and
`docs/S3-UPLOAD-SETUP.md`, in their order. Nothing is ever deleted from it.

## 6. The site repository [Owner]

1. A repository for the company's site holding this repository's code at
   the release the schema came from.
2. Its `CNAME` file: the portal domain alone.
3. Settings › Pages › Source: GitHub Actions. The Pages workflow builds and
   stamps the site and reads the agency profile from the database.
4. Replace the install's pictures in place where the company has its own
   (`favicon.ico`, `img/favicon-*`, `img/apple-touch-icon.png`,
   `img/icon-512.png`, the monogram, the fonts in `css/fonts/`), or point
   the profile's keys at the company's files (Settings › Agency profile).

## 7. `js/config.js` [Owner]

In the site repository:

- `ADSPACE_CONFIG.supabaseUrl` and `supabaseAnonKey`: the new project's URL
  and public (anon) key. The anon key is public by design.
- `window.ADspaceAgency`: the same values as the config file (the profile).
  The Pages build overwrites them from the database at every deploy; the
  file's copy is what a page reads before the first build.

## 8. DNS and email [Company]

| Record | Points to |
|---|---|
| The portal domain | A `CNAME` to the site's `github.io` host |
| The short links domain | The short-links Worker's custom domain (`workers/links/README.md`) |
| The files domain | The CDN distribution |
| The sending domain | Resend's SPF, DKIM and return-path records, and a DMARC policy |

Check before the first sign-in: Resend shows the sending domain Verified;
the portal domain serves the site over HTTPS (GitHub Pages › Enforce
HTTPS); every email link is on the sending domain's site (Resend's spam
check).

## 9. The deploy key [Owner]

A fine-grained GitHub token with Actions: write on the site repository
alone, set as `GH_DISPATCH_TOKEN` with `GH_DISPATCH_REPO` (`owner/name`).
A save in Settings › Agency profile then rebuilds the site. Once signed in,
the System account sets Deploy key expires on (Settings › System) to the
token's expiry; the Dashboard says when it nears.

## 10. The first sign-in [Owner, then Company]

1. The System account signs in at the portal's `/admin/` with the emailed
   code (or its invitation) and checks Settings › System: the web
   addresses, the Features and the plan limits.
2. The first admin signs in the same way, then adds the company's
   colleagues from Team, and reviews Settings › Agency profile, Templates,
   Numbering, Business settings and Services. The schema's seeded
   templates, groups and catalogue are a starting point, not the company's
   own wording: they name the agency by its fields ({agency},
   {agency legal name}, {agency address} …), filled from the profile, and
   the welcome kit (its office, Wi-Fi and tools), the Supplier Service
   Agreement and the AI prompts are written for the company in Settings
   before the team uses them. The AI prompts and voice screening sets load
   from the private suites' repository (`prompts/`, `seed/`), then
   `prompts/2026-11-30-agency-fields.sql`.

## 11. Checklist: the copy works [Both]

- [ ] The setup script ended `Built:` and the dry run before it read the
      database as empty.
- [ ] The Pages workflow's `deploy` job for the site's last commit is a
      success, and the portal domain loads the sign-in page with the
      company's name.
- [ ] The System account and the first admin each signed in with an emailed
      code; the email came from the sending domain.
- [ ] Settings › System is drawn for the System account alone; Features and
      plan limits read as configured; a Feature switched off is gone from
      the rail.
- [ ] Settings › Agency profile shows the company's values; nothing names
      another company.
- [ ] A file uploaded in Content Review (or a logo on a client) opens
      through the CDN.
- [ ] `/verify/` answers; a short link redirects.
- [ ] Invite a colleague from Team: the invitation arrives, Reply-to is the
      General mailbox.
- [ ] Database › Cron lists the schedules; the Dashboard shows no failed
      job after a day.
- [ ] The Dashboard's Deploy key row reads the expiry set in step 9.
