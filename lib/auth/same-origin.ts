// Same-origin check for Route Handlers that change state (task T8.2 security review,
// architecture NFR-3). Server Actions get Next.js's built-in Origin check; Route Handlers
// don't, and a SameSite=Lax cookie alone does not stop a cross-site top-level form POST
// (login CSRF on /api/auth/session) or a same-site sibling origin.
// Pure (no server imports) so it can be unit-tested.

/**
 * True when the request comes from another site. Browsers always send Origin on a POST;
 * a missing Origin (curl, server-to-server) is allowed, since no victim browser is involved.
 */
export function crossSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = (
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    new URL(request.url).host
  )
    .split(",")[0]!
    .trim();
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** True when the body is declared as JSON, which a plain HTML form can't send. */
export function isJsonRequest(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.split(";")[0]!.trim().toLowerCase() === "application/json";
}
