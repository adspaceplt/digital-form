/*
 * The portal's one email (2026-10-28; redrawn 2026-11-29, the user's
 * approved mock-up): its layout and its send through Resend, shared by
 * every function that sends one (supplier-mail, bukku-sync, creator-mail,
 * hiring-mail, invite-member, quote-request), so they never drift apart.
 *
 *   layout({ heading, body, foot, preheader, block, fine })
 *     a white page edge to edge, one 560 column: the email's small wordmark
 *     (its light copy swapped in by a mail app's dark mode), the heading at
 *     26/700, the message as typed (escaped, a blank line between
 *     paragraphs, at 16/1.6; a paragraph whose every line opens with its
 *     number, `1. `, is a numbered list), `block` (HTML the server built,
 *     never a page's) in place of a paragraph reading `{invoices}`, else
 *     after the first numbered list, else at the message's end; `foot` a
 *     quiet line under it. Under a hairline, centred: the agency's social
 *     pages as bare grey marks, each through its own short link; the legal
 *     name (no registration number: the PDFs carry it), the address broken
 *     before its postcode and the phone; the website, the Privacy Policy
 *     and the Service Terms; the fine print (`fine`, else the standing
 *     confidentiality line) left-aligned under them (the user, 2026-12-03),
 *     and the copyright line centred. Text #1a1a1a, never
 *     true black; secondary #515151, the footer #666666, fine print
 *     #8a8a8a, hairlines #e0e0e0, the one button the action blue. Every
 *     agency value is the profile's (`_shared/agency.ts`); `layout` is async.
 *   button({ label, url, margin })
 *     the email's one button: full width, 48px high, the 10px corner.
 *   resend(msg, key)
 *     posts one email with an idempotency key; answers sent with Resend's
 *     id, failed, or unknown where the answer never came (filed as Not
 *     confirmed, never sent again by itself). A request that never left
 *     (DNS, connect, TLS) is failed with `not sent:`.
 */
import { agencyProfile, addressLines, phoneLine, mailSite, homeSign, zoneOffset } from './agency.ts';
import { secretKey } from './keys.ts';

export const esc = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const CONFIDENTIAL = 'This email and any attachments are confidential and may be privileged. ' +
  'If you are not the intended recipient, please do not disclose, copy or rely on it; notify the sender and delete it from your system.';

/* The email's palette (docs/rules/messages.md): one place for each colour. */
export const INK = '#1a1a1a', SOFT = '#515151', FOOT = '#666666', FINE = '#8a8a8a', RULE = '#e0e0e0', BLUE = '#0071e3';
/* A line of words in the message, its class the dark mode's hook. */
export const TX = 'margin:0 0 20px;font-size:16px;line-height:1.6;color:' + INK + ';';

/* A currency and its figure never part at a line's end: the home sign
   (the profile's, as last read) and S$ are joined to the figure by a
   no-break space, made from its code so the deployed copy reads as the
   repo's (an escape is rewritten by the connector, the character itself
   looks like a space). */
const NBSP = String.fromCharCode(160);
const reEsc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const joinMoney = (t: string) => {
  const signs = [homeSign(), 'S$'].filter(Boolean).map(reEsc).join('|');
  return String(t).replace(new RegExp('(^|[^A-Za-z0-9_])(' + signs + ') +(?=[-\\d])', 'g'), '$1$2' + NBSP);
};
function paras(body: string): string[] {
  return String(body || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}
/* The public page a document is checked on: the profile's `verify_url`,
   the page's ADSPACE_ORG.verifyUrl. */
export async function verifyUrl(): Promise<string> {
  return String((await agencyProfile()).verify_url || '');
}
export const BLOCK = /^\{\s*invoices\s*\}$/i;
/* `{invoices}` set in a line of its own words stands as its own paragraph,
   so the table is drawn wherever it was typed (review 2026-10-29, 3). */
const TOKEN = /\{\s*invoices\s*\}/i;
/* A numbered step: its number, a full stop or bracket, then its words. */
const STEP = /^\d{1,2}[.)]\s+\S/;

/* A phone (Gmail's apps read it too): 20px at the sides, a smaller
   heading, the button 46px high. */
const PHONE = '@media (max-width:600px){.wrap{padding:32px 20px !important;}h1{font-size:23px !important;}.hide-sm{display:none !important;}}' +
  '@media (max-width:480px){.btw a{padding:13px 24px !important;}}';

