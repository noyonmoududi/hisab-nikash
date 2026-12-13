import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { sessionRequestSchema } from "@/features/auth/schema";
import { adminAuth } from "@/lib/auth/firebase-admin";
import { ensureUser } from "@/lib/auth/first-sign-in";
import { getSessionUser } from "@/lib/auth/require-user";
import { crossSite, isJsonRequest } from "@/lib/auth/same-origin";
import {
  MAX_ID_TOKEN_AGE_SECONDS,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  sessionCookieOptions,
} from "@/lib/auth/session-cookie";

// Spec 01. This is the one route that runs before a session exists, so POST does not
// call requireUser(): the verified ID token is the proof of identity here. The user id
// always comes from the verified token, never from the body (BR-1.1).
// Login CSRF (T8.2): another site must not be able to sign the browser into the attacker's
// account, so cross-site requests and non-JSON bodies (a form's text/plain) are refused.

const unauthorized = () =>
  NextResponse.json({ ok: false, message: "Sign-in expired. Try again." }, { status: 401 });

export async function POST(request: Request) {
  if (crossSite(request)) {
    return NextResponse.json({ ok: false, message: "Not allowed." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return NextResponse.json({ ok: false, message: "Invalid request" }, { status: 415 });
  }
  const parsed = sessionRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Invalid request" }, { status: 400 });
  }

  const auth = adminAuth();
  let decoded;
  try {
    decoded = await auth.verifyIdToken(parsed.data.idToken, true);
  } catch {
    return unauthorized();
  }
  if (Date.now() / 1000 - decoded.auth_time > MAX_ID_TOKEN_AGE_SECONDS) {
    return unauthorized(); // only a fresh sign-in may start a session
  }

  let sessionCookie: string;
  try {
    sessionCookie = await auth.createSessionCookie(parsed.data.idToken, {
      expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
    });
  } catch {
    return unauthorized();
  }

  await ensureUser({ firebaseUid: decoded.uid, email: decoded.email ?? null });

  (await cookies()).set(SESSION_COOKIE, sessionCookie, sessionCookieOptions());
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  if (crossSite(request)) {
    return NextResponse.json({ ok: false, message: "Not allowed." }, { status: 403 });
  }
  // Sign-out must work even with a dead cookie, so this uses getSessionUser() (the
  // non-redirecting form of requireUser) and always clears the cookie.
  const user = await getSessionUser();
  if (user) {
    await adminAuth().revokeRefreshTokens(user.firebaseUid);
  }
  (await cookies()).delete(SESSION_COOKIE);
  return new NextResponse(null, { status: 204 });
}
