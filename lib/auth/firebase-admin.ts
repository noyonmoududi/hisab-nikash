import "server-only";

import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";

// Firebase Admin for verifying ID tokens and session cookies (spec 01).
// With FIREBASE_AUTH_EMULATOR_HOST set (e2e via `firebase emulators:exec`), the SDK talks
// to the Auth Emulator and needs only the project id; otherwise it uses the service account.

const APP_NAME = "hisabnikash-admin";

function adminApp(): App {
  const existing = getApps().find((a) => a.name === APP_NAME);
  if (existing) return existing;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set.");

  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    // The emulator skips token signature checks, so it must never be on in production.
    if (process.env.NODE_ENV === "production") {
      throw new Error("FIREBASE_AUTH_EMULATOR_HOST must not be set in production.");
    }
    return initializeApp({ projectId }, APP_NAME);
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey) {
    throw new Error("FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY must be set.");
  }
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, APP_NAME);
}

export function adminAuth(): Auth {
  return getAuth(adminApp());
}
