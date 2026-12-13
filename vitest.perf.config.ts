import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Plan T8.2, architecture NFR-4: server-side timing of the dashboard's queries at 10,000
// expenses, against the Neon `test` branch. Run with `pnpm test:perf` (via
// scripts/with-test-db.mjs). Same mocks as the integration tests (tests/integration/setup.ts).

const root = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root("./"),
      "server-only": root("./tests/integration/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/perf/**/*.perf.test.ts"],
    setupFiles: ["tests/integration/setup.ts"],
    fileParallelism: false,
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
