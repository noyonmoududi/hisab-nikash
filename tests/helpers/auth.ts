// Signed-in test users against the Firebase Auth Emulator.
// The user is created in the emulator (REST), mirrored as a `User` row in the test DB,
// and signed in by putting a real emulator-issued session cookie into the browser context.
// This does not depend on `/api/auth/session`, so it works before T1.1.

import { randomUUID } from "node:crypto";

import type { BrowserContext } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

import { testDb } from "./db";

export const E2E_PROJECT_ID = "demo-hisabnikash";
export const SESSION_COOKIE = "__session"; // spec 01
const SESSION_MS = 5 * 24 * 60 * 60 * 1000; // 5 days, spec 01

export type TestUser = { id: string; firebaseUid: string; email: string; idToken: string };

function emulatorHost(): string {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!host) {
    throw new Error("FIREBASE_AUTH_EMULATOR_HOST is not set. Run e2e via `pnpm test:e2e`.");
  }
  return host;
}

function adminAuth() {
  emulatorHost(); // never talk to real Firebase from tests
  const app =
    getApps().find((a) => a.name === "e2e") ?? initializeApp({ projectId: E2E_PROJECT_ID }, "e2e");
  return getAuth(app);
}

/** Creates an email/password user in the emulator and its `User` row. */
export async function createTestUser(
  email = `user-${randomUUID()}@test.local`,
  displayName?: string,
): Promise<TestUser> {
  const res = await fetch(
    `http://${emulatorHost()}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: "password123",
        displayName,
        returnSecureToken: true,
      }),
    },
  );
  if (!res.ok) throw new Error(`Emulator signUp failed: ${res.status} ${await res.text()}`);
  const { localId, idToken } = (await res.json()) as { localId: string; idToken: string };

  const user = await testDb.user.create({ data: { firebaseUid: localId, email } });
  return { id: user.id, firebaseUid: localId, email, idToken };
}

/** Puts a session cookie for `user` into the Playwright context (signed in). */
export async function signIn(context: BrowserContext, user: TestUser, baseURL: string) {
  const value = await adminAuth().createSessionCookie(user.idToken, { expiresIn: SESSION_MS });
  const { hostname } = new URL(baseURL);
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      value,
      domain: hostname,
      path: "/",
      httpOnly: true,
      secure: false, // tests run on http://localhost
      sameSite: "Lax",
      expires: Math.floor((Date.now() + SESSION_MS) / 1000),
    },
  ]);
}

/** Revokes every session of `firebaseUid` in the emulator (AT-1.5). */
export async function revokeSessions(firebaseUid: string): Promise<void> {
  await adminAuth().revokeRefreshTokens(firebaseUid);
}

/** Deletes every account in the emulator project. */
export async function clearEmulatorUsers(): Promise<void> {
  const res = await fetch(
    `http://${emulatorHost()}/emulator/v1/projects/${E2E_PROJECT_ID}/accounts`,
    { method: "DELETE", headers: { authorization: "Bearer owner" } },
  );
  if (!res.ok) throw new Error(`Emulator reset failed: ${res.status} ${await res.text()}`);
}
