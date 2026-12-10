/*
 * mail-preview (ONE EMAIL RENDERER, 2026-12-06): an email drawn exactly as
 * it is sent, for the console to show. Settings, Templates, Emails and
 * every send sheet ask it; it draws through the senders' own renderer
 * (`_shared/mailrender.ts`, `codeEmail` for a code) and the one layout
 * (`_shared/mail.ts`), so a preview can no longer differ from the email
 * (QR, 2026-12-06: Settings showed raw fields, no invoice table and no
 * button, the send sheet no website line).
 *
 *   POST { family, kind, words, data?, sample?, fields? }
 *     family, kind  the email (`invoice` `reminder`, `supplier` `request` …)
 *     words         its subject, message and other texts
 *     data          what its block is built from (an invoice's lines);
 *                   left out, sample data stands in
 *     sample        true: each field filled with a sample value (the
 *                   agency's fields with the profile's own), the value
 *                   tinted; a field the email cannot fill stays {field},
 *                   in red words
 *     fields        the fields the template may hold (`template_fields`)
 *   → { ok, heading, html }
 *
 * A colleague's call alone (`template_fields_all` answers only the team);
 * nothing is filed or sent. Deploy with Verify JWT off: the caller is
 * checked here (`template_fields_all` as the caller), as the other
 * functions a browser calls are, so the preflight is answered.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { cors, json } from '../_shared/cors.ts';
import { codeEmail } from '../_shared/mail.ts';
import { renderMail, CREATOR_ACTIONS } from '../_shared/mailrender.ts';
import { agencyProfile, agencyFields, portalUrl, homeCode, homeSign, placeName } from '../_shared/agency.ts';
import { callerPlace } from '../_shared/caller.ts';
import { publicKey } from '../_shared/keys.ts';

/* A filled sample's marks, kept through the layout's escaping and turned
   into tinted words after it (the console's `.mt-f`, `.mt-f.is-bad`). */
const OPEN = String.fromCharCode(0xE000), BAD = String.fromCharCode(0xE002), SHUT = String.fromCharCode(0xE001);
const MARKS = new RegExp('[' + OPEN + BAD + SHUT + ']', 'g');
const TINT = '<span style="background:#e8effc;border-radius:3px;">', RED = '<span style="color:#b3261e;text-decoration:underline wavy #b3261e;">';

/* What a field reads as in a preview: a value of its shape, never a real
   person's. */
const SAMPLE: Record<string, string> = {
  'contact name': 'Aisha Rahman', 'client name': 'Sample Brand', client: 'Sample Brand Sdn Bhd', 'company name': 'Sample Brand Sdn Bhd',
  company: 'Sample Brand Sdn Bhd', brand: 'Sample Brand', 'supplier name': 'Sample Studio', 'supplier id': 'SUP-0001',
  'payment term': '30 days', 'document title': 'Letter of Offer', 'document reference': 'REF-0001',
  'document date': '6 Dec 2026', 'valid until': '20 Dec 2026 (Sunday)', 'reply by': '13 Dec 2026 (Sunday)', 'sender name': 'Daniel Lee',
  'invoice no': 'INV-00128 and INV-00131', count: '2', 'sign off': 'Yours sincerely',
  'creator name': 'Mei Ling', 'creator id': 'CR-0001', reference: 'REF-0001', payee: 'Mei Ling', method: 'Bank transfer',
  'account ending': '4821', 'review link': 'the review page', date: '6 Dec 2026', 'chinese date': '2026年12月6日',
  changes: 'Bank account', 'job reference': 'JOB-0001', campaign: 'Year-end campaign', 'posted date': '4 Dec 2026',
  'pay by': '20 Dec 2026 (Sunday)', 'bill number': 'PB-00042', name: 'Aisha Rahman', minutes: '10',
  purpose: 'to sign in', 'candidate name': 'Aisha Rahman', position: 'Content Executive', 'interview length': '45',
  where: 'on Google Meet', note: 'Please bring your portfolio.',
  time: '8 Dec 2026 (Tuesday), 10:00am', 'previous time': '8 Dec 2026 (Tuesday), 10:00am', 'new time': '9 Dec 2026 (Wednesday), 3:00pm',
  place: 'Our office', 'google meet notice': 'The meeting link will be sent with the calendar invitation.', 'decision date': '15 Dec 2026 (Tuesday)',
  months: '6', document: 'Employment Offer', 'requested action': 'review and sign', reason: 'The role has been filled.',
  contact: 'hr@example.com', 'sign-off': 'Yours sincerely', details: 'Business Registration No.', link: 'the link below',
  'issued by': 'Daniel Lee', 'signed by': 'Aisha Rahman', 'signed on': '6 Dec 2026', 'document id': 'VBV6QDRH',
  expires: '13 Dec 2026 (Sunday)', 'paid on': '6 Dec 2026', 'first name': 'Daniel', item: 'Review the year-end campaign', since: '2 Dec 2026'
};
/* The sample figures in the home currency, the profile's (release 4, B2c). */
function sampleMoney(): void {
  SAMPLE.currency = homeCode();
  SAMPLE.total = homeSign() + ' 4,240.00';
  SAMPLE.amount = homeSign() + ' 1,200.00';
  SAMPLE.times = ['• 8 Dec 2026 (Tuesday), 10:00am (' + placeName() + ' time)', '• 8 Dec 2026 (Tuesday), 2:30pm (' + placeName() + ' time)'].join('\n');
}
/* Fields the layout itself places: left for it. */
const PLACED = new Set(['invoices', 'list', 'code']);

