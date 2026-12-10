/*
 * agency-deploy — starts the site's build after a save in Settings › Agency
 * › Agency profile (2026-11-29, the user's option A), so the pages read
 * the profile as saved: the Pages workflow reads `agency_profile_public`
 * before it stamps (.github/agency.js). The workflow waits a minute and a
 * later start cancels the wait, so several saves make one build.
 *
 * The caller is a colleague at Business settings Manage
 * (`agency_deploy_ok`, asked as the caller). The start is GitHub's
 * workflow_dispatch on the Pages workflow, made with two function settings
 * the owner sets in Supabase, never typed here:
 *   GH_DISPATCH_TOKEN  a fine-grained token, Actions: write on the site's
 *                      repository alone
 *   GH_DISPATCH_REPO   that repository, owner/name
 * Either missing, the save has already succeeded: the answer says so
 * (`dispatched: false`, `reason: 'not-set'`) and the page says the pages
 * update at the next deploy. A refusal from GitHub is answered the same
 * way with `reason: 'refused'`, never swallowed. A 401 or 403 (the token
 * lapsed or was withdrawn) is noted through `agency_deploy_note`, and a
 * start accepted clears it, so the Dashboard can say Deploy key refused
 * (DEPLOY KEY EXPIRY, 2026-11-29).
 *
 * Deploy: supabase functions deploy agency-deploy (Verify JWT on), with
 * ../_shared/cors.ts.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { cors } from '../_shared/cors.ts';
import { callerPlace } from '../_shared/caller.ts';
import { publicKey } from '../_shared/keys.ts';

const WORKFLOW = 'pages.yml';

Deno.serve(async (req) => {
  const head = cors(req.headers.get('origin'));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...head, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
  if (req.method !== 'POST') return json({ error: 'bad-request' }, 405);

  const auth = req.headers.get('authorization') || '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(),
    { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } }, auth: { persistSession: false } });
  const ok = await db.rpc('agency_deploy_ok');
  if (ok.error || ok.data !== true) return json({ error: 'denied' }, 403);

  /* A note that fails leaves the deploy's answer as it is. */
  const note = async (refused: boolean) => { try { await db.rpc('agency_deploy_note', { p_refused: refused }); } catch (_e) { /* kept */ } };

  const token = Deno.env.get('GH_DISPATCH_TOKEN') || '';
  const repo = Deno.env.get('GH_DISPATCH_REPO') || '';
  if (!token || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return json({ ok: true, dispatched: false, reason: 'not-set' });

  try {
    const r = await fetch('https://api.github.com/repos/' + repo + '/actions/workflows/' + WORKFLOW + '/dispatches', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'portal-deploy',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ref: 'main' })
    });
    if (r.status === 204) {
      await note(false);
      return json({ ok: true, dispatched: true });
    }
    if (r.status === 401 || r.status === 403) await note(true);
    return json({ ok: true, dispatched: false, reason: 'refused', status: r.status });
  } catch (_e) {
    return json({ ok: true, dispatched: false, reason: 'refused', status: 0 });
  }
});
