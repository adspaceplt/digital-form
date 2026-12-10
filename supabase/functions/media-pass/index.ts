/*
 * media-pass — hands a browser the CloudFront signed cookies that open the
 * portal's media under `content/` for thirty minutes, asked again by the
 * page before they end (security lows I, 2026-12-10; twelve hours from
 * 2026-10-03), each pass held to the folders its caller may see (audit F3,
 * 2026-10-10). A removed colleague or contact, or a link whose access
 * changed, is refused at the next ask, so their pass ends within the half
 * hour.
 *
 * Content Review files, creator drafts and everything else uploaded to S3 sit
 * under `content/`. Once the CloudFront behaviour for `content/*` trusts the
 * portal's key group (docs/S3-STORAGE.md §6), a file opens only with these
 * cookies: a raw address copied out of a page answers 403. The stored
 * addresses never change; the browser carries the pass to the profile's CDN
 * (`cdn_base`) because both hosts are on the agency's own domain.
 *
 * A pass is given only to a caller who proves one of the four ways in, with
 * the same functions the pages themselves are answered by:
 *   - { review: key, passcode }   a client's Content Review link (get_review_feed)
 *   - { campaign: key, passcode } a client's creator selection link (get_campaign)
 *   - { creator: code }           a creator's code (get_creator)
 *   - nothing, signed in          an active colleague (team_members), or a
 *                                 client contact with live portal access
 *                                 (the client portal, 2026-10-08)
 *     { want: [folder] }          beside a sign-in: folders a file that would
 *                                 not open sits in, put first where the
 *                                 caller's scope reaches them
 * Nothing here writes a record, and nothing deletes.
 *
 * Keys: the first call makes an RSA pair and keeps both halves in
 * `app_secrets` (`cf_media_private`, `cf_media_public`); the private half never
 * leaves the database. { publicKey: true } answers the public half, which is
 * pasted into CloudFront. CloudFront's ID for it is kept as `cf_media_key_id`;
 * until it is there every caller is answered { off: true } and the pages carry
 * on as before.
 *
 * Deploy with "Verify JWT" off: the client pages call it with the anon key
 * alone, and the platform check refuses the browser's CORS preflight.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json as send } from '../_shared/cors.ts';
import { agencyProfile } from '../_shared/agency.ts';
import { callerPlace } from '../_shared/caller.ts';

/* Every answer is no-store: it carries a signed pass or link. */
const json = (body: unknown, status: number, origin: string | null) =>
  send(body, status, origin, { 'Cache-Control': 'no-store' });

/* An email compared as itself, never as a pattern: `_` and `%` in an
   address are letters here, not wildcards (audit P2, 2026-10-10). */

/* Thirty minutes: the page asks again with ten minutes left, and a file that
   fails asks once more and reloads, so a page left open keeps its media,
   while a removal ends the pass within the half hour (security lows I,
   2026-12-10). */
const MINUTES = 30;
/* A pass is one CloudFront policy a folder (a policy holds one statement),
   each set as cookies on that folder's own path, so a browser sends a
   folder's pass only to that folder: `content/{clientId}/` for what the team
   uploaded for a client, `content/creator/{optionId}/` for a booking's
   drafts (docs/S3-STORAGE.md). A colleague at every client takes the whole
   of content/; a colleague held to their own clients takes the folders
   `media_pass_folders` answers (security lows I, 2026-12-10). A file name
   is no longer the only boundary between two clients. */
const MAX_FOLDERS = 40;
/* Bookings that hold no drafts take no folder, and the newest come first
   (by `added_at`: a booking has no `created_at`, and asking for one
   answered no booking at all),
   so a campaign of forty creators or a creator of forty bookings never
   loses a live booking's folder to the cap (audit 2026-11-15). */
const NO_DRAFTS = '(option,shortlisted,backup,withdrawn,replaced)';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/* The caller's own address, passed on when this function asks for the
   link as the page did, so a wrong access code counts against the person
   who typed it and never against this function's own address, which every
   client shares (second audit, item 4). It is the address Cloudflare saw
   (`cf-connecting-ip`, else the last X-Forwarded-For entry, the one the
   gateway appended), never the first, which the caller writes (audit
   2026-10-18, item 1). Cloudflare stamps this function's own address on
   the call it makes, so the caller's rides in `x-adspace-ip` beside the
   relay secret, the only way `request_ip()` takes it. */
// deno-lint-ignore no-explicit-any
async function callerHeaders(req: Request, admin: any): Promise<Record<string, string>> {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  if (!/^[0-9A-Fa-f.:]{3,45}$/.test(ip)) return {};
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
  return data && data.value ? { 'x-adspace-ip': ip, 'x-adspace-relay': String(data.value) } : {};
}

