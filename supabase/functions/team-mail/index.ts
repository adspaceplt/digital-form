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
 * the secret key (`_shared/keys.ts`). Deploy with Verify JWT off.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { resend, sender, fileSent } from '../_shared/mail.ts';
import { renderMail, TEAM_GROUPS as GROUPS, teamHref as href } from '../_shared/mailrender.ts';
import { agencyProfile, portalUrl } from '../_shared/agency.ts';
import { secretKey } from '../_shared/keys.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
const ok = (b: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

type Item = { key: string; group: string; title: string; note?: string; late?: boolean; url?: string };
type Row = { id: string; kind: 'digest' | 'urgent'; items: Item[]; to: string; to_name: string;
  subject: string; body: string; button: string; url: string };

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
  const { html } = await renderMail('team', r.kind, { subject: r.subject, body: r.body, button: r.button }, { items, base, url: r.url });
  const text = r.kind === 'digest' ? r.body.replace(LIST, listText(items, base)) + '\n\n' + r.button + ': ' + go : r.body + '\n\n' + r.button + ': ' + go;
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
  const svc = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());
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
