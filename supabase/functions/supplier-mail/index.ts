/*
 * supplier-mail — emails a supplier from its record, sent by hand through
 * Resend (2026-10-18; 2026-10-18-supplier-emails.sql).
 *
 *   POST { supplier, purpose, document, cc, subject, body, again, pdf,
 *          filename }      a colleague at Suppliers Work, from the Send
 *                          email sheet. Who it goes to, the fields filled
 *                          into the words and the document are the
 *                          database's answer as the colleague
 *                          (`supplier_email_begin`, which files the send
 *                          before it goes and refuses `recent` unless
 *                          `again`), never the page's. A document's PDF is
 *                          the page's drawing, and must be a PDF naming the
 *                          document's own reference. The send is closed
 *                          (`supplier_email_done`) as sent, failed, or not
 *                          confirmed where Resend's answer never came.
 *   POST from Resend       its webhook (svix-id, svix-timestamp and
 *                          svix-signature headers): the body is believed
 *                          only with its signature, keyed by
 *                          RESEND_WEBHOOK_SECRET, and no older than five
 *                          minutes; delivered, opened, bounced and
 *                          complained reach `supplier_email_status` with the
 *                          service role, which alone may call it.
 *
 *   POST { client: true, kind, ref, contact, cc, subject, body, again, pdf,
 *          filename }      a client's quotation, Letter of Offer or client
 *                          letter (2026-10-31,
 *                          2026-10-31-client-document-emails.sql), from the
 *                          Send by email sheet: the record's part at Work
 *                          and the client in scope. The recipient, the copy
 *                          and the reply-to (the colleague who sends) are
 *                          `client_email_begin`'s answer; the PDF is the
 *                          page's drawing and must name the record's own
 *                          reference. From the clients' sender.
 *
 *   POST { feedback: true, client, kind }
 *                          a client's feedback request (2026-11-24, FEEDBACK
 *                          SENT BY EMAIL): `feedback_mail_begin` makes the
 *                          request and its words (the primary contact's
 *                          language), the link /feedback/?k= on PORTAL_URL is
 *                          the email's one button; from the clients' sender.
 *   POST { quoteAsk: true, quotation }
 *                          the details a website request lacks, asked of the
 *                          prospect (2026-11-27, QUOTE DETAILS ASKED):
 *                          `quote_details_mail_begin` files a client email in
 *                          the prospect's language, its one button their own
 *                          /quote/?q= link; `client_email_done` closes it.
 *   POST { manual: true, audience, client, supplier, template, to, ccs,
 *          subject, body, key, file }
 *                          a New email from Messages, Email (2026-11-04,
 *                          2026-11-04-new-email.sql) at Messages Work: To and
 *                          Copy a client's or a supplier's own addresses, or
 *                          one typed (`other`); `email_new_begin` holds them,
 *                          fills the words and files it before it goes, one
 *                          key a sheet. A file is optional, 10 MB at most, of
 *                          the kinds ATTACH names, a PDF that is a PDF. From
 *                          the clients' sender, a supplier's the suppliers';
 *                          replies to the colleague who sends.
 *
 *   POST { …any of the above, preview: true }
 *                          the email as it will go, before Send (PREVIEW
 *                          BEFORE SEND, 2026-12-06): the same checks, words
 *                          and renderer as the send, read through the
 *                          read-only prepares (`supplier_email_prepare`,
 *                          `client_email_prepare`, `email_new_prepare`,
 *                          `feedback_mail_words`, `quote_details_words`)
 *                          and `email_words`; nothing is filed, queued or
 *                          sent. → { ok, preview: { subject, to, cc, html } }.
 *                          A link made at the send (a feedback request's
 *                          key, a quotation's copied link) is drawn
 *                          without its key.
 *
 * The email is the portal's one layout (_shared/mail.ts, the sign-in
 * emails' white card on the light grey page, docs/SIGN-IN-EMAILS.md): the subject as its heading,
 * then the message the colleague wrote in the Send email sheet, word for
 * word as plain paragraphs, escaped; nothing else is added but a document's
 * verify line (the user, 2026-10-27: one content box, sent as it was typed). From the suppliers' sender,
 * replying to its company mailbox (EVERY EMAIL IN MESSAGES: Settings, Messages: Reply-to mailboxes).
 *
 * Secrets: RESEND_API_KEY, RESEND_WEBHOOK_SECRET (the webhook's signing
 *          secret, whsec_…), plus the
 *          platform's SUPABASE_URL, SUPABASE_ANON_KEY and
 *          SUPABASE_SERVICE_ROLE_KEY. docs/SUPPLIER-EMAIL-SETUP.md.
 *
 * Verify JWT is off: Resend calls with no session. A refusal the person can
 * act on answers 200 with { error }.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { pdfFrom, namesRef } from '../_shared/pdfref.ts';
import { cors, json } from '../_shared/cors.ts';
import { moduleOff } from '../_shared/module.ts';
import { resend, sender, queue } from '../_shared/mail.ts';
import { renderMail } from '../_shared/mailrender.ts';
import { agencyProfile, portalUrl } from '../_shared/agency.ts';
import { callerPlace } from '../_shared/caller.ts';

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }
/* Who each email is from and where its replies go (EVERY EMAIL IN
   MESSAGES, 2026-11-17): the suppliers' and the clients' senders, each
   replying to its company mailbox, never a colleague's own address. */
