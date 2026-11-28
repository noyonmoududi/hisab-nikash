// Test-only database access. Uses its own PrismaClient because `lib/db.ts` imports
// `server-only`, which throws outside Next.js. Refuses to run unless the process was
// started through `scripts/with-test-db.mjs`, which points DATABASE_URL at the Neon
// `test` branch (or the temporary CI branch) and sets HN_TEST_DB=1.

import { PrismaClient } from "@prisma/client";

function assertTestDb() {
  if (process.env.HN_TEST_DB !== "1") {
    throw new Error(
      "Test DB helpers must run via scripts/with-test-db.mjs (HN_TEST_DB=1). Refusing to touch dev/main.",
    );
  }
}

const globalForTestDb = globalThis as unknown as { testDb?: PrismaClient };

function client(): PrismaClient {
  assertTestDb();
  globalForTestDb.testDb ??= new PrismaClient();
  return globalForTestDb.testDb;
}

// Lazy, so importing this file never opens a connection on its own.
export const testDb = new Proxy({} as PrismaClient, {
  get: (_target, prop) => Reflect.get(client(), prop),
});

/** Empties every table in `public` except Prisma's migration history. Views are untouched. */
export async function truncateAll(): Promise<void> {
  const db = client();
  const rows = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"public"."${r.tablename.replace(/"/g, '""')}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export async function disconnectTestDb(): Promise<void> {
  await globalForTestDb.testDb?.$disconnect();
  globalForTestDb.testDb = undefined;
}
