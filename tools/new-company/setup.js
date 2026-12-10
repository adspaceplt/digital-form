#!/usr/bin/env node
/*
 * New-company setup (multi-company release 4, 2026-11-30).
 *
 * Builds a new company's copy of the portal's database from this
 * repository's supabase/schema.sql and the company's config file, in one
 * transaction: the file whole, the agency profile from the config, the
 * Reply-to mailboxes and the sending domain, the Features switched on, the
 * plan limits, the System account and the first admin. Nothing is written
 * unless all of it is.
 *
 *   NEW_COMPANY_DB_URL='postgresql://…' node tools/new-company/setup.js company.json
 *   NEW_COMPANY_DB_URL='postgresql://…' node tools/new-company/setup.js company.json --dry-run
 *
 * The connection string is read from NEW_COMPANY_DB_URL alone, never an
 * argument (a shell's history keeps arguments), and is never printed.
 * With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set as well, the System
 * account and the first admin are invited by email once the database is
 * built; without them the script says how each signs in. No password is
 * ever typed or stored.
 *
 * It refuses, before it connects or writes:
 *   - a config still holding a REPLACE placeholder, or missing a field;
 *   - the project this repository's own js/config.js serves (the live
 *     install), named by the config, the connection string or SUPABASE_URL;
 *   - a database whose agency_profile already holds a row, or whose team
 *     list holds anyone (a copy already set up is changed in its Settings).
 *
 * Needs Node 18 or later and psql (PostgreSQL 15 or later client) on PATH,
 * or PSQL naming it. docs/NEW-COMPANY-SETUP.md holds the whole order.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PSQL = process.env.PSQL || 'psql';

function stop(msg) {
  console.error('Refused: ' + msg);
  process.exit(2);
}
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const EMAIL = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/* The project this repository serves, read from its own install file. */
function protectedRefs() {
  const page = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8'), page);
  const url = String((page.window.ADSPACE_CONFIG || {}).supabaseUrl || '');
  const m = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
  return m ? [m[1]] : [];
}

