# New-company setup

Builds a new company's copy of the portal's database: `supabase/schema.sql`
whole, the agency profile, the Reply-to mailboxes and the sending domain,
the Features switched on, the plan limits, the System account and the first
admin, in one transaction. A database that already holds an agency profile
or a team list is refused, and so is the project this repository's own
`js/config.js` serves.

```
cp tools/new-company/company.example.json /secure/place/company.json   # fill in every REPLACE
export NEW_COMPANY_DB_URL='postgresql://…'                             # the new project's connection string
node tools/new-company/setup.js /secure/place/company.json --dry-run   # checks, writes nothing
node tools/new-company/setup.js /secure/place/company.json
```

Optional: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` of the new project
send the two invitations; without them each person signs in with the code
emailed to their address. Keep the filled config out of the repository.

Needs Node 18 or later and the PostgreSQL client (`psql`, 15 or later; or
`PSQL` naming it). The whole order, before and after this script:
`docs/NEW-COMPANY-SETUP.md`. The suite: `tests/newcompanysql.js`.

Why here: `workers/` holds server code that is deployed (one Cloudflare
Worker a folder); this script is run once by an operator from a checkout and
never deployed. `_config.yml` keeps `tools/` off the published site.
