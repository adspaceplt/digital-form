/*
 * sign-download — hands the browser a link to a private file in the agency's
 * S3 bucket that lasts five minutes. Today that file is a campaign's invoice
 * PDF (2026-10-02): new invoices are uploaded under `private/`, which
 * CloudFront does not serve, so the only way in is a link signed here.
 *
 * The browser never names the file. It names the campaign it may already
 * read, and the function finds the file from that:
 *   - a colleague signed in to /admin/ sends { campaignId }; the row is read
 *     with their own token, so the database's own policy decides;
 *   - a client on the selection page sends { token, passcode }; the file is
 *     the one `get_campaign` hands that link, which withholds the invoice until
 *     a creator is confirmed.
 * An older invoice is a public CloudFront address and is handed back as it
 * is. Nothing here writes or deletes.
 *
 * A report's kept PDF (2026-10-07) comes back through here as bytes, never
 * as a link: the caller sends { reportVersion } with their own sign-in (a
 * colleague, or the client's portal contact), the key is what
 * `sm_report_file_key` answers them, and the file is read from the bucket
 * with the upload key and streamed back, so the page saves it under its own
 * name exactly as it went out.
 *
 * A signed quotation's sealed copy (2026-11-17) comes back the same way: a
 * colleague sends { quotation } with their sign-in (`quotation_seal_key`
 * answers them as themselves); the client's link sends { quoteKey } and the
 * service role reads the quotation the link shows (`quote_seal_key`, once
 * the agency has confirmed it). The key is always under the quotation's own
 * client's folder.
 *
 * A report's pictures (2026-11-20) are kept under `private/{client}/thumbs/`
 * and come back as S3 links signed for an hour, many in one call: the
 * caller sends { thumbs: { report, keys } } with their own sign-in, and
 * `sm_report_thumbs` answers them, as themselves, which of those keys the
 * report names and they may read (a colleague at Reports or Clients View
 * in scope, or the client's portal contact for a live version). The links
 * are S3's, never CloudFront's, so the report PDF drawn in the browser can
 * read the bytes (the bucket's CORS allows GET from the portal).
 *
 * Once CloudFront serves `private/*` behind the portal's key group
 * (docs/S3-STORAGE.md §5d) and `cf_private_ready` reads `on` in
 * `app_secrets`, the link is a CloudFront signed URL on the profile's CDN,
 * signed with private/'s own key (`cf_private_files_private`,
 * `cf_private_files_key_id`; CloudFront key group `adspace-portal-private`),
 * never the media pass's, so a pass for content/ can open nothing here
 * (2026-11-21, the open CloudFront finding); the media pass's key
 * (`cf_media_private`, `cf_media_key_id`) only while private/'s own is not
 * yet stored. Until then it is an S3 presigned link.
 *
 * A voice screening's recording (release 3, 2026-11-29) is played by HR
 * alone: the caller sends { voice: screenId } with their sign-in,
 * `voice_recording_key` answers them as themselves (HR on that candidate,
 * never the Owner or an Interviewer, each play filed in the candidate's
 * history), and the answer is an S3 link to `private/voice/{screen}.mp3`
 * signed for five minutes, the screening's own key alone.
 *
 * AWS credentials are the upload key's (`AWS_ACCESS_KEY_ID`,
 * `AWS_SECRET_ACCESS_KEY`), which needs s3:GetObject on `private/*`
 * (docs/S3-STORAGE.md §5). They never reach the browser.
 *
 * Deploy with "Verify JWT" off, as sign-upload: the platform check refuses the
 * browser's CORS preflight, and this function checks the caller itself.
 */
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';

/* A file read from S3 is held to 20 seconds until S3 answers (the review of
   2026-11-25); the bytes then stream at their own pace, so a large file is
   never cut off midway. A call cut off answers `timeout`. */
async function s3get(aws: AwsClient, url: string): Promise<Response | 'timeout'> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    return await aws.fetch(url, { signal: ctl.signal });
  } catch (e) {
    console.error('sign-download: S3 did not answer', String((e as Error)?.name || e));
    return 'timeout';
  } finally {
    clearTimeout(t);
  }
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json as send } from '../_shared/cors.ts';
import { agencyProfile } from '../_shared/agency.ts';
import { callerPlace } from '../_shared/caller.ts';