/* The dark mode a mail app honours (Apple Mail, iOS Mail, Outlook.com):
   the page dark, the words light, the light copies of the marks swapped in.
   Gmail inverts by itself and keeps the blue button blue. */
const DARK = 'body,.pg{background:#1a1a1a !important;}.tx,.tx li,h1,.cd{color:#f0f0f0 !important;}' +
  '.mu,.ft,.ft a{color:#a9a9a9 !important;}.fn{color:' + FINE + ' !important;}.hr{border-color:#3c3c3c !important;}' +
  '.wm-l{display:none !important;}.wm-d{display:block !important;max-height:none !important;overflow:visible !important;}' +
  '.rw td{border-color:#3c3c3c !important;color:#f0f0f0 !important;}.rw th{color:#a9a9a9 !important;}';

/* A mark and its light copy for dark mode, at its drawn size. */
function mark(src: string, light: string, alt: string, w: number, h: number): string {
  const size = 'width:' + w + 'px;height:' + h + 'px;border:0;outline:none;';
  return '<img class="wm-l" src="' + esc(src) + '" alt="' + esc(alt) + '" width="' + w + '" height="' + h + '" style="display:block;' + size + '">' +
    (light ? '<!--[if !mso]><!--><img class="wm-d" src="' + esc(light) + '" alt="' + esc(alt) + '" width="' + w + '" height="' + h +
      '" style="display:none;' + size + 'max-height:0;overflow:hidden;"><!--<![endif]-->' : '');
}

/* The agency's social pages under the hairline: each one the profile holds
   with its mark, through its own short link on the profile's links domain
   (`/facebook`, `/instagram`, `/linkedin`, the Short Links table's), so no
   link leaves the sending domain. A page or a mark not set is left out. */
const SOCIAL: [string, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn']];
function social(a: Record<string, string>): string {
  const cells = SOCIAL.filter(([k]) => a[k + '_url'] && a[k + '_icon_url'] && a.link_domain).map(([k, name]) =>
    '<td style="padding:0 10px;"><a href="https://' + esc(a.link_domain) + '/' + k + '" style="display:inline-block;text-decoration:none;">' +
      mark(a[k + '_icon_url'], a[k + '_icon_light_url'] || '', name, 20, 20) + '</a></td>');
  return cells.length ? '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 16px;"><tr>' +
    cells.join('') + '</tr></table>' : '';
}

/* Words Gmail would turn into a blue, underlined link of its own (an
   address, a phone): a zero-width non-joiner inside every run of digits
   and after every comma breaks its detection, which ignores the
   format-detection meta and the Apple rule (QR, 2026-12-06: no underline
   anywhere in the foot). Never a link of ours in their place: every link
   stays on the sending domain. Given escaped text. */
export function undetected(t: string): string {
  return t.replace(/(\d)(?=\d)/g, '$1&#8204;').replace(/,/g, ',&#8204;');
}

/* The company's lines under the hairline: the legal name, the address
   broken before its postcode, and the phone; then the website (the
   profile's name for it, opening the sending domain's own site), the
   Privacy Policy and the Service Terms, in the foot's grey with no
   underline. */
function company(a: Record<string, string>): string {
  const ls = addressLines(a), at = ls.findIndex((l) => /^\d{4,6}\s/.test(l));
  const addr = at > 0 ? undetected(esc(ls.slice(0, at).join(', ') + ',')) + '<br>' + undetected(esc(ls.slice(at).join(', '))) : undetected(esc(ls.join(', ')));
  const site = mailSite(a), phone = phoneLine(a);
  const link = (href: string, words: string) => '<a href="https://' + esc(href) + '" style="color:' + FOOT + ';text-decoration:none;">' + esc(words) + '</a>';
  const links = [site ? link(site, a.website || site) : '', a.privacy_url ? link(a.privacy_url, 'Privacy Policy') : '',
    a.service_terms_url ? link(a.service_terms_url, 'Service Terms') : ''].filter(Boolean);
  const p = 'font-size:12px;line-height:1.6;color:' + FOOT + ';';
  return '<p class="ft" style="margin:0;' + p + '">' + [esc(a.legal_name || ''), addr, phone ? undetected(esc(phone)) : ''].filter(Boolean).join('<br>') + '</p>' +
    (links.length ? '<p class="ft" style="margin:12px 0 0;' + p + '">' + links.join('&nbsp;&nbsp;·&nbsp;&nbsp;') + '</p>' : '');
}

/* A paragraph of the message: a numbered list where every line is a step. */
function para(p: string): string {
  const ls = p.split('\n');
  if (ls.length > 1 && ls.every((l) => STEP.test(l.trim()))) {
    return '<ol class="tx" style="margin:0 0 20px;padding:0 0 0 22px;font-size:16px;line-height:1.6;color:' + INK + ';">' +
      ls.map((l) => '<li style="margin:0 0 8px;padding-left:4px;">' + joinMoney(esc(l.trim().replace(/^\d{1,2}[.)]\s+/, ''))) + '</li>').join('') + '</ol>';
  }
  return '<p class="tx" style="' + TX + '">' + ls.map((l) => joinMoney(esc(l))).join('<br>') + '</p>';
}

