/*
 * sign-upload — hands the browser a short lived permission to PUT one file
 * into the agency's S3 bucket, so large videos never pass through Supabase.
 *
 * AWS credentials live in this function's secrets and never reach the browser.
 * A signed URL is issued to someone signed in to /admin/, or to a creator
 * holding the code for a booking we are waiting on a draft for.
 *
 * Deploy:  supabase functions deploy sign-upload
 *
 * Turn OFF "Verify JWT" for this function in the dashboard. The platform check
 * rejects the browser's CORS preflight, which carries no Authorization header,
 * and this function verifies the caller itself below.
 */
import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';
import { callerPlace } from '../_shared/caller.ts';

/* An email compared as itself, never as a pattern: `_` and `%` in an
   address are letters here, not wildcards (audit P2, 2026-10-10). */

/* What the pages upload, and the one type each is stored as (audit
   2026-10-16, finding 4): a content set's videos and pictures and their cover
   frames, a client's logo, a creator's draft (pictures, videos, a PDF), the
   team's hand-in for a creator (and a ZIP), an invoice and a report's kept
   PDF. Nothing a browser would run (HTML, SVG, script) is signed. The type
   is signed into the PUT, so the uploader cannot choose another. */
const EXT_TYPE: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm',
  mkv: 'video/x-matroska', mpg: 'video/mpeg', mpeg: 'video/mpeg',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  pdf: 'application/pdf', zip: 'application/zip'
};
/* A signed PUT is good for fifteen minutes from signing (aws4fetch's own
   default is a day); a long upload only has to start inside it. */
const PUT_EXPIRES = 900;
/* The caller's own address, passed on when this function asks whether a
   creator's code opens the booking (`creator_may_upload`,
   `creator_upload_claim`, each counting a wrong code through
   `creator_code_try`), so a wrong code counts against the person who typed
   it and never against this function's own address, which every creator
   shares (review 2026-11-24: five wrong codes locked every creator out of
   uploads). As media-pass and sign-download: the address Cloudflare saw
   (`cf-connecting-ip`, else the last X-Forwarded-For entry), carried in
   `x-adspace-ip` beside the relay secret, the only way `request_ip()`
   takes it. */
