/*
 * bukku-sync — sends a client's billing or a supplier's details to Bukku as
 * one contact, by hand (2026-10-18; 2026-10-18-bukku-contacts.sql), and a
 * colleague as an employee (kind `member`, 2026-11-17).
 *
 *   POST { action: 'fields' }                 Bukku's custom contact fields,
 *                                             for Settings' Bukku sheet.
 *   POST { action: 'taxes' }                  Bukku's tax codes, for Settings'
 *                                             Tax codes (2026-10-22); read only.
 *   POST { action: 'find', kind, id }         the linked contact, else the
 *                                             contacts that may be it (the
 *                                             same BRN, else the same name),
 *                                             and the next contact code;
 *                                             with `q`, the contacts holding
 *                                             what was typed (20 at most,
 *                                             2026-12-10), each held by
 *                                             another record said `taken`.
 *   POST { action: 'preview', kind, id, contact }
 *                                             what changes in that contact
 *                                             (none: a new one), field by
 *                                             field.
 *   POST { action: 'send', kind, id, contact } creates it (contact null) or
 *                                             updates it, then files the
 *                                             link (`bukku_linked`).
 *   POST { action: 'link', kind, id, contact } links that contact as Bukku
 *                                             holds it, nothing sent
 *                                             (`bukku_link_only`).
 *   POST { action: 'read', kind, id }         a linked client's or billing
 *                                             entity's billing read from
 *                                             Bukku into the portal
 *                                             (2026-10-30, BILLING FROM
 *                                             BUKKU): taken where the link
 *                                             is held, else what differs.
 *                                             A supplier's (2026-11-22) is
 *                                             compared alone, never taken.
 *   POST { action: 'hold', kind, id }         Use Bukku's: the same, taken
 *                                             and held (Work); a supplier
 *                                             takes what differs.
 *   POST { action: 'save', kind, id, values, expected }
 *                                             the Billing sheet's changes
 *                                             saved straight to Bukku, then
 *                                             read back into the portal;
 *                                             refused `stale` where Bukku
 *                                             moved since it was read.
 *   POST { action: 'match-creators' }         with the wake secret: each creator
 *                                             with approved payment details and
 *                                             no link, matched to a Bukku contact
 *                                             by ID number, else name; read only.
 *   POST { action: 'nightly' }                every held link read again
 *                                             (pg_cron at 00:30 MYT, with
 *                                             the wake secret).
 *   POST { action: 'contacts' }               Bukku's customers the
 *                                             colleague may add, read once
 *                                             as Add entity opens and
 *                                             filtered on the page; those
 *                                             the portal links marked held.
 *                                             With q, only those matching
 *                                             every word typed or the
 *                                             registration no. (a tab
 *                                             opened before 2026-10-30).
 *   POST { action: 'adopt', client, contact } one of them added to the
 *                                             client as a billing entity,
 *                                             linked and held in one step.
 *   POST { action: 'send', kind: 'entity', id, guard: true }
 *                                             a new entity made in Bukku,
 *                                             unless Bukku holds a customer
 *                                             of its registration no.,
 *                                             which is linked instead.
 *   POST { action: 'invoices', client? }      the overdue invoices
 *                                             (2026-10-28): Bukku's unpaid
 *                                             invoices held to the clients
 *                                             the colleague sees
 *                                             (`invoice_scope`), with the
 *                                             reminders sent; read at the
 *                                             press, never stored. With a
 *                                             client, that client's unpaid
 *                                             invoices, those not yet due
 *                                             too (its Billing).
 *   POST { action: 'payments' }               Clients' Payments view's Read
 *                                             from Bukku (2026-11-19): asked
 *                                             as the caller
 *                                             (`payment_analysis`), the 24
 *                                             months' invoices, every vendor's
 *                                             bills and the expenses (money
 *                                             out) read for 25 seconds and
 *                                             kept (`bukku_docs_take`); the
 *                                             nightly run reads them too.
 *   POST { action: 'supplierbills' }          Suppliers' Payments view's
 *                                             Read from Bukku (2026-11-22):
 *                                             asked as the caller
 *                                             (`supplier_bills`, Suppliers
 *                                             Work), every vendor's bills
 *                                             read for 25 seconds and kept.
 *   POST { action: 'chart' }                  the expense accounts for Settings'
 *                                             Accounts left out of the portal
 *                                             (`payments_left_out_read`, Manage).
 *   POST { action: 'supplierbilllink', id }  a supplier bill's page in
 *                                             Bukku, where the caller reads
 *                                             that bill (Suppliers View).
 *   POST { action: 'bills', creator }        a creator's Bukku bills (2026-11-09,
 *                                             CREATOR PAYMENTS): read from the
 *                                             creator's linked contact, kept
 *                                             through `creator_bills_take` (the
 *                                             service role's), each matched to
 *                                             the booking whose Job reference
 *                                             or earlier job it names, Paid
 *                                             where no balance stands; answers
 *                                             `creator_bills_list` as the
 *                                             caller. Read again every night.
 *   POST { action: 'portal', client }        a signed-in client contact's own
 *                                             invoices of the last 24 months
 *                                             (2026-11-25): the contacts
 *                                             `portal_invoice_contacts` answers
 *                                             as the caller, read, never kept.
 *   POST { action: 'invoicelink', quotation, cycle, kind, number }
 *                                             a quotation's cycle takes an
 *                                             invoice already made in Bukku
 *                                             (2026-11-27): found by its number
 *                                             on the contact the cycle bills,
 *                                             filed by `quotation_invoice_link`
 *                                             (`taken` where another cycle,
 *                                             quotation or campaign holds it).
 *   POST { action: 'campaigninvoice', campaign, op, number? }
 *                                             a campaign's invoice (2026-11-25):
 *                                             `create` a Bukku draft of one line
 *                                             a booked creator, `link` one made
 *                                             in Bukku by its number, `status`
 *                                             as Bukku holds it now.
 *   POST { action: 'remind', contact, invoices, cc, to?, ccs?, subject, body, again }
 *                                             one reminder to one Bukku
 *                                             contact: each invoice read
 *                                             again from Bukku, one paid
 *                                             since left out and named, the
 *                                             table, figures and links built
 *                                             here, filed and closed by the
 *                                             service role
 *                                             (`invoice_email_begin`,
 *                                             `invoice_email_done`), sent
 *                                             through Resend (_shared/mail.ts)
 *                                             from the finance sender, replying
 *                                             to the finance mailbox (Settings,
 *                                             Messages: Reply-to mailboxes).
 *   POST { action: 'overdue', contact, invoices, client }
 *                                             wa-send, as the caller, at the
 *                                             press of a reminder on WhatsApp:
 *                                             the same read again from Bukku,
 *                                             the client's own company alone,
 *                                             answering the invoice numbers
 *                                             and the amount still overdue
 *                                             (`nothing-overdue` once none
 *                                             is), sending nothing.
 *
 * What is sent is the database's answer as the colleague (`bukku_prepare`),
 * never the page's. An update reads the contact first and changes only the
 * portal's fields: its code, accounts, groups, price level and other people
 * stay as Bukku holds them, its payment term too unless a supplier's agreed
 * term is one Bukku holds, and an address or a name Bukku already holds is
 * kept however it is set out; the contact's types
 * gain Customer or Supplier, never lose one. Nothing is ever deleted or
 * archived in Bukku.
 *
 * Secrets: BUKKU_TOKEN (Control Panel › Integrations, API Access),
 *          BUKKU_SUBDOMAIN (the part before .bukku.my), optionally
 *          BUKKU_API (unset: https://api.bukku.my; the staging server for a
 *          test account), RESEND_API_KEY for a reminder, plus the
 *          platform's SUPABASE_URL, the publishable key (`_shared/keys.ts`) and
 *          the secret key (`_shared/keys.ts`).
 *
 * Verify JWT is off, as every portal function that checks its caller
 * itself: the database answers as the caller. A refusal the person can act
 * on answers 200 with { error }.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { cors, json } from '../_shared/cors.ts';
import { moduleOff } from '../_shared/module.ts';
import { resend, sender, queue, callerId } from '../_shared/mail.ts';
import { renderMail, money, day, invoiceTable, partWord } from '../_shared/mailrender.ts';
import { agencyProfile, homeCode, zoneDay } from '../_shared/agency.ts';
import { callerPlace } from '../_shared/caller.ts';
import { publicKey, secretKey } from '../_shared/keys.ts';
/* The invoice table and an instalment's words, read by the suites here. */
export { invoiceTable, partWord };

function secret(name: string): string { return (Deno.env.get(name) ?? '').trim(); }

// ---- Bukku ------------------------------------------------------------------
class BukkuError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) { super(message); this.code = code; this.status = status; }
}
/* Bukku's rate limit (2026-12-10, QR: "Scheduled jobs failed"; the night
   of 9 Dec every read after the bills answered 429 "Too Many Attempts."):
   no figure is published, so every call is paced by what Bukku answers.
   Its remaining calls (`X-RateLimit-Remaining`, with `-Limit`) are kept;
   with four or fewer left the next call waits for the window to turn
   (`X-RateLimit-Reset`, else a minute from the window's first call). A
   429 waits for `Retry-After` (else a minute) and is tried once more where
   that fits the wait allowed (`pace.cap`: a press 8 seconds; the nightly
   run, `pace.until`, its own time left); else it ends as `bukku-busy`,
   which the nightly run takes as partly read, never as failed.
   The rate allowed (BUKKU NIGHTLY RESUMED, 2026-12-11: every retry of 11
   Dec spent its first 30 seconds in a burst, met the limit and waited for
   nothing): `pace.learned` calls a minute, Bukku's `X-RateLimit-Limit`
   where it sends one, else measured at a 429 as nine tenths of the calls
   made in the minute before it (from ten calls up; a 429 met at the rate
   learned takes it down a fifth). With a rate known, each call takes the
   next slot of the minute (`pace.slots`), spread evenly, never a burst; the
   nightly run keeps the rate for the next run (`bukku_night_save`) and
   logs what it measured (`pace.seen`, `pace.hit`). */
const WINDOW = 60000;
export const pace = { remaining: Infinity, limit: 0, windowAt: 0, resetAt: 0, cap: 8000, until: 0,
  learned: 0, slots: [] as number[], calls: 0, seen: null as any, hit: null as any };
const capNow = () => (pace.until ? Math.max(0, pace.until - Date.now()) : pace.cap);
export function paceRead(h: Headers, now = Date.now(), status = 200): void {
  const num = (k: string) => { const v = h.get(k); return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); };
  const rem = num('x-ratelimit-remaining'), lim = num('x-ratelimit-limit'), reset = num('x-ratelimit-reset'), ra = num('retry-after');
  if (rem != null || lim != null || reset != null || ra != null) pace.seen = { limit: lim, remaining: rem, reset, retry_after: ra, status };
  if (lim != null) { pace.limit = lim; if (lim > 0) pace.learned = lim; }
  if (rem != null) {
    if (pace.limit && rem >= pace.limit - 1) pace.windowAt = now;
    pace.remaining = rem;
  }
  if (status === 429) {
    pace.remaining = 0;
    pace.resetAt = now + (ra != null ? ra * 1000 : reset != null ? Math.max(0, reset * 1000 - now) : 60000);
    /* The rate learned from the calls of the minute before it. */
    const made = pace.slots.filter((t) => t > now - WINDOW && t <= now).length;
    if (!pace.hit) pace.hit = { calls: made, retry_after: ra, limit: lim };
    if (lim == null) {
      const was = pace.learned;
      let next = made >= 10 ? Math.floor(made * 0.9) : 0;
      if (was && (!next || next >= was)) next = Math.floor(was * 0.8);
      if (next) pace.learned = Math.max(10, next);
    }
  } else if (reset != null) pace.resetAt = reset * 1000;
  else if (rem != null && rem <= 4) pace.resetAt = Math.max(pace.resetAt, (pace.windowAt || now) + WINDOW);
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function paceSlot(): Promise<void> {
  const now = Date.now();
  while (pace.slots.length && pace.slots[0] <= now - WINDOW) pace.slots.shift();
  let at = now;
  if (pace.remaining <= 4 && pace.resetAt > now) at = pace.resetAt;
  else if (pace.resetAt && pace.resetAt <= now && pace.remaining <= 4) pace.remaining = Infinity;
  if (pace.learned > 0) {
    const n = pace.slots.length;
    if (n) at = Math.max(at, pace.slots[n - 1] + Math.ceil(WINDOW / pace.learned));
    if (n >= pace.learned) at = Math.max(at, pace.slots[n - pace.learned] + WINDOW);
  }
  const wait = at - now;
  if (wait > capNow()) throw new BukkuError('bukku-busy', 429, 'Too Many Attempts.');
  pace.slots.push(at);
  if (pace.slots.length > 1 && at < pace.slots[pace.slots.length - 2]) pace.slots.sort((a, b) => a - b);
  pace.calls++;
  if (wait > 0) await pause(wait);
  if (pace.remaining <= 4 && pace.resetAt && pace.resetAt <= Date.now()) pace.remaining = Infinity;
  if (pace.remaining !== Infinity) pace.remaining--;
}
async function bukku(method: string, path: string, body?: unknown, again = false): Promise<any> {
  await paceSlot();
  const base = (secret('BUKKU_API') || 'https://api.bukku.my').replace(/\/+$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers: {
        'Authorization': 'Bearer ' + secret('BUKKU_TOKEN'),
        'Company-Subdomain': secret('BUKKU_SUBDOMAIN').replace(/\.bukku\.my$/i, ''),
        'Accept': 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal
    });
  } catch (e) {
    throw new BukkuError('bukku-unreachable', 0, String((e as Error).message || e));
  } finally { clearTimeout(timer); }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.headers) paceRead(res.headers, Date.now(), res.status);
  if (res.status === 429) {
    const wait = Math.max(0, pace.resetAt - Date.now());
    if (!again && wait <= capNow()) { await pause(wait); pace.remaining = Infinity; return bukku(method, path, body, true); }
    throw new BukkuError('bukku-busy', 429, 'Too Many Attempts.');
  }
  if (res.status === 401 || res.status === 403) throw new BukkuError('bukku-token', res.status, 'refused');
  if (!res.ok) {
    /* Bukku's reason field by field where it gives one, never only "The
       given data was invalid." (2026-11-10). */
    const errs = data && data.errors && typeof data.errors === 'object'
      ? Object.values(data.errors).flat().map((x) => String(x)).filter(Boolean).slice(0, 3).join(' ') : '';
    const msg = (data && (errs || data.message)) || text.slice(0, 300);
    throw new BukkuError('bukku-refused', res.status, String(msg).slice(0, 400));
  }
  return data;
}

/* Every contact, a hundred a page (a few hundred at most here), customers,
   suppliers and archived alike, so a match is never missed. */
async function allContacts(): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await bukku('GET', `/contacts?page=${page}&page_size=100&status=ALL`);
    const rows = (r && r.contacts) || [];
    out.push(...rows);
    const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
    const total = Number(r && r.paging && r.paging.total) || 0;
    if (!rows.length || out.length >= total || rows.length < per) break;
  }
  return out;
}

const digits = (v: unknown) => String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
const words = (v: unknown) => String(v ?? '').toUpperCase().replace(/\b(SDN|BHD|BERHAD|PLT|PTE|LTD|ENTERPRISE|TRADING|THE)\b/g, ' ')
  .replace(/[^A-Z0-9]+/g, ' ').trim();

/* Bukku's own next code for a name: C, the name's first letter or digit,
   then the next number of four. */
function nextCode(contacts: any[], name: string): string {
  const first = (String(name).toUpperCase().match(/[A-Z0-9]/) || ['X'])[0];
  let n = 0;
  for (const c of contacts) {
    const m = new RegExp('^C-' + first + '(\\d+)$').exec(String(c.contact_code || ''));
    if (m) n = Math.max(n, Number(m[1]));
  }
  return 'C-' + first + String(n + 1).padStart(4, '0');
}

const STATES = ['Wilayah Persekutuan Kuala Lumpur', 'Wilayah Persekutuan Labuan', 'Wilayah Persekutuan Putrajaya',
  'Johor', 'Kedah', 'Kelantan', 'Melaka', 'Malacca', 'Negeri Sembilan', 'Pahang', 'Penang', 'Pulau Pinang', 'Perak',
  'Perlis', 'Sabah', 'Sarawak', 'Selangor', 'Terengganu', 'Kuala Lumpur', 'Labuan', 'Putrajaya'];
/* A state as Bukku names it (2026-11-10: Bukku refused Penang, "The given
   data was invalid"; it holds the LHDN list's names). */
const STATE_AS: Record<string, string> = { 'penang': 'Pulau Pinang', 'malacca': 'Melaka',
  'kuala lumpur': 'Wilayah Persekutuan Kuala Lumpur', 'labuan': 'Wilayah Persekutuan Labuan',
  'putrajaya': 'Wilayah Persekutuan Putrajaya' };
const stateAs = (v: string | null) => v ? (STATE_AS[v.toLowerCase()] || v) : v;
/* One typed address read into Bukku's parts (2026-10-19, the user: Bukku
   holds the street, postcode, city, state and country apart): the country
   and the state taken off its end, the postcode and the town after it,
   the rest the street, a line break read as a comma and never doubled. */
const COUNTRIES = ['Malaysia', 'Singapore'];
function addressOf(text: string, country: string) {
  const flat = String(text || '').replace(/\s*,?\s*\n+\s*/g, ', ').replace(/\s+/g, ' ').replace(/(\s*,\s*)+/g, ', ')
    .replace(/^[\s,]+|[\s,]+$/g, '');
  let parts = flat.split(/\s*,\s*/).filter(Boolean);
  const re = (w: string) => new RegExp('^' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
  if (parts.length) {
    // "Selangor Malaysia" or "Malaysia" alone: the country off the end.
    const last = parts[parts.length - 1].replace(new RegExp('\\s+(' + COUNTRIES.join('|') + ')$', 'i'), '');
    if (COUNTRIES.some((c) => re(c).test(last))) parts.pop(); else parts[parts.length - 1] = last;
  }
  let state: string | null = null;
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    const hit = STATES.find((x) => re(x).test(last));
    if (hit) { state = hit; parts.pop(); }
  }
  let pc: string | null = null, city: string | null = null;
  const pcRe = country === 'SG' ? /\b(\d{6})\b/ : /\b(\d{5})\b/;
  for (let i = parts.length - 1; i >= 0 && !pc; i--) {
    const m = pcRe.exec(parts[i]);
    if (!m) continue;
    pc = m[1];
    const rest = parts[i].replace(m[0], ' ').replace(/\s+/g, ' ').trim();
    if (rest) {
      // "52200 Petaling Jaya Selangor": a state at the end of the town is the state.
      const st = !state ? STATES.find((x) => new RegExp('\\s' + x + '$', 'i').test(rest)) : undefined;
      city = st ? rest.slice(0, rest.length - st.length).trim() : rest;
      if (st) state = st;
    } else if (parts[i + 1] && !state) { city = parts[i + 1]; parts.splice(i + 1, 1); }
    parts.splice(i, 1);
  }
  if (!state) state = STATES.find((x) => new RegExp('\\b' + x + '\\b', 'i').test(flat)) || null;
  if (country === 'SG' && !city && pc) city = 'Singapore';
  const street = parts.join(', ') || flat;
  return { street: street.slice(0, 255), postcode: pc, city: city && city.length <= 50 ? city : null, state: stateAs(state), country_code: country };
}
/* The same address however it is punctuated or cased. */
const plain = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function sameAddress(a: any, b: any) {
  if (!a || !b) return false;
  if (plain(a.street) !== plain(b.street)) return false;
  for (const k of ['postcode', 'city', 'state']) if (a[k] && plain(a[k]) !== plain(b[k])) return false;
  return !a.country_code || !b.country_code || a.country_code === b.country_code;
}
const addressLine = (a: any) => a ? [a.street, [a.postcode, a.city].filter(Boolean).join(' '), a.state,
  a.country_code === 'SG' ? 'Singapore' : a.country_code === 'MY' ? 'Malaysia' : a.country_code].filter(Boolean).join(', ') : '';
/* A name's words, a salutation's dots dropped. */
const nameWords = (v: unknown) => String(v ?? '').toUpperCase().replace(/[.]/g, '').split(/\s+/).filter(Boolean);
/* The salutations a name may open on, the longest first (the contact
   sheet's list; never Tan, a surname too). */
const SALS = ["Dato' Sri", 'Datin Sri', 'Datuk Sri', 'Tan Sri', 'Puan Sri', 'Mr', 'Ms', 'Mrs', 'Miss', 'Mdm', 'Madam', 'Dr',
  'Prof', "Dato'", 'Dato', 'Datin', 'Datuk', 'Tun', 'Tuan', 'Puan', 'Encik', 'Cik'].map(nameWords);
/* How many of a name's first words are a salutation (0 for none). */
const salLead = (words: string[]) => {
  const s = SALS.filter((x) => x.length <= words.length && x.every((w, i) => words[i] === w))
    .sort((a, b) => b.length - a.length)[0];
  return s ? s.length : 0;
};

// ---- What the portal holds, set over what Bukku holds -------------------------
type Prep = Record<string, any>;
/* A supplier's payment term as Bukku's own term (2026-10-19): the one
   whose name carries the same days ("NET 30", "Net 30 days"); none found,
   Bukku's is kept. */
async function termsOf(): Promise<any[]> {
  try {
    const r = await bukku('POST', '/v2/lists', { lists: ['terms'], params: {} });
    const t = r && r.terms;
    const list = Array.isArray(t) ? t : (t && (Array.isArray(t.items) ? t.items : null)) || [];
    return list.filter((x: any) => x && x.id && x.name);
  } catch { return []; }
}
function termFor(terms: any[], term: unknown): any | null {
  const d = (String(term ?? '').match(/\d+/) || [])[0];
  if (!d) return null;
  return terms.find((x: any) => (String(x.name).match(/\d+/) || [])[0] === d && /net/i.test(String(x.name)))
    || terms.find((x: any) => (String(x.name).match(/\d+/) || [])[0] === d) || null;
}

/* A contact's addresses and numbers are lists in Bukku (its API, 2026-11-26:
   `emails` and `phones`, five each, a number in digits with its country
   code; the single `email` and `phone_no` refused). A list read as words,
   the old single value read where Bukku still answers one; ours goes first
   and Bukku's others are kept after it, since a list sent replaces Bukku's
   whole. */
