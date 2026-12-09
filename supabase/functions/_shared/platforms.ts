/* The platforms (PLATFORMS BY KEY, 2026-12-09): Settings' one list, read
 * by a function through `reference_lists` as a page reads it, never typed.
 * A key, a name or an alias (any case) is read as its key; a word the list
 * does not hold reads as it was written. A refused read answers an empty
 * list, so a function falls back on what it was sent.
 */
// deno-lint-ignore-file no-explicit-any
export type Platform = { key: string; name: string; name_zh: string | null; aliases: string[]; social: boolean; ads: boolean; active: boolean };

export async function platformsOf(db: any): Promise<Platform[]> {
  try {
    const r = await db.rpc('reference_lists');
    const list = r && !r.error && r.data && Array.isArray(r.data.platforms) ? r.data.platforms : [];
    return list as Platform[];
  } catch { return []; }
}

export function platformRow(list: Platform[], v: unknown): Platform | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  return list.find((p) => p.key === s) ||
    list.find((p) => String(p.name).toLowerCase() === s || (p.aliases || []).some((a) => String(a).toLowerCase() === s)) || null;
}
export function platformKey(list: Platform[], v: unknown): string {
  const p = platformRow(list, v);
  return p ? p.key : String(v ?? '').trim();
}
export function platformWord(list: Platform[], v: unknown, lang?: string): string {
  const p = platformRow(list, v);
  if (!p) return String(v ?? '');
  return (lang === 'zh' && p.name_zh) || p.name;
}
