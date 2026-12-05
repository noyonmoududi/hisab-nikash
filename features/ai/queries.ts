import "server-only";

import { prisma } from "@/lib/db";
import { monthBounds } from "@/lib/domain/budget";

// Spec 08: the SQL the AI snapshot and the chat tools need beyond what the other features
// already query. Every query is scoped by `userId`; sums are done in SQL (hard rule 7).

export type CategorySpend = { category: string; spent: string }; // Decimal as string

/** Expenses in `[from, to)` per category, biggest first. */
export async function spendByCategory(
  userId: string,
  from: string,
  to: string,
): Promise<CategorySpend[]> {
  return prisma.$queryRaw<CategorySpend[]>`
    SELECT c."name" AS "category", SUM(e."amount")::text AS "spent"
    FROM "Expense" e
    JOIN "Category" c ON c."id" = e."categoryId" AND c."userId" = e."userId"
    WHERE e."userId" = ${userId}
      AND e."date" >= ${from}::date AND e."date" < ${to}::date
    GROUP BY c."id", c."name"
    ORDER BY SUM(e."amount") DESC, c."name" ASC`;
}

export type MonthCategorySpend = CategorySpend & { month: string }; // YYYY-MM

/** Expenses per month and category for the months `first`..`last` (`YYYY-MM`, inclusive). */
export async function monthlySpendByCategory(
  userId: string,
  first: string,
  last: string,
): Promise<MonthCategorySpend[]> {
  const from = monthBounds(first).from;
  const to = monthBounds(last).to;
  return prisma.$queryRaw<MonthCategorySpend[]>`
    SELECT to_char(e."date", 'YYYY-MM') AS "month",
           c."name" AS "category",
           SUM(e."amount")::text AS "spent"
    FROM "Expense" e
    JOIN "Category" c ON c."id" = e."categoryId" AND c."userId" = e."userId"
    WHERE e."userId" = ${userId}
      AND e."date" >= ${from}::date AND e."date" < ${to}::date
    GROUP BY 1, c."id", c."name"
    ORDER BY 1 ASC, SUM(e."amount") DESC, c."name" ASC`;
}

/** The user's category and method names, for resolving names the model passes to tools. */
type NamedOption = { id: string; name: string };

export async function optionNames(
  userId: string,
): Promise<{ categories: NamedOption[]; methods: NamedOption[] }> {
  const [categories, methods] = await Promise.all([
    prisma.category.findMany({ where: { userId }, select: { id: true, name: true } }),
    prisma.paymentMethod.findMany({ where: { userId }, select: { id: true, name: true } }),
  ]);
  return { categories, methods };
}