export function listOf(c: any, many: string, one: string): string[] {
  const raw = c && Array.isArray(c[many]) ? c[many] : (c && c[one] ? [c[one]] : []);
  return raw.map((x: any) => String((x && typeof x === 'object' ? (x.email ?? x.phone ?? x.phone_no ?? x.number ?? x.value) : x) ?? '').trim())
    .filter(Boolean);
}
export const mailOf = (c: any) => listOf(c, 'emails', 'email')[0] || '';
export const phoneOf = (c: any) => listOf(c, 'phones', 'phone_no')[0] || '';
export function phoneDigits(v: unknown, country?: string): string {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  if (d.length < 8 || d.length > 15) return '';
  if (country === 'SG' && d.length === 8) return '65' + d;
  return d.startsWith('0') ? '60' + d.slice(1) : d;
}
export function mailList(first: unknown, held: string[]): string[] {
  const out: string[] = [];
  for (const m of [String(first ?? '').trim()].concat(held)) if (m && !out.some((x) => x.toLowerCase() === m.toLowerCase())) out.push(m);
  return out.slice(0, 5);
}
export function phoneList(first: unknown, held: string[], country?: string): string[] {
  const out: string[] = [];
  for (const n of [first].concat(held).map((x) => phoneDigits(x, country))) if (n && !out.includes(n)) out.push(n);
  return out.slice(0, 5);
}

function merged(p: Prep, cur: any | null, code: string, term?: any | null) {
  const c = cur || {};
  const out: Record<string, any> = {
    entity_type: c.entity_type || p.entity_type,
    legal_name: p.legal_name,
    contact_code: c.contact_code || code,
    types: Array.from(new Set([...(c.types || []), p.type])),
    default_currency_code: c.default_currency_code || p.currency
  };
  if (!cur) out.entity_type = p.entity_type;
  if (p.other_name || c.other_name) out.other_name = p.other_name || c.other_name;
  for (const k of ['reg_no_type', 'reg_no', 'old_reg_no', 'tax_id_no', 'sst_reg_no']) {
    const v = p[k] ?? c[k] ?? null;
    if (v !== null && v !== '') out[k] = v;
  }
  const mails = mailList(p.email, listOf(c, 'emails', 'email'));
  if (mails.length) out.emails = mails;
  const phones = phoneList(p.phone_no, listOf(c, 'phones', 'phone_no'), p.country);
  if (phones.length) out.phones = phones;
  if (out.reg_no && !out.reg_no_type) out.reg_no_type = 'BRN';
  // Kept as Bukku holds them.
  for (const k of ['group_ids', 'price_level_id', 'tag_ids', 'default_term_id', 'default_income_account_id',
    'default_expense_account_id', 'remarks', 'receive_monthly_statement', 'receive_invoice_reminder',
    'receivable_account_id', 'debtor_credit_limit', 'payable_account_id']) {
    if (c[k] !== undefined && c[k] !== null) out[k] = c[k];
  }
  // A supplier's agreed term over Bukku's, where Bukku holds the same.
  if (term && term.id) out.default_term_id = term.id;
  // The billing person: the default billing one renamed, else added as it.
  const persons = (c.contact_persons || []).map((x: any) => {
    const y: Record<string, any> = { id: x.id, first_name: x.first_name, last_name: x.last_name,
      is_default_billing: !!x.is_default_billing, is_default_shipping: !!x.is_default_shipping };
    // A person's own role, addresses and numbers kept as Bukku holds them.
    if (x.designation) y.designation = x.designation;
    const pm = listOf(x, 'emails', 'email').slice(0, 5), pp = listOf(x, 'phones', 'phone_no').map((n) => phoneDigits(n)).filter(Boolean).slice(0, 5);
    if (pm.length) y.emails = pm;
    if (pp.length) y.phones = pp;
    return y;
  });
  /* With its salutation (2026-10-19); a name Bukku already holds in full
     (every word of ours in Bukku's) is kept, the salutation put before it
     where Bukku's lacks it, and in place of another it opens on
     (2026-10-29: Ms Jane Roe read Mrs Ms Jane Roe). */
  if (p.person) {
    const sal = String(p.salutation || '').trim();
    const named = (sal ? sal + ' ' : '') + String(p.person);
    const bp = persons.find((x: any) => x.is_default_billing);
    if (bp) {
      const theirs = nameWords([bp.first_name, bp.last_name].filter(Boolean).join(' '));
      if (nameWords(p.person).every((w) => theirs.includes(w))) {
        const lead = salLead(theirs), first = String(bp.first_name || '').trim().split(/\s+/).filter(Boolean);
        const same = lead && nameWords(sal).join(' ') === theirs.slice(0, lead).join(' ');
        if (sal && !same) {
          // Bukku's own salutation sits in its first name; a name split otherwise is set whole.
          if (lead && first.length >= lead) bp.first_name = [sal].concat(first.slice(lead)).join(' ').slice(0, 50);
          else if (lead) { bp.first_name = named.slice(0, 50); bp.last_name = null; }
          else bp.first_name = (sal + ' ' + (bp.first_name || '')).trim().slice(0, 50);
        }
      } else { bp.first_name = named.slice(0, 50); bp.last_name = null; }
    }
    else persons.push({ first_name: named.slice(0, 50), last_name: null, is_default_billing: true, is_default_shipping: false });
  }
  if (persons.length) out.contact_persons = persons;
  // The billing address the same way.
  const addrs = (c.addresses || []).map((x: any) => ({ id: x.id, name: x.name, street: x.street, city: x.city, state: x.state,
    postcode: x.postcode, country_code: x.country_code, is_default_billing: !!x.is_default_billing, is_default_shipping: !!x.is_default_shipping }));
  if (p.address) {
    const a = addressOf(p.address, p.country);
    const ba = addrs.find((x: any) => x.is_default_billing);
    // The address Bukku holds, however set out, is kept.
    if (ba) { if (!sameAddress(a, ba)) Object.assign(ba, a); }
    else addrs.push({ name: 'Billing Address', ...a, is_default_billing: true, is_default_shipping: false });
  }
  if (addrs.length) out.addresses = addrs;
  // The Client ID or Supplier ID in its custom field.
  const fields = (c.fields || []).map((x: any) => ({ id: x.id, field_id: x.field_id, value: x.value }));
  if (p.field_id && p.our_id) {
    const f = fields.find((x: any) => Number(x.field_id) === Number(p.field_id));
    if (f) f.value = p.our_id; else fields.push({ field_id: Number(p.field_id), value: p.our_id });
  }
  if (fields.length) out.fields = fields;
  return out;
}

/* What a person reads changing, field by field. */
function rowsOf(p: Prep, cur: any | null, next: Record<string, any>, terms: any[] = []) {
  const c = cur || {};
  const person = (x: any) => { const bp = (x.contact_persons || []).find((y: any) => y.is_default_billing); return bp ? [bp.first_name, bp.last_name].filter(Boolean).join(' ') : ''; };
  const addr = (x: any) => addressLine((x.addresses || []).find((y: any) => y.is_default_billing));
  const termName = (id: unknown) => { const t = terms.find((x: any) => Number(x.id) === Number(id)); return t ? String(t.name) : ''; };
  const idOf = (x: any) => { const f = (x.fields || []).find((y: any) => Number(y.field_id) === Number(p.field_id)); return f ? String(f.value ?? '') : ''; };
  const T: Record<string, string> = { customer: 'Customer', supplier: 'Supplier', employee: 'Employee' };
  const nricHid = /INDIVIDUAL$/.test(String(p.entity_type || '')) && !p.reg_no;
  const list: [string, string, string, string][] = [
    ['legal_name', p.kind === 'creator' ? 'Legal name' : 'Registered Company Name', c.legal_name || '', next.legal_name || ''],
    /* An individual's registration no. is an NRIC: one the colleague may
       not send (no reg_no prepared) is not read from Bukku either. */
    ['reg_no', 'Business Registration No.', nricHid ? '' : c.reg_no || '', nricHid ? '' : next.reg_no || ''],
    ['old_reg_no', 'Old Registration No.', c.old_reg_no || '', next.old_reg_no || ''],
    ['tax_id_no', 'TIN', c.tax_id_no || '', next.tax_id_no || ''],
    ['sst_reg_no', 'SST Registration No.', c.sst_reg_no || '', next.sst_reg_no || ''],
    ['email', 'Email', mailOf(c), mailOf(next)],
    ['phone_no', 'Phone', phoneOf(c), phoneOf(next)],
    ['person', 'Billing contact', person(c), person(next)],
    ['address', 'Billing address', addr(c), addr(next)],
    ['term', 'Payment term', termName(c.default_term_id), termName(next.default_term_id)],
    ['our_id', p.kind === 'supplier' ? 'Supplier ID' : p.kind === 'creator' ? 'Creator ID' : 'Client ID', idOf(c), idOf(next)],
    ['types', 'Type', (c.types || []).map((t: string) => T[t] || t).join(', '), (next.types || []).map((t: string) => T[t] || t).join(', ')]
  ];
  /* An existing contact's change is chosen field by field (2026-11-10, the
     user: "choose which one to send"); the type is always sent. */
  return list.filter(([key]) => key !== 'our_id' || !!p.field_id).map(([key, field, now, after]) => ({ key, field, now, after, same: now === after,
    pick: !!cur && key !== 'types' }));
}

/* The fields left unticked kept as Bukku holds them. */
const KEEP: Record<string, string[]> = { legal_name: ['legal_name'], reg_no: ['reg_no', 'reg_no_type'],
  old_reg_no: ['old_reg_no'], tax_id_no: ['tax_id_no'], sst_reg_no: ['sst_reg_no'], email: ['emails'], phone_no: ['phones'],
  person: ['contact_persons'], address: ['addresses'], term: ['default_term_id'], our_id: ['fields'] };
export function keepAsHeld(next: Record<string, any>, cur: any, skip: unknown): Record<string, any> {
  if (!cur || !Array.isArray(skip)) return next;
  const out = { ...next };
  // Lists in the shape a send writes them (merged's own), as Bukku holds them.
  const held = merged({}, cur, cur.contact_code || '');
  for (const k of skip) for (const f of KEEP[String(k)] || []) {
    const v = ['contact_persons', 'addresses', 'fields', 'emails', 'phones'].includes(f) ? held[f] : cur[f];
    if (v === undefined || v === null) delete out[f]; else out[f] = v;
  }
  return out;
}

/* A send with fields left unticked: those fields stay the portal's own and
   are never copied back from Bukku. Where one still differs, the link is
   not held: it reads Differs from Bukku and the person chooses (audit
   2026-11-11). Answers the fields to take, or null to take nothing. */
const KEPT_BILL: Record<string, string[]> = { legal_name: ['legal_name'], reg_no: ['company_no'],
  old_reg_no: ['company_no_old'], tax_id_no: ['tin'], sst_reg_no: ['sst_no'], email: ['finance_email'],
  person: ['person'], address: ['billing_address'] };
export function takeAfterSend(changed: string[], skip: unknown): string[] | null {
  const kept = new Set((Array.isArray(skip) ? skip : []).flatMap((k) => KEPT_BILL[String(k)] || []));
  return changed.some((f) => kept.has(f)) ? null : changed;
}


// ---- Billing from Bukku (2026-10-30) ---------------------------------------
/* Once linked, Bukku holds a client's or an entity's billing (the user,
   2026-10-29: "we dont need two sides update"). What Bukku holds of a
   contact, read as the portal's billing: the default billing address and
   person, the registered name in capitals. */
/* Where Bukku keeps each detail. A detail whose key Bukku's answer does not
   carry was not read, never read as cleared: Bukku renamed `email` to
   `emails` on 2026-11-26, and a night read with the old name emptied every
   finance email, then the next night wrote them back (2026-11-28). */
const SOURCE: Record<string, string[]> = { legal_name: ['legal_name'], company_no: ['reg_no'], company_no_old: ['old_reg_no'],
  tin: ['tax_id_no'], sst_no: ['sst_reg_no'], finance_email: ['emails', 'email'], billing_address: ['addresses'],
  person: ['contact_persons'] };
export function valuesOf(c: any) {
  const s = (v: unknown) => { const x = String(v ?? '').replace(/\s+/g, ' ').trim(); return x || null; };
  const ba = (c.addresses || []).find((a: any) => a.is_default_billing) || null;
  const bp = (c.contact_persons || []).find((x: any) => x.is_default_billing) || null;
  const name = s(c.legal_name), mail = s(mailOf(c));
  const out: Record<string, string | null> = { legal_name: name ? name.toUpperCase() : null, company_no: s(c.reg_no), company_no_old: s(c.old_reg_no),
    tin: s(c.tax_id_no), sst_no: s(c.sst_reg_no), finance_email: mail ? mail.toLowerCase() : null,
    billing_address: s(addressLine(ba)), person: s(bp ? [bp.first_name, bp.last_name].filter(Boolean).join(' ') : '') };
  for (const f of Object.keys(SOURCE)) if (!SOURCE[f].some((k) => c && Object.prototype.hasOwnProperty.call(c, k))) delete out[f];
  return out;
}
const BILL = ['legal_name', 'company_no', 'company_no_old', 'tin', 'sst_no', 'person', 'finance_email', 'billing_address'];
/* The fields a record compares (2026-11-22): a supplier names its own
   (`bukku_portal` `fields`: never an individual's NRIC, no old
   registration no.), a client and an entity every one. */
export function fieldsOf(portal: any): string[] {
  return portal && Array.isArray(portal.fields) ? BILL.filter((f) => portal.fields.includes(f)) : BILL;
}
/* Bukku's values held to those fields: what a record does not compare is
   never answered to the page nor taken. */
export function onlyFields(vals: Record<string, any>, portal: any): Record<string, any> {
  const keep = fieldsOf(portal), out: Record<string, any> = {};
  for (const f of keep) if (vals[f] !== undefined) out[f] = vals[f];
  return out;
}
/* The fields in which the portal and Bukku differ, each read as Bukku sets
   it out: an address in its parts, a registration no. by its letters and
   digits, a person with or without the salutation Bukku keeps, and a
   person whose every word Bukku's name holds (Amy against Amy Roe:
   Send keeps Bukku's whole name, 2026-10-30). */
export function differs(portal: any, bk: any, country: string): string[] {
  const out: string[] = [];
  const bare = (v: unknown) => { const w = nameWords(v); return w.slice(salLead(w)).join(' '); };
  for (const f of fieldsOf(portal)) {
    // Not read from Bukku (`valuesOf`): never a change.
    if (bk[f] === undefined) continue;
    const a = String(portal[f] ?? '').replace(/\s+/g, ' ').trim(), b = String(bk[f] ?? '').replace(/\s+/g, ' ').trim();
    let same: boolean;
    if (!a || !b) same = !a && !b;
    else if (f === 'billing_address') same = sameAddress(addressOf(a, country), addressOf(b, country));
    else if (f === 'company_no') same = digits(a) === digits(b);
    else if (f === 'person') {
      const ours = nameWords(a), theirs = nameWords(b).slice(salLead(nameWords(b)));
      same = ours.join(' ') === nameWords(b).join(' ') || bare(a) === bare(b) ||
        (ours.slice(salLead(ours)).length > 0 && ours.slice(salLead(ours)).every((w) => theirs.includes(w)));
    }
    else if (f === 'finance_email') same = a.toLowerCase() === b.toLowerCase();
    else same = a.replace(/\s+/g, ' ').toUpperCase() === b.replace(/\s+/g, ' ').toUpperCase();
    if (!same) out.push(f);
  }
  return out;
}
/* A read's print: a save is refused where Bukku moved since. */
export async function hashOf(v: Record<string, unknown>): Promise<string> {
  const text = JSON.stringify(BILL.map((f) => v[f] ?? null));
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const svcDb = () => createClient(Deno.env.get('SUPABASE_URL')!, secretKey());
/* The caller's colleague id, read as the caller: what a service-role call
   files for them (SECURITY LOWS F). */
// deno-lint-ignore no-explicit-any
async function actorOf(db: any): Promise<string | null> {
  const r = await db.rpc('ops_me');
  return !r.error && r.data && r.data.id ? String(r.data.id) : null;
}
async function contactOf(id: number): Promise<any | null> {
  return bukku('GET', `/contacts/${id}`).then((r) => (r && r.contact) || null)
    .catch((e) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; });
}
/* Bukku's details into the record (`bukku_take`, the service role's). */
async function take(actor: unknown, kind: string, id: string, vals: any, hash: string, changed: string[], mode: string) {
  const t = await svcDb().rpc('bukku_take', { p_actor: actor || null, p_kind: kind, p_id: id, p_values: vals, p_hash: hash,
    p_changed: changed, p_mode: mode });
  if (t.error) { console.error('bukku-sync: not taken', kind, id, t.error.message); return { error: 'not-filed' }; }
  return t.data || { error: 'not-filed' };
}

async function billingAction(action: string, kind: string, id: string, body: Record<string, any>, db: any, origin: string | null): Promise<Response> {
  const may = await db.rpc('bukku_read_may', { p_kind: kind, p_id: id, p_level: action === 'read' ? 'view' : 'work' });
  if (may.error) return json({ error: 'needs-update' }, 200, origin);
  const d = may.data || {};
  if (d.error) return json({ error: d.error }, 200, origin);
  if (!d.linked) return json({ ok: true, linked: false }, 200, origin);
  const portal = d.portal || {}, country = portal.country === 'SG' ? 'SG' : 'MY';

  if (action === 'save') {
    if (!d.held) return json({ error: 'not-held' }, 200, origin);
    const values = body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : null;
    if (!values || !Object.keys(values).length) return json({ error: 'bad-request' }, 400, origin);
    const pw = await db.rpc('bukku_prepare_with', { p_kind: kind, p_id: id, p_values: values });
    if (pw.error) return json({ error: 'needs-update' }, 200, origin);
    const p = pw.data as Prep;
    if (!p || p.error) return json(p || { error: 'bad-request' }, 200, origin);
    const cur = await contactOf(Number(d.contact_id));
    if (!cur) return json({ error: 'bukku-gone' }, 200, origin);
    const before = valuesOf(cur);
    /* Changed in Bukku since the sheet was opened: read in, nothing sent. */
    if (!body.expected || await hashOf(before) !== String(body.expected)) {
      const ch = differs(portal, before, country);
      const t = await take(d.me, kind, id, before, await hashOf(before), ch, 'read');
      return json({ error: 'stale', changed: ch, values: before, hash: await hashOf(before), person_in: t.person_in }, 200, origin);
    }
    /* Only what the sheet changed goes; every other detail is Bukku's own. */
    const has = (k: string) => Object.prototype.hasOwnProperty.call(values, k);
    const p2: Prep = Object.assign({}, p, {
      legal_name: has('legal_name') ? p.legal_name : cur.legal_name,
      reg_no: has('company_no') ? p.reg_no : cur.reg_no, reg_no_type: has('company_no') ? p.reg_no_type : cur.reg_no_type,
      old_reg_no: has('company_no_old') ? p.old_reg_no : cur.old_reg_no, tax_id_no: has('tin') ? p.tax_id_no : cur.tax_id_no,
      sst_reg_no: has('sst_no') ? p.sst_reg_no : cur.sst_reg_no, email: has('finance_email') ? p.email : mailOf(cur) || null,
      address: has('billing_address') ? p.address : null, person: has('bill_contact_id') ? p.person : null,
      salutation: has('bill_contact_id') ? p.salutation : null, phone_no: phoneOf(cur) || null, other_name: cur.other_name
    });
    const next = merged(p2, cur, cur.contact_code);
    for (const k of (Array.isArray(p.clear) ? p.clear : [])) delete next[k];
    // The finance email emptied: Bukku's first address goes, its others stay.
    if (Array.isArray(p.clear) && p.clear.includes('email')) next.emails = listOf(cur, 'emails', 'email').slice(1, 6);
    if (Array.isArray(p.clear) && p.clear.includes('reg_no')) delete next.reg_no_type;
    const r = await bukku('PUT', `/contacts/${cur.id}`, next);
    const saved = r && r.contact;
    if (!saved || !saved.id) return json({ error: 'bukku-refused', message: 'Bukku did not return the contact. Please try again.' }, 200, origin);
    const after = valuesOf(saved), hash = await hashOf(after);
    const ch = differs(portal, after, country);
    const t = await take(d.me, kind, id, after, hash, ch, 'save');
    if (t.error) return json({ error: t.error }, 200, origin);
    return json({ ok: true, held: true, code: saved.contact_code || d.code, values: after, hash, changed: ch, person_in: t.person_in }, 200, origin);
  }

  // read, hold
  const cur = await contactOf(Number(d.contact_id));
  if (!cur) return json({ error: 'bukku-gone', code: d.code }, 200, origin);
  const vals = onlyFields(valuesOf(cur), portal), hash = await hashOf(vals);
  const ch = differs(portal, vals, country);
  const t = await take(d.me, kind, id, vals, hash, ch, action === 'hold' ? 'hold' : 'read');
  if (t.error) return json({ error: t.error }, 200, origin);
  return json({ ok: true, linked: true, held: t.held === true, code: cur.contact_code || d.code, read_at: new Date().toISOString(), hash,
    values: vals, changed: t.held ? ch : [], person_in: t.person_in,
    differs: t.held ? [] : ch.map((f) => ({ field: f, portal: portal[f] ?? null, bukku: (vals as any)[f] ?? null })) }, 200, origin);
}

/* The nightly run (pg_cron at 00:30 MYT, again each hour to 06:30 while
   not complete), 100 seconds in all, in six steps: creators' bills, the
   months' invoices, the history of invoices, bills and money out, then
   every held link read again, the oldest first. A step not yet finished
   shares the time left equally with the ones after it, so one that ends
   early gives its time on (at a few hundred links the reads once took the
   whole run and the bills and invoices none: audit 2026-11-15).
   A retry carries on where the last run stopped (BUKKU NIGHTLY RESUMED,
   2026-12-11: every retry of 11 Dec read the same 91 bills and 39 invoices
   again and met Bukku's limit at the same point): tonight's progress
   (`bukku_night_read`, `bukku_night_save`) holds each step finished, the
   creators, months and links done, and each history kind's list of what
   to read whole with how far it has read. The run is complete when every
   step is; until then its beat is partly read and the hourly job tries
   again. The run writes a beat when it ends (`job_beat`), which the
   admins' morning check reads. */
