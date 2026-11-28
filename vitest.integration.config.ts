import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Integration tests: Server Actions against the Neon `test` branch.
// Run with `pnpm test:int` (goes through scripts/with-test-db.mjs, which sets HN_TEST_DB=1).
// `requireUser`, `next/cache` and `@/lib/db` are replaced in tests/integration/setup.ts.

const root = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root("./"),
      // The real package throws outside the React Server Components bundler condition.
      "server-only": root("./tests/integration/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    setupFiles: ["tests/integration/setup.ts"],
    // One shared database: files must not truncate tables under each other.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
