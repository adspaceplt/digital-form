/*
 * The portal's one renderer of each email (ONE EMAIL RENDERER, 2026-12-06):
 * what every family's email holds besides its words (its heading, its
 * table, list or button, the quiet line, the fine print), built once here
 * and drawn in the one layout (`_shared/mail.ts`). Every sender calls it,
 * and so does `mail-preview`, which Settings, Templates, Emails and every
 * send sheet show, so a preview is the email as it goes (QR, 2026-12-06:
 * Settings drew a copy of its own, without the invoice table or the button).
 *
 *   renderMail(family, kind, words, data) → { heading, html }
 *     family   invoice, supplier, client, free, feedback, quote, pos,
 *              docsign, team, creator, candidate
 *     words    the subject, the message and the template's other texts,
 *              their fields already filled
 *     data     what the block is built from (an invoice's lines, a link,
 *              a colleague's items)
 *   candidateLook(kind, title, doc) → { heading, label }
 *   invoiceTable(lines, portal)     the invoices as the email's table
 *   headingOf(subject)              the subject without "· {agency}"
 */
import { layout, button, esc, FONT, INK, SOFT, RULE, verifyUrl } from './mail.ts';
import { agencyProfile, portalUrl, homeCode, homeSign } from './agency.ts';

export type Words = { subject?: string; body?: string; foot?: string; button?: string; legal?: string; disclaimer?: string };
// deno-lint-ignore no-explicit-any
export type Data = Record<string, any>;