const NIGHT_STEPS = ['bills', 'months', 'invoice', 'bill', 'expense', 'links'];
async function nightly(req: Request, origin: string | null): Promise<Response> {
  const svc = svcDb();
  const ok = await svc.rpc('wake_secret_ok', { p_given: req.headers.get('x-adspace-wake') || '' });
  if (ok.error || ok.data !== true) return json({ error: 'unauthorised' }, 401, origin);
  const began = Date.now(), until = began + 100000;
  let stop = '', busy = false;
  /* Bukku asking the run to slow down ends it as partly read: what is left
     waits for the next run (2026-12-10), never a failure. */
  const halt = (e: unknown) => {
    if (e instanceof BukkuError && e.code === 'bukku-busy') { busy = true; return true; }
    if (e instanceof BukkuError && (e.code === 'bukku-token' || e.code === 'bukku-unreachable')) {
      stop = e.code === 'bukku-token' ? "Bukku refused the portal's connection" : 'Bukku did not respond';
    }
    return !!stop;
  };
  /* Tonight's progress; where the database cannot keep it (before its
     migration) every run reads from the start, as before. */
  const nr = await svc.rpc('bukku_night_read');
  const keeps = !nr.error && !!nr.data && typeof nr.data === 'object';
  const steps: Record<string, any> = keeps && nr.data.steps && typeof nr.data.steps === 'object' && !Array.isArray(nr.data.steps) ? nr.data.steps : {};
  const was = keeps && nr.data.pace ? Number(nr.data.pace.learned) : 0;
  if (was > 0 && !pace.learned) pace.learned = Math.floor(was);
  const step = (k: string) => (steps[k] = steps[k] && typeof steps[k] === 'object' ? steps[k] : {});
  const done = (k: string) => !!(steps[k] && steps[k].done);
  let savedAt = 0;
  const save = async (force = false) => {
    if (!keeps || (!force && Date.now() - savedAt < 3000)) return;
    savedAt = Date.now();
    const s = await svc.rpc('bukku_night_save', { p_steps: steps,
      p_pace: pace.learned ? { learned: pace.learned, at: new Date().toISOString() } : null });
    if (s.error) console.error('bukku-sync: nightly progress not kept', s.error.message);
  };
  /* A step's end: the time left shared equally with the unfinished steps after it. */
  const endOf = (k: string) => {
    const left = NIGHT_STEPS.slice(NIGHT_STEPS.indexOf(k)).filter((x) => !done(x)).length || 1;
    return Math.min(until, Date.now() + Math.floor(Math.max(0, until - Date.now()) / left));
  };
  /* Each of a step's items once a night: `seen` the ones done (or failed,
     never tried again tonight); one Bukku cut short is tried at the next run. */
  const each = async (k: string, items: any[], key: (x: any) => string, work: (x: any) => Promise<void>, what: string) => {
    const st = step(k);
    const seen = new Set<string>((Array.isArray(st.seen) ? st.seen : []).map(String));
    const end = endOf(k);
    let cut = false;
    for (const x of items) {
      const id = key(x);
      if (seen.has(id)) continue;
      if (stop || busy || Date.now() > end) { cut = true; break; }
      try { await work(x); }
      catch (e) {
        console.error('bukku-sync: nightly ' + what, id, String((e as Error).message || e));
        if (halt(e)) { cut = true; break; }
      }
      seen.add(id);
      st.seen = Array.from(seen);
      await save();
    }
    return !cut;
  };
  pace.until = until;
  pace.hit = null;
  const callsWere = pace.calls;
  try {
  /* Creators' bills (2026-11-09): each creator with a booking posted and not
     yet read Paid. */
  let bills = 0;
  let due: any = { data: [], error: null };
  if (!done('bills') && !stop && !busy) {
    due = await svc.rpc('creator_bills_due');
    const all = await each('bills', (due.data || []) as any[], (d) => String(d.creator), async (d) => {
      const r = await creatorBills(String(d.creator), Number(d.contact)); if (!r.error) bills++;
    }, 'bills');
    if (all && !due.error) step('bills').done = true;
    await save(true);
  }
  /* Months not yet matched to their invoice (2026-11-10). */
  let months = 0;
  let mdue: any = { data: [], error: null };
  if (!done('months') && !stop && !busy) {
    mdue = await svc.rpc('ops_month_invoices_due');
    const all = await each('months', (mdue.data || []) as any[], (m) => String(m.engagement), async (m) => {
      const found = await monthInvoices((m.contacts || []).map(Number), String(m.from), String(m.to));
      const t = await svc.rpc('ops_month_invoice_take', { p_engagement: m.engagement, p_invoices: found });
      if (!t.error) months++;
    }, 'month');
    if (all && !mdue.error) step('months').done = true;
    await save(true);
  }
  /* Payment patterns (2026-11-19): the invoices', every vendor's bills' and
     the expenses' history (CASH FLOW, 2026-12-01), each carrying on from
     where tonight's last run stopped. */
  let history = '';
  for (const kind of ['invoice', 'bill', 'expense'] as const) {
    if (stop || busy) break;
    if (done(kind)) continue;
    try {
      const h = await payHistory(kind, endOf(kind), step(kind), save);
      if (h.error) history = h.error; else if (!h.more) step(kind).done = true;
    } catch (e) {
      console.error('bukku-sync: nightly history', kind, String((e as Error).message || e));
      if (!halt(e)) history = 'failed';
    }
    await save(true);
  }
  /* Every held link read again, the oldest first, in the time left. */
  const list = await svc.rpc('bukku_held_links');
  const rows = (list.data || []) as any[];
  let read = 0, failed = 0;
  if (!done('links') && !stop && !busy) {
    const all = await each('links', rows, (l) => l.kind + ':' + l.id, async (l) => {
      try {
        const cur = await contactOf(Number(l.contact_id));
        if (!cur) { failed++; return; }
        const vals = valuesOf(cur), portal = l.portal || {};
        const t = await take(null, l.kind, l.id, vals, await hashOf(vals), differs(portal, vals, portal.country === 'SG' ? 'SG' : 'MY'), 'read');
        if (t.error) failed++; else read++;
      } catch (e) {
        if (!(e instanceof BukkuError && e.code === 'bukku-busy')) failed++;
        throw e;
      }
    }, 'link');
    if (all && !list.error) step('links').done = true;
    await save(true);
  }
  const linksSeen = new Set<string>((Array.isArray(step('links').seen) ? step('links').seen : []).map(String));
  const left = rows.filter((l) => !linksSeen.has(l.kind + ':' + l.id)).length;
  const bad = stop || (list.error || due.error || mdue.error ? 'the database did not answer' : '') ||
    (history ? 'the payment history was not saved' : '');
  const complete = NIGHT_STEPS.every(done);
  /* What Bukku allowed, for the next night's pacing and for whoever reads the logs. */
  console.log('bukku-sync: nightly pace', JSON.stringify({ calls: pace.calls - callsWere, seconds: Math.round((Date.now() - began) / 1000),
    learned: pace.learned || null, headers: pace.seen, first_429: pace.hit, steps: NIGHT_STEPS.filter(done) }));
  /* Partly read is its own flag: the hourly job tries a night again to
     06:30 while its beat is failed or partly read (BUKKU NIGHTLY RETRIED),
     until every step is done. */
  const partly = !bad && !complete;
  await svc.rpc('job_beat', { p_job: 'bukku-nightly', p_ok: !bad,
    p_detail: bad || (partly ? (busy ? 'Partly read; Bukku asked the portal to slow down' : 'Partly read; the run ran out of time') : null), p_partly: partly });
  if (list.error) return json({ error: 'needs-update' }, 200, origin);
  return json({ ok: true, read, failed, left, bills, months, history: history || 'ok', partly, done: NIGHT_STEPS.filter(done) }, 200, origin);
  } finally { pace.until = 0; }
}

// ---- Creators to their Bukku contacts (2026-11-11) --------------------------
/* The creators brought in from the AP01 form were paid through Bukku before
   the portal: each holding approved payment details and no Bukku link of
   its own is matched to the contact whose registration no. is its ID
   number, else the one contact whose name is its legal name; a contact
   another record links is said, never offered. Read only: the links are
   made from the list by hand. */
export function creatorMatches(reqs: any[], creators: any[], links: any[], contacts: any[]) {
  const linked = new Set(links.filter((l) => l.kind === 'creator').map((l) => String(l.record_id)));
  const taken = new Map<number, string>(links.map((l) => [Number(l.contact_id), String(l.kind)]));
  const latest = new Map<string, any>();
  for (const r of reqs) {
    const k = String(r.creator_id), had = latest.get(k);
    if (!had || String(r.decided_at || '') > String(had.decided_at || '')) latest.set(k, r);
  }
  const live = contacts.filter((c) => c && c.id && !c.is_archived);
  const out: any[] = [];
  for (const cr of creators) {
    const r = latest.get(String(cr.id));
    if (!r || linked.has(String(cr.id))) continue;
    const id = digits(r.id_no), name = words(r.legal_name);
    let hits = id.length >= 6 ? live.filter((c) => digits(c.reg_no) === id) : [];
    let why = 'id';
    if (!hits.length && name) { hits = live.filter((c) => words(c.legal_name) === name || words(c.other_name) === name); why = 'name'; }
    if (hits.length > 1) {
      const sup = hits.filter((c) => (c.types || []).includes('supplier'));
      if (sup.length === 1) hits = sup;
    }
    const one = hits.length === 1 ? hits[0] : null;
    out.push({ creator: cr.id, code: cr.creator_code, name: r.legal_name, why: one ? why : hits.length ? 'several' : 'none',
      contact: one ? Number(one.id) : null, contact_code: one ? one.contact_code || null : null,
      contact_name: one ? one.legal_name || null : null, supplier: one ? (one.types || []).includes('supplier') : null,
      taken: one && taken.has(Number(one.id)) ? taken.get(Number(one.id)) : null,
      several: hits.length > 1 ? hits.slice(0, 5).map((c) => c.contact_code || String(c.id)) : undefined });
  }
  return out.sort((a, b) => String(a.code).localeCompare(String(b.code)));
}
async function matchCreators(req: Request, origin: string | null): Promise<Response> {
  const svc = svcDb();
  const ok = await svc.rpc('wake_secret_ok', { p_given: req.headers.get('x-adspace-wake') || '' });
  if (ok.error || ok.data !== true) return json({ error: 'unauthorised' }, 401, origin);
  /* Every row, a thousand at a time: PostgREST answers a thousand at most,
     and a list cut short would offer a contact already linked (audit
     2026-11-11). */
  const every = async (make: () => any, keys: string[]) => {
    const out: any[] = [];
    for (let at = 0; ; at += 1000) {
      let q = make();
      for (const k of keys) q = q.order(k, { ascending: true });
      const r = await q.range(at, at + 999);
      if (r.error) return { data: null, error: r.error };
      out.push(...(r.data || []));
      if ((r.data || []).length < 1000) return { data: out, error: null };
    }
  };
  const [reqs, crs, lks] = await Promise.all([
    every(() => svc.from('creator_pay_requests').select('creator_id, id_no, legal_name, decided_at').eq('status', 'approved'), ['id']),
    every(() => svc.from('creators').select('id, creator_code'), ['id']),
    every(() => svc.from('bukku_links').select('kind, record_id, contact_id'), ['kind', 'record_id'])
  ]);
  if (reqs.error || crs.error || lks.error) return json({ error: 'needs-update' }, 200, origin);
  const rows = creatorMatches(reqs.data || [], crs.data || [], lks.data || [], await allContacts());
  return json({ ok: true, rows }, 200, origin);
}

/* Bukku's reference no. (`number2`) alone, as a list draws it beside the
   number: `AB2609081 / Reference: XXXX` (2026-11-23). */
export function refNo(x: any): string {
  return String((x && x.number2) || '').trim().slice(0, 60);
}

// ---- A creator's bills (2026-11-09, CREATOR PAYMENTS) -------------------------
/* Every purchase bill of the creator's Bukku contact, a hundred a page, its
   reference read where Bukku keeps it (the bill's reference no., else its
   description or remarks); a void bill is left out, a draft kept as one
   (2026-11-13: Create bill makes drafts, read Draft in Bukku). */
export function billOf(x: any) {
  const ref = [x.number2, x.reference, x.title, x.description, x.remarks].filter((v) => v != null && String(v).trim() !== '')
    .map((v) => String(v).trim()).join(' ').slice(0, 200);
  return { id: Number(x.id), number: String(x.number || ''), ref, ref_no: refNo(x), date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? String(x.date) : null,
    amount: cents(x.amount), balance: x.balance == null || x.balance === '' ? null : cents(x.balance),
    currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
    draft: String(x.status || '') === 'draft' };
}
/* The latest date among the payments, credits and refunds Bukku applied
   to a bill (its `linked_items` that are not bills), else null. A sales
   invoice's the same, `self` naming what is no payment (2026-11-19). */
export function paidOn(bill: any, self: RegExp = /bill/): string | null {
  const ds = ((bill && bill.linked_items) || [])
    .filter((l: any) => l && !self.test(String(l.type || '')) && /^\d{4}-\d{2}-\d{2}$/.test(String(l.date || '')))
    .map((l: any) => String(l.date)).sort();
  return ds.length ? ds[ds.length - 1] : null;
}
/* `made`: a bill Create bill just made, by Bukku's own ID, held to its
   booking from then on (`made_for`), whatever its reference reads later. */
async function creatorBills(creator: string, contact: number, made?: { id: number; option: string } | { id: number; option: string }[]): Promise<any> {
  const pins = (Array.isArray(made) ? made : made ? [made] : []).filter((m) => m && m.id > 0);
  const out: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await bukku('GET', `/purchases/bills?contact_id=${contact}&page=${page}&page_size=100`);
    const rows = (r && r.transactions) || [];
    for (const x of rows) {
      if (!x || !x.id || Number(x.contact_id) !== contact) continue;
      if (x.status && !['draft', 'ready', 'paid'].includes(String(x.status))) continue;
      const b: any = billOf(x);
      const pin = pins.find((m) => m.id === b.id);
      if (pin) b.made_for = pin.option;
      out.push(b);
    }
    const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
    const total = Number(r && r.paging && r.paging.total) || 0;
    if (!rows.length || page * per >= total || rows.length < per) break;
  }
  /* A paid bill's day is its payments' (2026-11-12, the user: "it should
     follow Bukku's bill payment voucher"): a bill read alone lists what was
     applied to it, each with its date; the latest is the day it was paid.
     Read once a bill, ten a run, so a night never reads a creator's whole
     history again. */
  const known = new Set<number>();
  try {
    const kept = await svcDb().from('creator_bills').select('bill_id').eq('creator_id', creator).not('paid_on', 'is', null);
    for (const k of ((kept && kept.data) || []) as any[]) known.add(Number(k.bill_id));
  } catch (_e) { /* none known: the day is read again, ten a run */ }
  let asked = 0;
  for (const b of out) {
    if (asked >= 10 || b.draft || b.balance == null || b.balance > 0 || known.has(b.id)) continue;
    asked++;
    try { b.paid_on = paidOn(await bukku('GET', `/purchases/bills/${b.id}`).then((r: any) => (r && r.transaction) || null)); }
    catch (_e) { /* left for the next read */ }
  }
  const t = await svcDb().rpc('creator_bills_take', { p_creator: creator, p_contact: contact, p_rows: out });
  if (t.error) { console.error('bukku-sync: bills not kept', creator, t.error.message); return { error: 'not-filed' }; }
  return t.data || { error: 'not-filed' };
}

/* The chart of accounts flattened (parents and their children), the expense
   and cost of sales accounts alone, A to Z by code. */
export function expenseAccounts(raw: any): any[] {
  const top = Array.isArray(raw) ? raw : ((raw && (raw.items || raw.data)) || []);
  const out: any[] = [];
  const walk = (list: any[]) => {
    for (const a of list || []) {
      if (!a) continue;
      if (a.id && /expense|cost_of_sales/.test(String(a.type || '')) && !a.is_archived)
        out.push({ id: Number(a.id), code: String(a.code || ''), name: String(a.name || '').slice(0, 120), type: String(a.type) });
      if (Array.isArray(a.children)) walk(a.children);
    }
  };
  walk(top);
  return out.sort((x, y) => (x.code || x.name).localeCompare(y.code || y.name, 'en', { numeric: true }));
}
/* A bill of the contact already holding the Job reference, drafts included,
   so a second press, or one made by hand, is never made twice. */
async function billHolding(contact: number, ref: string): Promise<string | null> {
  const key = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const k = key(ref);
  if (k.length < 4) return null;
  const r = await bukku('GET', `/purchases/bills?search=${encodeURIComponent(ref)}&contact_id=${contact}&page=1&page_size=100`);
  for (const x of ((r && r.transactions) || []) as any[]) {
    if (!x || Number(x.contact_id) !== contact || String(x.status || '') === 'void') continue;
    /* The reference matched whole in one field, as invoiceHolding does: a
       match inside a longer one took ADC0001/CC1001's bill for
       ADC0001/CC100's (the Bukku review, 2026-11-25). */
    if ([x.number2, x.reference].some((f) => key(f) === k)) return String(x.number || x.id);
  }
  return null;
}
/* The bill as Bukku's Create Bill takes it (2026-11-15, the user's example):
   on credit, the Job reference in its reference no., one line of the KOC fee
   item (found by its SKU) at the fee, on the account found by its code, with
   the classification code set, no tax, a draft for the team to post. */
export function billBody(p: any, item: any): Record<string, unknown> {
  const line: Record<string, unknown> = { account_id: Number(item.account_id), product_id: Number(item.product_id),
    description: billLine(p), unit_price: Number(p.amount), quantity: 1, classification_code: String(item.classification_code) };
  if (item.product_unit_id) line.product_unit_id = Number(item.product_unit_id);
  const out: Record<string, unknown> = {
    payment_mode: 'credit', contact_id: Number(p.contact_id), number2: String(p.ref).slice(0, 50), date: String(p.date),
    currency_code: p.currency === 'SGD' ? 'SGD' : homeCode(), exchange_rate: p.currency === 'SGD' ? Number(p.fx) : 1,
    tax_mode: 'exclusive', description: String(p.description || '').slice(0, 200),
    /* A draft for the team to check and post in Bukku, its e-Invoice action
       NORMAL (2026-11-13, the user: "Keep it normal and draft at bukku"). */
    status: 'draft', myinvois_action: 'NORMAL',
    form_items: [line]
  };
  if (p.due) out.due_date = String(p.due);
  return out;
}
/* The line's words: KOC Fee - Client: {brand} ({campaign}) ({creator}). */
export function billLine(p: any): string {
  return ('KOC Fee - Client: ' + String(p.client_name || '') + ' (' + String(p.campaign || '') + ') (' + String(p.creator_name || '') + ')').slice(0, 255);
}
/* The product of a SKU among Bukku's products, its base unit; archived left out. */
export function productOf(raw: any, sku: string): any {
  const list = Array.isArray(raw) ? raw : ((raw && (raw.products || raw.items || raw.data)) || []);
  const k = String(sku || '').trim().toUpperCase();
  const p = (list as any[]).find((x) => x && x.id && !x.is_archived && String(x.sku || '').trim().toUpperCase() === k);
  if (!p) return null;
  const units = (Array.isArray(p.units) ? p.units : []) as any[];
  const u = units.find((x) => x && x.is_base) || units[0];
  return { product_id: Number(p.id), product_unit_id: u && u.id ? Number(u.id) : null, has_units: units.length > 0 };
}
/* The account of a code in the chart of accounts, children included. */
export function accountOf(raw: any, code: string): number | null {
  const k = String(code || '').trim().toUpperCase();
  let hit: number | null = null;
  const walk = (list: any[]) => {
    for (const a of list || []) {
      if (!a || hit) continue;
      if (a.id && !a.is_archived && String(a.code || '').trim().toUpperCase() === k) { hit = Number(a.id); return; }
      if (Array.isArray(a.children)) walk(a.children);
    }
  };
  walk(Array.isArray(raw) ? raw : ((raw && (raw.items || raw.data)) || []));
  return hit;
}
/* The item a creator's bill is made on, from the Business settings the
   database answered: the product by its SKU, the account by its code; a run
   of bills reads it once (see createbill). */
async function billItem(p: any, seen?: Map<string, any>): Promise<any> {
  const key = [p.sku, p.account_code, p.class_code].join('|');
  if (seen && seen.has(key)) return seen.get(key);
  const v = await billItemRead(p);
  if (seen && !v.error) seen.set(key, v);
  return v;
}
async function billItemRead(p: any): Promise<any> {
  const r = await bukku('GET', `/products?search=${encodeURIComponent(String(p.sku))}&page=1&page_size=100`);
  const prod = productOf(r, String(p.sku));
  if (!prod) return { error: 'no-product', sku: String(p.sku) };
  if (!prod.has_units) {
    const d = await bukku('GET', `/products/${prod.product_id}`);
    const again = productOf([(d && d.product) || {}], String(p.sku));
    if (again) prod.product_unit_id = again.product_unit_id;
  }
  const a = await bukku('POST', '/v2/lists', { lists: ['accounts'], params: {} });
  const acc = accountOf(a && a.accounts, String(p.account_code));
  if (!acc) return { error: 'no-bukku-account', code: String(p.account_code) };
  return { product_id: prod.product_id, product_unit_id: prod.product_unit_id, account_id: acc, classification_code: String(p.class_code) };
}
// ---- A quotation's invoices as Bukku drafts (2026-11-17) ---------------------
/* An invoice of the contact already holding the reference (the quotation's
   and the cycle's), drafts included, so a second press makes nothing. The
   reference is matched whole in one field: the service cycle's is the start
   of the advertising budget's (`… · Ads`), so a match inside a longer one
   would take the budget's invoice for the service's (review, 2026-11-17). */