/* Sample data for each family's block, where the caller gave none. */
function sampleData(family: string, kind: string, base: string): Record<string, unknown> {
  if (family === 'invoice') {
    return { lines: [
      { number: 'INV-00128', due: '2026-11-20', amount: 2650, currency: homeCode(), link: base + '/client/' },
      { number: 'INV-00131', due: '2026-11-27', amount: 1590, currency: homeCode(), link: base + '/client/', part: { n: 2, of: 3 } }] };
  }
  if (family === 'team') {
    return { base, url: '/admin/', items: [
      { key: 'u', group: 'urgent', title: 'Example Client Sdn Bhd: Accounts Report', note: 'Not sent · Late 1 day', late: true, url: '/admin/' },
      { key: 'a', group: 'approve', title: 'Year-end campaign: 3 posts', note: 'Due today', url: '/admin/' },
      { key: 'b', group: 'task', title: 'Draft the January report', note: 'Late 1 day', late: true, url: '/admin/' }] };
  }
  if (family === 'creator') return CREATOR_ACTIONS[kind] ? { label: CREATOR_ACTIONS[kind], url: base + '/creator/' } : {};
  if (family === 'supplier') return { url: base + '/supplier/', doc: kind === 'document' ? { kind: 'Supplier Service Agreement' } : null };
  if (family === 'client') return { url: base + '/quote/', doc_title: 'Document' };
  if (family === 'candidate') return { url: base + '/careers/', title: 'Employment Offer', doc: 'offer' };
  return { url: base + '/' };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'denied' }, 401, origin);
  // deno-lint-ignore no-explicit-any
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(), { global: { headers: { Authorization: auth, ...(await callerPlace(req)) } } });
  const team = await db.rpc('template_fields_all');
  if (team.error || !team.data) return json({ error: 'denied' }, 200, origin);

  const family = String(body.family || ''), kind = String(body.kind || '');
  const w = (body.words && typeof body.words === 'object' ? body.words : {}) as Record<string, string>;
  const sample = body.sample === true;
  const a = await agencyProfile(), base = portalUrl(a);
  sampleMoney();
  const known = new Set((Array.isArray(body.fields) ? body.fields : []).map((f: unknown) => String(f).toLowerCase().replace(/\s+/g, ' ')));
  const ag = agencyFields(a);
  /* Each field as the email fills it: the agency's from the profile, the
     rest a sample; a field it cannot fill stays as typed, marked. */
  const fill = (t: unknown) => String(t ?? '').replace(/\{\s*([^{}]*?)\s*\}/g, (all, k) => {
    const key = String(k).toLowerCase().replace(/\s+/g, ' ');
    if (PLACED.has(key)) return all;
    if (family === 'candidate' && key === 'button') return '{invoices}';
    const v = ag[key] ?? (known.has(key) || !known.size ? SAMPLE[key] : undefined);
    if (!sample) return ag[key] ?? all;
    return v != null ? OPEN + v + SHUT : BAD + all + SHUT;
  });
  const words = { subject: fill(w.subject), body: fill(w.body), foot: fill(w.foot), button: fill(w.button), legal: fill(w.legal), disclaimer: fill(w.disclaimer) };
  const data = body.data && typeof body.data === 'object' ? body.data : sampleData(family, kind, base);
  let heading = '', html = '';
  try {
    if (family === 'code') {
      const c = await codeEmail({ subject: words.subject, body: words.body, foot: words.foot },
        { name: SAMPLE.name, code: '482913', minutes: SAMPLE.minutes, purpose: SAMPLE.purpose });
      heading = 'Your verification code'; html = c.html;
    } else {
      ({ heading, html } = await renderMail(family, kind, words, data));
    }
  } catch (_e) {
    return json({ error: 'bad-request' }, 400, origin);
  }
  /* The marks leave the title and the hidden preview line, and tint the
     words everywhere else. */
  html = html.replace(/<title>[\s\S]*?<\/title>/, (m) => m.replace(MARKS, ''))
    .replace(/(<div style="display:none;max-height:0;overflow:hidden;opacity:0;">)([\s\S]*?)(<\/div>)/, (_m, o, t, c) => o + t.replace(MARKS, '') + c)
    .split(OPEN).join(TINT).split(BAD).join(RED).split(SHUT).join('</span>');
  return json({ ok: true, heading: heading.replace(MARKS, ''), html }, 200, origin);
});
