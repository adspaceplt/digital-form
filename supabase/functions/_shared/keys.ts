/* The project's two API keys, read in one place (KEYS AND LIBRARIES,
 * 2026-12-10).
 *
 *   publicKey()  the publishable key (`SUPABASE_PUBLISHABLE_KEYS`, `default`),
 *                the key a page holds; a client acting as its caller.
 *   secretKey()  the secret key (`SUPABASE_SECRET_KEYS`, `default`); a client
 *                acting as the service role. Never sent to a browser, never
 *                logged.
 *
 * The platform sets both; each falls back to its legacy key only while the
 * new one is absent, so a function works before and after the legacy keys
 * are turned off. No function reads `SUPABASE_ANON_KEY` or
 * `SUPABASE_SERVICE_ROLE_KEY` itself (`tests/fnkeys.js`).
 */

function named(env: string): string {
  try {
    const o = JSON.parse(Deno.env.get(env) || '{}');
    return o && typeof o.default === 'string' ? o.default.trim() : '';
  } catch {
    return '';
  }
}

export function publicKey(): string {
  return named('SUPABASE_PUBLISHABLE_KEYS') || (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
}

export function secretKey(): string {
  return named('SUPABASE_SECRET_KEYS') || (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
}
