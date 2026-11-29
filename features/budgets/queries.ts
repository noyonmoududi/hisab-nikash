import "server-only";

import { Prisma } from "@prisma/client";

import { interestBetween } from "@/features/debts/queries";
import { prisma } from "@/lib/db";
import { isMonthKey, monthBounds, upcomingMonths } from "@/lib/domain/budget";
import { addDays } from "@/lib/domain/dates";

import { ALL_SPENDING } from "./options";

// Spec 03 UI, data & API: `getBudgetProgress(userId, month)` and the month picker (FR-3.3).

export type BudgetProgressRow = {
  id: string;
  scope: "ALL" | "CATEGORY";
  categoryId: string | null;
  /** Category name, or "All spending". */
  name: string;
  color: string | null;
  /** The month's limit: its override if any, else the repeating limit (spec 03 Formulas). */
  limit: string; // Decimal as string
  /** The repeating limit. */
  usualLimit: string;
  /** FR-3.9: this month has an override. */
  overridden: boolean;
  /** BR-3.7: overrides in any month, for the delete confirm. */
  overrideCount: number;
  spent: string; // Decimal as string, summed in SQL
};

/**
 * Every budget of the user with what was spent against it in `month` (`YYYY-MM`).
 * One SQL pass: the month's expenses `GROUP BY categoryId`, joined to the budgets; the ALL
 * budget gets the sum of all groups. The month's override, if any, replaces the limit.
 * ALL first, then categories in list order.
 *
 * Spec 03 Formulas: "Spent (All spending)" also adds the month's loan interest (spec 05,
 * `interestBetween`). Category budgets count expenses only.
 */
export async function getBudgetProgress(
  userId: string,
  month: string,
): Promise<BudgetProgressRow[]> {
  if (!isMonthKey(month)) throw new Error(`Invalid month: ${month}`);
  const { from, to } = monthBounds(month);

  const [rows, interest] = await Promise.all([
    prisma.$queryRaw<BudgetProgressRow[]>`
    WITH spent AS (
      SELECT e."categoryId", SUM(e."amount") AS "total"
      FROM "Expense" e
      WHERE e."userId" = ${userId}
        AND e."date" >= ${from}::date AND e."date" < ${to}::date
      GROUP BY e."categoryId"
    )
    SELECT
      b."id",
      b."scope"::text AS "scope",
      b."categoryId",
      COALESCE(c."name", ${ALL_SPENDING}) AS "name",
      c."color",
      COALESCE(o."limit", b."limit")::text AS "limit",
      b."limit"::text AS "usualLimit",
      (o."id" IS NOT NULL) AS "overridden",
      (SELECT COUNT(*)::int FROM "BudgetOverride" bo WHERE bo."budgetId" = b."id") AS "overrideCount",
      (CASE WHEN b."scope" = 'ALL'
            THEN (SELECT COALESCE(SUM(s."total"), 0) FROM spent s)
            ELSE COALESCE(sc."total", 0)
       END)::text AS "spent"
    FROM "Budget" b
    LEFT JOIN "Category" c ON c."id" = b."categoryId" AND c."userId" = b."userId"
    LEFT JOIN spent sc ON sc."categoryId" = b."categoryId"
    LEFT JOIN "BudgetOverride" o
      ON o."budgetId" = b."id" AND o."userId" = b."userId" AND o."month" = ${month}
    WHERE b."userId" = ${userId}
    ORDER BY (b."scope" = 'ALL') DESC, c."sortOrder" ASC, c."name" ASC`,
    interestBetween(userId, from, addDays(to, -1)),
  ]);
  return rows.map((r) =>
    r.scope === "ALL" ? { ...r, spent: new Prisma.Decimal(r.spent).plus(interest).toFixed(2) } : r,
  );
}

/** FR-3.3: every month with expenses, the current one and the next 3 (upcoming), newest first. */
export async function listBudgetMonths(userId: string, today: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ month: string }[]>`
    SELECT DISTINCT to_char(e."date", 'YYYY-MM') AS "month"
    FROM "Expense" e
    WHERE e."userId" = ${userId}`;
  const months = new Set(rows.map((r) => r.month));
  months.add(today.slice(0, 7));
  for (const m of upcomingMonths(today)) months.add(m);
  return [...months].sort().reverse();
}

/**
 * Edge cases: a missing, malformed or data-less `?month=`, or one more than 3 months ahead,
 * falls back to the current month.
 */
export function resolveMonth(param: unknown, months: string[], today: string): string {
  const value = Array.isArray(param) ? param[0] : param;
  return isMonthKey(value) && months.includes(value) ? value : today.slice(0, 7);
}

export type BudgetCategory = { id: string; name: string; color: string };

/** Categories for the dialog's select, in list order. */
export async function listBudgetCategories(userId: string): Promise<BudgetCategory[]> {
  return prisma.category.findMany({
    where: { userId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, color: true },
  });
}