async function invoiceHolding(contact: number, ref: string): Promise<{ id: number; number: string; amount: number | null } | null> {
  const key = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const k = key(ref);
  if (k.length < 6) return null;
  const r = await bukku('GET', `/sales/invoices?search=${encodeURIComponent(ref)}&contact_id=${contact}&page=1&page_size=100`);
  for (const x of ((r && r.transactions) || []) as any[]) {
    if (!x || Number(x.contact_id) !== contact || String(x.status || '') === 'void') continue;
    if ([x.number2, x.reference].some((f) => key(f) === k))
      /* Bukku's own total (the review of 2026-11-24): an invoice found there
         is filed at what Bukku holds, never the portal's sum. */
      return { id: Number(x.id || 0), number: String(x.number || x.id),
        amount: bukkuAmount(x) };
  }
  return null;
}
/* The income account a Bukku product sells to, as Bukku's own form fills it. */
export function saleAccountOf(prod: any): number | null {
  if (!prod) return null;
  for (const k of ['sale_account_id', 'sales_account_id', 'income_account_id', 'revenue_account_id']) {
    const v = Number(prod[k] || (prod.sale && prod.sale[k.replace(/^sales?_/, '')]) || 0);
    if (v > 0) return v;
  }
  const s = prod.sale || prod.sales || null;
  if (s && Number(s.account_id) > 0) return Number(s.account_id);
  return null;
}
/* Each line's Bukku product by its Rate Card SKU, its base unit and the
   income account it sells to; a line with no SKU or no product is named. */
async function invoiceItems(lines: any[]): Promise<any> {
  const out: any[] = [];
  const seen: Record<string, any> = {};
  for (const l of lines) {
    const sku = String(l.sku || '').trim();
    if (!sku) return { error: 'no-sku', line: String(l.label || '') };
    if (!seen[sku]) {
      const r = await bukku('GET', `/products?search=${encodeURIComponent(sku)}&page=1&page_size=100`);
      const prod = productOf(r, sku);
      if (!prod) return { error: 'no-product', sku, line: String(l.label || '') };
      const d = await bukku('GET', `/products/${prod.product_id}`);
      const full = (d && d.product) || {};
      if (!prod.has_units) { const again = productOf([full], sku); if (again) prod.product_unit_id = again.product_unit_id; }
      prod.account_id = saleAccountOf(full);
      seen[sku] = prod;
    }
    out.push(seen[sku]);
  }
  return { items: out };
}
/* The invoice as Bukku's Create Invoice takes it: the reference in its
   second number, a line a service at its rate after the term percentage
   with its tax code, a draft for finance to check and post. */
export function invoiceBody(p: any, items: any[] | null, budgetAccount: number | null): Record<string, unknown> {
  const lines = (p.lines || []) as any[];
  const form = lines.map((l, i) => {
    const it: Record<string, unknown> = { description: String(l.label || '').slice(0, 255),
      unit_price: Number(l.unit), quantity: Number(l.qty || 1) };
    const pr = items && items[i];
    if (pr) {
      it.product_id = Number(pr.product_id);
      if (pr.product_unit_id) it.product_unit_id = Number(pr.product_unit_id);
      if (pr.account_id) it.account_id = Number(pr.account_id);
    }
    if (budgetAccount) it.account_id = budgetAccount;
    if (l.tax) it.tax_code_id = Number(l.tax);
    return it;
  });
  return {
    contact_id: Number(p.contact_id), number2: String(p.ref).slice(0, 50), date: String(p.date),
    currency_code: p.currency === 'SGD' ? 'SGD' : homeCode(), exchange_rate: p.currency === 'SGD' ? Number(p.fx) : 1,
    tax_mode: 'exclusive', description: String(p.description || '').slice(0, 200),
    status: 'draft', myinvois_action: 'NORMAL', form_items: form
  };
}
/* The line a campaign's invoice copies (CAMPAIGN INVOICE FROM BUKKU,
   2026-11-25): the model invoice's first line, by its number, read whole;
   its product, unit, account and tax code. Null where Bukku holds no such
   invoice or it has no line. */
async function modelLine(number: string): Promise<any | null> {
  const k = String(number || '').trim().toUpperCase();
  if (!k) return null;
  const r = await bukku('GET', `/sales/invoices?search=${encodeURIComponent(k)}&page=1&page_size=100`);
  const hit = ((r && r.transactions) || []).find((x: any) => x && String(x.number || '').toUpperCase() === k);
  if (!hit) return null;
  const whole = await oneInvoice(Number(hit.id));
  const line = whole && Array.isArray(whole.form_items) ? whole.form_items[0] : null;
  if (!line) return null;
  const n = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
  return { product_id: n(line.product_id), product_unit_id: n(line.product_unit_id), account_id: n(line.account_id), tax_code_id: n(line.tax_code_id) };
}
/* The campaign's invoice as Bukku's Create Invoice takes it: one line a
   booked creator (`{creator} · {campaign}`) at the client rate, on the
   model's product, account and tax code (no tax code where the client is
   billed no SST), the reference in its second number, a draft. */
export function campaignInvoiceBody(p: any, model: any): Record<string, unknown> {
  const form = ((p.lines || []) as any[]).map((l) => {
    const it: Record<string, unknown> = { description: String(l.label || '').slice(0, 255), unit_price: Number(l.amount), quantity: 1 };
    if (model.product_id) it.product_id = model.product_id;
    if (model.product_unit_id) it.product_unit_id = model.product_unit_id;
    if (model.account_id) it.account_id = model.account_id;
    if (model.tax_code_id && p.sst !== false) it.tax_code_id = model.tax_code_id;
    return it;
  });
  return {
    contact_id: Number(p.contact_id), number2: String(p.ref).slice(0, 50), date: String(p.date),
    currency_code: p.currency === 'SGD' ? 'SGD' : homeCode(), exchange_rate: p.currency === 'SGD' ? Number(p.fx) : 1,
    tax_mode: 'exclusive', description: String(p.description || '').slice(0, 200),
    status: 'draft', myinvois_action: 'NORMAL', form_items: form
  };
}
/* An invoice as the Finance pane reads it: its number, amount, the state
   Bukku holds (Draft; Paid where no balance stands; Overdue past its due
   date; else Issued), its PDF (Bukku's own link) and its page in Bukku. */
export function campaignInvoiceOf(x: any, today: string, sub: string): Record<string, unknown> {
  const st = String(x.status || '');
  const bal = x.balance == null || x.balance === '' ? null : cents(x.balance);
  const terms = (Array.isArray(x.term_items) ? x.term_items : []).map((t: any) => String((t && t.date) || ''))
    .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const due = terms.length ? terms[terms.length - 1] : String(x.date || '').slice(0, 10);
  const state = st === 'draft' ? 'draft' : ['void', 'voided'].includes(st) ? 'void'
    : bal !== null && bal <= 0 ? 'paid' : /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today ? 'overdue' : 'issued';
  const s = String(sub || '').replace(/\.bukku\.my$/i, '');
  const link = String(x.short_link || '');
  return { number: String(x.number || ''), bukku: Number(x.id || 0), state, amount: x.amount == null ? null : cents(x.amount), balance: bal,
    currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
    pdf: LINK.test(link) ? link : null,
    web: /^[a-z0-9-]+$/i.test(s) && Number(x.id) > 0 ? `https://${s}.bukku.my/sales/invoices/${Number(x.id)}` : null };
}
/* A creator bill's page in Bukku: found by its number among the bills the
   caller reads on the creator's Payment pane, then on the creator's contact. */
export function billWeb(sub: string, id: number): string | null {
  const s = String(sub || '').replace(/\.bukku\.my$/i, '');
  return /^[a-z0-9-]+$/i.test(s) && id > 0 ? `https://${s}.bukku.my/purchases/bills/${id}` : null;
}

// ---- A billing entity from Bukku (2026-10-29, one step 2026-10-30) ------------
/* Add entity's Bukku customers (the user, 2026-10-30: "just add and pull
   from Bukku instead of the multiple steps"). Held as the overdue invoices
   are (`invoice_scope`): Clients: Billing at Work, a contact linked to a
   client the colleague sees, any other only for a colleague who sees every
   client. `contacts` lists them once; `adopt` adds one to the client as a
   billing entity linked to it, then holds the link, so its details are
   Bukku's from the first read. */
async function contactsAction(action: string, body: Record<string, any>, db: any, origin: string | null): Promise<Response> {
  const sc = await db.rpc('invoice_scope');
  if (sc.error) return json({ error: 'needs-update' }, 200, origin);
  const scope = sc.data || {};
  if (scope.error) return json({ error: scope.error }, 200, origin);
  if (scope.send !== true) return json({ error: 'denied' }, 200, origin);
  const linked = new Set<number>((scope.links || []).map((l: any) => Number(l.contact)));
  const may = (id: number) => scope.all === true || linked.has(id);
  const customer = (c: any) => (c.types || []).includes('customer') && !c.is_archived;

  if (action === 'adopt') {
    const id = Number(body.contact), client = String(body.client || '');
    if (!(id > 0) || !/^[0-9a-f-]{36}$/i.test(client)) return json({ error: 'bad-request' }, 400, origin);
    if (!may(id)) return json({ error: 'denied' }, 200, origin);
    const c = await contactOf(id);
    if (!c || !customer(c)) return json({ error: 'bukku-gone' }, 200, origin);
    const vals = valuesOf(c);
    const { person: _person, ...entity } = vals;
    const r = await db.rpc('client_entity_from_bukku', { p_client: client, p_contact: id, p_code: c.contact_code || null, p_values: entity });
    if (r.error) return json({ error: 'needs-update' }, 200, origin);
    const d = r.data || {};
    if (d.error) return json(d, 200, origin);
    if (!d.held) {
      const m = await db.rpc('bukku_read_may', { p_kind: 'entity', p_id: d.id, p_level: 'work' });
      const md = (m.data || {}) as any;
      if (!m.error && md.linked) {
        const pr = md.portal || {};
        await take(md.me, 'entity', d.id, vals, await hashOf(vals), differs(pr, vals, pr.country === 'SG' ? 'SG' : 'MY'), 'hold');
      }
    }
    return json({ ok: true, id: d.id, main: d.main === true, held: d.held === true, code: c.contact_code || null }, 200, origin);
  }

  if (scope.all !== true && !linked.size) return json({ ok: true, contacts: [] }, 200, origin);
  const q = String(body.q || '').trim().slice(0, 80);
  const want = words(q).split(' ').filter(Boolean), reg = digits(q);
  if (q && (q.length < 2 || (!want.length && reg.length < 4))) return json({ ok: true, contacts: [] }, 200, origin);
  const hit = (c: any) => {
    if (!q) return true;
    const name = words(c.legal_name) + ' ' + words(c.other_name);
    return (want.length && want.every((w) => name.includes(w))) || (reg.length >= 4 && digits(c.reg_no).includes(reg));
  };
  const found = (await allContacts()).filter((c) => customer(c) && may(Number(c.id)) && hit(c))
    .sort((a, b) => String(a.legal_name).localeCompare(String(b.legal_name))).slice(0, q ? 8 : 2000)
    .map((c) => ({ id: c.id, code: c.contact_code, name: c.legal_name, other: c.other_name || null, reg_no: c.reg_no || null,
      held: linked.has(Number(c.id)) }));
  return json({ ok: true, contacts: found }, 200, origin);
}

// ---- Overdue invoices (2026-10-28) -------------------------------------------
/* Malaysia's day: the one a due date is counted against. */
/* The agency's today, in the profile's zone (release 4, B3). */
export function todayMY(now = Date.now()): string { return zoneDay(now); }
const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/* The total Bukku answers for an invoice, null where it names none: a
   quotation's invoice is filed at what Bukku holds, never the portal's
   sum (code audit 2026-11-29). */
const bukkuAmount = (x: any): number | null =>
  !x || x.amount == null || x.amount === '' || !Number.isFinite(Number(x.amount)) ? null : cents(x.amount);
const LINK = /^https:\/\/[a-z0-9-]+\.bukku\.my\/[A-Za-z0-9/_-]+$/;
/* Bukku's own due date where an invoice carries no instalments (2026-12-01;
   the user: "Bukku has a due date. Is it possible through API?"): a due date
   Bukku answers on the invoice, else the days of its payment term
   (`term_id`), else of its contact's (`default_term_id`), from its date
   (`withBukkuTerms` sets it as `_due`); none, and it is due on issue. A
   term's days are its own figure where Bukku answers one, else the figure
   its name carries (Net 30), none for Due on receipt or Cash. */
export function termDays(t: any): number | null {
  if (!t) return null;
  for (const k of ['days', 'due_days', 'term_days', 'net_days', 'number_of_days']) {
    const n = Number(t[k]);
    if (t[k] != null && t[k] !== '' && Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  const name = String(t.name || '');
  const d = (name.match(/\d+/) || [])[0];
  if (d) return Number(d);
  return /receipt|immediate|cash|c\.?o\.?d/i.test(name) ? 0 : null;
}
export function bukkuDue(inv: any): string | null {
  const own = String((inv && inv.due_date) || '').slice(0, 10);
  if (DAY_RE.test(own)) return own;
  const set = String((inv && inv._due) || '');
  return DAY_RE.test(set) ? set : null;
}
/* Each invoice with no instalment dates and no due date of its own takes
   its payment term's: the terms read once, the contacts only where an
   invoice names no term. Bukku not answering leaves it due on its date. */
export async function withBukkuTerms(rows: any[]): Promise<any[]> {
  const bare = (x: any) => x && !bukkuDue(x) &&
    !(Array.isArray(x.term_items) && x.term_items.some((t: any) => DAY_RE.test(String((t && t.date) || ''))));
  const need = rows.filter(bare);
  if (!need.length) return rows;
  const days = new Map<number, number | null>((await termsOf()).map((t: any) => [Number(t.id), termDays(t)]));
  if (!days.size) return rows;
  let contacts: Map<number, number> | null = null;
  for (const x of need) {
    let d = x.term_id != null ? days.get(Number(x.term_id)) : undefined;
    if (d == null) {
      if (!contacts) {
        contacts = new Map();
        try { for (const c of await allContacts()) if (c && c.default_term_id) contacts.set(Number(c.id), Number(c.default_term_id)); } catch { /* kept as dated */ }
      }
      const tid = contacts.get(Number(x.contact_id));
      d = tid != null ? days.get(tid) : undefined;
    }
    const date = String(x.date || '').slice(0, 10);
    if (d != null && d > 0 && DAY_RE.test(date)) x._due = addDay(date, d);
  }
  return rows;
}
/* The one rule for what of an invoice is still owed, instalment by
   instalment (2026-12-01; the user: Payments and Overdue invoices read one
   overdue): each unpaid instalment's date and what of it is open, `i` its
   place among `of`. One date (or none): the whole balance on it (else on the
   invoice's date). Instalments with balances of their own: those still
   open. Read whole, instalments without balances: what is paid (the invoice
   less its balance) set against their amounts in date order, else the whole
   balance on the earliest date, never taken for paid (review 2026-10-29, 3
   and 5). Null where a list row's instalments carry no balances (the
   invoice is read whole then); none where nothing is owed. Overdue
   invoices reads it live (`overdueOf`, `overdueWhole`) and `bukku_docs`
   keeps it (`docOf` `terms`), so both views count one overdue. */
export function openTerms(inv: any, whole = false): any[] | null {
  const bal = cents(inv.balance);
  if (!(bal > 0) || (inv.status && inv.status !== 'ready')) return [];
  const terms = (Array.isArray(inv.term_items) ? inv.term_items : []).filter((t: any) => t && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || '')))
    .slice().sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
  const of = terms.length;
  if (of <= 1) {
    const due = (terms[0] && terms[0].date) || bukkuDue(inv) || String(inv.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(due) ? [{ due, open: bal, i: 1, of: 1 }] : [];
  }
  if (terms.every((t: any) => t.balance != null)) {
    return terms.map((t: any, k: number) => ({ due: t.date, open: cents(t.balance), i: k + 1, of })).filter((t: any) => t.open > 0);
  }
  if (!whole) return null;
  const total = cents(inv.amount);
  if (total >= bal && terms.every((t: any) => t.amount != null && Number.isFinite(Number(t.amount)))) {
    let left = cents(total - bal);
    const out: any[] = [];
    terms.forEach((t: any, k: number) => {
      const amt = cents(t.amount);
      const open = cents(Math.max(0, amt - left));
      left = cents(Math.max(0, left - amt));
      if (open > 0) out.push({ due: t.date, open, i: k + 1, of });
    });
    return out;
  }
  return [{ due: terms[0].date, open: bal, i: 1, of: 1 }];
}
/* What of the open instalments is past its date on `today`: their sum (never
   more than the balance), due on the first of them, named by the ones it
   covers. Null where nothing is overdue. */
function overdueFrom(open: any[], bal: number, today: string): any | null {
  const past = open.filter((t: any) => t.due < today && t.open > 0);
  if (!past.length) return null;
  const amount = cents(Math.min(bal, past.reduce((n: number, t: any) => n + t.open, 0)));
  if (!(amount > 0)) return null;
  const first = past[0], last = past[past.length - 1];
  return { amount, due: first.due, part: first.of > 1 ? { n: last.i, from: first.i, to: last.i, of: first.of } : null };
}
/* What of an invoice is overdue from a list row: undefined where its
   instalments carry no balance of their own (then it is read whole). */
export function overdueOf(inv: any, today: string): any | null | undefined {
  const open = openTerms(inv, false);
  if (open === null) return undefined;
  return overdueFrom(open, cents(inv.balance), today);
}
/* What of an invoice read whole is overdue: `openTerms` read whole. */
export function overdueWhole(inv: any, today: string): any | null {
  return overdueFrom(openTerms(inv, true) || [], cents(inv.balance), today);
}
/* An unpaid invoice not yet past its date (a client's Billing lists these
   too): its balance, due on its earliest unpaid instalment, else its date. */
export function dueOf(inv: any): any | null {
  const bal = cents(inv.balance);
  if (!(bal > 0) || (inv.status && inv.status !== 'ready')) return null;
  const terms = (Array.isArray(inv.term_items) ? inv.term_items : []).filter((t: any) => t && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || '')))
    .slice().sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
  const open = terms.filter((t: any) => t.balance == null || cents(t.balance) > 0);
  const due = (open[0] && open[0].date) || (terms[0] && terms[0].date) || bukkuDue(inv) || String(inv.date || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(due) ? { amount: bal, due, part: null } : null;
}
function lineOf(inv: any, od: any, today: string) {
  const days = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(od.due + 'T00:00:00Z')) / 86400000);
  const link = String(inv.short_link || '');
  return { id: Number(inv.id), number: String(inv.number || ''), ref_no: refNo(inv), date: String(inv.date || ''), due: od.due, days,
    amount: od.amount, balance: cents(inv.balance), total: cents(inv.amount),
    currency: /^[A-Z]{3}$/.test(String(inv.currency_code || '')) ? String(inv.currency_code) : homeCode(),
    link: LINK.test(link) ? link : null, part: od.part,
    contact: Number(inv.contact_id), contact_name: String(inv.contact_name || ''), contact_email: String(inv.contact_email || '') };
}
/* Every invoice still owing, a hundred a page: Bukku's Outstanding and
   Overdue lists together, each once. One client's Billing asks for its own
   contacts alone (review 2026-10-29, 12); every row is still held to the
   contacts asked for by the caller, so a filter Bukku did not apply costs
   time, never a wrong row. */
async function unpaid(contacts?: number[]): Promise<any[]> {
  const seen = new Map<number, any>();
  const by = contacts && contacts.length && contacts.length <= 5 ? contacts.map((c) => `&contact_id=${c}`) : [''];
  for (const who of by) for (const ps of ['OVERDUE', 'OUTSTANDING']) {
    for (let page = 1; page <= 50; page++) {
      const r = await bukku('GET', `/sales/invoices?payment_status=${ps}&status=ready&page=${page}&page_size=100${who}`);
      const rows = (r && r.transactions) || [];
      for (const x of rows) if (x && x.id && !seen.has(Number(x.id))) seen.set(Number(x.id), x);
      const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
      const total = Number(r && r.paging && r.paging.total) || 0;
      if (!rows.length || page * per >= total || rows.length < per) break;
    }
  }
  return Array.from(seen.values());
}
/* A month's invoices (the content loop, phase 3, 2026-11-10): every invoice
   Bukku holds for the contacts asked, dated within the month's own span,
   paid or not, never a draft or a void. Read, never written. */
