// Every e2e spec imports `test` from here instead of @playwright/test.
// - Each test starts with empty tables and no emulator users (auto fixture).
// - `user` gives a signed-in user (session cookie set in the browser context).

import { test as base } from "@playwright/test";

import { clearEmulatorUsers, createTestUser, signIn, type TestUser } from "../helpers/auth";
import { disconnectTestDb, truncateAll } from "../helpers/db";

type Fixtures = { cleanState: void; user: TestUser };
type WorkerFixtures = { dbConnection: void };

export const test = base.extend<Fixtures, WorkerFixtures>({
  dbConnection: [
    async ({}, provide) => {
      await provide();
      await disconnectTestDb();
    },
    { scope: "worker", auto: true },
  ],
  cleanState: [
    async ({}, provide) => {
      await truncateAll();
      await clearEmulatorUsers();
      await provide();
    },
    { auto: true },
  ],
  user: async ({ context, baseURL, cleanState }, provide) => {
    void cleanState; // depend on it so the user is created after the reset
    const user = await createTestUser();
    await signIn(context, user, baseURL!);
    await provide(user);
  },
});

export { expect } from "@playwright/test";