export async function layout(o: { heading: string; body: string; foot?: string; preheader?: string; block?: string; fine?: string[] }): Promise<string> {
  const a = await agencyProfile(), site = mailSite(a);
  /* No profile, no email: a send without the agency's name fails where it
     is seen, never goes out blank (code audit 2026-11-29). */
  if (!a.trading_name) throw new Error('agency profile not available');
  const body = o.block ? String(o.body || '').replace(TOKEN, '\n\n{invoices}\n\n') : String(o.body || '');
  const list = paras(body);
  /* The block's place: where `{invoices}` stands, else after the first
     numbered steps, else at the message's end. */
  let at = o.block ? list.findIndex((p) => BLOCK.test(p)) : -1;
  if (o.block && at < 0) {
    const step = list.findIndex((p) => p.split('\n').length > 1 && p.split('\n').every((l) => STEP.test(l.trim())));
    list.splice(step < 0 ? list.length : step + 1, 0, '{invoices}');
    at = step < 0 ? list.length - 1 : step + 1;
  }
  const ps = list.map((p, i) => i === at ? String(o.block) : BLOCK.test(p) ? '' : para(p)).join('');
  const fine = (o.fine && o.fine.filter(Boolean).length ? o.fine.filter(Boolean) : [CONFIDENTIAL])
    .map((t) => '<p class="fn" align="left" style="margin:12px 0 0;text-align:left;font-size:11px;line-height:1.5;color:' + FINE + ';">' + esc(t) + '</p>').join('');
  const wordmark = a.mail_wordmark_url || a.wordmark_url || '';
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">' +
    '<meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>' + esc(o.heading) + '</title>' +
    /* Two style blocks: Gmail drops a whole block over a selector it does
       not read (the attribute one), so the phone and dark rules stand apart
       from it. */
    /* Gmail's own links in the foot (one it still detects) take the
       foot's grey with no underline: Gmail sets <u></u> before the body it
       keeps as .body. Scoped to the foot, so the button keeps its label. */
    '<style>' + PHONE + '@media (prefers-color-scheme:dark){' + DARK + '}u + .body .ft a{color:inherit !important;text-decoration:none !important;}</style>' +
    '<style>a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;font:inherit !important;}</style></head>' +
    '<body class="pg body" style="margin:0;padding:0;background:#ffffff;-webkit-text-size-adjust:100%;">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' + esc(o.preheader || o.heading) + '</div>' +
    '<table role="presentation" class="pg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;"><tr><td align="center">' +
    '<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->' +
    '<div style="max-width:560px;margin:0 auto;">' +
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">' +
    '<tr><td class="wrap" style="padding:48px 0;font-family:' + FONT + ';text-align:left;">' +
    '<a href="https://' + esc(site) + '" style="display:inline-block;text-decoration:none;border:0;">' +
      mark(wordmark, a.mail_wordmark_light_url || '', a.trading_name || '', 91, 26) + '</a>' +
    '<h1 style="margin:40px 0 24px;font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:' + INK + ';">' + esc(o.heading) + '</h1>' +
    ps +
    (o.foot ? '<p class="mu" style="margin:28px 0 0;font-size:14px;line-height:1.6;color:' + SOFT + ';">' + esc(o.foot) + '</p>' : '') +
    '<div class="hr" style="margin:40px 0 0;border-top:1px solid ' + RULE + ';font-size:0;line-height:0;">&nbsp;</div>' +
    '<div class="ft" style="padding-top:32px;text-align:center;font-size:12px;line-height:1.6;color:' + FOOT + ';">' +
    social(a) + company(a) + fine +
    /* The portal's own line (the user, 2026-11-18): the year is the
       agency's at the send. */
    '<p class="fn" style="margin:16px 0 0;font-size:11px;line-height:1.5;color:' + FINE + ';">&copy; ' +
      new Date(Date.now() + zoneOffset()).getUTCFullYear() + ' ' + esc(a.legal_name || '') + '. All Rights Reserved.</p>' +
    '</div></td></tr></table></div><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>';
}

