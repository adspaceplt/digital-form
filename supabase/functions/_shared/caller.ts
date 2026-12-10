/* The caller's own place, for a client that acts as the caller (ACCESS AND
 * SIGN-IN HOLDS, 2026-12-10).
 *
 * The database reads a colleague's country for the overseas hold
 * (`request_country()`, `team_place_ok`). A call an edge function makes
 * reaches it from the function, so the country Cloudflare stamps on it is
 * the function's own. The caller's, as Cloudflare saw it arrive here, rides
 * beside the relay secret (`x-adspace-relay`), the only way the database
 * takes a relayed header (`request_relayed`). Cloudflare's own codes for a
 * place it cannot name (XX, T1) are relayed as they are, and are never home;
 * a request carrying no country relays nothing.
 *
 *   ...(await callerPlace(req))  spread into an as-caller client's headers,
 *                                beside its Authorization.
 */

import { secretKey } from './keys.ts';

let secret: Promise<string> | null = null;

/* Read once per worker with the service key, never sent to a browser. */
function relaySecret(): Promise<string> {
  if (secret) return secret;
  const url = Deno.env.get('SUPABASE_URL') || '';
  const key = secretKey();
  if (!url || !key) return Promise.resolve('');
  secret = fetch(url + '/rest/v1/app_secrets?select=value&key=eq.ip_relay_secret',
    { headers: { apikey: key, Authorization: 'Bearer ' + key } })
    .then((r) => (r.ok ? r.json() : []))
    .then((rows) => String((Array.isArray(rows) && rows[0] && rows[0].value) || ''))
    .catch(() => '');
  secret.then((s) => { if (!s) secret = null; });
  return secret;
}

export async function callerPlace(req: Request): Promise<Record<string, string>> {
  const raw = (req.headers.get('cf-ipcountry') || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]$/.test(raw)) return {};
  const s = await relaySecret();
  return s ? { 'x-adspace-relay': s, 'x-adspace-country': raw } : {};
}