function readConfig(file) {
  if (!file) stop('name the config file: node tools/new-company/setup.js company.json');
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { stop('the config file is not readable JSON (' + e.message + ').'); }
  const left = [];
  (function walk(v, at) {
    if (typeof v === 'string' && /^REPLACE/.test(v)) left.push(at);
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], at ? at + '.' + k : k));
  })(c, '');
  if (left.length) stop('the config still holds placeholders: ' + left.join(', '));
  const need = (ok, what) => { if (!ok) stop(what); };
  const p = c.profile || {};
  need(/^[a-z0-9]{20}$/.test(String(c.project_ref || '')), 'project_ref is the new Supabase project\'s 20-letter reference.');
  ['trading_name', 'legal_name', 'address', 'country', 'time_zone', 'currency', 'currency_sign', 'locale', 'tax_label']
    .forEach((k) => need(typeof p[k] === 'string' && p[k].trim(), 'profile.' + k + ' is required.'));
  need(/^[A-Z]{2}$/.test(p.country), 'profile.country is a two-letter country code (ISO 3166).');
  need(/^[A-Z]{3}$/.test(p.currency), 'profile.currency is a three-letter currency code (ISO 4217).');
  need(/^[a-z]{2}-[A-Z]{2}$/.test(p.locale), 'profile.locale reads like en-GB.');
  Object.keys(p).forEach((k) => need(/^[a-z][a-z_]*[a-z]$/.test(k) && typeof p[k] === 'string', 'profile.' + k + ' is a text value.'));
  const d = c.domains || {};
  ['portal', 'link', 'short', 'sender'].forEach((k) => need(DOMAIN.test(String(d[k] || '')), 'domains.' + k + ' is a domain, like portal.example.com.'));
  need(/^https:\/\/[^\s"'<>`\\]+$/.test(String(d.cdn_base || '')), 'domains.cdn_base is an https:// address.');
  need(!d.link_more || String(d.link_more).split(',').every((h) => DOMAIN.test(h.trim())), 'domains.link_more lists domains, a comma between each.');
  const DOMAIN_KEYS = ['portal_domain', 'link_domain', 'link_hosts_more', 'short_domain', 'sender_domain', 'cdn_base', 'verify_url'];
  DOMAIN_KEYS.forEach((k) => need(!(k in p), 'profile.' + k + ' is set from domains, not profile.'));
  const mb = c.mailboxes || {};
  ['general', 'hr', 'payables', 'finance', 'einvoice', 'legal'].forEach((k) => need(EMAIL.test(String(mb[k] || '')), 'mailboxes.' + k + ' is an email address.'));
  need(Array.isArray(c.modules_on) && c.modules_on.every((k) => /^[a-z]+$/.test(k)), 'modules_on lists the Features to switch on.');
  const lim = c.plan_limits || {};
  Object.keys(lim).forEach((k) => need(lim[k] === null || (Number.isInteger(lim[k]) && lim[k] >= 0 && lim[k] <= 10000000),
    'plan_limits.' + k + ' is a whole number from 0, or null for no limit.'));
  ['system_account', 'first_admin'].forEach((r) => {
    const x = c[r] || {};
    need(typeof x.name === 'string' && x.name.trim(), r + '.name is required.');
    need(EMAIL.test(String(x.email || '')), r + '.email is an email address.');
  });
  need(c.system_account.email.toLowerCase() !== c.first_admin.email.toLowerCase(), 'the System account and the first admin are two addresses.');
  need(c.system_account.name.trim().toLowerCase() !== c.first_admin.name.trim().toLowerCase(), 'the System account and the first admin are two names.');
  return c;
}

/* The statements the schema needs before its seeds run on an empty
   database: the profile table and the zone read (`agency_tz()`), cut from
   schema.sql itself so there is one copy of each. */
function prelude(schema, zone) {
  const take = (re, what) => { const m = schema.match(re); if (!m) stop('supabase/schema.sql no longer holds ' + what + '.'); return m[0]; };
  return [
    'set standard_conforming_strings = on;',
    'set client_min_messages = warning;',
    'set check_function_bodies = off;',
    take(/create table if not exists public\.agency_profile \([\s\S]*?\n\);/, 'the agency_profile table'),
    'alter table public.agency_profile enable row level security;',
    take(/create or replace function public\.agency_tz\(\)[\s\S]*?\nend \$\$;/, 'agency_tz()'),
    `do $z$ begin
  if not exists (select 1 from pg_timezone_names where name = ${lit(zone)}) then
    raise exception 'new-company: % is not a time zone', ${lit(zone)};
  end if;
end $z$;`,
    `insert into public.agency_profile (key, value) values ('time_zone', ${lit(zone)});`,
    '',
  ].join('\n');
}

/* The company's own values, written once the schema has run. */
function seed(c) {
  const d = c.domains;
  const values = Object.assign({}, c.profile, {
    portal_domain: d.portal, link_domain: d.link, link_hosts_more: d.link_more || d.link, short_domain: d.short, sender_domain: d.sender,
    cdn_base: d.cdn_base.replace(/\/+$/, ''), verify_url: d.portal + '/verify',
  });
  const rows = Object.keys(values).map((k) => `(${lit(k)}, ${lit(String(values[k]).trim())})`).join(',\n  ');
  const boxes = Object.keys(c.mailboxes).map((k) => `(${lit(k)}, ${lit(c.mailboxes[k].trim().toLowerCase())})`).join(', ');
  const limits = Object.keys(c.plan_limits || {}).map((k) => `(${lit(k)}, ${c.plan_limits[k] === null ? 'null::integer' : c.plan_limits[k]})`);
  const on = c.modules_on.map(lit).join(', ');
  return `
-- NEW COMPANY: the company's values ----------------------------------------
do $nc$
declare
  v_old  text := coalesce(public.agency('trading_name'), '');
  v_name text := ${lit(c.profile.trading_name.trim())};
  v_bad  text;
  -- The code's own install's address and phone, as its seeded words wrote
  -- them (AGENCY WORDING, 2026-11-30): read before the profile is changed.
  v_addr text[] := regexp_split_to_array(btrim(coalesce(public.agency('address'), '')), '[\\s,]+');
  v_tel  text := regexp_replace(coalesce(public.agency('phone'), ''), '\\D', '', 'g');
  v_re   text;
  v_n    int;
  v_t    record;
begin
  -- Every key named is one the profile holds.
  select string_agg(v.k, ', ') into v_bad from (values ${Object.keys(values).map((k) => '(' + lit(k) + ')').join(', ')}) v(k)
   where not exists (select 1 from public.agency_profile a where a.key = v.k);
  if v_bad is not null then raise exception 'new-company: the profile holds no key %', v_bad; end if;

  -- The profile: every value the code's own seed wrote is cleared, but the
  -- install's own files and tokens (a path, a token name); then the
  -- company's values.
  update public.agency_profile set value = '', updated_at = now()
   where key <> 'time_zone' and value !~ '^(/|--)';
  insert into public.agency_profile (key, value) values
  ${rows}
  on conflict (key) do update set value = excluded.value, updated_at = now();

  -- The seeded words keep fields (AGENCY WORDING); where one wrote the code's
  -- own install's address or phone in a form of its own (a contract's
  -- parties, the welcome kit; a document type's words, in the template
  -- store since 11 Dec), that form becomes the field. The old words
  -- the code's install kept for its own rollback are not the company's.
  -- The store keeps a live version as it went live, but for this first
  -- run (templates_guard, off for the loop alone).
  delete from public.agency_wording_before;
  alter table public.templates disable trigger templates_guard;
  for v_t in select * from (values ('templates', 'body', 'doctype'), ('welcome_kit', 'sections', null)) v(t, c, k) loop
    v_n := coalesce(array_length(v_addr, 1), 0);
    while v_n >= 3 loop
      v_re := array_to_string(array(select regexp_replace(w, '([.^$*+?()\\[\\]{}|\\\\-])', '\\\\\\1', 'g')
                                      from unnest(v_addr[1:v_n]) w), '[\\s,]+');
      execute format('update public.%I x set %I = regexp_replace(x.%I::text, %L, %L, %L)::%s where x.%I::text ~ %L',
        v_t.t, v_t.c, v_t.c, v_re, '{agency address}', 'g', case when v_t.t = 'welcome_kit' then 'jsonb' else 'text' end, v_t.c, v_re)
        || case when v_t.k is null then '' else format(' and x.kind = %L', v_t.k) end;
      v_n := v_n - 1;
    end loop;
    if length(v_tel) >= 8 then
      v_re := '\\+?' || array_to_string(regexp_split_to_array(v_tel, ''), '[\\s()-]*');
      execute format('update public.%I x set %I = regexp_replace(x.%I::text, %L, %L, %L)::%s where x.%I::text ~ %L',
        v_t.t, v_t.c, v_t.c, v_re, '{agency phone}', 'g', case when v_t.t = 'welcome_kit' then 'jsonb' else 'text' end, v_t.c, v_re)
        || case when v_t.k is null then '' else format(' and x.kind = %L', v_t.k) end;
    end if;
  end loop;
  alter table public.templates enable trigger templates_guard;
  update public.templates x set placeholders = '{}' where x.kind = 'doctype';
  -- The short links the code seeds under its own name: the company's, the
  -- WhatsApp one opening the company's number (none where it has none).
  update public.links set created_by = v_name where created_by = v_old and v_old <> '';
  if length(regexp_replace(coalesce(public.agency('phone'), ''), '\\D', '', 'g')) >= 8 then
    update public.links set target_url = 'https://wa.me/' || regexp_replace(public.agency('phone'), '\\D', '', 'g') where slug = 'whatsapp';
  else
    delete from public.links where slug = 'whatsapp';
  end if;

  -- The Reply-to mailboxes, and each section's sender on the sending domain
  -- under the company's name.
  select string_agg(v.k, ', ') into v_bad from (values ${Object.keys(c.mailboxes).map((k) => '(' + lit(k) + ')').join(', ')}) v(k)
   where not exists (select 1 from public.mail_boxes b where b.key = v.k);
  if v_bad is not null then raise exception 'new-company: no mailbox %', v_bad; end if;
  update public.mail_boxes b set address = v.a from (values ${boxes}) v(k, a) where b.key = v.k;
  update public.mail_senders s
     set address = split_part(s.address, '@', 1) || '@' || public.agency('sender_domain'),
         name = case when v_old <> '' and left(s.name, length(v_old)) = v_old
                     then v_name || substr(s.name, length(v_old) + 1) else v_name end;

  -- The Features: those named on, every other off; each one on has what it
  -- needs on.
  select string_agg(v.k, ', ') into v_bad from unnest(array[${on}]::text[]) v(k)
   where not exists (select 1 from public.portal_modules m where m.key = v.k);
  if v_bad is not null then raise exception 'new-company: no Feature %', v_bad; end if;
  update public.portal_modules set is_on = (key = any(array[${on}]::text[])), set_at = now();
  select string_agg(m.key || ' needs ' || n.k, ', ') into v_bad
    from public.portal_modules m cross join lateral unnest(m.needs) n(k)
   where m.is_on and not exists (select 1 from public.portal_modules o where o.key = n.k and o.is_on);
  if v_bad is not null then raise exception 'new-company: %', v_bad; end if;

  -- The plan limits named; every other stays blank (no limit).
  ${limits.length ? `select string_agg(v.k, ', ') into v_bad from (values ${limits.join(', ')}) v(k, n)
   where not exists (select 1 from public.plan_limits l where l.key = v.k);
  if v_bad is not null then raise exception 'new-company: no plan limit %', v_bad; end if;
  update public.plan_limits l set value = v.n, set_at = now() from (values ${limits.join(', ')}) v(k, n) where l.key = v.k;` : '-- none named'}

  -- The System account and the first admin. Each signs in by the code sent
  -- to the address; the login is made at the first sign-in or invitation.
  insert into public.team_members (name, email, role, is_admin, system, active)
  values (${lit(c.system_account.name.trim())}, ${lit(c.system_account.email.trim().toLowerCase())}, 'admin', true, true, true),
         (${lit(c.first_admin.name.trim())}, ${lit(c.first_admin.email.trim().toLowerCase())}, 'admin', true, false, true);
end $nc$;
`;
}

function psql(url, args, input) {
  const r = spawnSync(PSQL, ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url].concat(args),
    { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) stop('psql could not start (' + r.error.code + '). Install the PostgreSQL client or set PSQL.');
  return r;
}

async function invite(c) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const people = [c.system_account, c.first_admin];
  if (!base || !key) {
    people.forEach((x) => console.log('  - ' + x.email.trim().toLowerCase() + ': signs in at https://' + c.domains.portal + '/admin/ with the code emailed to the address.'));
    return;
  }
  for (const x of people) {
    const r = await fetch(base + '/auth/v1/invite?redirect_to=' + encodeURIComponent('https://' + c.domains.portal + '/admin/'), {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: x.email.trim().toLowerCase(), data: { name: x.name.trim() } }),
    }).catch((e) => ({ ok: false, status: 0, text: () => Promise.resolve(e.message) }));
    console.log('  - ' + x.email.trim().toLowerCase() + ': ' + (r.ok ? 'invitation sent.' : 'not invited (' + r.status + '); signs in at https://' + c.domains.portal + '/admin/ with the emailed code.'));
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const dry = argv.includes('--dry-run');
  const c = readConfig(argv.find((a) => !a.startsWith('--')));
  const url = process.env.NEW_COMPANY_DB_URL || '';
  if (!url) stop('set NEW_COMPANY_DB_URL to the new project\'s connection string.');

  const live = protectedRefs();
  const named = [c.project_ref, url, process.env.SUPABASE_URL || ''].join(' ');
  const hit = live.find((r) => named.indexOf(r) >= 0);
  if (hit) stop('that is the project this repository serves (js/config.js). A new company has a project of its own.');
  if (/supabase\.(co|com)/.test(url) && url.indexOf(c.project_ref) < 0) stop('the connection string names another project than project_ref.');
  if (process.env.SUPABASE_URL && process.env.SUPABASE_URL.indexOf(c.project_ref) < 0) stop('SUPABASE_URL names another project than project_ref.');

  const pre = psql(url, ['-tA', '-c', `select (case when to_regclass('public.agency_profile') is null then 0
    else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.agency_profile', false, true, '')))[1]::text::int end)
  || ' ' || (case when to_regclass('public.team_members') is null then 0
    else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.team_members', false, true, '')))[1]::text::int end)`]);
  if (pre.status !== 0) stop('the database did not answer: ' + String(pre.stderr).split('\n')[0]);
  const [prof, team] = pre.stdout.trim().split(' ').map(Number);
  if (prof > 0) stop('this database already holds an agency profile. A copy already set up is changed in its Settings.');
  if (team > 0) stop('this database already holds a team list. Run the setup on an empty database.');

  const schema = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
  const sql = prelude(schema, c.profile.time_zone.trim()) + schema + '\n' + seed(c);
  if (dry) {
    console.log('Dry run: the config reads, the database is empty, and nothing was written.');
    console.log('Features on: ' + c.modules_on.join(', '));
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-company-'));
  const file = path.join(dir, 'setup.sql');
  fs.writeFileSync(file, sql, { mode: 0o600 });
  console.log('Building the database (one transaction)…');
  const r = psql(url, ['-1', '-f', file]);
  fs.rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) {
    console.error(String(r.stderr).split('\n').filter((l) => /ERROR|DETAIL|HINT/.test(l)).slice(0, 6).join('\n'));
    stop('the database was left as it was: nothing was written. Fix the cause above and run again.');
  }
  console.log('Built: the schema, the agency profile, the mailboxes, ' + c.modules_on.length + ' Features on, the plan limits, the System account and the first admin.');
  console.log('Sign-in:');
  await invite(c);
  console.log([
    'Still to do by hand (docs/NEW-COMPANY-SETUP.md):',
    '  1. Deploy the edge functions and set their secrets (section 4).',
    '  2. The files bucket and its CDN (section 5).',
    '  3. The site repository, js/config.js and its domain (sections 6 and 7).',
    '  4. DNS and the sending domain (section 8), the deploy key (section 9).',
    '  5. The first sign-in and the checklist (sections 10 and 11).',
  ].join('\n'));
}

main().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