export async function monthInvoices(contacts: number[], from: string, to: string): Promise<any[]> {
  const want = new Set(contacts.map(Number));
  const out: any[] = [];
  for (const c of Array.from(want).slice(0, 10)) {
    for (let page = 1; page <= 10; page++) {
      const r = await bukku('GET', `/sales/invoices?contact_id=${c}&date_from=${from}&date_to=${to}&status=ready&page=${page}&page_size=100`);
      const rows = (r && r.transactions) || [];
      for (const x of rows) {
        const d = String(x && x.date || '').slice(0, 10);
        if (!x || !want.has(Number(x.contact_id)) || d < from || d > to || out.some((o) => o.id === Number(x.id))) continue;
        const link = String(x.short_link || '');
        out.push({ id: Number(x.id), number: String(x.number || '').slice(0, 60), date: d, amount: cents(x.amount),
          currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
          paid: x.balance == null || x.balance === '' ? null : cents(x.balance) <= 0, link: LINK.test(link) ? link : null });
      }
      const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
      const total = Number(r && r.paging && r.paging.total) || 0;
      if (!rows.length || page * per >= total || rows.length < per) break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}
/* A client's own invoices on its portal (2026-11-25, the client portal's
   release 2): every invoice Bukku holds for the contacts asked, dated in
   the last 24 months, paid or not, never a draft or a void, a hundred a
   page and three pages a contact. Read, never written. Its due date is the
   earliest instalment still owing, else the last, else the invoice's date;
   its state Paid where no balance stands, Overdue where its due date has
   passed, else Outstanding. */
/* The client portal's invoice reads, kept a client's contacts at a time. */
const PORTAL_KEEP_MS = 3 * 60 * 1000;
const portalKept = new Map<string, { at: number; read: Promise<any[]> }>();
export async function portalInvoices(contacts: number[], today: string): Promise<any[]> {
  const want = new Set(contacts.map(Number));
  const from = monthStart(today, 24);
  const out: any[] = [];
  for (const c of Array.from(want).slice(0, 10)) {
    for (let page = 1; page <= 3; page++) {
      const r = await bukku('GET', `/sales/invoices?contact_id=${c}&date_from=${from}&date_to=${today}&status=ready&page=${page}&page_size=100`);
      const rows = (r && r.transactions) || [];
      for (const x of rows) {
        const d = String(x && x.date || '').slice(0, 10);
        if (!x || !want.has(Number(x.contact_id)) || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d < from || (x.status && x.status !== 'ready') ||
            out.some((o) => o.id === Number(x.id))) continue;
        const terms = (Array.isArray(x.term_items) ? x.term_items : []).filter((t: any) => t && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || '')))
          .slice().sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
        const open = terms.filter((t: any) => t.balance == null || cents(t.balance) > 0);
        const due = String((open[0] && open[0].date) || (terms.length && terms[terms.length - 1].date) || d);
        const bal = x.balance == null || x.balance === '' ? 0 : cents(x.balance);
        const link = String(x.short_link || '');
        out.push({ id: Number(x.id), number: String(x.number || '').slice(0, 60), date: d, due, amount: cents(x.amount), balance: bal,
          currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
          state: bal <= 0 ? 'paid' : due < today ? 'overdue' : 'outstanding', link: LINK.test(link) ? link : null });
      }
      const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
      const total = Number(r && r.paging && r.paging.total) || 0;
      if (!rows.length || page * per >= total || rows.length < per) break;
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
}
async function oneInvoice(id: number): Promise<any | null> {
  return bukku('GET', `/sales/invoices/${id}`).then((r) => (r && r.transaction) || null)
    .catch((e) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; });
}
/* Several invoices read whole, five at a time, in the order asked. */
async function manyInvoices(ids: number[]): Promise<(any | null)[]> {
  const out: (any | null)[] = [];
  for (let i = 0; i < ids.length; i += 5) out.push(...await Promise.all(ids.slice(i, i + 5).map((id) => oneInvoice(id))));
  return out;
}
/* Every account's name by its id (CASH FLOW, 2026-12-01), the chart read
   once a run through Bukku's lists (a read, though Bukku asks it by POST). */
async function chartNames(): Promise<Map<number, string>> {
  try { const r = await bukku('POST', '/v2/lists', { lists: ['accounts'], params: {} }); return accountNames(r && r.accounts); }
  catch (e) { if (e instanceof BukkuError && (e.code === 'bukku-token' || e.code === 'bukku-unreachable')) throw e; return new Map(); }
}
/* The chart of accounts as Bukku lists it (payroll's preselection). */
async function chartAccounts(): Promise<any> {
  const r = await bukku('POST', '/v2/lists', { lists: ['accounts'], params: {} });
  return r && r.accounts;
}
// ---- Payment patterns (2026-11-19) -------------------------------------------
/* What Clients' Payments view reads (`payment_analysis`): Bukku's sales
   invoices of the last 24 months and suppliers' purchase bills, kept in
   `bukku_docs` by the service role (`bukku_docs_take`), never written back.
   Each run, in the time it is given: the documents dated in the last 62
   days and every invoice still owing (the new and the moving), then a whole
   read of those whose due date or paid day is not yet known and of those
   that stopped owing since (paid, else voided: let go), every one while
   the run has time (a night's retry carrying on from where the last run
   stopped), then one month further back until 24 months are held. Bukku keeps a
   paid day nowhere in its lists: a document read alone lists what was
   applied to it, and the latest is the day it was paid (`paidOn`). */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export function addDay(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}
/* The first day of the month `back` months before the one holding d. */
export function monthStart(d: string, back = 0): string {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1 - back;
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}
/* A document as `bukku_docs_take` keeps it. Its due date is its last
   instalment's, else Bukku's own (`bukkuDue`: its due date, else its
   payment term's from its date), else (read whole) its date: due on issue;
   a list row with none of these leaves the one held. A paid day only from a whole
   read. Its open instalments (`terms`, each date and what of it is open)
   are `openTerms`, Overdue invoices' own rule; null where a list row
   cannot tell (read whole then). */
export function docOf(x: any, whole = false, kind = '', names?: Map<number, string>): any | null {
  if (!x || !x.id || (!x.contact_id && kind !== 'expense')) return null;
  const date = String(x.date || '').slice(0, 10);
  if (!DAY_RE.test(date)) return null;
  const terms = (Array.isArray(x.term_items) ? x.term_items : []).map((t: any) => String((t && t.date) || ''))
    .filter((t: string) => DAY_RE.test(t)).sort();
  const bal = x.balance == null || x.balance === '' ? null : cents(x.balance);
  if (kind === 'expense') {
    /* Bukku's money out: paid on its date, nothing owed. */
    return { id: Number(x.id), contact: Number(x.contact_id) || 0, name: String(x.contact_name || '').slice(0, 200),
      number: String(x.number || '').slice(0, 60), ref_no: refNo(x), date, due: date, amount: cents(x.amount), balance: 0,
      currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
      paid_on: date, gone: false, terms: null, category: categoryOf(x, names), accounts: x._accounts || null };
  }
  const open = bal == null ? null : openTerms(x, whole);
  return { id: Number(x.id), contact: Number(x.contact_id), name: String(x.contact_name || '').slice(0, 200),
    number: String(x.number || '').slice(0, 60), ref_no: refNo(x), date,
    due: terms.length ? terms[terms.length - 1] : bukkuDue(x) || (whole ? date : null),
    amount: cents(x.amount), balance: bal, currency: /^[A-Z]{3}$/.test(String(x.currency_code || '')) ? String(x.currency_code) : homeCode(),
    paid_on: whole && bal != null && bal <= 0 ? paidOn(x, /invoice|bill|quot|order|deliver/) : null, gone: false,
    terms: open ? open.map((t: any) => ({ due: t.due, open: t.open })) : null, category: categoryOf(x, names), accounts: x._accounts || null };
}
/* The account a document is posted to, as Bukku names it (CASH FLOW,
   2026-12-01: payroll appears under its own account where Bukku records
   it): the document's own account name, else its largest line's (its
   name, else the chart of accounts' name for its account id); none where
   Bukku answers no line. */
export function categoryOf(x: any, names?: Map<number, string>): string | null {
  if (!x) return null;
  const own = String(x.account_name || '').trim();
  if (own) return own.slice(0, 120);
  let best: any = null;
  for (const k of ['bank_items', 'form_items', 'items', 'lines']) {
    for (const l of (Array.isArray(x[k]) ? x[k] : [])) {
      if (!l) continue;
      const amt = Math.abs(Number(l.amount != null ? l.amount : l.total) || 0);
      if (!best || amt > best.amt) best = { amt, l };
    }
  }
  if (!best) return null;
  const n = String(best.l.account_name || (best.l.account && best.l.account.name) || '').trim() ||
    (names && best.l.account_id != null ? names.get(Number(best.l.account_id)) || '' : '');
  return n ? n.slice(0, 120) : null;
}
/* Every account's name by its id, the chart read once a run; none where
   Bukku does not answer (the category is left for a later run). */
export function accountNames(raw: any): Map<number, string> {
  const top = Array.isArray(raw) ? raw : ((raw && (raw.items || raw.data)) || []);
  const out = new Map<number, string>();
  const walk = (list: any[]) => {
    for (const a of list || []) {
      if (!a) continue;
      if (a.id && a.name) out.set(Number(a.id), String(a.name).slice(0, 120));
      if (Array.isArray(a.children)) walk(a.children);
    }
  };
  walk(top);
  return out;
}
/* Where each kind is listed in Bukku: sales invoices, purchase bills, and
   money out (`/banking/expenses`). */
export const DOC_PATH: Record<string, string> = { invoice: '/sales/invoices', bill: '/purchases/bills', expense: '/banking/expenses' };
const liveDoc = (x: any) => !!x && !['draft', 'void', 'voided', 'cancelled'].includes(String(x.status || ''));
async function listDocs(kind: string, query: string, keep: (c: number) => boolean, until: number): Promise<{ rows: any[]; done: boolean }> {
  const base = DOC_PATH[kind];
  const out: any[] = [];
  for (let page = 1; page <= 60; page++) {
    if (Date.now() > until) return { rows: out, done: false };
    const r = await bukku('GET', `${base}?${query}&page=${page}&page_size=100`);
    const rows = (r && r.transactions) || [];
    for (const x of rows) if (liveDoc(x) && keep(Number(x.contact_id) || 0)) out.push(x);
    const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
    const total = Number(r && r.paging && r.paging.total) || 0;
    if (!rows.length || page * per >= total || rows.length < per) break;
  }
  return { rows: out, done: true };
}
/* Payroll never enters the portal (2026-12-01, the user: payroll stays in
   the HR payroll software). The accounts left out are Settings' ticks
   (`payments_left_out`, the service role's), else, until an admin saved
   them, the chart's accounts named as payroll. A bill's or an expense's
   lines posted to one are dropped before anything is kept or logged: a
   document of other lines too keeps those alone (its amount theirs, its
   balance in proportion), one of payroll lines alone is never kept. */
export const PAYROLL = /salar|wage|bonus|allowance|\bepf\b|kwsp|socso|perkeso|\beis\b|\bpcb\b|\bmtd\b|hrdf|hrd corp|payroll/i;
export function payrollAccounts(chart: any): number[] {
  const out: number[] = [];
  const walk = (list: any[]) => {
    for (const a of list || []) {
      if (!a) continue;
      if (a.id && (PAYROLL.test(String(a.name || '')) || /payroll/i.test(String(a.type || '')))) out.push(Number(a.id));
      if (Array.isArray(a.children)) walk(a.children);
    }
  };
  walk(Array.isArray(chart) ? chart : ((chart && (chart.items || chart.data)) || []));
  return out;
}
async function leftOutAccounts(): Promise<Set<number>> {
  const svc = svcDb();
  const [ids, saved] = await Promise.all([svc.rpc('payments_left_out'),
    svc.from('settings').select('key').eq('section', 'app').eq('key', 'bukku_left_out_saved').limit(1)]);
  if (ids.error || saved.error) throw new Error('needs-update');
  if ((saved.data || []).length) return new Set(((ids.data || []) as any[]).map(Number));
  return new Set(payrollAccounts(await chartAccounts()));
}
/* A document's lines, wherever Bukku keeps them; null where a list row
   names none (it is read whole before it is kept). */
export function linesOf(x: any): any[] | null {
  for (const k of ['bank_items', 'form_items', 'items', 'lines']) if (Array.isArray(x && x[k]) && x[k].length) return x[k];
  return null;
}
export function lineAccount(l: any): number | null {
  const n = Number(l && (l.account_id != null ? l.account_id : l.account && l.account.id));
  return Number.isFinite(n) && n > 0 ? n : null;
}
/* The document without its left-out lines: null where every line is left
   out (never kept); `_accounts` the accounts of the lines it keeps. */
export function withoutLeftOut(x: any, left: Set<number>): any | null {
  const lines = linesOf(x) || [];
  const out = lines.filter((l: any) => { const a = lineAccount(l); return !(a && left.has(a)) && !(a == null && PAYROLL.test(String((l && l.account_name) || ''))); });
  if (lines.length && !out.length) return null;
  const y = Object.assign({}, x);
  if (out.length < lines.length) {
    const amt = (l: any) => Number(l.amount != null ? l.amount : l.total) || 0;
    const all = lines.reduce((t: number, l: any) => t + amt(l), 0), kept = out.reduce((t: number, l: any) => t + amt(l), 0);
    const share = all > 0 ? kept / all : 0;
    y.amount = cents(kept);
    if (x.balance != null && x.balance !== '') y.balance = cents(Number(x.balance) * share);
    for (const k of ['bank_items', 'form_items', 'items', 'lines']) if (Array.isArray(x[k])) y[k] = out;
    delete y.account_name;
  }
  y._accounts = out.map(lineAccount).filter((a: any) => a != null);
  return y;
}
/* The rows a list read, made safe to keep: each read whole where its list
   row names no lines (four at a time, while the run has time), then its
   left-out lines dropped. `done` false where time ran out first: the rest
   wait for the next run. */
export async function cleanDocs(kind: string, rows: any[], left: Set<number>, until: number): Promise<{ rows: any[]; done: boolean }> {
  if (kind === 'invoice') return { rows, done: true };
  const out: any[] = [];
  const bare = rows.filter((x) => !linesOf(x));
  const ready = rows.filter((x) => linesOf(x));
  let done = true;
  for (let i = 0; i < bare.length; i += 4) {
    if (Date.now() > until) { done = false; break; }
    const got = await Promise.all(bare.slice(i, i + 4).map((x) => bukku('GET', DOC_PATH[kind] + '/' + Number(x.id))
      .then((r: any) => (r && r.transaction) || null).catch((e: unknown) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; })));
    for (const g of got) if (g && liveDoc(g) && linesOf(g)) ready.push(g);
  }
  for (const x of ready) { const y = withoutLeftOut(x, left); if (y) out.push(y); }
  return { rows: out, done };
}
/* One supplier's bills of the last 24 months, read as it is linked
   (2026-11-22): the nightly run reads further back only once, so a contact
   linked later had its older bills read by no run. Each is kept as the
   nightly run keeps it; a paid day is read whole by the next run. */
export async function supplierBillsOf(contact: number, until: number): Promise<any> {
  const today = todayMY(), from = monthStart(today, 24);
  const got = await listDocs('bill', `contact_id=${contact}&date_from=${from}&date_to=${today}`, (c) => c === contact, until);
  const clean = await cleanDocs('bill', got.rows, await leftOutAccounts(), until);
  const rows = clean.rows.map((x) => docOf(x)).filter(Boolean);
  if (rows.length) {
    const t = await svcDb().rpc('bukku_docs_take', { p_kind: 'bill', p_rows: rows, p_back_to: null });
    if (t.error) throw new Error('not kept: ' + t.error.message);
  }
  return { ok: true, kept: rows.length, more: !got.done || !clean.done };
}
/* Company assets' purchase bills (2026-12-06, docs/rules/assets.md): a
   bill as the matcher keeps it, its lines' words, quantity, unit price and
   amount; payroll lines are dropped first (`withoutLeftOut`), a bill of
   payroll alone kept with no line so it is not read again. */
export function assetBillOf(x: any, kept: any | null): any | null {
  if (!x || !x.id || !/^\d{4}-\d{2}-\d{2}/.test(String(x.date || ''))) return null;
  const num = (v: unknown) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) ? n : null; };
  return {
    id: Number(x.id), number: String(x.number || x.number2 || '').slice(0, 60) || null, date: String(x.date).slice(0, 10),
    contact_id: num(x.contact_id), contact_name: String(x.contact_name || (x.contact && x.contact.name) || '').slice(0, 200) || null,
    total: num(kept ? kept.amount : x.amount),
    lines: (kept ? (linesOf(kept) || []) : []).map((l: any) => ({
      description: String((l && (l.description || l.name)) || '').slice(0, 1000),
      quantity: num(l && l.quantity), unit_price: num(l && l.unit_price),
      amount: num(l && (l.amount != null ? l.amount : l.total))
    }))
  };
}
/* Match Bukku bills' read: every purchase bill not yet held, read whole
   four at a time while the run has time, a creator's bills passed over
   (they are fees, never equipment); `left` what waits for the next call. */
async function assetBills(until: number): Promise<any> {
  const svc = svcDb();
  const [held, links] = await Promise.all([svc.rpc('asset_bills_held'), svc.from('bukku_links').select('contact_id').eq('kind', 'creator')]);
  if (held.error || links.error) return { error: 'needs-update' };
  const have = new Set<number>(((held.data || []) as any[]).map(Number));
  const creators = new Set<number>(((links.data || []) as any[]).map((x: any) => Number(x.contact_id)));
  const left = await leftOutAccounts();
  const list = await listDocs('bill', `date_from=2015-01-01&date_to=${todayMY()}`, (c) => !creators.has(c), until);
  const todo = list.rows.filter((x) => !have.has(Number(x.id)));
  const out: any[] = [];
  let read = 0;
  for (let i = 0; i < todo.length; i += 4) {
    if (Date.now() > until) break;
    const got = await Promise.all(todo.slice(i, i + 4).map((x) => bukku('GET', DOC_PATH.bill + '/' + Number(x.id))
      .then((r: any) => (r && r.transaction) || null).catch((e: unknown) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; })));
    read += got.length;
    got.forEach((g, k) => { const b = assetBillOf(g || todo[i + k], g ? withoutLeftOut(g, left) : null); if (b) out.push(b); });
  }
  for (let i = 0; i < out.length; i += 50) {
    const t = await svc.rpc('asset_bill_lines_take', { p_bills: out.slice(i, i + 50) });
    if (t.error) throw new Error('not kept: ' + t.error.message);
    if (t.data && t.data.error) return { error: t.data.error };
  }
  return { ok: true, kept: out.length, left: Math.max(0, todo.length - read) + (list.done ? 0 : 1), bills: have.size + out.length };
}
/* One bill by its number (an asset's Read bill), read whole and kept;
   false where Bukku holds none of that number. */
async function assetBillByNumber(number: string): Promise<boolean> {
  const key = number.trim().toUpperCase();
  const r = await bukku('GET', `${DOC_PATH.bill}?search=${encodeURIComponent(number.trim())}&page=1&page_size=100`);
  const hit = ((r && r.transactions) || []).filter((x: any) => liveDoc(x) && [x.number, x.number2].some((v) => String(v || '').trim().toUpperCase() === key))[0];
  if (!hit) return false;
  const whole = await bukku('GET', DOC_PATH.bill + '/' + Number(hit.id)).then((x: any) => (x && x.transaction) || hit);
  const b = assetBillOf(whole, withoutLeftOut(whole, await leftOutAccounts()));
  if (!b) return false;
  /* Kept under the number asked, so the copy finds it however Bukku numbered it. */
  if (String(b.number || '').toUpperCase() !== key) b.number = number.trim().slice(0, 60);
  const t = await svcDb().rpc('asset_bill_lines_take', { p_bills: [b] });
  if (t.error) throw new Error('not kept: ' + t.error.message);
  return true;
}
/* `st` a night's progress for this kind (BUKKU NIGHTLY RESUMED,
   2026-12-11), `keep` its save: the new and the moving are listed once a
   night and what is to be read whole kept as a queue (`queue`, its cursor
   `at`), the reads kept twenty at a time and wherever Bukku stops the run,
   so the next run carries on from the cursor. A press passes neither and
   lists afresh. */
export async function payHistory(kind: 'invoice' | 'bill' | 'expense', until: number,
  st: Record<string, any> = {}, keep: (force?: boolean) => Promise<void> = async () => {}): Promise<any> {
  const svc = svcDb();
  const today = todayMY(), from = monthStart(today, 24);
  /* Every vendor's bills (CASH FLOW, 2026-12-01): a creator's bill is kept
     too and counted once by its Bukku id (`payments_book`). */
  const keepAll = (_c: number) => true;
  /* The chart's names, for a bill's or an expense's account. */
  const names = kind === 'invoice' ? undefined : await chartNames();
  const docOf2 = (x: any, whole = false) => docOf(x, whole, kind, names);
  /* Payroll never enters the portal: read before any document. */
  let left = new Set<number>();
  if (kind !== 'invoice') { try { left = await leftOutAccounts(); } catch (e) { if (e instanceof BukkuError) throw e; return { error: 'needs-update' }; } }
  const take = async (rows: any[], back?: string) => {
    const t = await svc.rpc('bukku_docs_take', { p_kind: kind, p_rows: rows, p_back_to: back || null });
    if (t.error) throw new Error('not kept: ' + t.error.message);
    return Number((t.data && t.data.kept) || 0);
  };
  /* An invoice's own payment term where it carries no instalments (2026-12-01). */
  const termed = async (rows: any[]) => (kind === 'invoice' ? await withBukkuTerms(rows) : rows);
  let kept = 0;
  if (!st.listed || !Array.isArray(st.queue)) {
    /* The new and the moving: the last 62 days, and every invoice still
       owing. A row listed with its lines is kept now; one listed without
       them (a bill, money out) waits in the queue to be read whole. */
    const listed = await listDocs(kind, `date_from=${addDay(today, -62)}&date_to=${today}`, keepAll, until);
    let complete = listed.done;
    const recentIds = new Set<number>(listed.rows.map((x) => Number(x.id)));
    const ready = kind === 'invoice' ? listed.rows : listed.rows.filter((x) => linesOf(x));
    const bare = kind === 'invoice' ? [] : listed.rows.filter((x) => !linesOf(x)).map((x) => Number(x.id));
    await termed(ready);
    const owing = new Set<number>();
    const fresh = new Map<number, any>();
    const add = (x: any) => { const y = kind === 'invoice' ? x : withoutLeftOut(x, left); const d = y && docOf2(y); if (d) fresh.set(d.id, d); };
    ready.forEach(add);
    if (kind === 'invoice') {
      for (const ps of ['OUTSTANDING', 'OVERDUE']) {
        const o = await listDocs(kind, `payment_status=${ps}`, keepAll, until);
        if (!o.done) complete = false;
        await termed(o.rows);
        for (const x of o.rows) { owing.add(Number(x.id)); add(x); }
      }
    }
    if (fresh.size) kept += await take(Array.from(fresh.values()));
    if (!complete) return { ok: true, kept, settled: 0, back_to: null, read: 0, left: null, more: true };
    /* Read whole what is not yet known (an owing invoice's open instalments
       too), or stopped owing, and a bill's or an expense's account a list
       did not name: every one while the run has time, the one read longest
       ago first, so a press carries on past what the last one read (READ
       EVERY BILL, 2026-12-09: twenty-four a run left 646 paid bills waiting
       and every press answered that some were still to be read). */
    const held: any[] = [];
    for (let at = 0; at < 20000; at += 1000) {
      const r = await svc.from('bukku_docs').select('doc_id, balance, paid_on, due_date, open_terms, category, read_at').eq('kind', kind).eq('gone', false)
        .gte('doc_date', from).order('doc_id', { ascending: true }).range(at, at + 999);
      if (r.error) return { error: 'needs-update' };
      held.push(...(r.data || []));
      if ((r.data || []).length < 1000) break;
    }
    const settle = held.filter((h) => (kind !== 'expense' && (h.due_date == null || (Number(h.balance) <= 0 && !h.paid_on) ||
      (kind === 'invoice' && Number(h.balance) > 0 && h.open_terms == null) ||
      (Number(h.balance) > 0 && (kind === 'bill' ? !recentIds.has(Number(h.doc_id)) : !owing.has(Number(h.doc_id)))))) ||
      (kind !== 'invoice' && h.category == null))
      .sort((a, b) => String(a.read_at || '').localeCompare(String(b.read_at || '')) || Number(a.doc_id) - Number(b.doc_id))
      .map((h) => Number(h.doc_id));
    st.queue = Array.from(new Set<number>(bare.concat(settle)));
    st.at = 0;
    st.listed = true;
    await keep(true);
  }
  const queue: number[] = (st.queue as any[]).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  let at = Math.max(0, Math.min(queue.length, Math.floor(Number(st.at) || 0)));
  const startAt = at;
  const base = DOC_PATH[kind] + '/';
  let whole: any[] = [], gone: number[] = [], dropped: number[] = [];
  let settled = 0;
  /* What is read is kept as it goes, and where Bukku stops the run. */
  const flush = async () => {
    /* A document voided or gone from Bukku keeps its row, marked gone. */
    if (gone.length) {
      const g = await svc.from('bukku_docs').update({ gone: true }).eq('kind', kind).in('doc_id', gone);
      if (g.error) throw new Error('not kept: ' + g.error.message);
    }
    if (dropped.length) {
      const g = await svc.from('bukku_docs').delete().eq('kind', kind).in('doc_id', dropped);
      if (g.error) throw new Error('not kept: ' + g.error.message);
    }
    if (whole.length) kept += await take(whole);
    settled += whole.length + gone.length;
    whole = []; gone = []; dropped = [];
    st.at = at;
    await keep();
  };
  try {
    while (at < queue.length && Date.now() < until) {
      const ids = queue.slice(at, at + 4);
      const res = await Promise.allSettled(ids.map((id) => bukku('GET', base + id)
        .then((r: any) => ({ id, x: (r && r.transaction) || null }))
        .catch((e: unknown) => { if (e instanceof BukkuError && e.status === 404) return { id, x: null }; throw e; })));
      const got = res.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<any>).value);
      const cut = res.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      await termed(got.map((g) => g.x).filter(Boolean));
      for (const g of got) {
        if (!liveDoc(g.x)) { gone.push(g.id); continue; }
        const sx = kind === 'invoice' ? g.x : withoutLeftOut(g.x, left);
        /* All of it left out (payroll): its row goes, never kept. */
        if (!sx) { dropped.push(g.id); continue; }
        const d = docOf2(sx, true);
        if (d) whole.push(d);
      }
      /* Where Bukku stopped part of the four, the ones read are kept and
         the rest stand next in the queue, so none is read twice. */
      if (cut) {
        const read = got.map((g) => g.id);
        queue.splice(at, ids.length, ...read, ...ids.filter((id) => !read.includes(id)));
        st.queue = queue;
        at += read.length;
        throw cut.reason;
      }
      at += ids.length;
      if (whole.length + gone.length + dropped.length >= 20) await flush();
    }
  } finally { await flush(); }
  /* One month further back at a time, until 24 months are held: the month
     before the one read last, the current month first. */
  const mk = await svc.from('bukku_doc_marks').select('back_to').eq('kind', kind).maybeSingle();
  let back: string | null = (mk.data && mk.data.back_to) || null;
  let months = 0;
  while (Date.now() < until && (!back || back > from) && months < 25) {
    const start = back ? monthStart(back, 1) : monthStart(today);
    const end = back ? addDay(back, -1) : today;
    const lst = await listDocs(kind, `date_from=${start}&date_to=${end}`, keepAll, until);
    if (!lst.done) break;
    const got = await cleanDocs(kind, lst.rows, left, until);
    if (!got.done) break;
    await termed(got.rows);
    kept += await take(got.rows.map((x) => docOf2(x)).filter(Boolean), start);
    back = start; months++;
  }
  /* `read` the documents read whole this run, `left` those still waiting;
     more while any wait or a month is still unread. */
  const waiting = queue.length - at;
  return { ok: true, kept, settled, back_to: back, read: at - startAt, left: waiting,
    more: waiting > 0 || !back || back > from };
}

