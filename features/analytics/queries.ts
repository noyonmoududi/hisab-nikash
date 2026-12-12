import "server-only";

import { interestBetween, interestByDay } from "@/features/debts/queries";
import { listTopExpenses, type LedgerRow } from "@/features/expenses/queries";
import { prisma } from "@/lib/db";
import { monthBounds } from "@/lib/domain/budget";
import { addDays, startOfPreviousMonth } from "@/lib/domain/dates";
import { round2 } from "@/lib/domain/money";

import {
  addRunningInterest,
  categorySlices,
  chartMonths,
  cumulativeSeries,
  focusMonth,
  inclusiveDays,
  monthEnd,
  periodRange,
  type CategorySlice,
  type CumulativePoint,
  type Period,
  type PeriodRange,
} from "./view";

// Spec 07 › UI, data & API: `getAnalytics(userId, period)`. Spending = expenses + loan
// interest (spec 07 Formulas, spec 05 `interestBetween`); lending and savings never count.
// Every query is scoped by `userId` and they run in parallel.

export const TOP_EXPENSES = 5;

export type MonthBar = { month: string; spent: number };
export type MethodBar = { name: string; spent: number };

export type Analytics = {
  period: Period;
  range: PeriodRange;
  /** Expenses + loan interest in the period. */
  spent: number;
  /** Expenses only (FR-7.1 "n expenses"). */
  expenseCount: number;
  previousSpent: number;
  /** Biggest single expense, null without expenses. */
  biggest: number | null;
  days: number;
  /** FR-7.2: oldest first; the last bar is the period's last month. */
  monthly: MonthBar[];
  /** FR-7.3: largest first, "Loan interest" included. */
  categories: CategorySlice[];
  /** The month the cumulative chart shows (`YYYY-MM`): the picked month, else this month. */
  focusMonth: string;
  /** FR-7.4: the focus month vs the month before. */
  cumulative: CumulativePoint[];
  /** The focus month's ALL limit (override included, BR-3.8), null without an ALL budget. */
  allLimit: number | null;
  /** FR-7.5: expenses only, largest first; null method → "Unspecified". */
  methods: MethodBar[];
  /** FR-7.6. */
  top: LedgerRow[];
};

type TotalsRow = { spent: string; count: number; biggest: string | null; previous: string };

async function expenseTotals(userId: string, range: PeriodRange) {
  const { from, to, previous } = range;
  const [row] = await prisma.$queryRaw<TotalsRow[]>`
    SELECT
      COALESCE(SUM(e."amount") FILTER (WHERE e."date" >= ${from}::date), 0)::text AS "spent",
      (COUNT(*) FILTER (WHERE e."date" >= ${from}::date))::int AS "count",
      (MAX(e."amount") FILTER (WHERE e."date" >= ${from}::date))::text AS "biggest",
      COALESCE(SUM(e."amount") FILTER (WHERE e."date" <= ${previous.to}::date), 0)::text AS "previous"
    FROM "Expense" e
    WHERE e."userId" = ${userId}
      AND e."date" >= ${previous.from}::date AND e."date" <= ${to}::date`;
  return row ?? { spent: "0", count: 0, biggest: null, previous: "0" };
}

async function monthlyExpenses(userId: string, from: string, to: string) {
  return prisma.$queryRaw<{ month: string; spent: string }[]>`
    SELECT to_char(e."date", 'YYYY-MM') AS "month", SUM(e."amount")::text AS "spent"
    FROM "Expense" e
    WHERE e."userId" = ${userId} AND e."date" >= ${from}::date AND e."date" <= ${to}::date
    GROUP BY 1`;
}

async function categoryTotals(userId: string, from: string, to: string) {
  return prisma.$queryRaw<{ id: string; name: string; color: string | null; spent: string }[]>`
    SELECT c."id", c."name", c."color", SUM(e."amount")::text AS "spent"
    FROM "Expense" e
    JOIN "Category" c ON c."id" = e."categoryId" AND c."userId" = e."userId"
    WHERE e."userId" = ${userId} AND e."date" >= ${from}::date AND e."date" <= ${to}::date
    GROUP BY c."id"`;
}

