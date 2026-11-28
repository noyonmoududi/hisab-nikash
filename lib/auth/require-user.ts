import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { prisma } from "@/lib/db";

import { adminAuth } from "./firebase-admin";
import { loginPathFor, safeNextPath } from "./safe-next";
import { PATHNAME_HEADER, SESSION_COOKIE } from "./session-cookie";

export type SessionUser = {
  id: string;
  firebaseUid: string;
  email: string | null;
  /** From the token, shown but never stored (FR-1.6). */
  name: string | null;
  photoUrl: string | null;
};

/**
 * The signed-in user, or null. Cached per request (FR-1.2). Verifies the session cookie
 * with revocation checks (BR-1.4). Database errors are not swallowed: an outage must
 * surface as an error, not as a sign-out.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;

  let decoded;
  try {
    decoded = await adminAuth().verifySessionCookie(cookie, true);
  } catch {
    return null; // invalid, expired, revoked or disabled
  }

  const user = await prisma.user.findUnique({
    where: { firebaseUid: decoded.uid },
    select: { id: true, email: true },
  });
  if (!user) return null;

  return {
    id: user.id,
    firebaseUid: decoded.uid,
    email: user.email ?? decoded.email ?? null,
    name: typeof decoded.name === "string" ? decoded.name : null,
    photoUrl: decoded.picture ?? null,
  };
});

/**
 * Call first in every page, Server Action and Route Handler (FR-1.3).
 * On failure it redirects to `/login?expired=1&next=<path>`; middleware then clears the
 * cookie (Server Components can't delete cookies in Next 15) and shows /login.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (user) return user;

  const path = (await headers()).get(PATHNAME_HEADER);
  redirect(loginPathFor(safeNextPath(path), { expired: "1" }));
}