/* A contact counts for a client where it is the client's own, or its
   company bills that client (`clients`, BUKKU BY ENTITY). */
export function billsFor(link: any, client: string): boolean {
  return !!link && (link.client === client || (Array.isArray(link.clients) && link.clients.includes(client)));
}

/* Each invoice named, read from Bukku again: what is still overdue (still
   owed, for an invoice email) as a line, and what is left out said for what
   it is: paid, voided in Bukku, or not yet due (review 2026-10-29, 6: a
   voided invoice read as paid). One read for the email and WhatsApp. */
async function stillOwed(contact: number, ids: number[], today: string, deliver: boolean) {
  const lines: any[] = [], paid: string[] = [], voided: string[] = [], notDue: string[] = [];
  const uniq = Array.from(new Set(ids)) as number[];
  const read = await manyInvoices(uniq);
  await withBukkuTerms(read.filter(Boolean));
  for (let i = 0; i < uniq.length; i++) {
    const inv = read[i], id = uniq[i];
    if (!inv || Number(inv.contact_id) !== contact) return { bad: true, lines, left: { paid, voided, not_due: notDue } };
    let od = deliver ? dueOf(inv) : overdueOf(inv, today);
    if (od === undefined) od = overdueWhole(inv, today);
    if (!od) {
      const no = String(inv.number || id);
      if (inv.status && inv.status !== 'ready') voided.push(no);
      else if (!(cents(inv.balance) > 0)) paid.push(no);
      else notDue.push(no);
      continue;
    }
    lines.push(lineOf(inv, od, today));
  }
  lines.sort((a, b) => a.due.localeCompare(b.due) || a.number.localeCompare(b.number));
  return { bad: false, lines, left: { paid, voided, not_due: notDue } };
}
/* What is owed, a total for each currency, never added across. */
export function owedWord(lines: any[]): string {
  const by: Record<string, number> = {};
  for (const l of lines) by[l.currency] = Math.round(((by[l.currency] || 0) + Number(l.amount || 0)) * 100) / 100;
  return Object.keys(by).sort((a, b) => (a === homeCode() ? -1 : b === homeCode() ? 1 : a.localeCompare(b)))
    .map((c) => money(by[c], c)).join(' and ');
}

async function invoiceAction(action: string, body: Record<string, any>, db: any, origin: string | null): Promise<Response> {
  const sc = await db.rpc('invoice_scope');
  if (sc.error) return json({ error: 'needs-update' }, 200, origin);
  const scope = sc.data || {};
  if (scope.error) return json({ error: scope.error }, 200, origin);
  const links = new Map<number, any>();
  for (const l of scope.links || []) links.set(Number(l.contact), l);
  const today = todayMY();
  const mayContact = (c: number) => links.has(c) || scope.all === true;

  if (action === 'invoices') {
    /* One client's (its Billing, 2026-10-28): the Bukku contacts linked to
       it alone, and its unpaid invoices not yet due as well. */
    /* Every company billing it (2026-10-29, Bukku by entity): a contact
       counts for each client its company bills (`clients`). */
    const forClient = /^[0-9a-f-]{36}$/i.test(String(body.client || '')) ? String(body.client) : null;
    const want = forClient ? new Set(Array.from(links.values()).filter((l) => billsFor(l, forClient)).map((l) => Number(l.contact))) : null;
    if (want && !want.size) return json({ ok: true, today, send: scope.send === true, all: scope.all === true, linked: false, rows: [], reminders: [] }, 200, origin);
    /* A colleague who sees no linked client and not every contact reads
       nothing from Bukku (review 2026-10-29, 12). */
    if (!want && !links.size && scope.all !== true) return json({ ok: true, today, send: scope.send === true, all: false, rows: [], reminders: [] }, 200, origin);
    const all = (await unpaid(want ? Array.from(want) : undefined)).filter((inv) => {
      const c = Number(inv.contact_id);
      return want ? want.has(c) : mayContact(c);
    });
    /* Bukku's own payment term where an invoice carries no instalments (2026-12-01). */
    await withBukkuTerms(all);
    const first = all.map((inv) => overdueOf(inv, today));
    const whole = await manyInvoices(all.filter((_, i) => first[i] === undefined).map((inv) => Number(inv.id)));
    const out: any[] = [];
    let w = 0;
    for (let i = 0; i < all.length; i++) {
      const inv = all[i];
      const c = Number(inv.contact_id);
      let od = first[i];
      let src = inv;
      if (od === undefined) {
        src = whole[w++];
        od = src ? overdueOf({ ...inv, ...src }, today) : null;
        if (od === undefined) od = overdueWhole({ ...inv, ...src }, today);
      }
      if (!od && want && src) od = dueOf({ ...inv, ...src });
      if (!od) continue;
      const l = lineOf({ ...inv, ...src, contact_email: inv.contact_email, short_link: inv.short_link || src.short_link }, od, today);
      const link = links.get(c);
      if (link) Object.assign(l, { client: link.client, client_name: link.name, client_code: link.code, client_slug: link.slug, to: link.to,
        company: link.company || null });
      else l.contact_email = l.contact_email || '';
      out.push(l);
    }
    out.sort((a, b) => b.days - a.days || a.number.localeCompare(b.number));
    const contacts = Array.from(new Set(out.map((l) => l.contact)));
    const rem = contacts.length ? await db.rpc('invoice_reminders', { p_contacts: contacts }) : { data: { rows: [] } };
    return json({ ok: true, today, send: scope.send === true, all: scope.all === true, rows: out,
      reminders: (rem.data && rem.data.rows) || [] }, 200, origin);
  }

  // action === 'remind', or 'deliver': an unpaid invoice sent by email
  // (2026-11-04), due or not, its own words and its own Sent recently;
  // or 'overdue': the same live read for a reminder on WhatsApp (wa-send
  // asks it as the caller at the press, 2026-12-08), sending nothing.
  const deliver = action === 'deliver';
  const onWa = action === 'overdue';
  if (scope.send !== true) return json({ error: 'denied' }, 200, origin);
  if (!onWa && !secret('RESEND_API_KEY')) return json({ error: 'mail-not-set-up' }, 200, origin);
  const contact = Number(body.contact);
  const ids = Array.isArray(body.invoices) ? body.invoices.map(Number).filter((n: number) => n > 0) : [];
  if (!(contact > 0) || !ids.length || ids.length > 50) return json({ error: 'bad-request' }, 400, origin);
  if (!mayContact(contact)) return json({ error: 'denied' }, 200, origin);
  const got = await stillOwed(contact, ids, today, deliver);
  if (got.bad) return json({ error: 'bad-request' }, 400, origin);
  const { lines, left } = got;
  if (!lines.length) return json({ error: deliver ? 'nothing-unpaid' : 'nothing-overdue', ...left }, 200, origin);
  const link = links.get(contact);
  if (onWa) {
    /* A reminder on WhatsApp goes to a contact of the client it names, so
       the invoices must be that client's company's. */
    if (!billsFor(link, String(body.client || ''))) return json({ error: 'denied' }, 200, origin);
    return json({ ok: true, invoices: lines.map((l) => l.number).join(', '), amount: owedWord(lines),
      numbers: lines.map((l) => l.number), ...left }, 200, origin);
  }
  /* Filed under the client it was sent from, where that client's company
     it is; else the one the contact is filed under. */
  const fromClient = link && /^[0-9a-f-]{36}$/i.test(String(body.client || '')) && billsFor(link, String(body.client)) ? String(body.client) : null;
  const bc = await bukku('GET', `/contacts/${contact}`).then((r) => (r && r.contact) || null).catch(() => null);
  const svc = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());
  /* To and Copy as chosen on the sheet (2026-11-04), held by the database
     to the client's own contacts and finance email; none chosen, as before. */
  const pickTo = typeof body.to === 'string' && body.to.trim() ? body.to.trim().slice(0, 254) : null;
  const pickCc = Array.isArray(body.ccs) ? body.ccs.filter((x: unknown) => typeof x === 'string').slice(0, 6).map((x: string) => x.trim().slice(0, 254)) : null;
  const begun = await svc.rpc('invoice_mail_begin', {
    p_purpose: deliver ? 'invoice' : 'reminder', p_to: pickTo, p_ccs: pickCc,
    p_actor: scope.me && scope.me.id, p_client: fromClient || (link ? link.client : null), p_contact: contact,
    p_name: String((bc && (bc.legal_name || bc.other_name)) || lines[0].contact_name || ''),
    p_email: String((bc && mailOf(bc)) || lines[0].contact_email || ''),
    p_invoices: lines.map((l) => ({ id: l.id, number: l.number, date: l.date, due: l.due, amount: l.amount, currency: l.currency,
      link: l.link, part: l.part })),
    p_cc: body.cc !== false, p_subject: String(body.subject || ''), p_body: String(body.body || ''), p_again: body.again === true });
  if (begun.error) return json({ error: 'needs-update' }, 200, origin);
  const b = begun.data || {};
  if (b.error) return json({ ...b, ...left }, 200, origin);
  const { html } = await renderMail('invoice', deliver ? 'invoice' : 'reminder',
    { subject: String(b.subject || ''), body: String(b.body || ''), legal: String(b.legal || ''), disclaimer: String(b.disclaimer || '') }, { lines });
  const text = String(b.body || '').replace(/\{\s*invoices\s*\}/i, lines.map((l) => l.number + '  ' + money(l.amount, l.currency) +
    '  due ' + day(l.due) + (l.link ? '  ' + l.link : '')).join('\n'));
  const who = await sender('finance');
  const msg: Record<string, unknown> = { from: who.from, to: [String(b.to || '')], reply_to: who.reply_to,
    subject: String(b.subject || ''), html, text };
  const ccs = Array.isArray(b.cc_list) ? b.cc_list.map(String).filter(Boolean) : (b.cc ? [String(b.cc)] : []);
  if (ccs.length) msg.cc = ccs;
  /* Undo send (2026-11-28): queued, going once its minute passes. */
  const q = await queue({ source: 'invoice', log_id: String(b.id), msg, idem: String(b.id), to_name: String((bc && (bc.legal_name || bc.other_name)) || lines[0].contact_name || ''),
    what: (deliver ? 'Invoice ' : 'Overdue reminder ') + lines.map((l) => l.number).join(', ') });
  if (q) return json({ ok: true, id: b.id, to: b.to, cc: b.cc || null, queued: q, ...left }, 200, origin);
  const sent = await resend(msg, String(b.id), secret('RESEND_API_KEY'));
  const done = await svc.rpc('invoice_email_done', { p_id: b.id, p_status: sent.status, p_provider: sent.provider || null, p_error: sent.error || null });
  if (done.error) console.error('bukku-sync: reminder not closed', done.error.message);
  if (sent.status !== 'sent') console.error('bukku-sync: ' + (deliver ? 'invoice email' : 'reminder'), sent.status, sent.error);
  return json(sent.status === 'sent' ? { ok: true, id: b.id, to: b.to, cc: b.cc || null, ...left }
    : { error: sent.status === 'unknown' ? 'not-confirmed' : 'not-sent', ...left }, 200, origin);
}

/* Why a Bukku contact is offered for a record, or '' where it is not: the
   same registration no., the same name, or a name inside the other. */
/* A creator's Bukku contact found through their bills (2026-11-12, the
   user: KJ3105 on Jane Doe, whose Bukku contact is John Doe): each
   contact holding a purchase bill whose reference or number holds one of
   the creator's earlier job IDs, read as `creator_ref_key` reads them.
   Bukku's search is asked first; where it finds none, every bill is read,
   thirty pages at most. */
