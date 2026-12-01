/*
 * xmas2026 — the Christmas party's thank-you receipts and zips (XMAS2026,
 * 2026-12-01; supabase/migrations/2026-12-01-xmas2026.sql). One function,
 * removed with the event (christmas2026/TEARDOWN.md).
 *
 *   POST { action: 'mail' }
 *       an active colleague, from /christmas2026/host/ (Email thank-you
 *       notes). Asked as the caller (`xmas2026.host_ok`), then, as the
 *       service role, up to five guests still owed a note
 *       (`xmas2026.mail_batch`). For each: every drawing of theirs zipped
 *       (stored, never recompressed) into the bucket at z/, the receipt's
 *       Code 128 barcode drawn as a PNG at b/, the receipt filled from the
 *       one template (/christmas2026/mail.html on the portal's own address,
 *       replaceable without a deploy: its <title> is the subject), sent
 *       through `_shared/mail.ts` from the clients' sender, filed in
 *       Messages without the address (`fileSent`, kind `xmas_thanks`) and
 *       closed (`xmas2026.mail_done`), which empties the address once sent.
 *       Answers { sent, failed, more }; the page asks again while `more`.
 *   POST { action: 'preview', to, guests: [{ name, count, winner }] }
 *       an admin: the same receipt for sample guests, sent to `to` alone,
 *       with drawn sample ornaments; nothing of a guest's is read or changed.
 *
 * The template's fields: {{name}} {{name_upper}} {{receipt}} {{count}}
 * {{drawings}} {{more}} {{code_img}} {{code_text}} {{zip_url}} {{agency}}
 * {{agency_upper}} {{wordmark}} {{website}} {{site}} {{privacy}} {{year}} {{next_year}}
 * {{ornaments}} {{download}}; the
 * winner's line between <!--winner--> and <!--/winner-->, and the more line
 * between <!--more--> and <!--/more-->, are left out where they do not apply.
 * The code is one component (`codeImage`): a QR code opening the drawings
 * can take its place without touching the template.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';
import { esc, resend, sender, fileSent, callerEmail } from '../_shared/mail.ts';
import { agencyProfile, portalUrl, mailSite } from '../_shared/agency.ts';

const BATCH = 5;
const BUCKET = 'xmas2026';

/* ---- CRC-32, a stored zip and a PNG --------------------------------------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array, start = 0xffffffff): number {
  let c = start;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}
const crcOf = (b: Uint8Array) => (crc32(b) ^ 0xffffffff) >>> 0;
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crcOf(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true);
    c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), nm, f.data);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + sz;
  }
  const cd = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cd, true); e.setUint32(16, off, true);
  return concat(parts.concat(central, [new Uint8Array(e.buffer)]));
}
/* An RGBA picture as a PNG (8-bit, colour type 6), deflated by the runtime. */
async function png(w: number, h: number, px: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(px.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type: string, data: Uint8Array) => {
    const t = new TextEncoder().encode(type), len = new DataView(new ArrayBuffer(4)), crc = new DataView(new ArrayBuffer(4));
    len.setUint32(0, data.length); crc.setUint32(0, crcOf(concat([t, data])));
    return concat([new Uint8Array(len.buffer), t, data, new Uint8Array(crc.buffer)]);
  };
  const ih = new DataView(new ArrayBuffer(13));
  ih.setUint32(0, w); ih.setUint32(4, h); ih.setUint8(8, 8); ih.setUint8(9, 6);
  return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array(ih.buffer)), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))]);
}

/* ---- Code 128 (set B) ----------------------------------------------------- */
const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232',
  '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221',
  '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113',
  '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123',
  '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221',
  '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241',
  '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311',
  '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
function code128(text: string): string {
  const vals = [104];
  for (const ch of text) vals.push(ch.charCodeAt(0) - 32);
  let sum = 104;
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103, 106);
  return vals.map((v) => C128[v]).join('');
}
/* The receipt's code as a picture: black bars on transparent, 2x. */
async function codeImage(text: string): Promise<{ data: Uint8Array; w: number; h: number }> {
  const widths = code128(text).split('').map(Number);
  const unit = 2, quiet = 10, bars = widths.reduce((s, x) => s + x, 0);
  const w = (bars + quiet * 2) * unit, h = 104;
  const px = new Uint8Array(w * h * 4);
  let x = quiet * unit, dark = true;
  for (const n of widths) {
    if (dark) for (let i = 0; i < n * unit; i++) for (let y = 0; y < h; y++) { const o = (y * w + x + i) * 4; px[o] = 26; px[o + 1] = 26; px[o + 2] = 26; px[o + 3] = 255; }
    x += n * unit; dark = !dark;
  }
  return { data: await png(w, h, px), w: w / 2, h: h / 2 };
}
/* A sample ornament for a preview: a cream disc with a coloured ring and a
   star of dots, 160 px. */
