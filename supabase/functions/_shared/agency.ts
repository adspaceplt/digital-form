/*
 * The agency profile, the edge functions' one read of it (restructure
 * release 6, 2026-11-28): every value that names the agency (its names,
 * registration, address, domains, files) comes from the database's
 * `agency_profile_read()`, read with the platform's service role key, once
 * an instance. Never typed in a function.
 *
 *   agencyProfile()  the whole profile ({} where the database did not
 *                    answer, refused, or held no trading name; asked again
 *                    on the next call)
 *   agency(key)      one value, '' where the profile holds none
 */
let held: Promise<Record<string, string>> | null = null;

async function read(): Promise<Record<string, string>> {
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return {};
  try {
    const res = await fetch(url + '/rest/v1/rpc/agency_profile_read', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{}'
    });
    const d = res.ok ? await res.json().catch(() => null) : null;
    /* A refusal, or a profile with no name, is no profile: asked again on
       the next call, never sent as blanks (code audit 2026-11-29). */
    return d && typeof d === 'object' && !Array.isArray(d) && !d.error && d.trading_name ? d as Record<string, string> : {};
  } catch (_e) { return {}; }
}

export function agencyProfile(): Promise<Record<string, string>> {
  if (!held) held = read().then((d) => { if (!Object.keys(d).length) held = null; return d; });
  return held;
}

export async function agency(key: string): Promise<string> {
  const v = (await agencyProfile())[key];
  return v == null ? '' : String(v);
}

/*
 * How a profile's values read in an email or a message, made from the
 * values alone so an install's own profile reads the same way.
 *   addressLines(a)  the address, a line a part
 *   addressLocal(a)  on one line, less its country (the last line's last part)
 *   phoneLine(a)     the phone as the issuer's lines print it: (cc)NN NNN NNNN
 *   mailSite(a)      the site an email names and opens: the sending domain's
 *                    own domain (sc.example.com → example.com)
 *   portalUrl(a)     https:// and the portal's domain
 */
type Profile = Record<string, string>;
export const addressLines = (a: Profile): string[] =>
  String(a.address || '').split('\n').map((l) => l.trim()).filter(Boolean);
export function addressLocal(a: Profile): string {
  const ls = addressLines(a);
  if (!ls.length) return '';
  const last = ls[ls.length - 1], cut = last.lastIndexOf(',');
  return ls.slice(0, -1).concat(cut > 0 ? [last.slice(0, cut).trim()] : []).join(', ');
}
export function phoneLine(a: Profile): string {
  const d = String(a.phone || '').replace(/\D/g, '');
  const m = /^(\d{2})(1\d)(\d{3,4})(\d{4})$/.exec(d);
  return m ? '(' + m[1] + ')' + m[2] + ' ' + m[3] + ' ' + m[4] : (d ? '+' + d : '');
}
export function mailSite(a: Profile): string {
  const parts = String(a.sender_domain || '').split('.').filter(Boolean);
  return (parts.length > 2 ? parts.slice(1) : parts).join('.');
}
export const portalUrl = (a: Profile): string => a.portal_domain ? 'https://' + a.portal_domain : '';

/*
 * The agency's fields in stored words (AGENCY WORDING, 2026-11-30): the
 * database keeps {agency}, {agency legal name} and the rest, never the
 * values (`agency_field_keys()`, the list this copies). Filled here from
 * the profile wherever a function sends stored words on.
 *   agencyFields(a)       { field: value } for every field the profile holds
 *   fillAgency(text, a)   the words with those fields filled
 *   fillAgencyAll(v, a)   the same through every string of an answer
 */
const FIELD_KEYS: Record<string, string> = {
  'agency': 'trading_name', 'agency legal name': 'legal_name', 'agency registration no': 'reg_no',
  'agency tax no': 'tax_no', 'agency address': 'address', 'agency phone': 'phone', 'agency email': 'email',
  'agency website': 'website', 'agency portal': 'portal_domain', 'agency link domain': 'link_domain',
  'agency short domain': 'short_domain',
};
export function agencyFields(a: Profile): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [f, k] of Object.entries(FIELD_KEYS)) {
    const v = String((a || {})[k] ?? '').trim();
    if (v) out[f] = v;
  }
  return out;
}
export function fillAgency(text: string, a: Profile): string {
  const v = agencyFields(a);
  return String(text ?? '').replace(/\{\s*(agency(?:\s+[a-z]+)*)\s*\}/gi, (all, k) => v[k.toLowerCase().replace(/\s+/g, ' ')] ?? all);
}
export function fillAgencyAll(v: unknown, a: Profile): unknown {
  if (typeof v === 'string') return fillAgency(v, a);
  if (Array.isArray(v)) return v.map((x) => fillAgencyAll(x, a));
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = fillAgencyAll(x, a);
    return o;
  }
  return v;
}