// deno-lint-ignore no-explicit-any
async function callerHeaders(req: Request, admin: any): Promise<Record<string, string>> {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  if (!/^[0-9A-Fa-f.:]{3,45}$/.test(ip)) return {};
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
  return data && data.value ? { 'x-adspace-ip': ip, 'x-adspace-relay': String(data.value) } : {};
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/* What a colleague may upload, and what each needs. `field` names the
   parent record in the request; `clientOf` reads it with the service role
   (its client, and its state where the purpose waits on one); `sections`
   are the sections or parts whose Work allows it; `kind` and `level` are
   the client scope asked of the database as the caller. */
type Owner = { client: string; state?: string } | null;
// deno-lint-ignore no-explicit-any
type Admin = any;
const one = async (q: Promise<{ data: unknown }>) => ((await q).data ?? null) as Record<string, unknown> | null;
const PURPOSES: Record<string, {
  field: string; sections: string[]; kind: string; level: string; private?: 'may' | 'must'; states?: string[];
  clientOf: (admin: Admin, id: string) => Promise<Owner>;
}> = {
  // A content set's assets, their cover frames and a post's replaced file.
  review: { field: 'batchId', sections: ['review.sets'], kind: 'batch', level: 'work',
    clientOf: async (a, id) => { const r = await one(a.from('batches').select('client_id').eq('id', id).maybeSingle());
      return r ? { client: String(r.client_id) } : null; } },
  // A client's logo, from its Brand (Content Review's sheet keeps the access code alone).
  logo: { field: 'clientId', sections: ['clients'], kind: 'client', level: 'work',
    clientOf: async (a, id) => { const r = await one(a.from('clients').select('id').eq('id', id).maybeSingle());
      return r ? { client: String(r.id) } : null; } },
  // A file the team hands in for a creator, while the draft is owed.
  campaign: { field: 'optionId', sections: ['campaigns.campaigns'], kind: 'option', level: 'work',
    states: ['pending_draft', 'changes', 'submitted'],
    clientOf: async (a, id) => { const r = await one(a.from('campaign_options').select('state, campaigns(client_id)').eq('id', id).maybeSingle());
      const c = r && (r.campaigns as Record<string, unknown> | null);
      return c ? { client: String(c.client_id), state: String(r!.state) } : null; } },
  // A campaign's invoice PDF, private once the bucket is set up for it.
  invoice: { field: 'campaignId', sections: ['campaigns.finance'], kind: 'campaign', level: 'work', private: 'may',
    clientOf: async (a, id) => { const r = await one(a.from('campaigns').select('client_id').eq('id', id).maybeSingle());
      return r ? { client: String(r.client_id) } : null; } },
  /* A published report version's PDF, kept as it went out, kept private.
     Its scope is asked of the report's client: asked of the version's id as
     a report, it found no report and let any client through (security
     audit 2026-11-07). */
  report: { field: 'versionId', sections: ['reports'], kind: 'client', level: 'view', private: 'must',
    clientOf: async (a, id) => { const r = await one(a.from('sm_report_versions').select('report_id, sm_reports(client_id)').eq('id', id).maybeSingle());
      const c = r && (r.sm_reports as Record<string, unknown> | null);
      return c ? { client: String(c.client_id) } : null; } },
  /* A signed quotation's sealed copy (SIGNED DOCUMENT SEAL, 2026-11-17):
     drawn once it is approved, kept private under the quotation's own
     client, asked of Clients: Quotations at Work in scope. */
  seal: { field: 'quotationId', sections: ['clients.quotes'], kind: 'client', level: 'work', private: 'must',
    clientOf: async (a, id) => { const r = await one(a.from('quotations').select('client_id').eq('id', id).maybeSingle());
      return r ? { client: String(r.client_id) } : null; } },
  /* A video script scene's picture (2026-11-05): a colleague's photo or
     sketch, or one Draw with AI drew, under the client's folder, asked of
     the script's client at Work. */
  script: { field: 'scriptId', sections: ['scripts'], kind: 'client', level: 'work',
    clientOf: async (a, id) => { const r = await one(a.from('video_scripts').select('client_id').eq('id', id).maybeSingle());
      return r ? { client: String(r.client_id) } : null; } },
  /* A report's post or ad picture (2026-11-20): a 320px JPEG kept private
     under the report's client's `thumbs/`, read back only through a link
     sign-download signs; asked of the report's client at Work. */
  thumb: { field: 'reportId', sections: ['reports'], kind: 'client', level: 'work', private: 'must',
    clientOf: async (a, id) => { const r = await one(a.from('sm_reports').select('client_id').eq('id', id).maybeSingle());
      return r ? { client: String(r.client_id) } : null; } }
};
const MAX_BYTES = 2 * 1024 * 1024 * 1024;   // 2 GB, a sane ceiling for a review copy

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);

  let body: {
    ext?: string; clientId?: string; size?: number;
    creatorCode?: string; optionId?: string; private?: boolean;
    purpose?: string; batchId?: string; campaignId?: string; versionId?: string; scriptId?: string; quotationId?: string;
    memberId?: string | null; kind?: string; tripId?: string; assetId?: string; sha256?: string; documentId?: string;
  };
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400, origin); }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  /* Two callers, one bucket. The console signs in; a creator holds a code and
     no account at all, so their claim is checked against the booking rather
     than against a session: the code has to name a live creator, the booking
     has to be theirs, and we have to be waiting for that draft. The key is
     built from the option id checked here and never from anything the browser
     sent, so a real code cannot be pointed at another booking's folder. */
  const creatorCode = String(body.creatorCode ?? '').toUpperCase();
  const optionId = String(body.optionId ?? '');
  let scope = '';
  let thumb = false;
  /* A sealed copy (purpose `seal`): the quotation it is for. */
  let sealFor = '';
  /* The service role, asked with the caller's address: every code-counted
     call goes through this client, never `admin`. */
  // deno-lint-ignore no-explicit-any
  let asCaller: any = admin;

  if (creatorCode) {
    if (!/^[A-Z0-9]{8}$/.test(creatorCode)) return json({ error: 'bad_code' }, 400, origin);
    if (!/^[0-9a-f-]{36}$/.test(optionId)) return json({ error: 'bad_option' }, 400, origin);
    asCaller = createClient(
      Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { global: { headers: await callerHeaders(req, admin) } }
    );
    const { data: ok } = await asCaller.rpc('creator_may_upload', {
      p_code: creatorCode, p_option: optionId
    });
    if (!ok) return json({ error: 'not_allowed' }, 403, origin);
    scope = `creator/${optionId}`;
  } else {
    // Only a signed in team member gets a signed URL for a client's folder.
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);

    const supa = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } }
    );
    const { data: { user }, error: authErr } = await supa.auth.getUser();
    if (authErr || !user?.id) return json({ error: 'not_signed_in' }, 401, origin);

    // Clients sign in to /client/ with the same Authentication, so a login by
    // itself is not enough: the person has to be an active member of the team,
    // asked of the database with the service role.
    // The colleague is the row this login is linked to (ACCESS BY ACCOUNT
    // ID, 2026-11-28), never a row an address names.
    const { data: member } = await admin.from('team_members')
      .select('active').eq('auth_user_id', user.id).maybeSingle();
    if (!member || !member.active) return json({ error: 'not_team' }, 403, origin);

    /* A colleague's employee record file (2026-11-16): an NRIC copy or a
       photograph, private under the colleague's own folder, signed only
       where the database answers that the caller may add it: their own
       behind the fresh proof, or anyone's at Personnel
       (`personnel_file_member`, asked as the caller). */
    if (body.purpose === 'personnel') {
      const want = body.memberId ? String(body.memberId) : null;
      if (want !== null && !UUID.test(want)) return json({ error: 'bad_parent' }, 400, origin);
      const { data: who, error: whoErr } = await supa.rpc('personnel_file_member', { p_member: want });
      if (whoErr || !who || !UUID.test(String(who))) return json({ error: 'not_allowed' }, 403, origin);
      const pext = String(body.ext ?? '').toLowerCase();
      if (!['jpg', 'png', 'pdf'].includes(pext)) return json({ error: 'bad_extension' }, 400, origin);
      const psize = Number(body.size ?? 0);
      if (!Number.isSafeInteger(psize) || psize < 1 || psize > 10 * 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
      const pkey = `private/personnel/${who}/${crypto.randomUUID()}.${pext}`;
      const preg = Deno.env.get('S3_REGION')!;
      const ptype = EXT_TYPE[pext];
      const paws = new AwsClient({
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
        region: preg,
        service: 's3'
      });
      const psigned = await paws.sign(`https://${Deno.env.get('S3_BUCKET')!}.s3.${preg}.amazonaws.com/${pkey}?X-Amz-Expires=${PUT_EXPIRES}`, {
        method: 'PUT',
        headers: { 'Content-Type': ptype, 'Content-Length': String(psize) },
        aws: { signQuery: true, allHeaders: true }
      });
      return json({ uploadUrl: psigned.url, publicUrl: null, key: pkey, contentType: ptype }, 200, origin);
    }

    /* An asset's file (COMPANY ASSETS, 2026-12-05): a receipt or a photo,
       private under the asset's own folder, signed only where the
       database answers that the caller may add one (`asset_file_may`,
       Team › Assets at Edit, asked as the caller). */
    if (body.purpose === 'asset') {
      const want = String(body.assetId ?? '');
      if (!UUID.test(want)) return json({ error: 'bad_parent' }, 400, origin);
      const { data: assetOk, error: assetErr } = await supa.rpc('asset_file_may', { p_asset: want });
      if (assetErr || !assetOk || String(assetOk) !== want) return json({ error: 'not_allowed' }, 403, origin);
      const aext = String(body.ext ?? '').toLowerCase() === 'jpeg' ? 'jpg' : String(body.ext ?? '').toLowerCase();
      if (!['jpg', 'png', 'pdf'].includes(aext)) return json({ error: 'bad_extension' }, 400, origin);
      const asize = Number(body.size ?? 0);
      if (!Number.isSafeInteger(asize) || asize < 1 || asize > 10 * 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
      const akey = `private/assets/${want}/${crypto.randomUUID()}.${aext}`;
      const areg = Deno.env.get('S3_REGION')!;
      const atype = EXT_TYPE[aext];
      const aaws = new AwsClient({
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
        region: areg,
        service: 's3'
      });
      const asigned = await aaws.sign(`https://${Deno.env.get('S3_BUCKET')!}.s3.${areg}.amazonaws.com/${akey}?X-Amz-Expires=${PUT_EXPIRES}`, {
        method: 'PUT',
        headers: { 'Content-Type': atype, 'Content-Length': String(asize) },
        aws: { signQuery: true, allHeaders: true }
      });
      return json({ uploadUrl: asigned.url, publicUrl: null, key: akey, contentType: atype }, 200, origin);
    }

    /* A trip's photo (OUTSTATION RECORD, 2026-11-23): a JPEG the page took
       from the camera, private under the trip's own folder, signed only
       where the database answers that the caller drives that open trip
       (`outstation_photo_may`, asked as the caller). */
    if (body.purpose === 'outstation') {
      const want = String(body.tripId ?? '');
      if (!UUID.test(want)) return json({ error: 'bad_parent' }, 400, origin);
      const { data: tripOk, error: tripErr } = await supa.rpc('outstation_photo_may', { p_trip: want });
      if (tripErr || !tripOk || String(tripOk) !== want) return json({ error: 'not_allowed' }, 403, origin);
      if (String(body.ext ?? '').toLowerCase() !== 'jpg') return json({ error: 'bad_extension' }, 400, origin);
      const osize = Number(body.size ?? 0);
      if (!Number.isSafeInteger(osize) || osize < 1 || osize > 5 * 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
      const okey = `private/outstation/${want}/${crypto.randomUUID()}.jpg`;
      const oreg = Deno.env.get('S3_REGION')!;
      const oaws = new AwsClient({
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
        region: oreg,
        service: 's3'
      });
      const osigned = await oaws.sign(`https://${Deno.env.get('S3_BUCKET')!}.s3.${oreg}.amazonaws.com/${okey}?X-Amz-Expires=${PUT_EXPIRES}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(osize) },
        aws: { signQuery: true, allHeaders: true }
      });
      return json({ uploadUrl: osigned.url, publicUrl: null, key: okey, contentType: 'image/jpeg' }, 200, origin);
    }

    /* A document from a template (DOCUMENT TEMPLATE SIGNING, 2026-12-05):
       the scan of a copy signed on paper (a PDF or a picture) or its sealed
       copy (a PDF whose SHA-256 is signed into the PUT and recorded through
       `doc_seal_intent`, the service role's), private under the document's
       own folder, signed only where the database answers that the caller
       may add it now (`doc_file_may`, asked as the caller). */
    if (body.purpose === 'docscan' || body.purpose === 'docseal') {
      const want = String(body.documentId ?? '');
      if (!UUID.test(want)) return json({ error: 'bad_parent' }, 400, origin);
      const sealing = body.purpose === 'docseal';
      const { data: docOk, error: docErr } = await supa.rpc('doc_file_may', { p_doc: want, p_kind: sealing ? 'seal' : 'scan' });
      if (docErr || !docOk || String(docOk) !== want) return json({ error: 'not_allowed' }, 403, origin);
      const dext = String(body.ext ?? '').toLowerCase();
      if (!(sealing ? ['pdf'] : ['pdf', 'jpg', 'png']).includes(dext)) return json({ error: 'bad_extension' }, 400, origin);
      const dsize = Number(body.size ?? 0);
      if (!Number.isSafeInteger(dsize) || dsize < 1 || dsize > 20 * 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
      const dkey = `private/documents/${want}/${crypto.randomUUID()}.${dext}`;
      const dtype = EXT_TYPE[dext];
      const dheaders: Record<string, string> = { 'Content-Type': dtype, 'Content-Length': String(dsize) };
      let dsum = '';
      if (sealing) {
        const hex = String(body.sha256 ?? '').toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(hex)) return json({ error: 'bad_sha' }, 400, origin);
        dsum = btoa(String.fromCharCode(...(hex.match(/../g) as string[]).map((h) => parseInt(h, 16))));
        dheaders['x-amz-checksum-sha256'] = dsum;
        const { data: meant, error: meantErr } = await admin.rpc('doc_seal_intent', { p_doc: want, p_key: dkey, p_sha: hex });
        if (meantErr || !meant || meant.error) return json({ error: (meant && meant.error) || 'not_allowed' }, 403, origin);
      }
      const dreg = Deno.env.get('S3_REGION')!;
      const daws = new AwsClient({
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
        region: dreg,
        service: 's3'
      });
      const dsigned = await daws.sign(`https://${Deno.env.get('S3_BUCKET')!}.s3.${dreg}.amazonaws.com/${dkey}?X-Amz-Expires=${PUT_EXPIRES}`, {
        method: 'PUT',
        headers: dheaders,
        aws: { signQuery: true, allHeaders: true }
      });
      return json({ uploadUrl: dsigned.url, publicUrl: null, key: dkey, contentType: dtype, ...(dsum ? { checksum: dsum } : {}) }, 200, origin);
    }

    /* The agency's company chop (DOCUMENT TEMPLATE SIGNING, 2026-12-05): a
       picture, at Business settings Manage alone (`agency_deploy_ok`,
       asked as the caller), under the bucket's `agency/` folder, served
       through the CDN as every document that prints it reads it. */
    if (body.purpose === 'chop') {
      const { data: chopOk, error: chopErr } = await supa.rpc('agency_deploy_ok');
      if (chopErr || chopOk !== true) return json({ error: 'not_allowed' }, 403, origin);
      const cext = String(body.ext ?? '').toLowerCase();
      if (!['png', 'jpg', 'jpeg'].includes(cext)) return json({ error: 'bad_extension' }, 400, origin);
      const csize = Number(body.size ?? 0);
      if (!Number.isSafeInteger(csize) || csize < 1 || csize > 2 * 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
      const ckey = `${Deno.env.get('S3_PREFIX') ?? 'content'}/agency/${crypto.randomUUID()}.${cext}`;
      const creg = Deno.env.get('S3_REGION')!;
      const caws = new AwsClient({
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
        region: creg,
        service: 's3'
      });
      const csigned = await caws.sign(`https://${Deno.env.get('S3_BUCKET')!}.s3.${creg}.amazonaws.com/${ckey}?X-Amz-Expires=${PUT_EXPIRES}`, {
        method: 'PUT',
        headers: { 'Content-Type': EXT_TYPE[cext], 'Content-Length': String(csize) },
        aws: { signQuery: true, allHeaders: true }
      });
      const ccdn = (Deno.env.get('CDN_BASE') ?? '').replace(/\/+$/, '');
      return json({ uploadUrl: csigned.url, publicUrl: `${ccdn}/${ckey}`, key: ckey, contentType: EXT_TYPE[cext] }, 200, origin);
    }

    const clientId = String(body.clientId ?? '');
    if (!UUID.test(clientId)) return json({ error: 'bad_client' }, 400, origin);
    /* Every upload names what it is for and the record it belongs to, and
       is signed only for that (audit P1, 2026-10-10): the record exists and
       is the named client's, the caller holds Work in that purpose's own
       section or part, and their client scope reaches the record, each asked
       of the database as the caller. Work elsewhere signs nothing here. A
       page from before sends no purpose and is asked to reload. */
    const purpose = String(body.purpose ?? '');
    const rule = PURPOSES[purpose];
    if (!rule) return json({ error: 'Reload the page to upload.' }, 400, origin);
    const parent = String((body as Record<string, unknown>)[rule.field] ?? '');
    if (!UUID.test(parent)) return json({ error: 'bad_parent' }, 400, origin);
    const owner = await rule.clientOf(admin, parent);
    if (!owner || owner.client !== clientId) return json({ error: 'bad_parent' }, 400, origin);
    if (rule.states && !rule.states.includes(owner.state ?? '')) return json({ error: 'not_waiting' }, 403, origin);
    let mayUpload = false;
    for (const section of rule.sections) {
      const { data: ok } = await supa.rpc('allowed', { p_section: section, p_level: 'work' });
      if (ok === true) { mayUpload = true; break; }
    }
    if (!mayUpload) return json({ error: 'not_allowed' }, 403, origin);
    /* A purpose asked of the client itself names the client, never its
       record (a script's picture). */
    const { data: inScope, error: scopeErr } = await supa.rpc('client_scope_ok',
      { p_kind: rule.kind, p_id: rule.kind === 'client' ? owner.client : parent, p_level: rule.level });
    if (scopeErr || inScope !== true) return json({ error: 'not_allowed' }, 403, origin);
    if (body.private === true && !rule.private) return json({ error: 'bad_private' }, 400, origin);
    if (rule.private === 'must' && body.private !== true) return json({ error: 'bad_private' }, 400, origin);
    scope = clientId;
    thumb = purpose === 'thumb';
    if (purpose === 'seal') sealFor = parent;
  }

  // 2. Validate what they are asking to upload.
  const ext = String(body.ext ?? '').toLowerCase();
  const size = Number(body.size ?? 0);

  const contentType = Object.prototype.hasOwnProperty.call(EXT_TYPE, ext) ? EXT_TYPE[ext] : '';
  if (!contentType) return json({ error: 'bad_extension' }, 400, origin);
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) return json({ error: 'too_large' }, 400, origin);

  /* A creator's uploads are counted a booking a day (security audit
     2026-11-09): fifty files and 25 GB a Malaysian day, asked after the file
     itself is checked, so a refused type or size is never counted. */
  if (creatorCode) {
    const { data: claim, error: claimErr } = await asCaller.rpc('creator_upload_claim', {
      p_code: creatorCode, p_option: optionId, p_size: size
    });
    if (claimErr || claim === 'not-allowed') return json({ error: 'not_allowed' }, 403, origin);
    if (claim === 'too-many') return json({ error: 'too_many' }, 429, origin);
    if (claim !== 'ok') return json({ error: 'not_allowed' }, 403, origin);
  }

  // 3. Sign a PUT for one key we choose. The browser never picks the path.
  const bucket = Deno.env.get('S3_BUCKET')!;
  const region = Deno.env.get('S3_REGION')!;
  const prefix = Deno.env.get('S3_PREFIX') ?? 'content';
  const cdnBase = (Deno.env.get('CDN_BASE') ?? '').replace(/\/+$/, '');

  /* A private file (a campaign's invoice PDF, 2026-10-02) goes under
     `private/`, which CloudFront does not serve: it is opened only through a
     five-minute link from sign-download. Only the console asks for one, and
     only for a PDF (a report picture alone a JPEG, under `thumbs/`). */
  const priv = body.private === true;
  if (priv && (creatorCode || ext !== (thumb ? 'jpg' : 'pdf'))) return json({ error: 'bad_private' }, 400, origin);
  /* A report picture is a 320px JPEG: a megabyte is a generous ceiling. */
  if (thumb && size > 1024 * 1024) return json({ error: 'too_large' }, 400, origin);
  const key = priv
    ? (thumb ? `private/${scope}/thumbs/${crypto.randomUUID()}.jpg` : `private/${scope}/${crypto.randomUUID()}.pdf`)
    : `${prefix}/${scope}/${crypto.randomUUID()}.${ext}`;
  const target = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;

  /* A sealed copy's hash is signed into its PUT (the review of 2026-11-24):
     the page declares the SHA-256 of the file it drew, S3 refuses any other
     body (`x-amz-checksum-sha256`), and the key and the hash are recorded
     (`quotation_seal_intent`, the service role's), so `quotation_seal`
     files only the hash of the file S3 holds. */
  const signHeaders: Record<string, string> = { 'Content-Type': contentType, 'Content-Length': String(size) };
  let checksum = '';
  if (sealFor) {
    const hex = String(body.sha256 ?? '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hex)) return json({ error: 'bad_sha' }, 400, origin);
    checksum = btoa(String.fromCharCode(...(hex.match(/../g) as string[]).map((h) => parseInt(h, 16))));
    signHeaders['x-amz-checksum-sha256'] = checksum;
    const { data: meant, error: meantErr } = await admin.rpc('quotation_seal_intent', { p_id: sealFor, p_key: key, p_sha: hex });
    if (meantErr || !meant || meant.error) return json({ error: (meant && meant.error) || 'not_allowed' }, 403, origin);
  }

  const aws = new AwsClient({
    accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID')!,
    secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY')!,
    region,
    service: 's3'
  });

  /* The type and the size claimed are signed into the PUT: S3 refuses a
     body of another length or another Content-Type, so the claim is the
     file (audit 2026-10-16, finding 4). The page sends `contentType` back
     exactly; the browser sets the length from the file itself. */
  const signed = await aws.sign(`${target}?X-Amz-Expires=${PUT_EXPIRES}`, {
    method: 'PUT',
    headers: signHeaders,
    aws: { signQuery: true, allHeaders: true }
  });

  return json({
    uploadUrl: signed.url,
    publicUrl: priv ? null : `${cdnBase}/${key}`,
    key,
    contentType,
    ...(checksum ? { checksum } : {})
  }, 200, origin);
});