// ---- The document's PDF, as wa-send reads a letter's ----------------------
function b64Of(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---- Resend's webhook -------------------------------------------------------
/* Svix's signature: `v1,` and the base64 HMAC-SHA256 of `id.timestamp.body`,
   keyed by the secret after its `whsec_`. Any of the signatures given may
   match; the time must be within five minutes. */
async function svixOk(raw: string, id: string, ts: string, sigs: string): Promise<boolean> {
  const s = secret('RESEND_WEBHOOK_SECRET');
  if (!s || !id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false;
  let keyBytes: Uint8Array;
  try { keyBytes = Uint8Array.from(atob(s.replace(/^whsec_/, '')), (c) => c.charCodeAt(0)); } catch { return false; }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id + '.' + ts + '.' + raw)));
  const want = b64Of(mac);
  return sigs.split(' ').some((x) => {
    const g = x.split(',')[1] || '';
    if (g.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ g.charCodeAt(i);
    return diff === 0;
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);

  const svixId = req.headers.get('svix-id');
  if (svixId) {
    const raw = await req.text();
    if (!(await svixOk(raw, svixId, req.headers.get('svix-timestamp') || '', req.headers.get('svix-signature') || ''))) {
      return new Response('Forbidden', { status: 403 });
    }
    let ev: Record<string, any> = {};
    try { ev = JSON.parse(raw); } catch { return new Response('ok', { status: 200 }); }
    const emailId = String((ev.data || {}).email_id || '');
    if (emailId) {
      const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const at = String(ev.created_at || new Date().toISOString());
      const r = await svc.rpc('supplier_email_status', { p_provider: emailId, p_event: String(ev.type || ''), p_at: at });
      /* A status the database could not take is answered 500, so Resend
         sends it again (audit 2026-11-04, 3), as wa-hook does Meta's. */
      if (r.error) { console.error('supplier-mail: status not recorded', r.error.message); return new Response('retry', { status: 500 }); }
      /* A status can arrive before its sender has closed the email (the
         provider id is kept only then): asked again for ten minutes, so the
         webhook's retry finds it; an email no log holds is let go after
         that (audit 2026-11-04). */
      const fresh = Date.now() - new Date(at).getTime() < 10 * 60 * 1000;
      if (!r.error && (r.data || {}).error === 'not-found' && fresh) return new Response('retry', { status: 503 });
    }
    return new Response('ok', { status: 200 });
  }

  if (!secret('RESEND_API_KEY')) return json({ error: 'mail-not-set-up' }, 200, origin);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  if (body.action === 'drain') return drain(req, origin);
  /* Each email belongs to one module: a new email Messages', a client's
     letter or feedback request Clients', a quotation's question Services',
     every other a supplier's (the queue's drain and Resend's statuses keep
     working whatever is off). */
  const mod = body.manual === true ? 'whatsapp' : body.client === true || body.feedback === true ? 'clients'
    : body.quoteAsk === true ? 'services' : 'suppliers';
  if (await moduleOff(mod)) return json({ error: 'module-off' }, 200, origin);
  const uuid = /^[0-9a-f-]{36}$/i;
  if (body.manual === true) return manualMail(req, body, origin, uuid);
  if (body.client === true) return clientMail(req, body, origin, uuid);
  if (body.feedback === true) return feedbackMail(req, body, origin, uuid);
  if (body.quoteAsk === true) return quoteAskMail(req, body, origin, uuid);
  const supplier = String(body.supplier || ''), purpose = String(body.purpose || '');
  const document = body.document ? String(body.document) : null;
  if (!uuid.test(supplier) || (document && !uuid.test(document)) || !['approved', 'document', 'request'].includes(purpose)) {
    return json({ error: 'bad-request' }, 400, origin);
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });

  if (body.preview === true) {
    const prep = await db.rpc('supplier_email_prepare', { p_supplier: supplier, p_purpose: purpose, p_document: document });
    if (prep.error) return json({ error: 'needs-update' }, 200, origin);
    const p = (prep.data || {}) as Record<string, any>;
    if (p.error) return json({ error: p.error }, 200, origin);
    const w = await words(db, body, p.values);
    if ('error' in w) return json(w, 200, origin);
    const formUrl = purpose === 'request' && p.key ? (await PORTAL()) + '/supplier/?k=' + encodeURIComponent(String(p.key)) : '';
    const { html } = await renderMail('supplier', purpose, w, { url: formUrl, doc: (p.document || null) as Record<string, string> | null });
    return json({ ok: true, preview: { subject: w.subject, to: p.to || null, cc: body.cc === true ? p.cc || null : null, html } }, 200, origin);
  }
  /* A document's PDF is read before anything is filed, so a wrong file
     files nothing. */
  let attach: { filename: string; content: string } | null = null;
  if (purpose === 'document') {
    const prep = await db.rpc('supplier_email_prepare', { p_supplier: supplier, p_purpose: purpose, p_document: document });
    if (prep.error) return json({ error: 'needs-update' }, 200, origin);
    const p = (prep.data || {}) as Record<string, any>;
    if (p.error) return json({ error: p.error }, 200, origin);
    const bytes = pdfFrom(String(body.pdf || ''));
    if (!bytes || !(await namesRef(bytes, String((p.document || {}).serial || '')))) return json({ error: 'bad-file' }, 200, origin);
    const filename = String(body.filename || 'Document.pdf').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 200);
    attach = { filename: /\.pdf$/i.test(filename) ? filename : filename + '.pdf', content: b64Of(bytes) };
  }

  const begun = await db.rpc('supplier_email_begin', { p_supplier: supplier, p_purpose: purpose, p_document: document,
    p_cc: body.cc === true, p_subject: String(body.subject || ''), p_body: String(body.body || ''), p_again: body.again === true });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = (begun.data || {}) as Record<string, any>;
  if (b.error) return json(b, 200, origin);

  const doc = (b.document || null) as Record<string, string> | null;
  /* A details request carries its form's own link as the one button
     (SUPPLIER DETAILS REQUEST, 2026-11-29), the key the database answered. */
  const formUrl = purpose === 'request' && b.key ? (await PORTAL()) + '/supplier/?k=' + encodeURIComponent(String(b.key)) : '';
  const { html } = await renderMail('supplier', purpose, { subject: String(b.subject || ''), body: String(b.body || '') }, { url: formUrl, doc });
  const who = await sender('suppliers');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String((b.to || {}).email || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text: String(b.body || '') + (formUrl ? '\n\n' + formUrl : '')
  };
  if (b.cc) msg.cc = [String(b.cc)];
  if (attach) msg.attachments = [attach];

  const q = await queue({ source: 'supplier', log_id: String(b.id), msg, idem: String(b.id), to_name: String((b.to || {}).name || ''), what: doc ? String(doc.kind || 'Document') + ' ' + String(doc.serial || '') : purpose === 'request' ? 'Supplier details request' : 'Supplier approved' });
  if (q) return json({ ok: true, id: b.id, queued: q }, 200, origin);
  const { status, provider, error } = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await db.rpc('supplier_email_done', { p_id: b.id, p_status: status, p_provider: provider || null, p_error: error || null });
  if (done.error) console.error('supplier-mail: not closed', done.error.message);
  if (status !== 'sent') console.error('supplier-mail:', status, error);
  return json(status === 'sent' ? { ok: true, id: b.id } : { error: status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
});

