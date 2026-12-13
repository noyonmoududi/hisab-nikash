// Global mocks for integration tests (Server Actions run outside Next.js):
// - `@/lib/db` → the test-branch client from tests/helpers/db.ts
// - `requireUser` → whoever the test signs in with `actAs()` (tests/integration/helpers.ts)
// - `next/cache` → spies, so tests can assert which paths were revalidated
// - AI → the fake provider (`AI_PROVIDER=fake`, spec 11 AT-11.1); tests script it with
//   `fakeProvider.script(...)`. Never a real model.

import { afterAll, beforeEach, vi } from "vitest";

import { fakeProvider } from "@/lib/ai/fake";

import { disconnectTestDb, truncateAll } from "../helpers/db";

process.env.AI_PROVIDER = "fake";

/**
 * The developer's .env reaches the tests (with-test-db.mjs, and the runner re-applies it per
 * file): optional AI fallback settings there must not change what tests see. Each test stubs
 * the ones it needs.
 */
const OPTIONAL_AI_ENV = ["AI_FALLBACK_PROVIDER", "GEMINI_FALLBACK_MODELS", "GEMINI_MODEL_LIMITS"];

vi.mock("@/lib/db", async () => {
  const { testDb } = await import("../helpers/db");
  return { prisma: testDb };
});

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: vi.fn(async () => {
    throw new Error("No user signed in. Call actAs(user) first.");
  }),
  getSessionUser: vi.fn(async () => null),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

beforeEach(async () => {
  vi.clearAllMocks();
  process.env.AI_PROVIDER = "fake";
  for (const key of OPTIONAL_AI_ENV) delete process.env[key];
  fakeProvider.script();
  await truncateAll();
});

afterAll(async () => {
  await disconnectTestDb();
});