const refKey = (v: unknown) => String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
export function jobHits(rows: any[], jobs: string[]): Map<number, string> {
  const out = new Map<number, string>();
  const keys = jobs.map((j) => [j, refKey(j)] as [string, string]).filter(([, k]) => k.length >= 4);
  for (const x of rows) {
    if (!x || !x.contact_id) continue;
    /* Each field whole (the Bukku review, 2026-11-25): a job key inside a
       longer reference names another job. */
    const fields = [x.number2, x.reference, x.number].map(refKey).filter(Boolean);
    for (const [j, k] of keys) if (fields.includes(k) && !out.has(Number(x.contact_id))) out.set(Number(x.contact_id), j);
  }
  return out;
}
async function jobContacts(jobs: string[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const list = jobs.filter((j) => refKey(j).length >= 4).slice(0, 10);
  if (!list.length) return out;
  for (const j of list) {
    const r = await bukku('GET', `/purchases/bills?search=${encodeURIComponent(j)}&page=1&page_size=100`);
    for (const [c, w] of jobHits((r && r.transactions) || [], [j])) if (!out.has(c)) out.set(c, w);
  }
  if (out.size) return out;
  for (let page = 1; page <= 30; page++) {
    const r = await bukku('GET', `/purchases/bills?page=${page}&page_size=100`);
    const rows = (r && r.transactions) || [];
    for (const [c, w] of jobHits(rows, list)) if (!out.has(c)) out.set(c, w);
    const per = Number(r && r.paging && r.paging.per_page) || rows.length || 100;
    const total = Number(r && r.paging && r.paging.total) || 0;
    if (!rows.length || page * per >= total || rows.length < per) break;
  }
  return out;
}

/* Search Bukku contacts (2026-12-10, QR: a colleague's Bukku name is not
   the portal's, and the sheet offered only its own matches): every word
   typed found anywhere in the legal name, other name, contact code,
   registration no., emails or phones, case aside; a registration no. or
   code typed in another shape, and a phone typed with its leading 0, found
   too. The code typed whole first, then names opening with it, then the
   rest, live before archived within each, A to Z. */
export function contactHits(list: any[], q: string): any[] {
  const low = (v: unknown) => String(v ?? '').toLowerCase();
  const toks = low(q).split(/\s+/).filter(Boolean);
  const qd = digits(q), qn = String(q).replace(/[^0-9]/g, '');
  const qp = qn.startsWith('0') ? '60' + qn.slice(1) : qn;
  if (!toks.length) return [];
  const hit = (c: any) => {
    const mails = listOf(c, 'emails', 'email'), phones = listOf(c, 'phones', 'phone_no');
    const hay = [c.legal_name, c.other_name, c.display_name, c.contact_code, c.reg_no, c.old_reg_no].concat(mails, phones).map(low).join('\n');
    if (toks.every((t) => hay.includes(t))) return true;
    if (qd.length >= 4 && [c.reg_no, c.old_reg_no, c.contact_code].some((v) => digits(v).includes(qd))) return true;
    return qn.length >= 6 && phones.some((ph) => { const d = ph.replace(/[^0-9]/g, ''); return d.includes(qn) || d.includes(qp); });
  };
  const rank = (c: any) => (digits(c.contact_code) === qd && qd ? 0 : low(c.legal_name).startsWith(low(q).trim()) ? 2 : 4) + (c.is_archived ? 1 : 0);
  return list.filter((c) => c && c.id && hit(c))
    .sort((a, b) => rank(a) - rank(b) || String(a.legal_name || '').localeCompare(String(b.legal_name || '')));
}
/* Every contact, read once a minute for the search typed in the sheet:
   each key typed never reads Bukku whole again. */
let contactsKept: { at: number; read: Promise<any[]> } | null = null;
function keptContacts(): Promise<any[]> {
  if (contactsKept && Date.now() - contactsKept.at < 60000) return contactsKept.read;
  const read = allContacts();
  contactsKept = { at: Date.now(), read };
  read.catch(() => { if (contactsKept && contactsKept.read === read) contactsKept = null; });
  return read;
}
/* The contacts another portal record already holds, each with whose
   (`bukku_contacts_held`, as the caller; the name only to one who sees
   every client): said on the row and never pickable, as the send refuses
   them `taken`. A database without it marks none, the send still refusing. */
async function markHeld(db: any, kind: string, id: string, rows: any[]): Promise<any[]> {
  if (!rows.length) return rows;
  const h = await db.rpc('bukku_contacts_held', { p_kind: kind, p_id: id, p_contacts: rows.map((r) => Number(r.id)) });
  if (h.error || !h.data || h.data.error) return rows;
  const by = new Map<number, string | null>(((h.data.held || []) as any[]).map((x) => [Number(x.contact), x.by == null ? null : String(x.by)]));
  return rows.map((r) => by.has(Number(r.id)) ? Object.assign({}, r, { taken: true, by: by.get(Number(r.id)) }) : r);
}

function matchOf(p: Prep, c: any): string {
  const reg = digits(p.reg_no), name = words(p.legal_name), other = words(p.other_name);
  return reg && digits(c.reg_no) === reg ? 'brn'
    : name && words(c.legal_name) === name ? 'name'
    : other && (words(c.legal_name) === other || words(c.other_name) === other) ? 'name'
    : name && name.length > 3 && (words(c.legal_name).includes(name) || name.includes(words(c.legal_name)) && words(c.legal_name).length > 3) ? 'similar' : '';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405, origin);
  /* Bukku switched off: no read, no send, no nightly pass. */
  if (await moduleOff('bukku')) return json({ error: 'module-off' }, 200, origin);
  /* The home currency is the profile's (release 4, B2c): read before any
     step names it. */
  await agencyProfile();
  if (!secret('BUKKU_TOKEN') || !secret('BUKKU_SUBDOMAIN')) return json({ error: 'bukku-not-set-up' }, 200, origin);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { return json({ error: 'bad-request' }, 400, origin); }
  const action = String(body.action || '');
  if (action === 'match-creators') {
    try { return await matchCreators(req, origin); }
    catch (e) { console.error('bukku-sync: match-creators', String((e as Error).message || e));
      return json({ error: e instanceof BukkuError ? e.code : 'failed' }, 200, origin); }
  }
  if (action === 'nightly') {
    try { return await nightly(req, origin); }
    catch (e) { console.error('bukku-sync: nightly failed', String((e as Error).message || e)); return json({ error: 'failed' }, 200, origin); }
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(),
    { global: { headers: { Authorization: req.headers.get('Authorization') ?? '', ...(await callerPlace(req)) } } });
  /* What this function offers a colleague for one record, once its own
     checks pass (BUKKU LINKS OFFERED, 2026-12-10): the database stores a
     contact or an invoice for a record only as offered here, to the caller
     whose token the database's own reads already accepted. */
  const offer = async (kind: string, rec: string, ref: unknown, code?: string | null) => {
    const user = callerId(req.headers.get('Authorization') ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(user) || !(Number(ref) > 0)) return;
    await svcDb().rpc('bukku_offer', { p_user: user, p_kind: kind, p_id: rec, p_ref: Number(ref), p_code: code ?? null })
      .then(() => null, () => null);
  };

  try {
    if (action === 'fields') {
      const cfg = await db.rpc('bukku_config');
      if (cfg.error) return json({ error: 'needs-update' }, 200, origin);
      if (cfg.data && cfg.data.error) return json({ error: cfg.data.error }, 200, origin);
      const r = await bukku('POST', '/v2/lists', { lists: ['fields'], params: {} });
      const items = (r && r.fields && r.fields.items && r.fields.items.contact) || (r && r.fields && r.fields.contact) || [];
      const list = (Array.isArray(items) ? items : (items.items || [])).map((f: any) => ({ id: f.id, name: f.name, type: f.data_type || f.type }))
        .filter((f: any) => f.id && f.name);
      return json({ ok: true, fields: list }, 200, origin);
    }

    /* The tax codes Bukku bills with (2026-10-22), read for the Settings
       page's Tax codes: read only, nothing written in Bukku. The page keeps
       them through tax_codes_save. Asked of bukku_config, as 'fields' is, so
       a colleague at View alone never has the company's token used for them
       (2026-10-22, BE-12). */
    if (action === 'taxes') {
      const me = await db.rpc('bukku_config');
      if (me.error) return json({ error: 'needs-update' }, 200, origin);
      if (me.data && me.data.error) return json({ error: me.data.error }, 200, origin);
      const r = await bukku('POST', '/v2/lists', { lists: ['tax_codes'], params: {} });
      const raw = (r && r.tax_codes) || [];
      const items = Array.isArray(raw) ? raw : (raw.items || raw.data || []);
      const list = items.map((t: any) => {
        const rate = Number(t.rate ?? t.tax_rate ?? t.percentage ?? t.value);
        return {
          code: String(t.code ?? t.name ?? '').trim().slice(0, 30),
          name: String(t.description ?? t.name ?? '').trim().slice(0, 80),
          rate: isFinite(rate) ? Math.round(rate * 100) / 100 : null,
          active: !(t.is_archived || t.archived || t.is_active === false || t.active === false),
          bukku_id: t.id != null ? String(t.id) : null
        };
      }).filter((t: any) => t.code && /^[A-Za-z0-9._ -]{1,30}$/.test(t.code) && t.rate != null && t.rate >= 0 && t.rate <= 100);
      return json({ ok: true, codes: list }, 200, origin);
    }

    /* The accounts a creator's bill may post to (CREATOR FEES, 2026-11-13):
       the chart of accounts' expense and cost of sales accounts, read for
       Settings, Money, Bukku. Read only, asked of bukku_config as taxes is. */
    /* Accounts left out of the portal (2026-12-01): the expense accounts,
       those Bukku names as payroll marked, for Settings at Manage alone
       (`payments_left_out_read` asked as the caller first). Read only. */
    if (action === 'chart') {
      const may = await db.rpc('payments_left_out_read');
      if (may.error) return json({ error: 'needs-update' }, 200, origin);
      if (may.data && may.data.error) return json({ error: may.data.error }, 200, origin);
      const raw = await chartAccounts();
      const pre = new Set(payrollAccounts(raw));
      return json({ ok: true, saved: !!(may.data && may.data.saved), left: (may.data && may.data.accounts) || [],
        accounts: expenseAccounts(raw).map((x: any) => Object.assign(x, { payroll: pre.has(x.id) })) }, 200, origin);
    }
    if (action === 'accounts') {
      const me = await db.rpc('bukku_config');
      if (me.error) return json({ error: 'needs-update' }, 200, origin);
      if (me.data && me.data.error) return json({ error: me.data.error }, 200, origin);
      const r = await bukku('POST', '/v2/lists', { lists: ['accounts'], params: {} });
      return json({ ok: true, accounts: expenseAccounts(r && r.accounts) }, 200, origin);
    }
    /* A creator's bill made in Bukku from the booking's fee (CREATOR FEES,
       2026-11-13): asked of creator_bill_prep as the caller, which holds the
       press ten minutes; Bukku asked first for a bill already holding the Job
       reference, so a second press makes nothing; the bills read back. */
    if (action === 'createbill') {
      /* One booking, or a run of them (`options`, twenty at most): a run
         reads the bill's product and account once and each creator's bills
         once at its end (the Bukku review, 2026-11-25: each bill read them
         all again). */
      const run = Array.isArray(body.options) ? body.options.map(String) : [String(body.option || '')];
      if (!run.length || run.length > 20 || run.some((x: string) => !/^[0-9a-f-]{36}$/i.test(x))) return json({ error: 'bad-request' }, 400, origin);
      /* A bill made on Completed (CREATOR BILL ON COMPLETED, 2026-11-27):
         one booking, asked of the setting and the booking's state first. */
      const auto = body.auto === true;
      if (auto && run.length !== 1) return json({ error: 'bad-request' }, 400, origin);
      const items = new Map<string, any>();
      const results: any[] = [];
      const reads = new Map<string, { creator: string; contact: number; pins: { id: number; option: string }[]; options: string[] }>();
      for (const oid of run) {
        if (auto) {
          const ok = await db.rpc('creator_bill_auto_ok', { p_option: oid });
          const code = ok.error ? 'needs-update' : (ok.data && ok.data.error) || '';
          if (code) { results.push({ option: oid, error: code }); continue; }
        }
        const prep = await db.rpc('creator_bill_prep', { p_option: oid });
        if (prep.error) { results.push({ option: oid, error: 'needs-update' }); continue; }
        const p = prep.data || {};
        if (p.error) { results.push({ option: oid, error: p.error }); continue; }
        let made: string | null = null, had: string | null = null, madeId = 0, sent = false;
        try {
          had = await billHolding(Number(p.contact_id), String(p.ref));
          if (!had) {
            const item = await billItem(p, items);
            if (item.error) {
              await db.rpc('creator_bill_done', { p_option: oid, p_number: null });
              results.push(Object.assign({ option: oid }, item));
              continue;
            }
            sent = true;
            const r = await bukku('POST', '/purchases/bills', billBody(p, item));
            made = String((r && r.transaction && r.transaction.number) || '') || 'Created';
            madeId = Number((r && r.transaction && r.transaction.id) || 0);
          }
        } catch (e) {
          /* The hold is let go only where no bill can have been made: before
             the bill was sent, or Bukku refusing it outright (a 4xx). A bill
             sent that timed out, or met a 5xx, may stand in Bukku: the hold
             keeps its ten minutes, so a second press makes no second bill
             (audit 2026-11-15). */
          const refused = e instanceof BukkuError && e.status >= 400 && e.status < 500;
          if (!sent || refused) await db.rpc('creator_bill_done', { p_option: oid, p_number: null });
          if (sent && !refused) { results.push({ option: oid, error: 'not-confirmed' }); continue; }
          if (run.length === 1) throw e;
          results.push({ option: oid, error: e instanceof BukkuError ? e.code : 'failed', message: e instanceof BukkuError && e.code === 'bukku-refused' ? e.message : undefined });
          continue;
        }
        const key = String(p.creator) + '|' + Number(p.contact_id);
        const rd = reads.get(key) || { creator: String(p.creator), contact: Number(p.contact_id), pins: [], options: [] };
        if (madeId > 0) rd.pins.push({ id: madeId, option: oid });
        rd.options.push(oid);
        reads.set(key, rd);
        results.push({ option: oid, made, had, creator: String(p.creator) });
      }
      /* The bills stand in Bukku once made: a failed read of the bills back
         never hides them (the review of 2026-11-24). A bill made whose list
         was not read is not yet filed, so its hold is kept ten minutes more,
         never let go (the Bukku review, 2026-11-25): the next press would
         find no bill in the portal and, where Bukku's search lagged, make a
         second one. */
      for (const rd of reads.values()) {
        let readBack = true;
        try { await creatorBills(rd.creator, rd.contact, rd.pins); }
        catch (e) {
          readBack = false;
          console.error('bukku-sync: bills made, their list not read', e instanceof Error ? e.message : String(e));
        }
        for (const x of results.filter((y) => rd.options.includes(y.option))) {
          if (x.made && !readBack) { await db.rpc('creator_bill_made', { p_option: x.option, p_number: x.made }); x.note = 'list-not-read'; }
          else await db.rpc('creator_bill_done', { p_option: x.option, p_number: x.made });
          if (!x.made && x.had) { x.error = 'in-bukku'; x.number = x.had; }
          if (!x.made && !x.had && !readBack) throw new BukkuError('bukku-unreachable', 0, 'list not read');
        }
      }
      const creators = Array.from(new Set(results.map((x) => x.creator).filter(Boolean)));
      const list = creators.length === 1 ? await db.rpc('creator_bills_list', { p_creator: creators[0] }) : null;
      /* A failed list read never says a bill was not made: the bill made is
         named, and the page told the list was not read. */
      const listed = list && !list.error ? (list.data || {}) : null;
      if (run.length === 1 && !Array.isArray(body.options)) {
        const x = results[0];
        if (!x.made && !x.had && x.error) return json(Object.assign({}, x, { option: undefined, creator: undefined }), 200, origin);
        if (!x.made && x.had) return json(Object.assign({}, listed || {}, { error: 'in-bukku', number: x.had }), 200, origin);
        if (x.note === 'list-not-read' || !listed) return json({ made: x.made, note: 'list-not-read' }, 200, origin);
        return json(Object.assign({}, listed, x.had ? { error: 'in-bukku', number: x.had } : { made: x.made }), 200, origin);
      }
      return json(Object.assign({ ok: true, results: results.map((x) => ({ option: x.option, made: x.made || null, error: x.error, number: x.number,
        note: x.note || (listed || !x.made ? undefined : 'list-not-read'), sku: x.sku, code: x.code, message: x.message })) }, listed ? { list: listed } : {}), 200, origin);
    }
    /* A quotation's cycle made in Bukku as a draft invoice (2026-11-17):
       asked of quotation_invoice_prep as the caller, which holds the press
       ten minutes; Bukku asked first for an invoice holding the reference. */
    if (action === 'invoicecreate') {
      const qid = String(body.quotation || ''), cyc = Number(body.cycle), kind = String(body.kind || 'service');
      if (!/^[0-9a-f-]{36}$/i.test(qid) || !Number.isInteger(cyc) || cyc < 1 || cyc > 36 || !/^(service|budget)$/.test(kind))
        return json({ error: 'bad-request' }, 400, origin);
      const prep = await db.rpc('quotation_invoice_prep', { p_id: qid, p_cycle: cyc, p_kind: kind });
      if (prep.error) return json({ error: 'needs-update' }, 200, origin);
      const p = prep.data || {};
      if (p.error) return json({ error: p.error, number: p.number }, 200, origin);
      /* Filed by this function alone, for the caller by id (SECURITY LOWS F). */
      const actor = await actorOf(db);
      if (!actor) return json({ error: 'denied' }, 200, origin);
      const svc = svcDb();
      const letGo = () => svc.rpc('quotation_invoice_done', { p_actor: actor, p_id: qid, p_cycle: cyc, p_kind: kind, p_bukku: null, p_number: null, p_amount: null });
      let sent = false;
      try {
        const had = await invoiceHolding(Number(p.contact_id), String(p.ref));
        if (had) {
          await svc.rpc('quotation_invoice_done', { p_actor: actor, p_id: qid, p_cycle: cyc, p_kind: kind, p_bukku: had.id, p_number: had.number,
            p_amount: had.amount });
          return json({ ok: true, error: 'in-bukku', number: had.number }, 200, origin);
        }
        let items: any[] | null = null, budgetAccount: number | null = null;
        if (kind === 'budget') {
          const a = await bukku('POST', '/v2/lists', { lists: ['accounts'], params: {} });
          budgetAccount = accountOf(a && a.accounts, String(p.account_code));
          if (!budgetAccount) { await letGo(); return json({ error: 'no-bukku-account', code: String(p.account_code) }, 200, origin); }
        } else {
          const r = await invoiceItems(p.lines || []);
          if (r.error) { await letGo(); return json(r, 200, origin); }
          items = r.items;
        }
        sent = true;
        const made = await bukku('POST', '/sales/invoices', invoiceBody(p, items, budgetAccount));
        const t = (made && made.transaction) || {};
        const num = String(t.number || '') || 'Created';
        /* Filed only with the id Bukku gave it: none answered, the press
           stays held and Bukku is asked for the reference next time. */
        if (!Number(t.id)) return json({ error: 'not-confirmed' }, 200, origin);
        const done = await svc.rpc('quotation_invoice_done', { p_actor: actor, p_id: qid, p_cycle: cyc, p_kind: kind, p_bukku: Number(t.id), p_number: num, p_amount: bukkuAmount(t) });
        if (done.error || (done.data && done.data.error)) return json({ error: 'not-filed', number: num }, 200, origin);
        return json({ ok: true, made: num }, 200, origin);
      } catch (e) {
        const refused = e instanceof BukkuError && e.status >= 400 && e.status < 500;
        if (!sent || refused) await letGo();
        else return json({ error: 'not-confirmed' }, 200, origin);
        throw e;
      }
    }
    /* A quotation's cycle linked to an invoice made in Bukku by hand
       (QUOTATION INVOICE LINKED FROM BUKKU, 2026-11-27): asked of
       quotation_invoice_link_prep as the caller for the contact the cycle
       bills; the number found on that contact alone, never void; filed by
       quotation_invoice_link, which refuses one another cycle, quotation or
       campaign holds. Its state is answered as Bukku holds it now. */
    if (action === 'invoicelink') {
      const qid = String(body.quotation || ''), cyc = Number(body.cycle), kind = String(body.kind || 'service');
      if (!/^[0-9a-f-]{36}$/i.test(qid) || !Number.isInteger(cyc) || cyc < 1 || cyc > 36 || !/^(service|budget)$/.test(kind))
        return json({ error: 'bad-request' }, 400, origin);
      const num = String(body.number || '').trim().toUpperCase();
      if (!/^[A-Z0-9._/-]{3,40}$/.test(num)) return json({ error: 'bad-number' }, 200, origin);
      const prep = await db.rpc('quotation_invoice_link_prep', { p_id: qid, p_cycle: cyc, p_kind: kind });
      if (prep.error) return json({ error: 'needs-update' }, 200, origin);
      const p = prep.data || {};
      if (p.error) return json({ error: p.error, number: p.number }, 200, origin);
      const contact = Number(p.contact_id);
      const r = await bukku('GET', `/sales/invoices?search=${encodeURIComponent(num)}&contact_id=${contact}&page=1&page_size=100`);
      const hit = ((r && r.transactions) || []).find((x: any) => x && String(x.number || '').toUpperCase() === num &&
        Number(x.contact_id) === contact && !['void', 'voided'].includes(String(x.status || '')));
      if (!hit) return json({ error: 'no-invoice', number: num }, 200, origin);
      const amount = bukkuAmount(hit);
      /* Filed by this function alone, for the caller by id (SECURITY LOWS F). */
      const actor = await actorOf(db);
      if (!actor) return json({ error: 'denied' }, 200, origin);
      const t = await svcDb().rpc('quotation_invoice_link', { p_actor: actor, p_id: qid, p_cycle: cyc, p_kind: kind, p_bukku: Number(hit.id),
        p_number: String(hit.number), p_amount: amount });
      if (t.error) return json({ error: 'needs-update' }, 200, origin);
      if (t.data && t.data.error) return json({ error: t.data.error, number: t.data.number, on: t.data.on }, 200, origin);
      return json(Object.assign({ ok: true, linked: true }, campaignInvoiceOf(hit, todayMY(), secret('BUKKU_SUBDOMAIN'))), 200, origin);
    }
    /* A campaign's invoice in Bukku (CAMPAIGN INVOICE FROM BUKKU,
       2026-11-25): `create` makes a draft of one line a booked creator, each
       on the product, account and tax code of the model invoice set in
       Settings (the user's AINV2609023), never twice; `link` takes one made
       in Bukku by its number, on the client's own contact; `status` reads
       it as Bukku holds it now, nothing kept. */
    if (action === 'campaigninvoice') {
      const cid = String(body.campaign || ''), op = String(body.op || '');
      if (!/^[0-9a-f-]{36}$/i.test(cid) || !/^(create|link|status)$/.test(op)) return json({ error: 'bad-request' }, 400, origin);
      if (op === 'status') {
        const rd = await db.rpc('campaign_invoice_read', { p_campaign: cid });
        if (rd.error) return json({ error: 'needs-update' }, 200, origin);
        const r0 = rd.data || {};
        if (r0.error) return json({ error: r0.error }, 200, origin);
        const inv = await oneInvoice(Number(r0.bukku));
        if (!inv) return json({ ok: true, gone: true, number: r0.number }, 200, origin);
        return json(Object.assign({ ok: true }, campaignInvoiceOf(inv, todayMY(), secret('BUKKU_SUBDOMAIN'))), 200, origin);
      }
      const prep = await db.rpc('campaign_invoice_prep', { p_campaign: cid, p_mode: op });
      if (prep.error) return json({ error: 'needs-update' }, 200, origin);
      const p = prep.data || {};
      if (p.error) return json({ error: p.error, number: p.number }, 200, origin);
      if (op === 'link') {
        const num = String(body.number || '').trim().toUpperCase();
        if (!/^[A-Z0-9._/-]{3,40}$/.test(num)) return json({ error: 'bad-number' }, 200, origin);
        const r = await bukku('GET', `/sales/invoices?search=${encodeURIComponent(num)}&contact_id=${Number(p.contact_id)}&page=1&page_size=100`);
        const hit = ((r && r.transactions) || []).find((x: any) => x && String(x.number || '').toUpperCase() === num &&
          Number(x.contact_id) === Number(p.contact_id) && !['void', 'voided'].includes(String(x.status || '')));
        if (!hit) return json({ error: 'no-invoice', number: num }, 200, origin);
        await offer('campaign-invoice', cid, hit.id, String(hit.number));
        const t = await db.rpc('campaign_invoice_take', { p_campaign: cid, p_bukku: Number(hit.id), p_number: String(hit.number), p_linked: true });
        if (t.error) return json({ error: 'needs-update' }, 200, origin);
        if (t.data && t.data.error) return json({ error: t.data.error, number: t.data.number }, 200, origin);
        return json(Object.assign({ ok: true, linked: true }, campaignInvoiceOf(hit, todayMY(), secret('BUKKU_SUBDOMAIN'))), 200, origin);
      }
      const letGo = () => db.rpc('campaign_invoice_take', { p_campaign: cid, p_bukku: null, p_number: null, p_linked: false });
      let sent = false;
      try {
        const had = await invoiceHolding(Number(p.contact_id), String(p.ref));
        if (had) {
          await offer('campaign-invoice', cid, had.id, String(had.number));
          await db.rpc('campaign_invoice_take', { p_campaign: cid, p_bukku: had.id, p_number: had.number, p_linked: true });
          return json({ ok: true, error: 'in-bukku', number: had.number }, 200, origin);
        }
        const model = await modelLine(String(p.model));
        if (!model) { await letGo(); return json({ error: 'no-model', number: String(p.model) }, 200, origin); }
        sent = true;
        const made = await bukku('POST', '/sales/invoices', campaignInvoiceBody(p, model));
        const tx = (made && made.transaction) || {};
        const num = String(tx.number || '') || 'Created';
        await offer('campaign-invoice', cid, tx.id, num);
        const t = await db.rpc('campaign_invoice_take', { p_campaign: cid, p_bukku: Number(tx.id || 0), p_number: num, p_linked: false });
        if (t.error || (t.data && t.data.error)) return json({ error: 'not-filed', number: num }, 200, origin);
        return json(Object.assign({ ok: true, made: num }, campaignInvoiceOf(Object.assign({ status: 'draft' }, tx), todayMY(), secret('BUKKU_SUBDOMAIN'))), 200, origin);
      } catch (e) {
        const refused = e instanceof BukkuError && e.status >= 400 && e.status < 500;
        if (!sent || refused) await letGo();
        else return json({ error: 'not-confirmed' }, 200, origin);
        throw e;
      }
    }
    if (action === 'billlink') {
      const cid = String(body.creator || ''), num = String(body.number || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(cid) || !num || num.length > 60) return json({ error: 'bad-request' }, 400, origin);
      const list = await db.rpc('creator_bills_list', { p_creator: cid });
      if (list.error) return json({ error: 'needs-update' }, 200, origin);
      const L = list.data || {};
      if (L.error) return json({ error: L.error }, 200, origin);
      const seen = [...(L.jobs || []), ...(L.past || [])].map((x: any) => x && x.bill && x.bill.number)
        .concat((L.earlier || []).map((b: any) => b && b.number));
      if (!seen.includes(num)) return json({ error: 'not-found' }, 200, origin);
      const row = await svcDb().from('creator_bills').select('bill_id').eq('creator_id', cid).eq('number', num).limit(1);
      const id = Number(((row.data || [])[0] || {}).bill_id || 0);
      const url = billWeb(secret('BUKKU_SUBDOMAIN'), id);
      return url ? json({ ok: true, url }, 200, origin) : json({ error: 'not-found' }, 200, origin);
    }
    if (action === 'invoices' || action === 'remind' || action === 'deliver' || action === 'overdue') return await invoiceAction(action, body, db, origin);
    /* Payments' Read from Bukku (2026-11-19): asked as the caller first
       (`payment_analysis`: Clients: Billing at Full control), then the
       history read for 25 seconds, kept by the service role. */
    if (action === 'payments') {
      const may = await db.rpc('payment_analysis', { p_currency: null });
      if (may.error) return json({ error: 'needs-update' }, 200, origin);
      if (may.data && may.data.error) return json({ error: may.data.error }, 200, origin);
      const at = Date.now();
      const inv = await payHistory('invoice', at + 20000);
      if (inv.error) return json({ error: inv.error }, 200, origin);
      const bill = await payHistory('bill', at + 23000);
      if (bill.error) return json({ error: bill.error }, 200, origin);
      const exp = await payHistory('expense', at + 25000);
      if (exp.error) return json({ error: exp.error }, 200, origin);
      return json({ ok: true, kept: (inv.kept || 0) + (bill.kept || 0) + (exp.kept || 0), more: !!(inv.more || bill.more || exp.more),
        read: (inv.read || 0) + (bill.read || 0) + (exp.read || 0), left: (inv.left || 0) + (bill.left || 0) + (exp.left || 0) }, 200, origin);
    }
    /* Suppliers' Payments view's Read from Bukku (SUPPLIER BILLS,
       2026-11-22): asked as the caller (`supplier_bills`, Suppliers Work),
       then the suppliers' bills alone read for 25 seconds and kept as the
       nightly run keeps them. */
    if (action === 'supplierbills') {
      const may = await db.rpc('supplier_bills', { p_supplier: null, p_paid_from: todayMY(), p_doc: null });
      if (may.error) return json({ error: 'needs-update' }, 200, origin);
      if (may.data && may.data.error) return json({ error: may.data.error }, 200, origin);
      if (!may.data || may.data.work !== true) return json({ error: 'denied' }, 200, origin);
      const bill = await payHistory('bill', Date.now() + 25000);
      if (bill.error) return json({ error: bill.error }, 200, origin);
      return json({ ok: true, kept: bill.kept || 0, more: !!bill.more, read: bill.read || 0, left: bill.left || 0 }, 200, origin);
    }
    /* Team › Assets' Match Bukku bills (2026-12-06): asked as the caller
       (`asset_bill_gate`, Full control), then the bills not yet held read
       for 40 seconds and kept; the page asks again while any are left. */
    if (action === 'assetbills') {
      const g = await db.rpc('asset_bill_gate');
      if (g.error) return json({ error: 'needs-update' }, 200, origin);
      if (!g.data || g.data.manage !== true) return json({ error: 'denied' }, 200, origin);
      return json(await assetBills(Date.now() + 40000), 200, origin);
    }
    /* An asset's Read bill (Edit): the bill held by its number, else asked
       of Bukku, kept, and answered from the copy (`asset_bill_find`). */
    if (action === 'assetbill') {
      const num = String(body.number || '').trim();
      if (!num || num.length > 60) return json({ error: 'bad-request' }, 400, origin);
      const f = await db.rpc('asset_bill_find', { p_number: num });
      if (f.error) return json({ error: 'needs-update' }, 200, origin);
      if (!f.data || f.data.error !== 'not-found') return json(f.data || { error: 'failed' }, 200, origin);
      if (!(await assetBillByNumber(num))) return json({ error: 'not-found' }, 200, origin);
      const f2 = await db.rpc('asset_bill_find', { p_number: num });
      if (f2.error) return json({ error: 'needs-update' }, 200, origin);
      return json(f2.data || { error: 'failed' }, 200, origin);
    }
    /* A supplier bill's page in Bukku: the bill named only where the caller
       reads it (`supplier_bills` with `p_doc`, Suppliers View). */
    if (action === 'supplierbilllink') {
      const id = Number(body.id || 0);
      if (!Number.isInteger(id) || id <= 0 || id > 1e15) return json({ error: 'bad-request' }, 400, origin);
      const r = await db.rpc('supplier_bills', { p_supplier: null, p_paid_from: null, p_doc: id });
      if (r.error) return json({ error: 'needs-update' }, 200, origin);
      if (r.data && r.data.error) return json({ error: r.data.error }, 200, origin);
      if (!((r.data && r.data.bills) || []).length) return json({ error: 'not-found' }, 200, origin);
      const url = billWeb(secret('BUKKU_SUBDOMAIN'), id);
      return url ? json({ ok: true, url }, 200, origin) : json({ error: 'not-found' }, 200, origin);
    }
    /* A client's own invoices (2026-11-25): asked as the signed-in
       contact (`portal_invoice_contacts`: a client the contact may open,
       else refused), then the Bukku contacts linked to that client alone
       read for their invoices. Nothing is kept or written. */
    if (action === 'portal') {
      const cid = String(body.client || '');
      if (!/^[0-9a-f-]{36}$/i.test(cid)) return json({ error: 'bad-request' }, 400, origin);
      const ask = await db.rpc('portal_invoice_contacts', { p_client: cid });
      if (ask.error) return json({ error: 'needs-update' }, 200, origin);
      const a = ask.data || {};
      if (a.error) return json({ error: a.error }, 200, origin);
      const ids = (Array.isArray(a.contacts) ? a.contacts : []).map(Number).filter((n: number) => n > 0);
      if (!ids.length) return json({ ok: true, invoices: [] }, 200, origin);
      /* A client's invoices are read from Bukku once a few minutes, every
         reader of that client sharing the read (the Bukku review,
         2026-11-25: each open of the portal asked Bukku up to thirty times,
         against the company's API limit). Asked of the database first, so
         the cache answers only a caller the database let through. */
      const key = cid + '|' + ids.slice().sort().join(',');
      const hit = portalKept.get(key);
      if (hit && Date.now() - hit.at < PORTAL_KEEP_MS) return json({ ok: true, invoices: await hit.read }, 200, origin);
      const read = portalInvoices(ids, todayMY());
      portalKept.set(key, { at: Date.now(), read });
      try { return json({ ok: true, invoices: await read }, 200, origin); }
      catch (e) { portalKept.delete(key); throw e; }
    }
    /* A completed month's invoice (2026-11-10): asked as the caller, read
       from Bukku, kept by the service role. */
    if (action === 'month') {
      const eid = String(body.engagement || '');
      if (!/^[0-9a-f-]{36}$/i.test(eid)) return json({ error: 'bad-request' }, 400, origin);
      const ask = await db.rpc('ops_month_invoice_ask', { p_engagement: eid });
      if (ask.error) return json({ error: 'needs-update' }, 200, origin);
      const a = ask.data || {};
      if (a.error) return json({ error: a.error }, 200, origin);
      const found = await monthInvoices((a.contacts || []).map(Number), String(a.from), String(a.to));
      const t = await svcDb().rpc('ops_month_invoice_take', { p_engagement: eid, p_invoices: found });
      if (t.error) return json({ error: 'failed' }, 200, origin);
      return json(t.data || { error: 'failed' }, 200, origin);
    }
    if (action === 'read' || action === 'hold' || action === 'save') {
      const k = String(body.kind || ''), rid = String(body.id || '');
      /* A supplier is read and its Bukku details used (2026-11-22); its
         details are saved in the portal, never straight to Bukku. */
      const kinds = action === 'save' ? ['client', 'entity'] : ['client', 'entity', 'supplier'];
      if (!kinds.includes(k) || !/^[0-9a-f-]{36}$/i.test(rid)) return json({ error: 'bad-request' }, 400, origin);
      return await billingAction(action, k, rid, body, db, origin);
    }
    if (action === 'contacts' || action === 'adopt') return await contactsAction(action, body, db, origin);
    if (action === 'bills') {
      const cid = String(body.creator || '');
      if (!/^[0-9a-f-]{36}$/i.test(cid)) return json({ error: 'bad-request' }, 400, origin);
      // Asked as the caller: the Creators List at View, and the creator's own link.
      const lk = await db.rpc('bukku_link_get', { p_kind: 'creator', p_id: cid });
      if (lk.error) return json({ error: 'needs-update' }, 200, origin);
      if (lk.data && lk.data.error) return json({ error: lk.data.error }, 200, origin);
      if (!lk.data || !lk.data.contact_id) return json({ error: 'not-linked' }, 200, origin);
      const r = await creatorBills(cid, Number(lk.data.contact_id));
      if (r.error) return json({ error: r.error }, 200, origin);
      const list = await db.rpc('creator_bills_list', { p_creator: cid });
      if (list.error) return json({ error: 'needs-update' }, 200, origin);
      return json(list.data || { error: 'failed' }, 200, origin);
    }

    const kind = String(body.kind || ''), id = String(body.id || '');
    if (!['client', 'supplier', 'entity', 'creator', 'member'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad-request' }, 400, origin);
    /* A name is a label a colleague may type on their own record, so a
       contact matched by name alone is offered and reached only by one who
       sees every client; the same registration no. or a bill holding the
       creator's job ID is offered to all (review 2026-11-24: renaming a
       record to a Bukku contact's name reached that contact). */
    let seesAll: boolean | null = null;
    const everyClient = async () => {
      if (seesAll === null) {
        const sc = await db.rpc('invoice_scope');
        seesAll = !sc.error && !!sc.data && sc.data.all === true;
      }
      return seesAll;
    };
    const prep = await db.rpc('bukku_prepare', { p_kind: kind, p_id: id });
    if (prep.error) return json({ error: 'needs-update' }, 200, origin);
    let p = prep.data as Prep;
    /* A creator is found and linked whatever their payment details
       (2026-11-12): by name, else through a bill holding an earlier job
       ID; Send still needs details approved. */
    let jobs: string[] = [];
    if (kind === 'creator' && (action === 'find' || action === 'link')) {
      const lp = await db.rpc('bukku_creator_link_prep', { p_id: id });
      if (!lp.error && lp.data && lp.data.ok) {
        jobs = (lp.data.jobs || []).map(String);
        if (!p || (p as any).error === 'no-details') p = lp.data as Prep;
      }
    }
    if (!p || p.error) return json(p || { error: 'bad-request' }, 200, origin);
    /* A colleague is an employee (HR-SPEC decision 12): no Bukku field
       holds an Employee ID, so none is asked. */
    if (!p.field_id && kind !== 'member') return json({ error: 'no-field' }, 200, origin);

    if (action === 'find') {
      /* Typed in the sheet (2026-12-10): a name alone reaches a contact
         only for one who sees every client (review 2026-11-24), so the
         search is theirs; a linked record searches nothing. */
      const q = typeof body.q === 'string' ? body.q.trim().slice(0, 80) : '';
      if (q) {
        if (p.contact_id) return json({ error: 'linked' }, 200, origin);
        if (!(await everyClient())) return json({ error: 'denied' }, 200, origin);
        if (q.length < 2) return json({ ok: true, results: [], more: false }, 200, origin);
        const hits = contactHits(await keptContacts(), q);
        const rows = hits.slice(0, 20).map((c) => ({ id: c.id, code: c.contact_code, name: c.legal_name, other: c.other_name || null,
          reg_no: c.reg_no || null, types: c.types || [], archived: !!c.is_archived, why: 'search' }));
        return json({ ok: true, results: await markHeld(db, kind, id, rows), more: hits.length > 20 }, 200, origin);
      }
      if (p.contact_id) {
        /* Only a contact Bukku says is gone reads as unlinked: a timeout or
           a 5xx is an error, never "not linked" (the Bukku review, 2026-11-25). */
        const cur = await bukku('GET', `/contacts/${Number(p.contact_id)}`).then((r) => r && r.contact)
          .catch((e) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; });
        /* A supplier with no link of its own whose client is linked
           (2026-11-23, the user: "still no link button?"): its band reads
           Not linked, so its client's contact is offered to link, alone,
           never said to be linked already. */
        let own = true;
        if (cur && kind === 'supplier' && p.client_id) {
          const lg = await db.rpc('bukku_link_get', { p_kind: 'supplier', p_id: id });
          own = !lg.error && !!lg.data && lg.data.contact_id != null;
        }
        if (cur && !own) {
          return json({ ok: true, shared: true, candidates: [{ id: cur.id, code: cur.contact_code, name: cur.legal_name, reg_no: cur.reg_no || null,
            types: cur.types || [], archived: !!cur.is_archived, why: 'client' }], details: (p as any).details !== false }, 200, origin);
        }
        if (cur) return json({ ok: true, linked: { id: cur.id, code: cur.contact_code, name: cur.legal_name, types: cur.types || [] } }, 200, origin);
      }
      const all = await allContacts();
      const seen = new Set<number>();
      const found: any[] = [];
      const byJob = jobs.length ? await jobContacts(jobs) : new Map<number, string>();
      for (const c of all) {
        const j = byJob.get(Number(c.id));
        if (j && !seen.has(c.id)) {
          seen.add(c.id);
          found.push({ id: c.id, code: c.contact_code, name: c.legal_name, reg_no: c.reg_no || null, types: c.types || [],
            archived: !!c.is_archived, why: 'job', job: j });
        }
      }
      for (const c of all) {
        const why = matchOf(p, c);
        if (why && why !== 'brn' && !(await everyClient())) continue;
        if (why && !seen.has(c.id)) {
          seen.add(c.id);
          found.push({ id: c.id, code: c.contact_code, name: c.legal_name, reg_no: c.reg_no || null, types: c.types || [],
            archived: !!c.is_archived, why });
        }
      }
      const rank: Record<string, number> = { job: 0, brn: 1, name: 2, similar: 3 };
      found.sort((a, b) => rank[a.why] - rank[b.why]);
      /* What the match cannot read is said on the sheet (2026-12-10, QR: a
         colleague's name as per NRIC was empty, so their portal name was
         matched and nothing suggested): a colleague's name as per NRIC, a
         company's registration no. */
      const gaps: string[] = [];
      if (kind === 'member') {
        const g = await db.rpc('bukku_match_gaps', { p_kind: kind, p_id: id });
        if (!g.error && g.data && Array.isArray(g.data.gaps)) gaps.push(...g.data.gaps.map(String));
      } else if (/_COMPANY$/.test(String((p as any).entity_type || '')) && !digits(p.reg_no)) gaps.push('reg-no');
      return json({ ok: true, candidates: await markHeld(db, kind, id, found.slice(0, 5)), next_code: nextCode(all, p.legal_name),
        details: (p as any).details !== false, search: await everyClient(), gaps }, 200, origin);
    }

    const contact = body.contact == null || body.contact === '' ? null : Number(body.contact);
    if (contact !== null && !(contact > 0)) return json({ error: 'bad-request' }, 400, origin);
    if (contact === null && p.contact_id) return json({ error: 'linked' }, 200, origin);
    /* A linked record is sent to its own contact alone, and a contact
       another record holds is never written over (BE-2, 2026-10-22). */
    if (contact !== null && p.contact_id && contact !== Number(p.contact_id)) return json({ error: 'linked' }, 200, origin);
    if (contact !== null && (action === 'send' || action === 'link' || action === 'preview')) {
      const free = await db.rpc('bukku_contact_check', { p_kind: kind, p_id: id, p_contact: contact });
      if (free.error) return json({ error: 'needs-update' }, 200, origin);
      if (free.data && free.data.error) return json({ error: free.data.error }, 200, origin);
    }
    const cur = contact ? await bukku('GET', `/contacts/${contact}`).then((r) => r && r.contact)
      .catch((e) => { if (e instanceof BukkuError && e.status === 404) return null; throw e; }) : null;
    if (contact && !cur) return json({ error: 'bukku-gone' }, 200, origin);
    /* A contact is read or written for a record only where find offers it
       for that record (the same registration no. or name), unless the
       colleague sees every client (security audit 2026-11-07): the id came
       from the page, and any other read the company's Bukku contacts
       whatever the colleague's own access. */
    if (cur && !p.contact_id && matchOf(p, cur) !== 'brn' && !(jobs.length && (await jobContacts(jobs)).has(Number(cur.id)))) {
      if (!(await everyClient())) return json({ error: 'not-offered' }, 200, origin);
    }
    /* Link only (2026-10-19): the contact as Bukku holds it, linked and
       nothing sent. */
    if (action === 'link') {
      if (!cur) return json({ error: 'bad-request' }, 400, origin);
      await offer(kind, id, cur.id);
      const l = await db.rpc('bukku_link_only', { p_kind: kind, p_id: id, p_contact: cur.id, p_code: cur.contact_code || String(cur.id) });
      if (l.error) return json({ error: 'needs-update' }, 200, origin);
      if (l.data && l.data.error) return json({ error: l.data.error }, 200, origin);
      /* A creator's bills are read at once, so their payments show; a
         supplier's too (2026-11-22), so its Bills never wait on the night. */
      if (kind === 'creator') {
        try { await creatorBills(id, Number(cur.id)); }
        catch (e) { console.error('bukku-sync: bills after link', String((e as Error).message || e)); }
      }
      if (kind === 'supplier') {
        try { await supplierBillsOf(Number(cur.id), Date.now() + 20000); }
        catch (e) { console.error('bukku-sync: supplier bills after link', String((e as Error).message || e)); }
      }
      return json({ ok: true, contact: cur.id, code: cur.contact_code || String(cur.id), linked: true }, 200, origin);
    }
    const every = cur ? null : await allContacts();
    /* A new entity made from the portal (2026-10-30): where Bukku already
       holds a customer of its registration no., that contact is linked as
       Bukku holds it, never a second one made. */
    if (action === 'send' && !cur && body.guard === true && kind === 'entity' && digits(p.reg_no).length >= 4) {
      const same = (every || []).find((c) => !c.is_archived && digits(c.reg_no) === digits(p.reg_no));
      if (same) {
        await offer(kind, id, same.id);
        const l = await db.rpc('bukku_link_only', { p_kind: kind, p_id: id, p_contact: same.id, p_code: same.contact_code || null });
        if (l.error) return json({ error: 'needs-update' }, 200, origin);
        if (l.data && l.data.error) return json({ error: l.data.error }, 200, origin);
        return json({ ok: true, contact: same.id, code: same.contact_code || null, linked: true, existing: true }, 200, origin);
      }
    }
    const code = cur ? cur.contact_code : nextCode(every || [], p.legal_name);
    const terms = p.payment_term ? await termsOf() : [];
    const next = merged(p, cur, code, termFor(terms, p.payment_term));

    if (action === 'preview') {
      return json({ ok: true, code, rows: rowsOf(p, cur, next, terms) }, 200, origin);
    }
    if (action === 'send') {
      /* A new contact is made once: a second press while the first is out
         is refused, never a second contact (review 2026-11-24). */
      let claim: any = null;
      if (!cur) {
        const cl = await db.rpc('bukku_send_claim', { p_kind: kind, p_id: id });
        if (cl.error) return json({ error: 'needs-update' }, 200, origin);
        if (cl.data && cl.data.error) return json({ error: cl.data.error }, 200, origin);
        claim = cl.data || {};
      }
      /* A contact an earlier send made, or one sent under a code whose
         answer never came, is linked as Bukku holds it, never made again
         (the Bukku review, 2026-11-25). */
      if (!cur && claim && (claim.made || claim.sent_code)) {
        /* A contact found by the code alone is this company's only when its
           registration no. or name agrees: another company may have taken
           the code since (review J7); else a fresh code is made below. */
        const bySent = claim.made ? null : (every || []).find((c) => String(c.contact_code || '') === String(claim.sent_code));
        const had = claim.made ? (every || []).find((c) => Number(c.id) === Number(claim.made))
          : bySent && ['brn', 'name'].indexOf(matchOf(p, bySent)) > -1 ? bySent : null;
        if (had) {
          await offer(kind, id, had.id);
          const l = await db.rpc('bukku_linked', { p_kind: kind, p_id: id, p_contact: had.id, p_code: had.contact_code || null });
          if (l.error || (l.data && l.data.error)) return json({ error: 'not-filed', contact: had.id, code: had.contact_code }, 200, origin);
          await db.rpc('bukku_send_release', { p_kind: kind, p_id: id }).then(() => null, () => null);
          return json({ ok: true, contact: had.id, code: had.contact_code || null, linked: true, existing: true }, 200, origin);
        }
      }
      /* The claim is let go only once no second contact can follow: the
         send settled and filed, nothing sent, or Bukku refusing it (a 4xx).
         A send unanswered, or a contact made and not filed, keeps it with
         what was sent, so the next Send finds that contact. */
      let settle = true;
      try {
        return await sendIt((made) => { settle = made !== null; });
      } catch (e) {
        if (e instanceof BukkuError && e.status >= 400 && e.status < 500) settle = true;
        else if (!cur && !settle) return json({ error: 'not-confirmed' }, 200, origin);
        throw e;
      } finally {
        if (!cur && settle) await db.rpc('bukku_send_release', { p_kind: kind, p_id: id }).then(() => null, () => null);
      }
    }
    return json({ error: 'bad-request' }, 400, origin);
    async function sendIt(holding: (made: number | null) => void) {
      if (!cur) {
        /* The code is kept on the claim before the contact is sent. */
        await db.rpc('bukku_send_sent', { p_kind: kind, p_id: id, p_code: code, p_contact: null }).then(() => null, () => null);
        holding(null);
      }
      const r = cur ? await bukku('PUT', `/contacts/${contact}`, keepAsHeld(next, cur, body.skip)) : await bukku('POST', '/contacts', next);
      const saved = r && r.contact;
      if (!saved || !saved.id) return json({ error: 'bukku-refused', message: 'Bukku did not return the contact. Please try again.' }, 200, origin);
      await offer(kind, id, saved.id);
      const l = await db.rpc('bukku_linked', { p_kind: kind, p_id: id, p_contact: saved.id, p_code: saved.contact_code || code });
      if (l.error || (l.data && l.data.error)) {
        console.error('bukku-sync: sent but not filed', kind, id, saved.id, l.error ? l.error.message : l.data.error);
        if (!cur) await db.rpc('bukku_send_sent', { p_kind: kind, p_id: id, p_code: null, p_contact: Number(saved.id) }).then(() => null, () => null);
        return json({ error: 'not-filed', contact: saved.id, code: saved.contact_code }, 200, origin);
      }
      if (!cur) holding(Number(saved.id));
      /* What was sent is what Bukku holds: a client's or an entity's link
         is held from here, the portal taking Bukku's read back. */
      if (kind === 'client' || kind === 'entity') {
        const m = await db.rpc('bukku_read_may', { p_kind: kind, p_id: id, p_level: 'work' });
        const md = (m.data || {}) as any;
        if (!m.error && md.linked) {
          const after = valuesOf(saved), pr = md.portal || {};
          const ch = takeAfterSend(differs(pr, after, pr.country === 'SG' ? 'SG' : 'MY'), body.skip);
          if (ch) await take(md.me, kind, id, after, await hashOf(after), ch, 'hold');
        }
      }
      return json({ ok: true, contact: saved.id, code: saved.contact_code || code, created: !cur }, 200, origin);
    }
  } catch (e) {
    if (e instanceof BukkuError) {
      console.error('bukku-sync:', e.code, e.status, e.message);
      return json({ error: e.code, status: e.status, message: e.code === 'bukku-refused' ? e.message : undefined }, 200, origin);
    }
    console.error('bukku-sync: failed', String((e as Error).message || e));
    return json({ error: 'failed' }, 200, origin);
  }
});
