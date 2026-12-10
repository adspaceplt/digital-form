/*
 * Whether a module is switched off (MODULES AND PLAN LIMITS, multi-company
 * release 3, 2026-11-30): the edge functions' one read of the switch a
 * System account sets in Settings › System (`portal_modules`). A function
 * that acts for one module asks once at its start and answers
 * `{ error: 'module-off' }`; a provider's webhook still records what
 * arrives and only skips acting.
 *
 *   moduleOff(key)   true only where the database answers that the module
 *                    is off. A read that fails keeps the module on: the
 *                    database's own `allowed()` and `ops_granted()` still
 *                    refuse every read and write of a module that is off.
 *
 * Read with the platform's service role key through `module_on`, whoever
 * the caller is (a colleague, a public page, a provider), never cached: a
 * switch reaches the next call.
 */

import { secretKey } from './keys.ts';
export async function moduleOff(key: string): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL'), sk = secretKey();
  if (!url || !sk) return false;
  try {
    const res = await fetch(url + '/rest/v1/rpc/module_on', {
      method: 'POST', headers: { apikey: sk, Authorization: 'Bearer ' + sk, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key })
    });
    if (!res.ok) { console.error('module: the switch was not read', key, res.status); return false; }
    return (await res.json().catch(() => null)) === false;
  } catch (e) {
    console.error('module: the switch was not read', key, String((e as Error)?.message || e));
    return false;
  }
}
