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
 *
 * The sign-in code is asked here too (security lows I, 2026-12-10): the
 * client portal and the console send `{ email, send: 'client' | 'admin',
 * captchaToken }`, and this function asks the login service to email the
 * code only for an address it would make a login for (a live contact with
 * portal access, an active colleague), never for any other. The login
 * service, asked from the browser, answered an address with no login
 * differently; asked here, every address reads `{ ok: true }` in the same
 * least time (SEND_FLOOR_MS). The code email is the login service's own,
 * filed as before (`auth_users_mail_note`). Turnstile is asked once for
 * every address: by the login service, with the page's token, where a code
 * is sent; by this function (`TURNSTILE_SECRET`) where none is, so a token
 * refused reads `{ error: 'captcha' }` alike for every address. A request
 * without `send` (an open tab from before) makes the login alone, as it
 * always did.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { allowedOrigins, cors, json, portalOrigins } from '../_shared/cors.ts';

/* An email compared as itself, never as a pattern: `_` and `%` in an
   address are letters here, not wildcards (audit P2, 2026-10-10). */
const exactEmail = (s: string) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);

/* Longer than the slowest ordinary run (two reads and a createUser, a
   colleague's address), so a known address and an unknown one answer
   alike; a run slower still answers at the next whole step, so its time
   says it was slow, never which kind of address it was (audit 2026-11-11). */
const FLOOR_MS = 1500;
/* A code asked for: the login service's send included, for every address. */
const SEND_FLOOR_MS = 3000;

/* Turnstile, asked by this function where the login service is not. */
async function human(token: string, ip: string): Promise<boolean> {
  const secret = (Deno.env.get('TURNSTILE_SECRET') ?? '').trim();
  if (!secret) { console.error('portal-login: TURNSTILE_SECRET is not set'); return false; }
  if (!token) return false;
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(5000) });
    const a = await r.json();
    return Boolean(a && a.success);
  } catch (e) {
    console.error('portal-login: siteverify failed', String((e as Error)?.name || e));
    return false;
  }
}

function callerIp(req: Request): string {
  const xff = (req.headers.get('x-forwarded-for') || '').split(',');
  const ip = (req.headers.get('cf-connecting-ip') || '').trim() || xff[xff.length - 1].trim();
  return /^[0-9A-Fa-f.:]{3,45}$/.test(ip) ? ip : '';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
  const started = Date.now();
  let body: Body = {};
  try { body = await req.json(); } catch { /* handled in work */ }
  const send = body && (body.send === 'client' || body.send === 'admin') ? body.send : null;
  /* A fault is logged, never answered: a 500 would differ from ok. */
  let said: string | void = undefined;
  try { said = await work(req, body, send, origin); } catch (e) { console.error('portal-login: failed', String(e)); }
  const floor = send ? SEND_FLOOR_MS : FLOOR_MS;
  const took = Date.now() - started;
  const wait = Math.ceil(Math.max(took, 1) / floor) * floor - took;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return json(said === 'captcha' ? { error: 'captcha' } : { ok: true }, 200, origin);
});

type Body = { email?: string; send?: string; captchaToken?: string };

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

/* What a request does; its outcome is never the caller's to see, but for a
   Turnstile token refused, which reads alike for every address. */
async function work(req: Request, body: Body, send: string | null, origin: string | null): Promise<string | void> {
  const email = String(body.email ?? '').trim().toLowerCase();
  const token = String(body.captchaToken ?? '');
  /* No code is sent: Turnstile is asked here, for every address alike. */
  const noSend = async (): Promise<string | void> => {
    if (send && !(await human(token, callerIp(req)))) return 'captcha';
  };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return noSend();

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
    if (await held(req, admin, !!member) || !member) return noSend();
  } else if (await held(req, admin, true)) {
    return noSend();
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
  if (!send) return;

  /* The code, emailed by the login service to this address alone, with the
     page's Turnstile token, back to the page that asked (an origin the
     portal answers, else the portal's own). Its answer is logged, never
     passed on, but for a token it refused. */
  const at = origin && allowedOrigins().includes(origin) ? origin : (portalOrigins()[0] || '');
  const pub = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { error: otpError } = await pub.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: at + (send === 'admin' ? '/admin/' : '/client/'), captchaToken: token || undefined }
  });
  if (otpError) {
    if (/captcha/i.test(otpError.message)) return 'captcha';
    console.error('portal-login: code not sent', otpError.message);
  }
}