/* A preview's words, filled by `email_words` as the begin files them. */
async function words(db: any, body: Record<string, any>, values: unknown): Promise<{ subject: string; body: string } | { error: string }> {
  const r = await db.rpc('email_words', { p_subject: String(body.subject || ''), p_body: String(body.body || ''), p_values: values || {} });
  if (r.error) return { error: 'needs-update' };
  const d = (r.data || {}) as Record<string, any>;
  if (d.error) return { error: String(d.error) };
  return { subject: String(d.subject || ''), body: String(d.body || '') };
}

/* The caller's address for a function that records it (quotation_link
   keeps where a colleague copied a link): the Cloudflare address beside
   the relay secret, as media-pass, sign-upload and sign-download ask. */
async function callerHeaders(req: Request, admin: any): Promise<Record<string, string>> {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  if (!/^[0-9A-Fa-f.:]{3,45}$/.test(ip)) return {};
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
  return data && data.value ? { 'x-adspace-ip': ip, 'x-adspace-relay': String(data.value) } : {};
}

/* A client's quotation, Letter of Offer or client letter, emailed by hand
   (2026-10-31): the PDF read and checked before anything is filed, then
   filed, sent and closed as the supplier's email is. */
async function clientMail(req: Request, body: Record<string, any>, origin: string | null, uuid: RegExp): Promise<Response> {
  const kind = String(body.kind || ''), ref = String(body.ref || '');
  const contact = body.contact ? String(body.contact) : null;
  if (!['quotation', 'offer', 'letter'].includes(kind) || !uuid.test(ref) || (contact && !uuid.test(contact))) {
    return json({ error: 'bad-request' }, 400, origin);
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
  const prep = await db.rpc('client_email_prepare', { p_kind: kind, p_ref: ref, p_contact: contact });
  if (prep.error) return json({ error: 'needs-update' }, 200, origin);
  const p = (prep.data || {}) as Record<string, any>;
  if (p.error) return json({ error: p.error }, 200, origin);
  if (body.preview === true) {
    const w = await words(db, body, p.values);
    if ('error' in w) return json(w, 200, origin);
    const to = (p.contacts || []).filter((k: Record<string, string>) => k.id === contact)[0] || p.to || null;
    const { html } = await renderMail('client', kind, w, { url: kind === 'quotation' ? (await PORTAL()) + '/quote/' : '', doc_title: (p.document || {}).title });
    return json({ ok: true, preview: { subject: w.subject, to, cc: body.cc === true ? p.cc || null : null, html } }, 200, origin);
  }
  const bytes = pdfFrom(String(body.pdf || ''));
  if (!bytes || !(await namesRef(bytes, String((p.document || {}).serial || '')))) return json({ error: 'bad-file' }, 200, origin);
  const filename = String(body.filename || 'Document.pdf').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 200);
  const attach = { filename: /\.pdf$/i.test(filename) ? filename : filename + '.pdf', content: b64Of(bytes) };

  const begun = await db.rpc('client_email_begin', { p_kind: kind, p_ref: ref, p_contact: contact, p_cc: body.cc === true,
    p_subject: String(body.subject || ''), p_body: String(body.body || ''), p_again: body.again === true });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = (begun.data || {}) as Record<string, any>;
  if (b.error) return json(b, 200, origin);

  const doc = (b.document || {}) as Record<string, string>;
  /* A quotation's email opens the quotation's own page, where it is read
     and signed (2026-11-29): its link as the sender's copy would give it,
     asked as the sender; where it cannot be had, the email goes without. */
  let quoteUrl = '';
  if (kind === 'quotation') {
    const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const asker = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerHeaders(req, svc)), ...(await callerPlace(req)) } } });
    const link = await asker.rpc('quotation_link', { p_id: ref });
    const key = link.error ? '' : String(((link.data || {}) as Record<string, unknown>).key || '');
    if (key) quoteUrl = (await PORTAL()) + '/quote/?q=' + encodeURIComponent(key);
  }
  const { html } = await renderMail('client', kind, { subject: String(b.subject || ''), body: String(b.body || '') }, { url: quoteUrl, doc_title: doc.title });
  const who = await sender('clients');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String((b.to || {}).email || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text: String(b.body || '') + (quoteUrl ? '\n\n' + quoteUrl : ''), attachments: [attach]
  };
  if (b.cc) msg.cc = [String(b.cc)];

  const q = await queue({ source: 'client', log_id: String(b.id), msg, idem: String(b.id), to_name: String((b.to || {}).name || ''), what: ({ quotation: 'Quotation', offer: 'Letter of Offer', letter: 'Client letter' } as Record<string, string>)[kind] + ' ' + String(doc.serial || doc.reference || '') });
  if (q) return json({ ok: true, id: b.id, queued: q }, 200, origin);
  const { status, provider, error } = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await db.rpc('client_email_done', { p_id: b.id, p_status: status, p_provider: provider || null, p_error: error || null });
  if (done.error) console.error('supplier-mail: client email not closed', done.error.message);
  if (status !== 'sent') console.error('supplier-mail:', status, error);
  return json(status === 'sent' ? { ok: true, id: b.id } : { error: status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
}

/* A New email (2026-11-04): the file read and checked before anything is
   filed, then filed, sent and closed as a client's document email is. */
const ATTACH: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv'
};
const ATTACH_MAX = 10 * 1024 * 1024;
export function fileOf(f: unknown): { filename: string; content: string } | 'bad-file' | 'too-big' | null {
  if (!f || typeof f !== 'object') return null;
  const o = f as Record<string, unknown>;
  const name = String(o.name || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const ext = ((name.match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
  if (!name || !ATTACH[ext]) return 'bad-file';
  const data = String(o.data || '');
  if (data.length > Math.ceil(ATTACH_MAX / 3) * 4 + 4) return 'too-big';
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); } catch { return 'bad-file'; }
  if (!bytes.length) return 'bad-file';
  if (bytes.length > ATTACH_MAX) return 'too-big';
  if (ext === 'pdf' && !(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return 'bad-file';
  return { filename: name, content: b64Of(bytes) };
}
async function manualMail(req: Request, body: Record<string, any>, origin: string | null, uuid: RegExp): Promise<Response> {
  const audience = String(body.audience || '');
  const client = body.client ? String(body.client) : null, supplier = body.supplier ? String(body.supplier) : null;
  const template = body.template ? String(body.template) : null;
  if (!['client', 'supplier', 'other'].includes(audience) || (client && !uuid.test(client)) || (supplier && !uuid.test(supplier)) ||
      (template && !uuid.test(template))) {
    return json({ error: 'bad-request' }, 400, origin);
  }
  if (body.preview === true) {
    const pv = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
    const r = await pv.rpc('email_new_prepare', { p_audience: audience, p_client: client, p_supplier: supplier, p_to: String(body.to || ''),
      p_subject: String(body.subject || ''), p_body: String(body.body || '') });
    if (r.error) return json({ error: 'needs-update' }, 200, origin);
    const d = (r.data || {}) as Record<string, any>;
    if (d.error) return json({ error: d.error }, 200, origin);
    const { html } = await renderMail('free', '', { subject: String(d.subject || ''), body: String(d.body || '') });
    return json({ ok: true, preview: { subject: d.subject, to: d.to || null, to_name: d.to_name || null, html } }, 200, origin);
  }
  const file = fileOf(body.file);
  if (file === 'bad-file' || file === 'too-big') return json({ error: file }, 200, origin);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
  const ccs = Array.isArray(body.ccs) ? body.ccs.filter((x: unknown) => typeof x === 'string').slice(0, 6) : [];
  const begun = await db.rpc('email_new_begin', { p_audience: audience, p_client: client, p_supplier: supplier, p_template: template,
    p_to: String(body.to || ''), p_ccs: ccs, p_subject: String(body.subject || ''), p_body: String(body.body || ''),
    p_attachment: file ? file.filename : null, p_idem: String(body.key || '') });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = (begun.data || {}) as Record<string, any>;
  if (b.error) return json(b, 200, origin);
  const { html } = await renderMail('free', '', { subject: String(b.subject || ''), body: String(b.body || '') });
  const who = await sender(audience === 'supplier' ? 'suppliers' : 'clients');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String(b.to || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text: String(b.body || '')
  };
  const cc = Array.isArray(b.cc_list) ? b.cc_list.map(String).filter(Boolean) : [];
  if (cc.length) msg.cc = cc;
  if (file) msg.attachments = [file];
  const q = await queue({ source: 'manual', log_id: String(b.id), msg, idem: String(b.id), to_name: String(b.to_name || ''), what: String(b.subject || '') });
  if (q) return json({ ok: true, id: b.id, queued: q, to: b.to, to_name: b.to_name || null, cc: b.cc || null }, 200, origin);
  const { status, provider, error } = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await db.rpc('email_new_done', { p_id: b.id, p_status: status, p_provider: provider || null, p_error: error || null });
  if (done.error) console.error('supplier-mail: new email not closed', done.error.message);
  if (status !== 'sent') console.error('supplier-mail:', status, error);
  return json(status === 'sent' ? { ok: true, id: b.id, to: b.to, cc: b.cc || null } : { error: status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
}

/* A client's feedback request (2026-11-24): the request made and its words
   filed by the database, the email sent with its link as the one button,
   then closed (a failed send withdraws the request). */
const PORTAL = async () => (Deno.env.get('PORTAL_URL') || portalUrl(await agencyProfile())).replace(/\/+$/, '');
async function feedbackMail(req: Request, body: Record<string, any>, origin: string | null, uuid: RegExp): Promise<Response> {
  const client = String(body.client || ''), kind = String(body.kind || ''), request = String(body.request || '');
  /* An open request emailed (again) on its own link (LINKS STAY ON THE
     RECORD, QR 2026-12-08): the same request, never a new one. */
  if (request) {
    if (!uuid.test(request)) return json({ error: 'bad-request' }, 400, origin);
  } else if (!uuid.test(client) || !['quick', 'review'].includes(kind)) return json({ error: 'bad-request' }, 400, origin);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
  if (request) {
    const ag = await db.rpc('feedback_mail_again', { p_id: request });
    if (ag.error) return json({ error: 'needs-update' }, 200, origin);
    const a = (ag.data || {}) as Record<string, any>;
    if (a.error) return json(a, 200, origin);
    const k = String(a.kind || '');
    const aurl = (await PORTAL()) + '/feedback/?k=' + encodeURIComponent(String(a.key || ''));
    const ar = await renderMail('feedback', k, { subject: String(a.subject || ''), body: String(a.body || ''), button: String(a.button || '') }, { url: aurl });
    const awho = await sender('clients');
    const amsg: Record<string, unknown> = {
      from: awho.from, to: [String(a.to_email || '')], reply_to: awho.reply_to,
      subject: String(a.subject || ''), html: ar.html, text: String(a.body || '') + '\n\n' + aurl
    };
    /* Each send its own key: the queue never takes a second send of one
       request for the first. */
    const aidem = String(a.id) + ':' + Date.now();
    const aq = await queue({ source: 'feedback', log_id: String(a.id), msg: amsg, idem: aidem, to_name: String(a.to_name || ''), what: k === 'quick' ? 'Service rating' : 'Performance review' });
    if (aq) return json({ ok: true, id: a.id, queued: aq, to: a.to_email, to_name: a.to_name, again: a.again === true }, 200, origin);
    const sent = await resend(amsg, aidem, secret('RESEND_API_KEY'));
    const adone = await db.rpc('feedback_mail_done', { p_id: a.id, p_status: sent.status, p_provider: sent.provider || null, p_error: sent.error || null });
    if (adone.error) console.error('supplier-mail: feedback email not closed', adone.error.message);
    if (sent.status !== 'sent') console.error('supplier-mail:', sent.status, sent.error);
    return json(sent.status === 'sent' ? { ok: true, id: a.id, to: a.to_email, to_name: a.to_name, again: a.again === true }
      : { error: sent.status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
  }
  if (body.preview === true) {
    const r = await db.rpc('feedback_mail_words', { p_client: client, p_kind: kind, p_channel: 'email', p_contact: null, p_key: null });
    if (r.error) return json({ error: 'needs-update' }, 200, origin);
    const d = (r.data || {}) as Record<string, any>;
    if (d.error) return json({ error: d.error }, 200, origin);
    const { html } = await renderMail('feedback', kind, { subject: String(d.subject || ''), body: String(d.body || ''), button: String(d.button || '') },
      { url: (await PORTAL()) + '/feedback/?k=' });
    return json({ ok: true, preview: { subject: d.subject, to: d.to_email || null, to_name: d.to_name || null, html } }, 200, origin);
  }
  const begun = await db.rpc('feedback_mail_begin', { p_client: client, p_kind: kind, p_again: body.again === true });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = (begun.data || {}) as Record<string, any>;
  if (b.error) return json(b, 200, origin);
  const url = (await PORTAL()) + '/feedback/?k=' + encodeURIComponent(String(b.key || ''));
  const { html } = await renderMail('feedback', kind, { subject: String(b.subject || ''), body: String(b.body || ''), button: String(b.button || '') }, { url });
  const who = await sender('clients');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String(b.to_email || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text: String(b.body || '') + '\n\n' + url
  };
  const q = await queue({ source: 'feedback', log_id: String(b.id), msg, idem: String(b.id), to_name: String(b.to_name || ''), what: kind === 'quick' ? 'Service rating' : 'Performance review' });
  if (q) return json({ ok: true, id: b.id, queued: q, to: b.to_email, to_name: b.to_name }, 200, origin);
  const { status, provider, error } = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await db.rpc('feedback_mail_done', { p_id: b.id, p_status: status, p_provider: provider || null, p_error: error || null });
  if (done.error) console.error('supplier-mail: feedback email not closed', done.error.message);
  if (status !== 'sent') console.error('supplier-mail:', status, error);
  return json(status === 'sent' ? { ok: true, id: b.id, to: b.to_email, to_name: b.to_name }
    : { error: status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
}

/* The details a website request lacks, asked of the prospect (2026-11-27):
   the request is asked by `quotation_details_ask` first; this sends the
   email the database files and words, its one button the prospect's own
   link, then closes it as a client email. */
async function quoteAskMail(req: Request, body: Record<string, any>, origin: string | null, uuid: RegExp): Promise<Response> {
  const id = String(body.quotation || '');
  if (!uuid.test(id)) return json({ error: 'bad-request' }, 400, origin);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
  if (body.preview === true) {
    const fields = Array.isArray(body.fields) ? body.fields.filter((x: unknown) => typeof x === 'string').slice(0, 8) : [];
    const r = await db.rpc('quote_details_words', { p_id: id, p_fields: fields, p_note: body.note ? String(body.note) : null, p_due: null, p_channel: 'email' });
    if (r.error) return json({ error: 'needs-update' }, 200, origin);
    const d = (r.data || {}) as Record<string, any>;
    if (d.error) return json({ error: d.error }, 200, origin);
    const { html } = await renderMail('quote', '', { subject: String(d.subject || ''), body: String(d.body || ''), button: String(d.button || '') },
      { url: (await PORTAL()) + '/quote/?q=' + encodeURIComponent(String(d.key || '')) });
    return json({ ok: true, preview: { subject: d.subject, to: d.to_email || null, to_name: d.to_name || null, html } }, 200, origin);
  }
  const begun = await db.rpc('quote_details_mail_begin', { p_id: id });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = (begun.data || {}) as Record<string, any>;
  if (b.error) return json(b, 200, origin);
  const url = (await PORTAL()) + '/quote/?q=' + encodeURIComponent(String(b.key || ''));
  const { html } = await renderMail('quote', '', { subject: String(b.subject || ''), body: String(b.body || ''), button: String(b.button || '') }, { url });
  const who = await sender('clients');
  const msg: Record<string, unknown> = {
    from: who.from, to: [String(b.to_email || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text: String(b.body || '') + '\n\n' + url
  };
  const q = await queue({ source: 'client', log_id: String(b.id), msg, idem: String(b.id), to_name: String(b.to_name || ''), what: 'Details request' });
  if (q) return json({ ok: true, id: b.id, queued: q, to: b.to_email, to_name: b.to_name }, 200, origin);
  const { status, provider, error } = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await db.rpc('client_email_done', { p_id: b.id, p_status: status, p_provider: provider || null, p_error: error || null });
  if (done.error) console.error('supplier-mail: details email not closed', done.error.message);
  if (status !== 'sent') console.error('supplier-mail:', status, error);
  return json(status === 'sent' ? { ok: true, id: b.id, to: b.to_email, to_name: b.to_name }
    : { error: status === 'unknown' ? 'not-confirmed' : 'not-sent' }, 200, origin);
}

/* Undo send's drain (2026-11-28): woken by the database alone
   (`mail_queue_kick`, pg_cron `mail-queue` every minute while an email is
   due) with the wake secret; each due email claimed once
   (`mail_queue_claim`), sent as its sender built it, and closed
   (`mail_queue_close`) through that sender's own close. Never sent again
   by itself; no send starts after 90 seconds. */
async function drain(req: Request, origin: string | null): Promise<Response> {
  const svc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const given = req.headers.get('x-adspace-wake') || '';
  const woken = given.length >= 32 ? await svc.rpc('wake_secret_ok', { p_given: given }) : null;
  if (!woken || woken.error || woken.data !== true) return json({ error: 'denied' }, 401, origin);
  const began = Date.now();
  let sent = 0, failed = 0;
  for (let round = 0; round < 40 && Date.now() - began < 90000; round++) {
    const c = await svc.rpc('mail_queue_claim', { p_n: 1 });
    if (c.error) return json({ error: 'claim', reason: c.error.message, sent, failed }, 200, origin);
    const rows = (Array.isArray(c.data) ? c.data : []) as { id: string; msg: Record<string, unknown>; idem: string }[];
    if (!rows.length) break;
    for (const r of rows) {
      const out = await resend(r.msg, r.idem, secret('RESEND_API_KEY'));
      const done = await svc.rpc('mail_queue_close', { p_id: r.id, p_status: out.status, p_provider: out.provider || null, p_error: out.error || null });
      if (done.error) console.error('supplier-mail: queued email not closed', done.error.message);
      if (out.status === 'sent') sent++; else { failed++; console.error('supplier-mail: queued', out.status, out.error); }
    }
  }
  return json({ ok: true, sent, failed }, 200, origin);
}
