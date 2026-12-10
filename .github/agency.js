/*
 * The agency's values written into the build (2026-11-29, the user's option
 * A): Settings › Agency › Agency profile edits `agency_profile`; the Pages
 * build reads its public values (`agency_profile_public`, a fixed list)
 * before `.github/stamp.js` runs, and writes them into the built
 * `js/config.js`, so every page and every static head (`%agency.<key>%`)
 * carries what the profile holds. The repository's own `js/config.js`
 * keeps the values a local server and the suites read.
 *
 *   node .github/agency.js _site
 *
 * It fails the build, deploying nothing, when the read fails, answers no
 * object, or leaves any value the install file holds empty or missing:
 * never an empty value stamped. `AGENCY_READ_URL` points it at another
 * server (the suites' stand-in); unset, the install's own Supabase.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function fail(why) {
  console.error('agency: ' + why);
  process.exit(1);
}

async function main() {
  const root = process.argv[2];
  if (!root) fail('name the built site, for example: node .github/agency.js _site');
  const file = path.join(root, 'js/config.js');
  if (!fs.existsSync(file)) fail('no js/config.js in ' + root);
  const text = fs.readFileSync(file, 'utf8');
  const page = { window: {} };
  vm.runInNewContext(text, page, { filename: 'js/config.js' });
  const held = page.window.ADspaceAgency || {};
  const cfg = page.window.ADSPACE_CONFIG || {};
  const keys = Object.keys(held).filter((k) => typeof held[k] !== 'function');
  if (!keys.length) fail('js/config.js holds no ADspaceAgency');
  const base = String(process.env.AGENCY_READ_URL || cfg.supabaseUrl || '').replace(/\/+$/, '');
  const anon = String(cfg.supabaseKey || '');
  if (!/^https?:\/\//.test(base) || !anon) fail('js/config.js names no Supabase address or publishable key');

  let res, got;
  try {
    res = await fetch(base + '/rest/v1/rpc/agency_profile_public', {
      method: 'POST',
      headers: { apikey: anon, Authorization: 'Bearer ' + anon, 'Content-Type': 'application/json' },
      body: '{}'
    });
  } catch (e) {
    fail('the profile could not be read: ' + (e && e.message || e));
  }
  if (!res.ok) fail('the profile read answered ' + res.status + ': ' + (await res.text()).slice(0, 300));
  try { got = await res.json(); } catch (e) { fail('the profile read answered no JSON'); }
  if (!got || typeof got !== 'object' || Array.isArray(got)) fail('the profile read answered no object');

  const missing = keys.filter((k) => typeof got[k] !== 'string' || !got[k].trim());
  if (missing.length) fail('the profile holds no value for ' + missing.join(', ') + '; nothing is stamped');

  const start = text.indexOf('window.ADspaceAgency = {');
  const end = text.indexOf('\n};', start);
  if (start < 0 || end < 0) fail('js/config.js holds no ADspaceAgency block to write');
  const block = 'window.ADspaceAgency = {\n' + keys.map((k) => '  ' + k + ': ' + JSON.stringify(got[k])).join(',\n') + '\n};';
  const out = text.slice(0, start) + block + text.slice(end + 3);
  /* The written file must run and answer every value it was given. */
  const check = { window: {} };
  vm.runInNewContext(out, check, { filename: 'js/config.js' });
  const back = check.window.ADspaceAgency || {};
  const wrong = keys.filter((k) => back[k] !== got[k]);
  if (wrong.length) fail('the written js/config.js reads back wrong for ' + wrong.join(', '));
  fs.writeFileSync(file, out);
  const changed = keys.filter((k) => held[k] !== got[k]);
  console.log('agency: ' + keys.length + ' values written' + (changed.length ? ', changed from the repository\'s: ' + changed.join(', ') : ', each as the repository holds it'));
}

main();
