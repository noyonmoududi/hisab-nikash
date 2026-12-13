import { expect, test } from "vitest";

import { getAnalytics } from "@/features/analytics/queries";
import { parsePeriod } from "@/features/analytics/view";
import { getDashboard } from "@/features/dashboard/queries";
import { getExpenseFormOptions, listLedger } from "@/features/expenses/queries";
import { getSettings } from "@/features/settings/queries";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../helpers/db";
import { seedUser } from "../integration/helpers";
import { EXPENSES, pct, seed10k } from "./seed-10k";

// Plan T8.2, architecture NFR-4: dashboard TTFB < 500 ms p95 at 10,000 expenses; history uses
// indexed LIMIT/OFFSET. Times, server-side, the exact data work each page does before it can
// render (dashboard: the page's Promise.all), sequentially, after a warm-up. This is the part
// of TTFB that grows with the data; rendering and the network to the browser come on top.

const WARMUP = 5;
const RUNS = 50;

const today = todayInDhaka();

async function measure(fn: () => Promise<unknown>) {
  for (let i = 0; i < WARMUP; i++) await fn();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
  }
  return { p50: Math.round(pct(times, 50)), p95: Math.round(pct(times, 95)) };
}

test("NFR-4 dashboard data p95 < 500 ms at 10,000 expenses", async () => {
  // Seeded here, not in beforeAll: tests/integration/setup.ts truncates before each test.
  const user = await seedUser("perf");
  await seed10k(user.id);
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(EXPENSES);

  const results = {
    dashboard: await measure(() =>
      Promise.all([
        getDashboard(user.id, today),
        getExpenseFormOptions(user.id),
        getSettings(user.id),
      ]),
    ),
    "transactions p1": await measure(() => listLedger(user.id, {}, 1, 25)),
    // Past the end: clamps to the last page (FR-2.7), so the deepest OFFSET.
    "transactions last": await measure(() => listLedger(user.id, {}, 99_999, 25)),
    analytics: await measure(() => getAnalytics(user.id, parsePeriod({}, today), today)),
  };

  // stderr: Vitest hides a passing test's stdout in some reporters.
  process.stderr.write(
    `\nNFR-4 at ${EXPENSES} expenses, ${RUNS} sequential runs each (ms):\n` +
      Object.entries(results)
        .map(([page, r]) => `  ${page.padEnd(18)} p50 ${r.p50}  p95 ${r.p95}`)
        .join("\n") +
      "\n",
  );

  expect(results.dashboard.p95).toBeLessThan(500);
});