async function sample(i: number): Promise<Uint8Array> {
  const S = 160, px = new Uint8Array(S * S * 4), cols = [[26, 26, 26], [179, 38, 30], [47, 125, 79], [201, 150, 43], [42, 87, 147], [224, 102, 42]];
  const c = cols[i % cols.length];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - 80, dy = y - 80, r = Math.sqrt(dx * dx + dy * dy), o = (y * S + x) * 4;
    if (r > 80) continue;
    const a = Math.atan2(dy, dx), ring = Math.abs(r - (34 + 10 * Math.sin(a * (3 + (i % 4))))) < 4;
    const [R, G, B] = ring ? c : [251, 246, 236];
    px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = 255;
  }
  return await png(S, S, px);
}

/* ---- The receipt ---------------------------------------------------------- */
const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, k) => (k in v ? v[k] : ''));
const part = (t: string, k: string, on: boolean) => on ? t.replace(new RegExp('<!--\\s*/?' + k + '\\s*-->', 'g'), '')
  : t.replace(new RegExp('<!--\\s*' + k + '\\s*-->[\\s\\S]*?<!--\\s*/' + k + '\\s*-->', 'g'), '');
const safeName = (s: string) => String(s || 'drawing').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'drawing';
const receiptNo = (n: number) => 'XMAS26-' + String(n).padStart(4, '0');

