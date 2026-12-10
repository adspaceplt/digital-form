/*
 * portal-login — makes the login for a client contact who has been given
 * portal access, or for an active colleague, so that granting access (or
 * adding the colleague on Team) is all it takes.
 *
 * Sign-ups are closed on the project, which is what stops anyone with the
 * page open from making themselves an account. That also means a contact
 * whose login was never created is refused at the door, and until now the
 * only thing that created it was the console, at the moment access was
 * granted: one failed call there and the client hit a wall nobody could see.
 *
 * So the page asks here first. This function creates the login only for an
 * address the team has already marked `portal_access` on a live contact of a
 * client whose portal is open (never a Past client's, unless the team kept
 * it on), and refuses every other address. Nothing is emailed: the client gets the
 * ordinary sign-in link they asked for, one step later. The invitation in the
 * console is a separate, deliberate thing.
 *
 * Deploy:  supabase functions deploy portal-login
 *
 * Secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the
 * platform. Nothing else is needed.
 *
 * Verify JWT is on: the sign-in page calls it through supabase-js with the
 * project's public key, which passes the check, so a caller holding no key
 * is turned away before the function runs (2026-10-25).
 *
 * It answers `{ ok: true }` to every well-formed request, whether or not it
 * made a login (2026-09-26). Anybody can call it, so an answer that differed
 * for a known and an unknown address would tell a stranger which addresses
 * are clients. What happened is written to the function's own log instead.
 * Every answer also takes the same least time (FLOOR_MS): a known client's
 * address does a second call to the login service, and an answer that came
 * back later would say the same thing as one that differed (2026-10-25).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { cors, json } from '../_shared/cors.ts';

/* An email compared as itself, never as a pattern: `_` and `%` in an
   address are letters here, not wildcards (audit P2, 2026-10-10). */
const exactEmail = (s: string) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);

/* Longer than the slowest ordinary run (two reads and a createUser, a
   colleague's address), so a known address and an unknown one answer
   alike; a run slower still answers at the next whole step, so its time
   says it was slow, never which kind of address it was (audit 2026-11-11). */
const FLOOR_MS = 1500;

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  const started = Date.now();
  /* A fault is logged, never answered: a 500 would differ from ok. */
  try { await work(req); } catch (e) { console.error('portal-login: failed', String(e)); }
  const took = Date.now() - started;
  const wait = Math.ceil(Math.max(took, 1) / FLOOR_MS) * FLOOR_MS - took;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return json({ ok: true }, 200, origin);
});

/* The caller's own address rides beside the relay secret, the only way
   request_ip() takes it, so the count is the caller's and never this
   function's own address, which every caller shares. True while the caller
   is held. */
// deno-lint-ignore no-explicit-any
async function held(req: Request, admin: any, found: boolean): Promise<boolean> {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  if (!/^[0-9A-Fa-f.:]{3,45}$/.test(ip)) return false;
  const { data: rs } = await admin.from('app_secrets').select('value').eq('key', 'ip_relay_secret').maybeSingle();
  if (!rs || !rs.value) return false;
  const relay = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    global: { headers: { 'x-adspace-ip': ip, 'x-adspace-relay': String(rs.value) } }
  });
  const { data, error } = await relay.rpc('key_try', { p_scope: 'sign-in', p_found: found });
  if (error) { console.error('portal-login: count failed', error.message); return false; }
  return Number(data) > 0;
}

/* What a request does; its outcome is never the caller's to see. */
async function work(req: Request): Promise<void> {
  let body: { email?: string } = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  /* The one question that decides it, asked of the database rather than of
     anything the browser sent: has the team given this address access to a
     client, is that contact still live, and is the client's portal open (a
     Past client's is shut unless the team kept it on; 2026-11-24)? The
     database answers it (`portal_login_name`, `portal_client_open`), the
     same gate every portal function asks. */
  const { data: found, error: readError } = await admin.rpc('portal_login_name', { p_email: email });
  /* A failed read is logged: the client is told to check their email
     either way, so the log is the only trace of an outage. */
  if (readError) console.error('portal-login: contact read failed', readError.message);
  const contact = typeof found === 'string';
  let name = contact ? found : '';
  /* A colleague the team added and never invited (2026-11-11, the user: the
     record read Active, yet no code came): the console's sign-in asks here
     too, so an active colleague's first sign-in makes their login. A
     colleague removed, erased or stood down is not one. */
  if (!contact) {
    const { data: member, error: teamError } = await admin.from('team_members')
      .select('id, name').ilike('email', exactEmail(email))
      .eq('active', true).is('removed_at', null).is('erased_at', null).limit(1).maybeSingle();
    if (teamError) console.error('portal-login: colleague read failed', teamError.message);
    name = member ? String(member.name ?? '') : '';
    /* An address that holds no access is counted against the caller's
       address, and a caller over the count makes no login (KEY TRIES,
       2026-12-10); the answer and its time stay the same either way. */
    if (await held(req, admin, !!member) || !member) return;
  } else if (await held(req, admin, true)) {
    return;
  }

  /* Confirmed on creation, because the team confirmed them: the address came
     off the client record, not off a form somebody filled in. An address that
     already has a login is not an error, it is the ordinary case from the
     second sign-in onwards. */
  const { error } = await admin.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { name }
  });
  if (error && !/already|exists|registered/i.test(error.message)) {
    console.error('portal-login: createUser failed', error.message);
  }
}