async function methodTotals(userId: string, from: string, to: string) {
  return prisma.$queryRaw<{ name: string | null; spent: string }[]>`
    SELECT m."name", SUM(e."amount")::text AS "spent"
    FROM "Expense" e
    LEFT JOIN "PaymentMethod" m ON m."id" = e."methodId" AND m."userId" = e."userId"
    WHERE e."userId" = ${userId} AND e."date" >= ${from}::date AND e."date" <= ${to}::date
    GROUP BY m."id", m."name"
    ORDER BY SUM(e."amount") DESC, m."name" NULLS LAST`;
}

/** Running expense total per day of the focus month and the month before, each on its own. */
async function runningDaily(userId: string, from: string, to: string) {
  return prisma.$queryRaw<{ date: string; running: string }[]>`
    SELECT to_char(g."day", 'YYYY-MM-DD') AS "date",
           (SUM(COALESCE(SUM(e."amount"), 0))
             OVER (PARTITION BY date_trunc('month', g."day") ORDER BY g."day"))::text AS "running"
    FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS g("day")
    LEFT JOIN "Expense" e ON e."userId" = ${userId} AND e."date" = g."day"::date
    GROUP BY g."day"
    ORDER BY g."day"`;
}

async function allLimit(userId: string, month: string): Promise<number | null> {
  const [row] = await prisma.$queryRaw<{ limit: string }[]>`
    SELECT COALESCE(o."limit", b."limit")::text AS "limit"
    FROM "Budget" b
    LEFT JOIN "BudgetOverride" o
      ON o."budgetId" = b."id" AND o."userId" = b."userId" AND o."month" = ${month}
    WHERE b."userId" = ${userId} AND b."scope" = 'ALL'
    LIMIT 1`;
  return row ? Number(row.limit) : null;
}

/** Everything /analytics shows for `period`, relative to `today` (`YYYY-MM-DD`, Asia/Dhaka). */
export async function getAnalytics(
  userId: string,
  period: Period,
  today: string,
): Promise<Analytics> {
  const range = periodRange(period, today);
  const months = chartMonths(range);
  const chartFrom = `${months[0]}-01`;
  const chartTo = addDays(monthBounds(months.at(-1)!).to, -1);
  const focus = focusMonth(period, today);
  const cumTo = monthEnd(focus, today);
  const cumFrom = startOfPreviousMonth(cumTo);
  const interestFrom = [chartFrom, cumFrom].sort()[0]!;

  const [totals, interest, prevInterest, monthly, cats, methods, running, dayInterest, limit, top] =
    await Promise.all([
      expenseTotals(userId, range),
      interestBetween(userId, range.from, range.to),
      interestBetween(userId, range.previous.from, range.previous.to),
      monthlyExpenses(userId, chartFrom, chartTo),
      categoryTotals(userId, range.from, range.to),
      methodTotals(userId, range.from, range.to),
      runningDaily(userId, cumFrom, cumTo),
      interestByDay(userId, interestFrom, chartTo > today ? chartTo : today),
      allLimit(userId, focus),
      listTopExpenses(userId, range.from, range.to, TOP_EXPENSES),
    ]);

  const monthInterest = new Map<string, number>();
  for (const [date, v] of dayInterest)
    monthInterest.set(date.slice(0, 7), round2((monthInterest.get(date.slice(0, 7)) ?? 0) + v));
  const monthSpent = new Map(monthly.map((m) => [m.month, Number(m.spent)]));

  const runningMap = new Map(running.map((r) => [r.date, Number(r.running)]));

  return {
    period,
    range,
    spent: round2(Number(totals.spent) + Number(interest)),
    expenseCount: totals.count,
    previousSpent: round2(Number(totals.previous) + Number(prevInterest)),
    biggest: totals.biggest === null ? null : Number(totals.biggest),
    days: inclusiveDays(range),
    monthly: months.map((month) => ({
      month,
      spent: round2((monthSpent.get(month) ?? 0) + (monthInterest.get(month) ?? 0)),
    })),
    categories: categorySlices(
      cats.map((c) => ({ id: c.id, name: c.name, color: c.color, amount: Number(c.spent) })),
      Number(interest),
    ),
    focusMonth: focus,
    cumulative: cumulativeSeries(addRunningInterest(runningMap, dayInterest), cumTo),
    allLimit: limit,
    methods: methods.map((m) => ({ name: m.name ?? "Unspecified", spent: Number(m.spent) })),
    top,
  };
}
