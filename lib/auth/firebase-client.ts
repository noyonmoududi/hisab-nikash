"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  type Auth,
} from "firebase/auth";

// Firebase client SDK (spec 01). Only NEXT_PUBLIC_* config reaches the browser.
// The client is used just to sign in and get an ID token; the httpOnly cookie is the
// session, so we sign the client SDK out right after (step 6) and keep its state in
// sessionStorage rather than IndexedDB (rule 11: no user data in IndexedDB).

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const emulatorHost = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;

let auth: Auth | undefined;

export async function firebaseAuth(): Promise<Auth> {
  if (auth) return auth;
  const app = getApps().length ? getApp() : initializeApp(config);
  const instance = getAuth(app);
  if (emulatorHost) {
    connectAuthEmulator(instance, `http://${emulatorHost}`, { disableWarnings: true });
  }
  await setPersistence(instance, browserSessionPersistence);
  auth = instance;
  return instance;
}