/* The subject as a heading: without a closing "· {agency}". */
export async function headingOf(subject: unknown): Promise<string> {
  const n = String((await agencyProfile()).trading_name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const s = String(subject || '');
  return (n ? s.replace(new RegExp('\\s*[·|-]\\s*' + n + '\\s*$', 'i'), '') : s).trim();
}

// ---- Invoices -------------------------------------------------------------
const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/* The home currency reads its sign, the profile's (release 4, B2c); SGD
   reads S$, a market; any other its code. */
export const money = (n: number, cur: string) => (cur && cur === homeCode() && homeSign() ? homeSign() + ' ' : cur === 'SGD' ? 'S$ ' : cur + ' ') +
  cents(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
export const day = (d: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? Number(m[3]) + ' ' + MON[Number(m[2]) - 1] + ' ' + m[1] : ''; };
/* The instalments a line covers, first to last: "Instalment 2 of 3", or
   "Instalments 1 to 2 of 3" where several have passed (review 2026-10-29,
   4: the last one's number stood beside the first one's date). `n` is the
   last, as an open page before this read it. */
// deno-lint-ignore no-explicit-any
export function partWord(p: any): string {
  if (!p || !p.of) return '';
  const from = Number(p.from || p.n), to = Number(p.to || p.n);
  return from === to ? 'Instalment ' + to + ' of ' + p.of : 'Instalments ' + from + ' to ' + to + ' of ' + p.of;
}
/* Where a reminder's View invoices opens: the client portal's Services tab,
   which lists the client's invoices. */
export const servicesUrl = async () => portalUrl(await agencyProfile()) + '/client/?tab=services';
/* The invoices as the email's table (redrawn 2026-11-29, the user's
   approved mock-up): hairline rows, Invoice, Due and Amount due, built
   from Bukku's figures read at the send, never from a page. A reminder
   carries one View invoices button to the client portal's Services, where
   every invoice is; an invoice email one View PDF button for one invoice,
   else each row its own View PDF. Totals are kept per currency. */
// deno-lint-ignore no-explicit-any
export function invoiceTable(lines: any[], portal?: string): string {
  const cell = 'padding:12px 0;border-top:1px solid #e0e0e0;font-size:15px;line-height:1.4;color:#1a1a1a;';
  const head = 'padding:0 0 10px;font-size:13px;font-weight:600;color:#666666;text-align:left;';
  const many = lines.length > 1 && !portal;
  const rows = lines.map((l) => '<tr class="rw"><td style="' + cell + '">' + esc(l.number) +
      (l.part ? '<br><span style="font-size:13px;color:#666666;">' + esc(partWord(l.part)) + '</span>' : '') + '</td>' +
    '<td class="hide-sm" style="' + cell + 'white-space:nowrap;">' + esc(day(l.due)) + '</td>' +
    '<td style="' + cell + 'text-align:right;white-space:nowrap;">' + esc(money(l.amount, l.currency)) + '</td>' +
    (many ? '<td style="' + cell + 'padding-left:16px;text-align:right;white-space:nowrap;">' +
      (l.link ? '<a href="' + esc(l.link) + '" style="color:#0066cc;text-decoration:none;font-weight:500;font-size:14px;">View PDF</a>' : '') + '</td>' : '') +
    '</tr>').join('');
  const byCur: Record<string, number> = {};
  for (const l of lines) byCur[l.currency] = cents((byCur[l.currency] || 0) + l.amount);
  const tot = Object.keys(byCur).sort().map((c) => money(byCur[c], c)).join('<br>');
  const table = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;font-family:' + FONT + ';">' +
    '<tr class="rw"><th style="' + head + '">Invoice</th><th class="hide-sm" style="' + head + '">Due</th>' +
    '<th style="' + head + 'text-align:right;">Amount due</th>' + (many ? '<th style="' + head + '"></th>' : '') + '</tr>' + rows +
    '<tr class="rw"><td style="' + cell + 'font-weight:700;">Total due</td><td class="hide-sm" style="' + cell + '"></td>' +
    '<td style="' + cell + 'font-weight:700;text-align:right;white-space:nowrap;">' + tot + '</td>' + (many ? '<td style="' + cell + '"></td>' : '') + '</tr></table>';
  const one = portal ? button({ label: 'View invoices', url: portal })
    : !many && lines[0] && lines[0].link ? button({ label: 'View PDF', url: lines[0].link })
    : '';
  return table + one;
}

// ---- A colleague's reminders ------------------------------------------------
/* Each group's heading, in the order the daily email reads them: Urgent
   first (a report not sent by its due day; QR, 2026-12-09). */
export const TEAM_GROUPS: [string, string][] = [['urgent', 'Urgent'], ['ack', 'To acknowledge'], ['approve', 'To approve'], ['task', 'Tasks'],
  ['client', 'Clients'], ['notice', 'Unread notifications']];
/* Red words for a late item and blue for Open, the console's own (--err, --action-ink). */
const LATE = '#b3261e', LINK = '#0066cc', ROW = RULE;
export type Item = { key: string; group: string; title: string; note?: string; late?: boolean; url?: string };
/* An address in the console, on the portal's own domain; nothing else. */
export function teamHref(base: string, url: string | undefined): string {
  const u = String(url || '');
  return base && /^\/admin\/[^\s"'<>]*$/.test(u) ? base + u : base + '/admin/';
}
/* The daily email's list: a group's heading, then each item on one line
   with its note under it and Open at its right. */
export function teamList(items: Item[], base: string): string {
  return TEAM_GROUPS.map(([g, word]) => {
    const rows = items.filter((i) => i.group === g);
    if (!rows.length) return '';
    return '<p class="mu" style="margin:24px 0 4px;font-size:13px;line-height:1.5;font-weight:600;color:' + SOFT + ';">' + esc(word) + '</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">' +
      rows.map((i, n) => '<tr><td class="tx" style="padding:9px 12px 9px 0;' + (n < rows.length - 1 ? 'border-bottom:1px solid ' + ROW + ';' : '') +
        'font-family:' + FONT + ';font-size:15px;line-height:1.45;color:' + INK + ';">' + esc(i.title) +
        (i.note ? '<br><span style="font-size:13px;color:' + (i.late ? LATE : SOFT) + ';">' + esc(i.note) + '</span>' : '') + '</td>' +
        '<td align="right" valign="top" style="padding:9px 0;white-space:nowrap;' + (n < rows.length - 1 ? 'border-bottom:1px solid ' + ROW + ';' : '') + '">' +
        '<a href="' + esc(teamHref(base, i.url)) + '" style="font-family:' + FONT + ';font-size:15px;line-height:1.45;font-weight:600;color:' + LINK + ';text-decoration:none;">Open</a></td></tr>').join('') +
      '</table>';
  }).join('');
}

// ---- A creator's emails ----------------------------------------------------
/* The creator's own page as the one button, by the email's purpose. */
export const CREATOR_ACTIONS: Record<string, string> = { posted: 'View booking', paid: 'View payment' };

// ---- A candidate's emails ---------------------------------------------------
/* Each candidate email's heading and its one button, by its kind. */
export function candidateLook(kind: string, title: string, doc: string): { heading: string; label: string } {
  const heading = ({
    doc: 'Your ' + title, expired: title + ' expired', confirmed: title + ' confirmed', cancelled: 'Interview cancelled',
    held: 'Thank you for your interview', moved: 'Decision date changed', pool: 'Your application', not: 'Your application', missed: 'Interview missed',
    invite: 'Interview invitation', confirm: 'Interview confirmed', rescheduled: 'Interview time changed',
    screen: 'Voice screening', screen_reminder: 'Voice screening reminder', screen_expired: 'Voice screening expired'
  } as Record<string, string>)[String(kind)] || 'Your application';
  const label = kind === 'doc' ? (doc === 'contract' ? 'View contract' : 'View offer')
    : kind === 'invite' ? 'Choose a time'
    : kind === 'screen' || kind === 'screen_reminder' ? 'Start screening'
    : kind === 'expired' || kind === 'screen_expired' || kind === 'cancelled' || kind === 'not' || kind === 'missed' ? ''
    : 'View your application';
  return { heading, label };
}

// ---- The one renderer -------------------------------------------------------
export async function renderMail(family: string, kind: string, w: Words, d: Data = {}): Promise<{ heading: string; html: string }> {
  const subject = String(w.subject || ''), body = String(w.body || '');
  const url = String(d.url || '');
  let heading = subject, html = '';
  if (family === 'invoice') {
    const deliver = kind === 'invoice';
    heading = subject.split(/\s+·\s+/)[0].trim() || (deliver ? 'Invoice' : 'Payment reminder');
    html = await layout({ heading, body, preheader: subject, block: invoiceTable(d.lines || [], deliver ? undefined : (d.portal || await servicesUrl())),
      fine: [String(w.legal || ''), String(w.disclaimer || '')] });
  } else if (family === 'supplier') {
    heading = (await headingOf(subject)) ||
      (kind === 'approved' ? 'Supplier registration approved' : kind === 'request' ? 'Supplier details requested' : String((d.doc && d.doc.kind) || 'Document'));
    html = await layout({ heading, body, block: kind === 'request' && url ? button({ label: 'Provide details', url }) : undefined,
      foot: d.doc ? 'Verify this document at ' + (await verifyUrl()) + '.' : '', preheader: subject });
  } else if (family === 'client') {
    heading = (await headingOf(subject)) || String(d.doc_title || 'Document');
    html = await layout({ heading, body, block: kind === 'quotation' && url ? button({ label: 'View quotation', url }) : undefined,
      foot: kind === 'quotation' ? '' : 'Verify this document at ' + (await verifyUrl()) + '.', preheader: subject });
  } else if (family === 'free') {
    html = await layout({ heading, body, preheader: subject });
  } else if (family === 'feedback') {
    heading = await headingOf(subject);
    html = await layout({ heading, body: body + '\n\n{invoices}', block: button({ label: String(w.button || ''), url }), preheader: subject });
  } else if (family === 'quote') {
    heading = await headingOf(subject);
    html = await layout({ heading, body, block: button({ label: String(w.button || ''), url }), preheader: subject });
  } else if (family === 'pos') {
    html = await layout({ heading, body, preheader: subject,
      block: kind === 'link' ? button({ label: String(w.button || 'Pay now'), url }) : undefined });
  } else if (family === 'docsign') {
    html = await layout({ heading, body, preheader: subject, block: button({ label: String(w.button || ''), url }) });
  } else if (family === 'team') {
    const base = String(d.base || ''), go = teamHref(base, url);
    html = kind === 'digest'
      ? await layout({ heading, preheader: subject, body: body.replace(/\{\s*list\s*\}/i, '{invoices}'),
        block: teamList(d.items || [], base) + button({ label: String(w.button || ''), url: go, margin: '28px 0 0' }) })
      : await layout({ heading, preheader: subject, body, block: button({ label: String(w.button || ''), url: go, margin: '8px 0 0' }) });
  } else if (family === 'creator') {
    const act = d.label && url ? { label: String(d.label), url } : null;
    html = act ? await layout({ heading, body: body + '\n\n{invoices}', block: button(act) }) : await layout({ heading, body });
  } else if (family === 'candidate') {
    const look = candidateLook(kind, String(d.title || ''), String(d.doc || ''));
    heading = look.heading;
    html = await layout({ heading, body, preheader: subject,
      block: look.label ? button({ label: look.label, url, margin: '8px 0 24px' }) : undefined });
  } else {
    throw new Error('unknown email family: ' + family);
  }
  return { heading, html };
}
