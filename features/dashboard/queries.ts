import "server-only";

import type { Prisma } from "@prisma/client";

import { getBudgetProgress, type BudgetProgressRow } from "@/features/budgets/queries";
import { interestBetween, listDebts } from "@/features/debts/queries";
import { debtTiles, withInfo } from "@/features/debts/view";
import { listRecentLedger, type LedgerRow } from "@/features/expenses/queries";
import { prisma } from "@/lib/db";
import { monthBounds } from "@/lib/domain/budget";
import { addDays, daysInMonth, startOfPreviousMonth } from "@/lib/domain/dates";
import { loanInterest } from "@/lib/domain/debt";
import { round2 } from "@/lib/domain/money";

// Spec 06 › UI, data & API: `getDashboard(userId, today)`. Every query is scoped by `userId`
// and runs in parallel. "Spending" is expenses + loan interest (spec 06 Formulas, spec 05
// `interestBetween`); interest counts on its payment's date.

export const CHART_DAYS = 30;
export const RECENT_ROWS = 7;

export type DailySpend = { date: string; spent: number };

export type Dashboard = {
  today: string;
  /** This month, expenses + loan interest. */
  monthSpent: number;
  /** Last month, expenses + loan interest (0 = "No data for last month"). */
  lastMonthSpent: number;
  lastMonthDays: number;
  /** Expenses + loan interest dated today. */
  todaySpent: number;
  /** FR-6.1: this month's `LedgerEntry` rows. */
  entryCount: number;
  /** FR-6.4: the last 30 days, oldest first, ending today. */
  daily: DailySpend[];
  /** All budgets with this month's spent and limit (override included, BR-3.8). */
  budgets: BudgetProgressRow[];
  /** The month's ALL limit, or null without an ALL budget. */
  allLimit: number | null;
  savings: { saved: number; goals: number };
  debts: { owedToYou: number; youOwe: number };
  recent: LedgerRow[];
  /** FR-6.8: any expense, budget, goal or debt. */
  hasData: boolean;
  /** FR-6.9: any `isDemo` row. */
  hasDemo: boolean;
};

type InterestRow = {
  date: string;
  amount: Prisma.Decimal;
  ratePct: Prisma.Decimal | null;
  tenureMonths: number;
  paid: Prisma.Decimal;
};

/** Loan interest per day in [from, to] (inclusive), from each loan's payments summed per day. */
async function dailyInterest(
  userId: string,
  from: string,
  to: string,
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<InterestRow[]>`
    SELECT to_char(dp."date", 'YYYY-MM-DD') AS "date",
           d."amount", d."ratePct", d."tenureMonths", SUM(dp."amount") AS "paid"
    FROM "DebtPayment" dp
    JOIN "Debt" d ON d."id" = dp."debtId" AND d."userId" = dp."userId"
    WHERE dp."userId" = ${userId}
      AND d."kind" = 'LOAN' AND d."tenureMonths" > 0
      AND dp."date" >= ${from}::date AND dp."date" <= ${to}::date
    GROUP BY d."id", dp."date"`;
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const interest = loanInterest(
      {
        kind: "LOAN",
        amount: Number(r.amount),
        ratePct: r.ratePct === null ? null : Number(r.ratePct),
        tenureMonths: r.tenureMonths,
      },
      Number(r.paid),
    );
    byDay.set(r.date, round2((byDay.get(r.date) ?? 0) + interest));
  }
  return byDay;
}

type TotalsRow = { month: string; lastMonth: string; today: string };

async function expenseTotals(userId: string, today: string) {
  const month = today.slice(0, 7);
  const { from, to } = monthBounds(month);
  const lastFrom = startOfPreviousMonth(today);
  const [row] = await prisma.$queryRaw<TotalsRow[]>`
    SELECT
      COALESCE(SUM(e."amount") FILTER (WHERE e."date" >= ${from}::date), 0)::text AS "month",
      COALESCE(SUM(e."amount") FILTER (WHERE e."date" < ${from}::date), 0)::text AS "lastMonth",
      COALESCE(SUM(e."amount") FILTER (WHERE e."date" = ${today}::date), 0)::text AS "today"
    FROM "Expense" e
    WHERE e."userId" = ${userId}
      AND e."date" >= ${lastFrom}::date AND e."date" < ${to}::date`;
  return row ?? { month: "0", lastMonth: "0", today: "0" };
}