type Shown = { thumb: string; at?: string };
function grid(shown: Shown[], pic: (p: string) => string, tz: string): string {
  const time = (iso?: string) => iso ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
  const cell = (d: Shown, first: boolean) => '<td align="center" valign="top" width="33%" style="padding:7px 0;">' +
    '<img src="' + esc(pic(d.thumb)) + '" width="84" height="84" alt="" style="display:block;width:84px;height:84px;border-radius:42px;border:1.5px dashed ' +
    (first ? '#b8893a' : '#c9bfae') + ';">' +
    '<div style="margin-top:4px;font-size:10.5px;color:#5e5a52;">' + esc(time(d.at)) + '</div></td>';
  let rows = '';
  for (let i = 0; i < shown.length; i += 3) {
    const r = shown.slice(i, i + 3);
    rows += '<tr>' + r.map((d, j) => cell(d, i + j === 0)).join('') + '<td></td>'.repeat(3 - r.length) + '</tr>';
  }
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + rows + '</table>';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* an empty ask is mail */ }
  const URL_ = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, db: { schema: 'xmas2026' } });
  const hostR = await asCaller.rpc('host', { p_filter: 'tree', p_page: 0 });
  const host = hostR.data as Record<string, any> | null;
  if (hostR.error || !host || host.error) return json({ error: 'denied' }, 403, origin);
  const preview = body.action === 'preview';
  if (preview && !host.can_purge) return json({ error: 'denied' }, 403, origin);
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  if (!apiKey) return json({ error: 'mail-not-set-up' }, 200, origin);

  const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { db: { schema: 'xmas2026' } });
  const store = admin.storage.from(BUCKET);
  const pic = (p: string) => URL_ + '/storage/v1/object/public/' + BUCKET + '/' + p;
  const ag = await agencyProfile();
  const portal = portalUrl(ag), tz = ag.time_zone || 'Asia/Kuala_Lumpur';
  let tpl = '';
  try {
    const r = await fetch(portal + '/christmas2026/mail.html?t=' + Date.now(), { signal: AbortSignal.timeout(15000) });
    if (r.ok) tpl = await r.text();
  } catch (_e) { /* named below */ }
  if (!/\{\{\s*name\s*\}\}/.test(tpl)) return json({ error: 'no-template' }, 200, origin);
  const subjectT = ((/<title>([\s\S]*?)<\/title>/i.exec(tpl) || [])[1] || '').trim();
  const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric' }).format(new Date()));
  const from = await sender('clients');
  const by = callerEmail(auth);

  /* Who to write to: the guests owed a note, or a preview's samples. */
  type Guest = { email: string; name: string; receipt: number; count: number; shown: Shown[]; winner: boolean; files?: { name: string; data: Uint8Array }[] };
  let guests: Guest[] = [];
  if (preview) {
    const to = String(body.to || '').trim().toLowerCase();
    if (!/^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$/.test(to)) return json({ error: 'bad-email' }, 200, origin);
    const samples: Shown[] = [];
    for (let i = 0; i < 6; i++) {
      const path = 's/sample-' + i + '.png';
      await store.upload(path, await sample(i), { contentType: 'image/png', upsert: true });
      samples.push({ thumb: path, at: new Date(Date.now() - (6 - i) * 9 * 60000).toISOString() });
    }
    guests = (Array.isArray(body.guests) ? body.guests : []).slice(0, 5).map((g: any, i: number) => {
      const count = Math.max(1, Math.min(200, Number(g.count) || 1));
      return { email: to, name: String(g.name || 'Guest').slice(0, 40), receipt: 9001 + i, count, winner: !!g.winner,
        shown: samples.slice(0, Math.min(6, count)), files: [] };
    });
  } else {
    const batch = await admin.rpc('mail_batch', { p_n: BATCH });
    if (batch.error) return json({ error: 'not-read', detail: batch.error.message }, 200, origin);
    guests = (batch.data || []) as Guest[];
  }

  let sent = 0, failed = 0;
  for (const g of guests) {
    let status = 'failed', provider = '', error = '', subject = '';
    try {
      /* Every drawing of theirs, zipped once, fetched one at a time. */
      const files: { name: string; data: Uint8Array }[] = [];
      const all = preview ? g.shown.map((s) => ({ full: s.thumb })) : (((await admin.rpc('guest_drawings', { p_email: g.email })).data || []) as { full: string }[]);
      let i = 0;
      for (const d of all) {
        const r = await fetch(pic(d.full), { signal: AbortSignal.timeout(20000) });
        if (r.ok) files.push({ name: safeName(g.name) + '-' + String(++i).padStart(3, '0') + '.' + (d.full.split('.').pop() || 'png'), data: new Uint8Array(await r.arrayBuffer()) });
      }
      const zpath = 'z/' + crypto.randomUUID() + '.zip';
      const up = await store.upload(zpath, zip(files), { contentType: 'application/zip', upsert: false });
      if (up.error) throw new Error('zip: ' + up.error.message);
      const no = receiptNo(g.receipt);
      const code = await codeImage(no);
      const cpath = 'b/' + no + '.png';
      const cu = await store.upload(cpath, code.data, { contentType: 'image/png', upsert: true });
      if (cu.error) throw new Error('code: ' + cu.error.message);
      const v: Record<string, string> = {
        name: esc(g.name), name_upper: esc(g.name.toUpperCase()), receipt: no, count: String(g.count),
        ornaments: g.count === 1 ? 'ornament' : 'ornaments',
        download: g.count === 1 ? 'Download your drawing' : 'Download all ' + g.count + ' drawings',
        drawings: grid(g.shown, pic, tz), more: String(Math.max(0, g.count - 6)),
        code_img: '<img src="' + esc(pic(cpath)) + '" width="' + code.w + '" height="' + code.h + '" alt="' + no + '" style="display:block;margin:0 auto;width:' + code.w + 'px;height:' + code.h + 'px;">',
        code_text: no, zip_url: esc(portal + '/christmas2026/?zip=' + zpath), portal: esc(portal),
        agency: esc(ag.trading_name || ''), agency_upper: esc(String(ag.trading_name || '').toUpperCase()), wordmark: esc(ag.mail_wordmark_url || ag.wordmark_url || ''),
        website: esc(ag.website || mailSite(ag)), site: esc(mailSite(ag)), privacy: esc(ag.privacy_url || mailSite(ag)),
        year: String(year), next_year: String(year + 1)
      };
      let page = tpl.replace(/<title>[\s\S]*?<\/title>/i, '');
      page = part(part(page, 'winner', g.winner), 'more', g.count > 6);
      const html = fill(page, v);
      subject = fill(subjectT, Object.assign({}, v, { name: g.name }));
      const text = html.replace(/<(style|head)[\s\S]*?<\/\1>/gi, '').replace(/<(br|\/p|\/h\d|\/div|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim() + '\n\n' + portal + '/christmas2026/?zip=' + zpath;
      const res = await resend({ from: from.from, reply_to: from.reply_to, to: [g.email], subject, html, text },
        (preview ? 'xmas-preview-' + crypto.randomUUID() : 'xmas-' + (await digest(g.email))), apiKey);
      status = res.status; provider = res.provider; error = res.error;
    } catch (e) {
      error = String((e && (e as Error).message) || e);
    }
    await fileSent({ kind: 'xmas_thanks', to: '', to_name: g.name, subject, status, provider, error, by });
    if (!preview) await admin.rpc('mail_done', { p_email: g.email, p_status: status });
    if (status === 'sent') sent++; else failed++;
  }
  return json({ ok: true, sent, failed, more: !preview && guests.length === BATCH }, 200, origin);
});

/* One key an address, so a note is never sent twice to one inbox. */
async function digest(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s).toLowerCase()));
  return Array.from(new Uint8Array(b)).slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}