/* Every answer is no-store: it carries a signed pass or link. */
const json = (body: unknown, status: number, origin: string | null) =>
  send(body, status, origin, { 'Cache-Control': 'no-store' });

/* An email compared as itself, never as a pattern: `_` and `%` in an
   address are letters here, not wildcards (audit P2, 2026-10-10). */

// Five minutes: long enough to open, short enough that a forwarded link dies.
const EXPIRES = 300;
const PRIVATE_KEY = /^private\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/;
const THUMB_KEY = /^private\/[0-9a-f-]{36}\/thumbs\/[0-9a-f-]{36}\.jpg$/;
// A report picture's link: an hour, so a report open for a while keeps them.
const THUMB_EXPIRES = 3600;
const UUID = /^[0-9a-f-]{36}$/;
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-1' };

function b64(buf: ArrayBuffer): string {
  const u8 = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
// CloudFront's own URL-safe alphabet: + → -, = → _, / → ~.
function cfSafe(s: string): string {
  return s.replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~');
}
function unpem(text: string): Uint8Array {
  const bin = atob(text.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// A CloudFront signed URL with a canned policy: this one file, five minutes.
// null while CloudFront is not yet set up to serve private/.
async function cdnLink(path: string): Promise<string | null> {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data } = await admin.from('app_secrets').select('key, value')
    .in('key', ['cf_private_ready', 'cf_private_files_private', 'cf_private_files_key_id', 'cf_media_private', 'cf_media_key_id']);
  const s: Record<string, string> = {};
  (data || []).forEach((r: { key: string; value: string }) => { s[r.key] = r.value; });
  const own = !!(s.cf_private_files_private && s.cf_private_files_key_id);
  const pem = own ? s.cf_private_files_private : s.cf_media_private;
  const keyId = own ? s.cf_private_files_key_id : s.cf_media_key_id;
  if (s.cf_private_ready !== 'on' || !pem || !keyId) return null;
  const CDN = String((await agencyProfile()).cdn_base || '');
  if (!CDN) return null;
  const resource = `${CDN}/${path}`;
  const expires = Math.floor(Date.now() / 1000) + EXPIRES;
  const policy = JSON.stringify({
    Statement: [{ Resource: resource, Condition: { DateLessThan: { 'AWS:EpochTime': expires } } }]
  });
  const key = await crypto.subtle.importKey('pkcs8', unpem(pem), ALG, false, ['sign']);
  const sig = await crypto.subtle.sign(ALG.name, key, new TextEncoder().encode(policy));
  return `${resource}?Expires=${expires}&Signature=${cfSafe(b64(sig))}&Key-Pair-Id=${keyId}`;
}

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

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);

  let body: { campaignId?: string; token?: string; passcode?: string; reportVersion?: string; quotation?: string; quoteKey?: string;
    document?: { id?: string; kind?: string };
    docSignKey?: string;
    thumbs?: { report?: string; keys?: unknown };
    personnel?: { member?: string | null; kind?: string };
    voice?: string;
    outstation?: { photo?: string; trip?: string };
    asset?: { file?: string } };
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400, origin); }

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  let stored = '';
  let owner = '';

  /* A kept file comes back as bytes, read from the bucket with the upload
     key, so the page saves it under its own name exactly as it went out. */
  const stream = async (key: string, owner?: string) => {
    if (!PRIVATE_KEY.test(key)) return json({ error: 'bad_key' }, 400, origin);
    if (owner && !key.startsWith(`private/${owner}/`)) return json({ error: 'bad_key' }, 400, origin);
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region: Deno.env.get('S3_REGION')!,
      service: 's3'
    });
    const got = await s3get(aws, `https://${Deno.env.get('S3_BUCKET')!}.s3.${Deno.env.get('S3_REGION')!}.amazonaws.com/${key}`);
    if (got === 'timeout') return json({ error: 'timeout' }, 504, origin);
    if (!got.ok || !got.body) return json({ error: 'none' }, 404, origin);
    return new Response(got.body, {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...cors(origin) }
    });
  };
  // deno-lint-ignore no-explicit-any
  const kept = (data: any, error: unknown, owned = false) => {
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error === 'locked') return json({ error: 'locked', minutes: Number(data.minutes) || 0 }, 429, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    return stream(String(data.key || ''), owned ? String(data.client || '') : undefined);
  };

  if (body.thumbs) {
    /* A report's pictures: the database answers which of the keys asked
       for this caller may read, every one under the report's own client. */
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const report = String(body.thumbs.report ?? '');
    const asked = Array.isArray(body.thumbs.keys) ? (body.thumbs.keys as unknown[]).map(String) : [];
    if (!UUID.test(report) || !asked.length || asked.length > 400 || asked.some((k) => !THUMB_KEY.test(k))) {
      return json({ error: 'bad_request' }, 400, origin);
    }
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('sm_report_thumbs', { p_report: report, p_keys: asked });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: 'not_allowed' }, 403, origin);
    const client = String(data.client || '');
    const ok = (Array.isArray(data.keys) ? data.keys : []).map(String)
      .filter((k: string) => THUMB_KEY.test(k) && k.startsWith(`private/${client}/thumbs/`));
    const bucket = Deno.env.get('S3_BUCKET')!;
    const region = Deno.env.get('S3_REGION')!;
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region,
      service: 's3'
    });
    const urls: Record<string, string> = {};
    for (const k of ok) {
      const target = new URL(`https://${bucket}.s3.${region}.amazonaws.com/${k}`);
      target.searchParams.set('X-Amz-Expires', String(THUMB_EXPIRES));
      const signed = await aws.sign(new Request(target.toString(), { method: 'GET' }), {
        aws: { signQuery: true, allHeaders: false },
        headers: {}
      });
      urls[k] = signed.url;
    }
    return json({ urls, expires_in: THUMB_EXPIRES }, 200, origin);
  }

  if (body.voice) {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const screen = String(body.voice);
    if (!UUID.test(screen)) return json({ error: 'bad_request' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('voice_recording_key', { p_screen: screen });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    const key = String(data.key || '');
    if (key !== `private/voice/${screen}.mp3`) return json({ error: 'bad_key' }, 400, origin);
    const bucket = Deno.env.get('S3_BUCKET')!;
    const region = Deno.env.get('S3_REGION')!;
    const target = new URL(`https://${bucket}.s3.${region}.amazonaws.com/${key}`);
    target.searchParams.set('X-Amz-Expires', String(EXPIRES));
    target.searchParams.set('response-content-type', 'audio/mpeg');
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region,
      service: 's3'
    });
    const signed = await aws.sign(new Request(target.toString(), { method: 'GET' }), {
      aws: { signQuery: true, allHeaders: false },
      headers: {}
    });
    return json({ url: signed.url, expires_in: EXPIRES }, 200, origin);
  }

  if (body.reportVersion) {
    // A report's kept PDF: the database answers the caller as themselves.
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const version = String(body.reportVersion);
    if (!UUID.test(version)) return json({ error: 'bad_version' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('sm_report_file_key', { p_version: version });
    return kept(data, error);
  }

  /* A signed quotation's sealed copy (SIGNED DOCUMENT SEAL, 2026-11-17):
     a colleague names the quotation and the database answers them as
     themselves; the client's link names its key and the service role reads
     the quotation that link shows, once the agency has confirmed it. Either
     way the file is the quotation's own client's. */
  if (body.quotation) {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const id = String(body.quotation);
    if (!UUID.test(id)) return json({ error: 'bad_quotation' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('quotation_seal_key', { p_id: id });
    return kept(data, error, true);
  }
  /* A document from a template (DOCUMENT TEMPLATE SIGNING, 2026-12-05):
     its sealed copy or the scan of the copy signed on paper, the database
     answering the colleague as themselves; the file is under the
     document's own folder. */
  /* The signing link's own sealed copy (`docSignKey`): the service role
     reads the document the link opens, once its copy is sealed. The
     caller's address rides with it, so the link's key is counted against
     the caller's own tries (KEY TRIES 2, 2026-12-10), as `quoteKey`'s. */
  if (body.document || body.docSignKey) {
    let id = '', kind = 'seal';
    // deno-lint-ignore no-explicit-any
    let data: any = null, error: unknown = null;
    if (body.docSignKey) {
      const sk = String(body.docSignKey);
      if (!/^[a-z0-9]{12}$/.test(sk)) return json({ error: 'bad_key' }, 400, origin);
      const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const asCaller = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { global: { headers: await callerHeaders(req, admin) } });
      ({ data, error } = await asCaller.rpc('doc_sign_seal_key', { p_key: sk }));
      id = data && data.client ? String(data.client).replace(/^documents\//, '') : '';
    } else {
      const auth = req.headers.get('Authorization') ?? '';
      if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
      id = String(body.document!.id ?? '');
      kind = String(body.document!.kind ?? '');
      if (!UUID.test(id) || !['seal', 'scan'].includes(kind)) return json({ error: 'bad_document' }, 400, origin);
      const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
      ({ data, error } = await supa.rpc('doc_file_key', { p_doc: id, p_kind: kind }));
    }
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error === 'locked') return json({ error: 'locked', minutes: Number(data.minutes) || 0 }, 429, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    const key = String(data.key || '');
    const m = key.match(/^private\/documents\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|pdf)$/);
    if (!m || m[1] !== id || (kind === 'seal' && m[2] !== 'pdf')) return json({ error: 'bad_key' }, 400, origin);
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region: Deno.env.get('S3_REGION')!,
      service: 's3'
    });
    const got = await s3get(aws, `https://${Deno.env.get('S3_BUCKET')!}.s3.${Deno.env.get('S3_REGION')!}.amazonaws.com/${key}`);
    if (got === 'timeout') return json({ error: 'timeout' }, 504, origin);
    if (!got.ok || !got.body) return json({ error: 'none' }, 404, origin);
    /* A picture as octet-stream, as a colleague's file (2026-11-24). */
    return new Response(got.body, {
      status: 200,
      headers: { 'Content-Type': m[2] === 'pdf' ? 'application/pdf' : 'application/octet-stream', 'Cache-Control': 'no-store', ...cors(origin) }
    });
  }
  if (body.quoteKey) {
    const qk = String(body.quoteKey);
    if (!/^[a-z0-9]{8}$/.test(qk)) return json({ error: 'bad_key' }, 400, origin);
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const asCaller = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { global: { headers: await callerHeaders(req, admin) } });
    const { data, error } = await asCaller.rpc('quote_seal_key', { p_key: qk });
    return kept(data, error, true);
  }

  if (body.outstation && body.outstation.trip) {
    /* Every photo of a trip at once (OUTSTATION PHOTOS SHOWN AND REMOVED,
       2026-11-25): an hour's S3 link a photo, the keys what
       `outstation_photo_keys` answers the caller, each under the trip's own
       folder; one request a trip, never one a photo. */
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const trip = String(body.outstation.trip);
    if (!UUID.test(trip)) return json({ error: 'bad_request' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('outstation_photo_keys', { p_trip: trip });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    if (String(data.trip || '') !== trip) return json({ error: 'bad_key' }, 400, origin);
    const shape = new RegExp('^private/outstation/' + trip + '/[0-9a-f-]{36}\\.jpg$');
    const bucket = Deno.env.get('S3_BUCKET')!;
    const region = Deno.env.get('S3_REGION')!;
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region,
      service: 's3'
    });
    const urls: Record<string, string> = {};
    // deno-lint-ignore no-explicit-any
    for (const ph of (Array.isArray(data.photos) ? data.photos : []) as any[]) {
      const id = String(ph && ph.id || ''), key = String(ph && ph.key || '');
      if (!UUID.test(id) || !shape.test(key)) continue;
      const target = new URL(`https://${bucket}.s3.${region}.amazonaws.com/${key}`);
      target.searchParams.set('X-Amz-Expires', String(THUMB_EXPIRES));
      const signed = await aws.sign(new Request(target.toString(), { method: 'GET' }), {
        aws: { signQuery: true, allHeaders: false },
        headers: {}
      });
      urls[id] = signed.url;
    }
    return json({ urls, expires_in: THUMB_EXPIRES }, 200, origin);
  }

  if (body.outstation) {
    /* A trip's photo (OUTSTATION RECORD, 2026-11-23), as bytes: the key is
       what `outstation_photo_key` answers the caller (who drove the trip,
       who joined it, or `ops.outstation`), under that trip's own folder. */
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const photo = String(body.outstation.photo ?? '');
    if (!UUID.test(photo)) return json({ error: 'bad_request' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('outstation_photo_key', { p_photo: photo });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    const key = String(data.key || ''), trip = String(data.trip || '');
    const m = key.match(/^private\/outstation\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.jpg$/);
    if (!m || m[1] !== trip) return json({ error: 'bad_key' }, 400, origin);
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region: Deno.env.get('S3_REGION')!,
      service: 's3'
    });
    const got = await s3get(aws, `https://${Deno.env.get('S3_BUCKET')!}.s3.${Deno.env.get('S3_REGION')!}.amazonaws.com/${key}`);
    if (got === 'timeout') return json({ error: 'timeout' }, 504, origin);
    if (!got.ok || !got.body) return json({ error: 'none' }, 404, origin);
    return new Response(got.body, {
      status: 200,
      /* As octet-stream: supabase-js hands the page a file only for
         octet-stream or a PDF, and an image/jpeg answer reached it as text
         (2026-11-24); the page names the type (`ADspaceAPI.fileOf`). */
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...cors(origin) }
    });
  }

  if (body.asset) {
    /* An asset's file (COMPANY ASSETS, 2026-12-05), as bytes: the key is
       what `asset_file_key` answers the caller (Team › Assets at View),
       under that asset's own private folder. */
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const file = String(body.asset.file ?? '');
    if (!UUID.test(file)) return json({ error: 'bad_request' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('asset_file_key', { p_file: file });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    const key = String(data.key || ''), asset = String(data.asset || '');
    const m = key.match(/^private\/assets\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|pdf)$/);
    if (!m || m[1] !== asset) return json({ error: 'bad_key' }, 400, origin);
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region: Deno.env.get('S3_REGION')!,
      service: 's3'
    });
    const got = await s3get(aws, `https://${Deno.env.get('S3_BUCKET')!}.s3.${Deno.env.get('S3_REGION')!}.amazonaws.com/${key}`);
    if (got === 'timeout') return json({ error: 'timeout' }, 504, origin);
    if (!got.ok || !got.body) return json({ error: 'none' }, 404, origin);
    /* A picture as octet-stream, as a trip's photo (2026-11-24). */
    const type = m[2] === 'pdf' ? 'application/pdf' : 'application/octet-stream';
    return new Response(got.body, {
      status: 200,
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store', ...cors(origin) }
    });
  }

  if (body.personnel) {
    /* A colleague's employee record file (2026-11-16), as bytes: the key is
       what `personnel_file_key` answers the caller (their own behind the
       fresh proof, or anyone's at Personnel), under that colleague's own
       private folder. */
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const want = body.personnel.member ? String(body.personnel.member) : null;
    const kind = String(body.personnel.kind ?? '');
    if ((want !== null && !UUID.test(want)) || !['nric_front', 'nric_back', 'photo'].includes(kind)) return json({ error: 'bad_request' }, 400, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data, error } = await supa.rpc('personnel_file_key', { p_member: want, p_kind: kind });
    if (error || !data) return json({ error: 'not_allowed' }, 403, origin);
    if (data.error) return json({ error: data.error === 'not-kept' ? 'none' : 'not_allowed' }, data.error === 'not-kept' ? 404 : 403, origin);
    const key = String(data.key || ''), who = String(data.member || '');
    const m = key.match(/^private\/personnel\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|pdf)$/);
    if (!m || m[1] !== who) return json({ error: 'bad_key' }, 400, origin);
    const aws = new AwsClient({
      accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
      secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
      region: Deno.env.get('S3_REGION')!,
      service: 's3'
    });
    const got = await s3get(aws, `https://${Deno.env.get('S3_BUCKET')!}.s3.${Deno.env.get('S3_REGION')!}.amazonaws.com/${key}`);
    if (got === 'timeout') return json({ error: 'timeout' }, 504, origin);
    if (!got.ok || !got.body) return json({ error: 'none' }, 404, origin);
    /* A picture as octet-stream, as a trip's photo (2026-11-24). */
    const type = m[2] === 'pdf' ? 'application/pdf' : 'application/octet-stream';
    return new Response(got.body, {
      status: 200,
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store', ...cors(origin) }
    });
  }

  if (body.token) {
    // The client's page: the same answer the page itself was given.
    const token = String(body.token);
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(token)) return json({ error: 'bad_token' }, 400, origin);
    const relay = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const pub = createClient(url, anon, { global: { headers: await callerHeaders(req, relay) } });
    const { data, error } = await pub.rpc('get_campaign', {
      p_token: token, p_passcode: body.passcode ? String(body.passcode) : null
    });
    if (error || !data || data.error) return json({ error: 'not_allowed' }, 403, origin);
    stored = String((data.campaign && data.campaign.invoice_url) || '');
    const { data: own } = await relay.from('campaigns').select('client_id').eq('access_token', token).maybeSingle();
    owner = String((own && own.client_id) || '');
  } else {
    // The console: a signed-in, active colleague, reading the row as themselves.
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
    const supa = createClient(url, anon, { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
    const { data: { user }, error: authErr } = await supa.auth.getUser();
    if (authErr || !user?.id) return json({ error: 'not_signed_in' }, 401, origin);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // The colleague is the row this login is linked to (ACCESS BY ACCOUNT
    // ID, 2026-11-28), never a row an address names.
    const { data: member } = await admin.from('team_members')
      .select('active').eq('auth_user_id', user.id).maybeSingle();
    if (!member || !member.active) return json({ error: 'not_team' }, 403, origin);

    const campaignId = String(body.campaignId ?? '');
    if (!UUID.test(campaignId)) return json({ error: 'bad_campaign' }, 400, origin);
    // The file is Campaigns finance's, in the caller's client scope: the
    // database answers it or why not (SIGN-OUT 2, 2026-12-10).
    const { data: row, error } = await supa.rpc('campaign_invoice_file', { p_campaign: campaignId });
    if (error || !row || (row.error && row.error !== 'none')) return json({ error: 'not_allowed' }, 403, origin);
    stored = String(row.url || '');
    owner = String(row.client_id || '');
  }

  if (!stored) return json({ error: 'none' }, 404, origin);
  // An invoice from before is a public address; it opens as it always has.
  if (/^https:\/\//.test(stored)) return json({ url: stored }, 200, origin);
  if (!PRIVATE_KEY.test(stored)) return json({ error: 'bad_key' }, 400, origin);
  // The file is the campaign's own client's: a key written under another
  // client's folder is never signed (audit 2026-10-18, item 3).
  if (!owner || !stored.startsWith(`private/${owner}/`)) return json({ error: 'bad_key' }, 400, origin);

  const cdn = await cdnLink(stored);
  if (cdn) return json({ url: cdn, expires_in: EXPIRES }, 200, origin);

  const bucket = Deno.env.get('S3_BUCKET')!;
  const region = Deno.env.get('S3_REGION')!;
  const target = new URL(`https://${bucket}.s3.${region}.amazonaws.com/${stored}`);
  target.searchParams.set('X-Amz-Expires', String(EXPIRES));
  target.searchParams.set('response-content-type', 'application/pdf');
  target.searchParams.set('response-content-disposition', 'inline; filename="invoice.pdf"');

  const aws = new AwsClient({
    accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
    secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
    region,
    service: 's3'
  });
  const signed = await aws.sign(new Request(target.toString(), { method: 'GET' }), {
    aws: { signQuery: true, allHeaders: false },
    headers: {}
  });
  return json({ url: signed.url, expires_in: EXPIRES }, 200, origin);
});
