/*
 * team-mail (TEAM EMAIL REMINDERS, 2026-12-05;
 * 2026-12-05-team-email-reminders.sql): the emails that tell a colleague
 * what waits on them, for one who does not open the portal or has no
 * phone notifications on.
 *
 * What waits is found by the database as plain data (`team_mail_detect`,
 * queued by `team_mail_due` on its schedule), never here. This function
 * claims the queue (`team_mail_claim`: the words filled from Settings,
 * Templates, Emails, Team email templates), draws each email in the one
 * layout (`_shared/mail.ts`), sends it from the team's sender, files it in
 * Messages (`system_emails` kinds `team_digest`, `team_urgent`) and closes
 * it (`team_mail_done`). An email Resend may have taken is never sent again
 * by itself.
 *
 *   POST { action: 'drain' }   the database's wake alone (`x-adspace-wake`,
 *                              `wake_secret_ok`; anyone else 401)
 *
 * The daily email lists each item on one line with Open, under its group;
 * its one button opens the Dashboard. The urgent email is one item, its
 * button opening it.
 *
 * Secrets: RESEND_API_KEY, plus the platform's SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY. Deploy with Verify JWT off.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { layout, button, resend, sender, fileSent, esc, INK, SOFT, FONT, RULE } from '../_shared/mail.ts';
import { agencyProfile, portalUrl } from '../_shared/agency.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
const ok = (b: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

/* Each group's heading, in the order the email reads them. */
const GROUPS: [string, string][] = [['ack', 'To acknowledge'], ['approve', 'To approve'], ['task', 'Tasks'],
  ['client', 'Clients'], ['notice', 'Unread notifications']];
/* Red words for a late item and blue for Open, the console's own (--err, --action-ink). */
const LATE = '#b3261e', LINK = '#0066cc', ROW = RULE;

type Item = { key: string; group: string; title: string; note?: string; late?: boolean; url?: string };
type Row = { id: string; kind: 'digest' | 'urgent'; items: Item[]; to: string; to_name: string;
  subject: string; body: string; button: string; url: string };

/* An address in the console, on the portal's own domain; nothing else. */
function href(base: string, url: string | undefined): string {
  const u = String(url || '');
  return base && /^\/admin\/[^\s"'<>]*$/.test(u) ? base + u : base + '/admin/';
}

/* The daily email's list: a group's heading, then each item on one line
   with its note under it and Open at its right. */
function list(items: Item[], base: string): string {
  return GROUPS.map(([g, word]) => {
    const rows = items.filter((i) => i.group === g);
    if (!rows.length) return '';
    return '<p class="mu" style="margin:24px 0 4px;font-size:13px;line-height:1.5;font-weight:600;color:' + SOFT + ';">' + esc(word) + '</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">' +
      rows.map((i, n) => '<tr><td class="tx" style="padding:9px 12px 9px 0;' + (n < rows.length - 1 ? 'border-bottom:1px solid ' + ROW + ';' : '') +
        'font-family:' + FONT + ';font-size:15px;line-height:1.45;color:' + INK + ';">' + esc(i.title) +
        (i.note ? '<br><span style="font-size:13px;color:' + (i.late ? LATE : SOFT) + ';">' + esc(i.note) + '</span>' : '') + '</td>' +
        '<td align="right" valign="top" style="padding:9px 0;white-space:nowrap;' + (n < rows.length - 1 ? 'border-bottom:1px solid ' + ROW + ';' : '') + '">' +
        '<a href="' + esc(href(base, i.url)) + '" style="font-family:' + FONT + ';font-size:15px;line-height:1.45;font-weight:600;color:' + LINK + ';text-decoration:none;">Open</a></td></tr>').join('') +
      '</table>';
  }).join('');
}

function listText(items: Item[], base: string): string {
  return GROUPS.map(([g, word]) => {
    const rows = items.filter((i) => i.group === g);
    return rows.length ? word + '\n' + rows.map((i) => '- ' + i.title + (i.note ? ' (' + i.note + ')' : '') + ': ' + href(base, i.url)).join('\n') : '';
  }).filter(Boolean).join('\n\n');
}

// deno-lint-ignore no-explicit-any
async function send(svc: any, r: Row, base: string, who: { from: string; reply_to: string }): Promise<void> {
  const LIST = /\{\s*list\s*\}/i;
  const items = Array.isArray(r.items) ? r.items : [];
  const go = href(base, r.url);
  let html: string, text: string;
  if (r.kind === 'digest') {
    const block = list(items, base) + button({ label: r.button, url: go, margin: '28px 0 0' });
    html = await layout({ heading: r.subject, preheader: r.subject, body: r.body.replace(LIST, '{invoices}'), block });
    text = r.body.replace(LIST, listText(items, base)) + '\n\n' + r.button + ': ' + go;
  } else {
    html = await layout({ heading: r.subject, preheader: r.subject, body: r.body, block: button({ label: r.button, url: go, margin: '8px 0 0' }) });
    text = r.body + '\n\n' + r.button + ': ' + go;
  }
  const msg = { from: who.from, to: [r.to], reply_to: who.reply_to, subject: r.subject, html, text };
  const { status, provider, error } = await resend(msg, 'team-mail-' + r.id, secret('RESEND_API_KEY'));
  await fileSent({ kind: r.kind === 'digest' ? 'team_digest' : 'team_urgent', to: r.to, to_name: r.to_name,
    subject: r.subject, body: text, status, provider, error });
  await svc.rpc('team_mail_done', { p_id: r.id, p_status: status, p_error: error });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok({ error: 'method' }, 405);
  const body = await req.json().catch(() => ({}));
  if (!body || body.action !== 'drain') return ok({ error: 'bad-request' }, 400);
  const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const wake = await svc.rpc('wake_secret_ok', { p_given: req.headers.get('x-adspace-wake') || '' });
  if (wake.error || wake.data !== true) return ok({ error: 'denied' }, 401);
  if (!secret('RESEND_API_KEY')) return ok({ error: 'not-set-up' }, 200);
  const base = portalUrl(await agencyProfile());
  if (!base) return ok({ error: 'not-set-up' }, 200);
  const who = await sender('team');
  let sent = 0;
  for (let round = 0; round < 20; round++) {
    const c = await svc.rpc('team_mail_claim');
    const rows = (c.error ? [] : c.data || []) as Row[];
    if (!rows.length) break;
    for (const r of rows) {
      if (!r.to) { await svc.rpc('team_mail_done', { p_id: r.id, p_status: 'failed', p_error: 'no address' }); continue; }
      try { await send(svc, r, base, who); sent++; }
      catch (e) {
        console.error('team-mail: not sent', String((e as Error).message || e));
        await svc.rpc('team_mail_done', { p_id: r.id, p_status: 'failed', p_error: 'not sent: ' + String((e as Error).message || e) });
      }
    }
  }
  return ok({ ok: true, sent });
});
