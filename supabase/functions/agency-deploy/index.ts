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
 * way with `reason: 'refused'`, never swallowed.
 *
 * Deploy: supabase functions deploy agency-deploy (Verify JWT on), with
 * ../_shared/cors.ts.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors } from '../_shared/cors.ts';

const WORKFLOW = 'pages.yml';

Deno.serve(async (req) => {
  const head = cors(req.headers.get('origin'));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...head, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
  if (req.method !== 'POST') return json({ error: 'bad-request' }, 405);

  const auth = req.headers.get('authorization') || '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const ok = await db.rpc('agency_deploy_ok');
  if (ok.error || ok.data !== true) return json({ error: 'denied' }, 403);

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
    if (r.status === 204) return json({ ok: true, dispatched: true });
    return json({ ok: true, dispatched: false, reason: 'refused', status: r.status });
  } catch (_e) {
    return json({ ok: true, dispatched: false, reason: 'refused', status: 0 });
  }
});
