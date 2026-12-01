/*
 * xmas-mail — the Christmas party's thank-you notes (CHRISTMAS 2026,
 * 2026-12-01; supabase/migrations/2026-12-01-christmas-2026.sql).
 *
 *   POST {}   an active colleague, from /christmas2026/host/ (Email
 *             thank-you notes). Asked as the caller (`xmas_host_ok`), then,
 *             as the service role, up to five addresses still owed a note
 *             (`xmas_mail_batch`). For each: every drawing of theirs zipped
 *             into the public bucket `xmas-zips`, the note filled from the
 *             one template (/christmas2026/mail.html on the portal's own
 *             address, replaceable without a deploy: its <title> is the
 *             subject), sent through `_shared/mail.ts` from the clients'
 *             sender, filed in Messages without the address
 *             (`fileSent`, kind `xmas_thanks`) and closed
 *             (`xmas_mail_done`), which empties the address once sent.
 *             Answers { sent, failed, more }; the page asks again while
 *             `more`.
 *
 * The template's fields: {{name}}, {{count}}, {{drawings}} (six of them,
 * as pictures), {{zip_url}}, {{agency}}, {{website}}, {{site}},
 * {{privacy}}, {{year}}, {{next_year}}, and the
 * winner's part between <!--winner--> and <!--/winner-->, left out for
 * everyone else.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';
import { esc, resend, sender, fileSent, callerEmail } from '../_shared/mail.ts';
import { agencyProfile, portalUrl, mailSite } from '../_shared/agency.ts';

const BATCH = 5;
const SHOWN = 6;

/* CRC-32 and a stored (uncompressed) zip: PNGs are compressed already. */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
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
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = parts.concat(central, [new Uint8Array(e.buffer)]);
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, k) => (k in v ? v[k] : ''));
const safeName = (s: string) => String(s || 'drawing').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'drawing';

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not_signed_in' }, 401, origin);
  const URL_ = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const ok = await asCaller.rpc('xmas_host_ok');
  if (ok.error || ok.data !== true) return json({ error: 'denied' }, 403, origin);
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  if (!apiKey) return json({ error: 'mail-not-set-up' }, 200, origin);

  const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const ag = await agencyProfile();
  const portal = portalUrl(ag);
  let tpl = '';
  try {
    const r = await fetch(portal + '/christmas2026/mail.html?t=' + Date.now(), { signal: AbortSignal.timeout(15000) });
    if (r.ok) tpl = await r.text();
  } catch (_e) { /* named below */ }
  if (!/\{\{\s*name\s*\}\}/.test(tpl)) return json({ error: 'no-template' }, 200, origin);
  const subjectT = ((/<title>([\s\S]*?)<\/title>/i.exec(tpl) || [])[1] || '').trim();

  const batch = await admin.rpc('xmas_mail_batch', { p_n: BATCH });
  if (batch.error) return json({ error: 'not-read', detail: batch.error.message }, 200, origin);
  const people = (batch.data || []) as { email: string; name: string; drawings: string[]; winner: boolean }[];
  const pic = (p: string) => URL_ + '/storage/v1/object/public/xmas/' + p;
  const from = await sender('clients');
  const by = callerEmail(auth);
  let sent = 0, failed = 0;

  for (const p of people) {
    let status = 'failed', provider = '', error = '';
    let subject = '';
    try {
      /* Every drawing of theirs, zipped once. */
      const files: { name: string; data: Uint8Array }[] = [];
      let i = 0;
      for (const d of p.drawings) {
        const r = await fetch(pic(d), { signal: AbortSignal.timeout(20000) });
        if (r.ok) files.push({ name: safeName(p.name) + '-' + String(++i).padStart(2, '0') + '.png', data: new Uint8Array(await r.arrayBuffer()) });
      }
      const zpath = 'z/' + crypto.randomUUID() + '.zip';
      const up = await admin.storage.from('xmas-zips').upload(zpath, zip(files), { contentType: 'application/zip', upsert: false });
      if (up.error) throw new Error('zip: ' + up.error.message);
      /* Every link a note carries is on the portal's own address: the
         phone page sends a zip's link on to its file. */
      const zipUrl = portal + '/christmas2026/?zip=' + zpath;
      const shown = p.drawings.slice(0, SHOWN).map((d) =>
        '<img src="' + esc(pic(d)) + '" width="160" height="160" alt="" style="display:inline-block;width:160px;height:160px;border-radius:80px;margin:6px;">').join('');
      const v: Record<string, string> = {
        name: esc(p.name), count: String(p.drawings.length), drawings: shown, zip_url: esc(zipUrl),
        agency: esc(ag.trading_name || ''), website: esc(ag.website || mailSite(ag)), site: esc(mailSite(ag)),
        privacy: esc(ag.privacy_url || mailSite(ag)), year: String(new Date().getFullYear()), next_year: String(new Date().getFullYear() + 1)
      };
      let body = tpl.replace(/<title>[\s\S]*?<\/title>/i, '');
      body = p.winner ? body.replace(/<!--\s*\/?winner\s*-->/g, '') : body.replace(/<!--\s*winner\s*-->[\s\S]*?<!--\s*\/winner\s*-->/g, '');
      const html = fill(body, v);
      subject = fill(subjectT, Object.assign({}, v, { name: p.name, agency: ag.trading_name || '' }));
      const text = html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<(br|\/p|\/h\d|\/div|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim() + '\n\n' + zipUrl;
      const res = await resend({ from: from.from, reply_to: from.reply_to, to: [p.email], subject, html, text },
        'xmas-' + (await digest(p.email)), apiKey);
      status = res.status; provider = res.provider; error = res.error;
    } catch (e) {
      error = String((e && (e as Error).message) || e);
    }
    await fileSent({ kind: 'xmas_thanks', to: '', to_name: p.name, subject, status, provider, error, by });
    await admin.rpc('xmas_mail_done', { p_email: p.email, p_status: status });
    if (status === 'sent') sent++; else failed++;
  }
  return json({ ok: true, sent, failed, more: people.length === BATCH }, 200, origin);
});

/* One key an address, so a note is never sent twice to one inbox. */
async function digest(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s).toLowerCase()));
  return Array.from(new Uint8Array(b)).slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}