/* The email's one button (the action blue, words in white, 15/600, the
   column's whole width and never wider, 44px high (12 + 20 + 12), 46 on a
   phone, `PHONE`, the 10px corner, no shadow), shared by every function
   that sends one, drawn where a paragraph reads `{invoices}`, or after the
   numbered steps, through `layout`'s `block`. `margin` sets the space
   around it. Outlook draws it as a filled cell of the same height with
   square corners. */
export function button(a: { label: string; url: string; margin?: string }): string {
  return '<table role="presentation" class="btw" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:' + (a.margin || '8px 0 28px') + ';"><tr>' +
    '<td class="bt" align="center" style="background:' + BLUE + ';border-radius:10px;mso-padding-alt:12px 24px;">' +
    '<a href="' + esc(a.url) + '" style="display:block;padding:12px 24px;border-radius:10px;text-align:center;font-family:' + FONT + ';font-size:15px;line-height:20px;font-weight:600;letter-spacing:normal;color:#ffffff;text-decoration:none;">' +
    esc(a.label) + '</a></td></tr></table>';
}

/* Deno's words for a request that failed before it was sent. Anything else
   may have reached Resend, and is filed as not confirmed. */
const NEVER_LEFT = /client error \(Connect\)|dns error|failed to lookup address|name or service not known|no such host|connection refused|tcp connect error|network is unreachable|no route to host|invalid peer certificate|certificate verify failed|tls handshake|handshake failure/i;
const SEND_TIMEOUT_MS = 25000;

export async function resend(msg: Record<string, unknown>, key: string, apiKey: string): Promise<{ status: string; provider: string; error: string }> {
  let status = 'failed', provider = '', error = '';
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), SEND_TIMEOUT_MS);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: ctl.signal,
      headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(msg)
    }).finally(() => clearTimeout(timer));
    const out = await res.json().catch(() => null) as Record<string, any> | null;
    if (res.ok && out && out.id) { status = 'sent'; provider = String(out.id); }
    else if (res.status >= 500 || (res.ok && !out)) { status = 'unknown'; error = ('unknown: ' + res.status + ' ' + ((out && out.message) || '')).trim(); }
    else error = [res.status, out && out.name, out && out.message].filter(Boolean).join(' ');
  } catch (e) {
    const m = String((e && (e as Error).message) || e);
    if (NEVER_LEFT.test(m)) error = 'not sent: ' + m;
    else { status = 'unknown'; error = 'unknown: ' + m; }
  }
  return { status, provider, error };
}

/* The Verification code email (VERIFICATION CODE TEMPLATE, 2026-11-17): the
   one template every code the portal sends goes out in, its words the
   team's (Settings, Messages, Email templates, Sign-in and codes). {name},
   {minutes} and {purpose} are filled as words; {code} stands in the shaded
   box where it has a paragraph of its own, else as its digits. The code is
   never in the subject or the preview line a lock screen shows. The words
   below stand in where the template could not be read, named by the
   profile's trading name. */