function b64(buf: ArrayBuffer | Uint8Array): string {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
// CloudFront's own URL-safe alphabet: + → -, = → _, / → ~.
function cfSafe(s: string): string {
  return s.replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~');
}
function pem(kind: string, der: ArrayBuffer): string {
  const body = b64(der).replace(/(.{64})/g, '$1\n').replace(/\n$/, '');
  return `-----BEGIN ${kind}-----\n${body}\n-----END ${kind}-----\n`;
}
function unpem(text: string): Uint8Array {
  const body = text.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-1' };

// deno-lint-ignore no-explicit-any
async function secrets(admin: any): Promise<Record<string, string>> {
  const { data } = await admin.from('app_secrets').select('key, value')
    .in('key', ['cf_media_private', 'cf_media_public', 'cf_media_key_id']);
  const out: Record<string, string> = {};
  (data || []).forEach((r: { key: string; value: string }) => { out[r.key] = r.value; });
  return out;
}

// The pair is made once. Two first calls at once both insert-if-absent and
// then read back whichever landed, so they agree on one key.
// deno-lint-ignore no-explicit-any
async function keys(admin: any): Promise<Record<string, string>> {
  let s = await secrets(admin);
  if (s.cf_media_private && s.cf_media_public) return s;
  const pair = await crypto.subtle.generateKey(
    { ...ALG, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']
  ) as CryptoKeyPair;
  const priv = pem('PRIVATE KEY', await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const pub = pem('PUBLIC KEY', await crypto.subtle.exportKey('spki', pair.publicKey));
  await admin.from('app_secrets').upsert(
    [{ key: 'cf_media_private', value: priv }, { key: 'cf_media_public', value: pub }],
    { onConflict: 'key', ignoreDuplicates: true }
  );
  s = await secrets(admin);
  return s;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);

  let body: { review?: string; campaign?: string; creator?: string; passcode?: string; publicKey?: boolean; want?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400, origin); }

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  if (body.publicKey) {
    const k = await keys(admin);
    return json({ publicKey: k.cf_media_public, keyId: k.cf_media_key_id || null }, 200, origin);
  }

  // 1. Who is asking, proved the way the page itself was answered.
  const pub = createClient(url, anon, { global: { headers: await callerHeaders(req, admin) } });
  const pass = body.passcode ? String(body.passcode) : null;
  const key = (v: unknown) => /^[A-Za-z0-9_-]{6,64}$/.test(String(v || ''));
  // The folders this caller may open; `null` is the whole of content/.
  let folders: string[] | null = [];
  const clientFolder = (id: unknown) => { if (UUID.test(String(id || ''))) folders!.push(`content/${id}/`); };
  const optionFolder = (id: unknown) => { if (UUID.test(String(id || ''))) folders!.push(`content/creator/${id}/`); };
  if (body.review) {
    if (!key(body.review)) return json({ error: 'bad_token' }, 400, origin);
    const { data, error } = await pub.rpc('get_review_feed', { p_token: String(body.review), p_passcode: pass });
    if (error || !data || data.error) return json({ error: 'not_allowed' }, 403, origin);
    // The link proved; its client's folder is read with the service role.
    const { data: c } = await admin.from('clients').select('id')
      .eq('access_token', String(body.review)).limit(1);
    (c || []).forEach((r: { id: string }) => clientFolder(r.id));
  } else if (body.campaign) {
    if (!key(body.campaign)) return json({ error: 'bad_token' }, 400, origin);
    const { data, error } = await pub.rpc('get_campaign', { p_token: String(body.campaign), p_passcode: pass });
    if (error || !data || data.error) return json({ error: 'not_allowed' }, 403, origin);
    const { data: c } = await admin.from('campaigns').select('id, client_id')
      .eq('access_token', String(body.campaign)).limit(1);
    const camp = (c || [])[0];
    if (camp) {
      clientFolder(camp.client_id);
      const { data: o } = await admin.from('campaign_options').select('id')
        .eq('campaign_id', camp.id).not('state', 'in', NO_DRAFTS)
        .order('added_at', { ascending: false }).limit(MAX_FOLDERS - 1);
      (o || []).forEach((r: { id: string }) => optionFolder(r.id));
    }
  } else if (body.creator) {
    const code = String(body.creator).toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) return json({ error: 'bad_code' }, 400, origin);
    const { data, error } = await pub.rpc('get_creator', { p_code: code });
    if (error || !data || data.error) return json({ error: 'not_allowed' }, 403, origin);
    // A creator opens their own bookings' drafts and nothing of the client's.
    const { data: cr } = await admin.from('creators').select('id').eq('access_code', code).limit(1);
    const who = (cr || [])[0];
    if (who) {
      const { data: o } = await admin.from('campaign_options').select('id')
        .eq('creator_id', who.id).not('state', 'in', NO_DRAFTS)
        .order('added_at', { ascending: false }).limit(MAX_FOLDERS - 1);
      (o || []).forEach((r: { id: string }) => optionFolder(r.id));
    }
  } else {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data: { user }, error: authErr } = await supa.auth.getUser();
    if (authErr || !user?.id) return json({ error: 'not_signed_in' }, 401, origin);
    // The colleague is the row this login is linked to (ACCESS BY ACCOUNT
    // ID, 2026-11-28), never a row an address names.
    const { data: member } = await admin.from('team_members')
      .select('active').eq('auth_user_id', user.id).maybeSingle();
    if (!member || !member.active) {
      /* A client's contact signed in to the client portal (2026-10-08): their
         logos and reports sit under content/ too. Live portal access only,
         as portal_clients() answers it; an address that is also an active
         colleague's was answered above, and a former colleague's address is
         a contact's like any other (portal_clients() excludes only an
         active colleague; 2026-11-24). Each client they hold access at is a
         folder. Asked of portal_clients() itself, as the caller, so a Past
         client's contact is refused here as every portal function refuses
         them (2026-11-24, the review's finding 3). */
      const { data: mine, error: mineErr } = await supa.rpc('portal_clients');
      /* A set of one column answers as bare values or as rows named for
         the function, whichever PostgREST gives; both are read. */
      const ids = (Array.isArray(mine) ? mine : [])
        .map((x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>).portal_clients : x))
        .filter((x: unknown) => typeof x === 'string').slice(0, MAX_FOLDERS) as string[];
      if (mineErr || !ids.length) return json({ error: 'not_allowed' }, 403, origin);
      ids.forEach((id: string) => clientFolder(id));
    } else {
      /* Active is not enough: a colleague held overseas, or whose access
         time has passed before the expiry run, is no colleague to the
         database, so is_team() is asked as the caller (audit 2026-10-29, 6). */
      const { data: team } = await supa.rpc('is_team');
      if (team !== true) return json({ error: 'not_team' }, 403, origin);
      /* The colleague's client scope (security lows I, 2026-12-10): the
         database answers the whole of content/ for a colleague at every
         client, else the folders their scope reaches, asked as the caller.
         A failed or missing answer signs nothing: never wider than asked. */
      const want = (Array.isArray(body.want) ? body.want : [])
        .map((x: unknown) => String(x || '').replace(/^\//, ''))
        .filter((x: string) => /^content\/(creator\/)?[0-9a-f-]{36}\/$/.test(x)).slice(0, 10);
      const { data: scope, error: scopeErr } = await supa.rpc('media_pass_folders', { p_want: want });
      if (scopeErr || !scope || scope.error) return json({ error: 'not_allowed' }, 403, origin);
      if (scope.all === true) folders = null;
      else {
        (Array.isArray(scope.folders) ? scope.folders : []).forEach((f: unknown) => {
          const v = String(f || '');
          if (v === 'content/agency/' || /^content\/(creator\/)?[0-9a-f-]{36}\/$/.test(v)) folders!.push(v);
        });
      }
    }
  }

  // 2. Not switched on yet: the pages carry on as before.
  const k = await keys(admin);
  if (!k.cf_media_key_id) return json({ off: true }, 200, origin);

  // 3. One custom policy a folder, signed with the private half; the page
  //    sets each as CloudFront's three cookies on that folder's path. The
  //    CDN is the agency profile's; a profile that cannot be read signs none.
  const CDN = String((await agencyProfile()).cdn_base || '');
  if (!CDN) return json({ error: 'not-ready' }, 500, origin);
  const expires = Math.floor(Date.now() / 1000) + MINUTES * 60;
  const signer = await crypto.subtle.importKey('pkcs8', unpem(k.cf_media_private), ALG, false, ['sign']);
  const sign = async (folder: string) => {
    const policy = JSON.stringify({
      Statement: [{ Resource: `${CDN}/${folder}*`, Condition: { DateLessThan: { 'AWS:EpochTime': expires } } }]
    });
    const sig = await crypto.subtle.sign(ALG.name, signer, new TextEncoder().encode(policy));
    return { path: '/' + folder, policy: cfSafe(btoa(policy)), signature: cfSafe(b64(sig)) };
  };
  if (folders === null) {
    // A colleague: the whole of content/, as before, so a console page loaded
    // before this change keeps its pass.
    const all = await sign('content/');
    return json({ passes: [all], policy: all.policy, signature: all.signature,
                  keyPairId: k.cf_media_key_id, expires }, 200, origin);
  }
  const unique = [...new Set(folders)].slice(0, MAX_FOLDERS);
  if (!unique.length) return json({ error: 'not_allowed' }, 403, origin);
  const passes = [];
  for (const f of unique) passes.push(await sign(f));
  return json({ passes, keyPairId: k.cf_media_key_id, expires }, 200, origin);
});
