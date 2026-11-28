// Pure helper shared by middleware, requireUser and the login page (client), so no
// `server-only` here. Keeps `?next=` to same-origin app paths to prevent open redirects.

export const DEFAULT_AFTER_LOGIN = "/dashboard";

const BASE = "http://n.invalid";

export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return DEFAULT_AFTER_LOGIN;
  }
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== BASE) return DEFAULT_AFTER_LOGIN;

  // Encoded slashes/backslashes could become "//host" after a later decode.
  if (/%2f|%5c/i.test(url.pathname)) return DEFAULT_AFTER_LOGIN;
  if (url.pathname === "/login" || url.pathname.startsWith("/api/")) return DEFAULT_AFTER_LOGIN;

  return `${url.pathname}${url.search}${url.hash}`;
}

/** `/login?next=<path>` with slashes left readable, e.g. `/login?next=/transactions`. */
export function loginPathFor(next: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams(extra);
  params.set("next", next);
  return `/login?${params.toString().replace(/%2F/g, "/")}`;
}
