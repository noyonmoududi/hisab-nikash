import { defineConfig, devices } from "@playwright/test";

import { E2E_PROJECT_ID } from "./tests/helpers/auth";

// Run via `pnpm test:e2e`: Firebase Auth Emulator → scripts/with-test-db.mjs → playwright.
// The web server is a separate `next dev` on port 3100 with its own build dir, pointed at the
// test database and the emulator, so it never clashes with your normal `pnpm dev`.

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

// Tests and the app must use the emulator's demo project, never the real one from .env.
process.env.FIREBASE_PROJECT_ID = E2E_PROJECT_ID;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1, // one shared test database, truncated before each test
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next dev --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      FIREBASE_PROJECT_ID: E2E_PROJECT_ID,
      FIREBASE_CLIENT_EMAIL: "",
      FIREBASE_PRIVATE_KEY: "",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: E2E_PROJECT_ID,
      NEXT_PUBLIC_FIREBASE_API_KEY: "fake-api-key",
      NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "",
      // Spec 08 BR-8.5: the AI UI only renders with a key. e2e never reaches the real API.
      ANTHROPIC_API_KEY: "e2e-placeholder-key",
      // Pin the provider so a local .env with AI_PROVIDER="gemini"/"ollama" can't change e2e.
      AI_PROVIDER: "anthropic",
    },
  },
});
