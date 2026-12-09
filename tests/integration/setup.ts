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
  fakeProvider.script();
  await truncateAll();
});

afterAll(async () => {
  await disconnectTestDb();
});
