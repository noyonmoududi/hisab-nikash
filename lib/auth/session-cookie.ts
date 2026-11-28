// Session cookie settings (spec 01, NFR-3). No secrets here and no `server-only`,
// because middleware.ts (edge runtime) needs the cookie name too.

export const SESSION_COOKIE = "__session";

export const SESSION_MAX_AGE_SECONDS = 5 * 24 * 60 * 60; // 5 days (BR-1.4)

/** ID tokens older than this (by `auth_time`) can't start a session (spec 01, step 4). */
export const MAX_ID_TOKEN_AGE_SECONDS = 5 * 60;

/** Request header middleware uses to pass the current path to Server Components. */
export const PATHNAME_HEADER = "x-hn-pathname";

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