async function dailyExpenses(userId: string, from: string, to: string) {
  return prisma.$queryRaw<{ date: string; spent: string }[]>`
    SELECT to_char(g."day", 'YYYY-MM-DD') AS "date", COALESCE(SUM(e."amount"), 0)::text AS "spent"
    FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS g("day")
    LEFT JOIN "Expense" e ON e."userId" = ${userId} AND e."date" = g."day"::date
    GROUP BY g."day"
    ORDER BY g."day"`;
}

async function entryCount(userId: string, from: string, to: string): Promise<number> {
  const [row] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS "n" FROM "LedgerEntry" l
    WHERE l."userId" = ${userId} AND l."date" >= ${from}::date AND l."date" < ${to}::date`;
  return row?.n ?? 0;
}

async function savingsSums(userId: string) {
  const [row] = await prisma.$queryRaw<{ saved: string; goals: number }[]>`
    SELECT
      (SELECT COALESCE(SUM(ge."amount"), 0) FROM "GoalEntry" ge WHERE ge."userId" = ${userId})::text AS "saved",
      (SELECT COUNT(*) FROM "Goal" g WHERE g."userId" = ${userId})::int AS "goals"`;
  return { saved: Number(row?.saved ?? 0), goals: row?.goals ?? 0 };
}

async function dataFlags(userId: string) {
  const [row] = await prisma.$queryRaw<{ hasData: boolean; hasDemo: boolean }[]>`
    SELECT
      (EXISTS (SELECT 1 FROM "Expense" WHERE "userId" = ${userId})
        OR EXISTS (SELECT 1 FROM "Budget" WHERE "userId" = ${userId})
        OR EXISTS (SELECT 1 FROM "Goal" WHERE "userId" = ${userId})
        OR EXISTS (SELECT 1 FROM "Debt" WHERE "userId" = ${userId})) AS "hasData",
      (EXISTS (SELECT 1 FROM "Expense" WHERE "userId" = ${userId} AND "isDemo")
        OR EXISTS (SELECT 1 FROM "Budget" WHERE "userId" = ${userId} AND "isDemo")
        OR EXISTS (SELECT 1 FROM "Goal" WHERE "userId" = ${userId} AND "isDemo")
        OR EXISTS (SELECT 1 FROM "Debt" WHERE "userId" = ${userId} AND "isDemo")) AS "hasDemo"`;
  return row ?? { hasData: false, hasDemo: false };
}

async function debtSums(userId: string, today: string) {
  const tiles = debtTiles(withInfo(await listDebts(userId), today));
  return { owedToYou: tiles.owedToYou, youOwe: round2(tiles.youOwe + tiles.loansOutstanding) };
}

/** Everything the dashboard shows for `today` (`YYYY-MM-DD`, Asia/Dhaka). */
export async function getDashboard(userId: string, today: string): Promise<Dashboard> {
  const month = today.slice(0, 7);
  const { from, to } = monthBounds(month);
  const lastFrom = startOfPreviousMonth(today);
  const chartFrom = addDays(today, -(CHART_DAYS - 1));

  const [
    totals,
    monthInterest,
    lastMonthInterest,
    daily,
    interestByDay,
    count,
    budgets,
    savings,
    debts,
    recent,
    flags,
  ] = await Promise.all([
    expenseTotals(userId, today),
    interestBetween(userId, from, addDays(to, -1)),
    interestBetween(userId, lastFrom, addDays(from, -1)),
    dailyExpenses(userId, chartFrom, today),
    dailyInterest(userId, chartFrom, today),
    entryCount(userId, from, to),
    getBudgetProgress(userId, month),
    savingsSums(userId),
    debtSums(userId, today),
    listRecentLedger(userId, RECENT_ROWS),
    dataFlags(userId),
  ]);

  const all = budgets.find((b) => b.scope === "ALL");
  return {
    today,
    monthSpent: round2(Number(totals.month) + Number(monthInterest)),
    lastMonthSpent: round2(Number(totals.lastMonth) + Number(lastMonthInterest)),
    lastMonthDays: daysInMonth(lastFrom),
    todaySpent: round2(Number(totals.today) + (interestByDay.get(today) ?? 0)),
    entryCount: count,
    daily: daily.map((d) => ({
      date: d.date,
      spent: round2(Number(d.spent) + (interestByDay.get(d.date) ?? 0)),
    })),
    budgets,
    allLimit: all ? Number(all.limit) : null,
    savings,
    debts,
    recent,
    hasData: flags.hasData,
    hasDemo: flags.hasDemo,
  };
}