export function codeWords(name: string) {
  return {
    subject: 'Your ' + name + ' verification code {purpose}',
    body: 'Dear {name},\n\nPlease enter the following code {purpose}:\n\n{code}\n\nThe code expires in {minutes} minutes.\n\nYours sincerely,\n' + name,
    foot: 'The code may be used once. If you did not request it, please disregard this email; nothing is signed without the code.'
  };
}
export async function codeEmail(t: { subject?: string; body?: string; foot?: string } | null,
  v: { name: string; code: string; minutes: number | string; purpose: string }): Promise<{ subject: string; html: string; text: string }> {
  const CODE_WORDS = codeWords(String((await agencyProfile()).trading_name || ''));
  const w = { subject: (t && t.subject) || CODE_WORDS.subject, body: (t && t.body) || CODE_WORDS.body, foot: t && typeof t.foot === 'string' ? t.foot : CODE_WORDS.foot };
  const fill = (s: string) => s.replace(/\{\s*name\s*\}/gi, () => v.name).replace(/\{\s*minutes\s*\}/gi, () => String(v.minutes))
    .replace(/\{\s*purpose\s*\}/gi, () => v.purpose).replace(/\s+([.,:;])/g, '$1');
  const subject = fill(w.subject.replace(/\{\s*code\s*\}/gi, '')).replace(/\s+/g, ' ').trim();
  const body = fill(w.body);
  const foot = fill(w.foot).trim();
  /* The code as large digits of its own (the user, 2026-11-29), never in a box. */
  const box = '<p class="cd" style="margin:0 0 28px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:36px;line-height:1.2;font-weight:600;letter-spacing:8px;color:' + INK + ';">' + esc(v.code) + '</p>';
  const own = paras(body).some((p) => /^\{\s*code\s*\}$/i.test(p));
  const html = await layout({
    heading: 'Your verification code', preheader: subject + '.', block: own ? box : undefined,
    body: own ? body.replace(/\{\s*code\s*\}/i, '{invoices}').replace(/\{\s*code\s*\}/gi, () => v.code) : body.replace(/\{\s*code\s*\}/gi, () => v.code),
    foot: foot || undefined
  });
  const text = body.replace(/\{\s*code\s*\}/gi, () => v.code) + (foot ? '\n\n' + foot : '');
  return { subject, html, text };
}
/* Who an email is from and where its replies go (EVERY EMAIL IN MESSAGES,
   2026-11-17): Settings, Messages: Reply-to mailboxes, a company mailbox
   for each section (`mail_senders`, `mail_boxes`), never a colleague's own
   address. Read as the service role; a database that cannot answer sends
   from portal@ on the profile's sending domain, under its trading name,
   replying to the general mailbox (the profile's `email`). */
async function rpcAsService(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const url = Deno.env.get('SUPABASE_URL'), key = secretKey();
  if (!url || !key) return null;
  const res = await fetch(url + '/rest/v1/rpc/' + fn, {
    method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  return res.ok ? await res.json().catch(() => null) : null;
}
export async function sender(key: string): Promise<{ from: string; reply_to: string }> {
  try {
    const d = await rpcAsService('mail_sender', { p_key: key }) as Record<string, string> | null;
    if (d && d.from && d.reply_to) return { from: d.from, reply_to: d.reply_to };
  } catch (_e) { /* the fallback below */ }
  const a = await agencyProfile();
  return { from: (a.trading_name || '') + ' <portal@' + (a.sender_domain || '') + '>', reply_to: a.email || '' };
}
/* An email no other log keeps, filed for Messages' Email log once Resend
   has answered (`system_email_file`). Never a code or a sign-in link's
   words. A filing that fails never fails the send. */
export async function fileSent(row: Record<string, unknown>): Promise<void> {
  try { await rpcAsService('system_email_file', { p: row }); } catch (_e) { /* the email has gone either way */ }
}
/* The email the caller signed in with, from their token (already checked
   by the database's own reads before any email is sent). */
export function callerEmail(auth: string): string {
  try {
    const part = (auth.replace(/^Bearer\s+/i, '').split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/');
    return String(JSON.parse(atob(part + '==='.slice((part.length + 3) % 4))).email || '');
  } catch (_e) { return ''; }
}
/* The caller's login id, from their token (already checked by the
   database's own reads before anything is queued). */
export function callerId(auth: string): string {
  try {
    const part = (auth.replace(/^Bearer\s+/i, '').split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/');
    return String(JSON.parse(atob(part + '==='.slice((part.length + 3) % 4))).sub || '');
  } catch (_e) { return ''; }
}
/* Undo send (2026-11-28): an email a colleague sends is queued, built
   whole, and goes once `send_undo_seconds` pass (`mail_queue_put`, the
   service role's), its row reading Queued until supplier-mail's drain
   sends it and closes it through the sender's own close. Answers
   { source, id, seconds, send_at }, or null where the queue could not take
   it, and the sender then sends at once as before. */
export async function queue(p: { source: string; log_id: string; msg: Record<string, unknown>; idem: string;
  to_name?: string; what?: string; close?: Record<string, unknown>; by?: string }): Promise<Record<string, unknown> | null> {
  try {
    const d = await rpcAsService('mail_queue_put', { p }) as Record<string, unknown> | null;
    if (d && d.ok) return { source: d.source, id: d.id, seconds: d.seconds, send_at: d.send_at };
  } catch (_e) { /* sent at once below */ }
  return null;
}
