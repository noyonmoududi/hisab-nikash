// Shared `?q=` search helpers for the list pages (/debts spec 05 FR-5.10, /savings spec 04
// FR-4.10). Pure: no React.

export const SEARCH_MAX = 100;

/** `?q=` → the search text, trimmed, at most 100 chars. */
export function parseSearchQuery(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (v ?? "").trim().slice(0, SEARCH_MAX);
}

/** Any of the texts contains the search, case-insensitive. Empty search matches all. */
export function textMatches(texts: (string | null | undefined)[], q: string): boolean {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return true;
  return texts.some((t) => (t ?? "").toLocaleLowerCase().includes(needle));
}

/** The current query string with `q` set (or removed when empty); keeps every other param. */
export function withSearchQuery(search: string, q: string): string {
  const params = new URLSearchParams(search);
  const trimmed = q.trim();
  if (trimmed) params.set("q", trimmed);
  else params.delete("q");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
