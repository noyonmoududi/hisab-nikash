import "server-only";

import { ALL_SPENDING } from "@/features/budgets/options";
import { listGoals } from "@/features/savings/queries";
import { prisma } from "@/lib/db";
import { addMonths, monthBounds } from "@/lib/domain/budget";
import { debtInfo } from "@/lib/domain/debt";
import { DEFAULT_CURRENCY, round2 } from "@/lib/domain/money";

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

/** Spec 08 FR-8.2 / FR-8.4: what quick add tells the model and maps its names back onto. */
export type QuickAddContext = {
  categories: NamedOption[];
  methods: NamedOption[];
  defaultMethodId: string | null;
  money: { currency: string; numberFormat: "LAKH" | "INTL" };
  goals: string[];
  /** Records not yet settled, oldest first. */
  openDebts: { person: string; kind: "lent" | "borrowed" | "loan" }[];
};

export async function quickAddContext(userId: string, today: string): Promise<QuickAddContext> {
  const [categories, methods, settings, goals, debts] = await Promise.all([
    prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.paymentMethod.findMany({
      where: { userId },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.userSettings.findUnique({
      where: { userId },
      select: { defaultMethodId: true, currency: true, numberFormat: true },
    }),
    prisma.goal.findMany({ where: { userId }, select: { name: true }, orderBy: { name: "asc" } }),
    openDebts(userId, today),
  ]);
  return {
    categories,
    methods,
    defaultMethodId: settings?.defaultMethodId ?? null,
    money: {
      currency: settings?.currency ?? DEFAULT_CURRENCY,
      numberFormat: settings?.numberFormat ?? "LAKH",
    },
    goals: goals.map((g) => g.name),
    openDebts: debts.map((d) => ({
      person: d.personName,
      kind: d.kind.toLowerCase() as "lent" | "borrowed" | "loan",
    })),
  };
}

export type OpenDebt = {
  id: string;
  personName: string;
  kind: "LENT" | "BORROWED" | "LOAN";
};

/** The user's unsettled records, oldest first (FR-8.7 "first open debt"). Sums in SQL. */
export async function openDebts(
  userId: string,
  today: string,
  db: Pick<typeof prisma, "$queryRaw"> = prisma,
): Promise<OpenDebt[]> {
  const rows = await db.$queryRaw<
    {
      id: string;
      personName: string;
      kind: "LENT" | "BORROWED" | "LOAN";
      amount: string;
      ratePct: string | null;
      tenureMonths: number | null;
      paid: string;
    }[]
  >`
    SELECT d."id", p."name" AS "personName", d."kind"::text AS "kind",
           d."amount"::text AS "amount", d."ratePct"::text AS "ratePct", d."tenureMonths",
           COALESCE((SELECT SUM(x."amount") FROM "DebtPayment" x WHERE x."debtId" = d."id"), 0)::text AS "paid"
    FROM "Debt" d
    JOIN "Person" p ON p."id" = d."personId" AND p."userId" = d."userId"
    WHERE d."userId" = ${userId}
    ORDER BY d."date" ASC, d."id" ASC`;
  return rows
    .filter(
      (r) =>
        !debtInfo(
          {
            kind: r.kind,
            amount: Number(r.amount),
            ratePct: r.ratePct === null ? null : Number(r.ratePct),
            tenureMonths: r.tenureMonths,
            dueDate: null,
          },
          Number(r.paid),
          today,
        ).settled,
    )
    .map(({ id, personName, kind }) => ({ id, personName, kind }));
}

/** Spec 08 FR-8.11: what budget suggestions send to the model and map its names back onto. */
export type BudgetSuggestionContext = {
  /** The last 3 full months (`YYYY-MM`), oldest first. */
  months: string[];
  history: { month: string; spent: number; byCategory: { category: string; spent: number }[] }[];
  categories: NamedOption[];
  budgets: { scope: "ALL" | "CATEGORY"; categoryId: string | null; name: string; limit: string }[];
  goals: { name: string; target: number; saved: number; deadline: string | null }[];
  aiLang: "EN" | "BN";
  money: { currency: string; numberFormat: "LAKH" | "INTL" };
};

/** FR-8.11 / FR-8.14: the 3 full months before `today`'s month, budgets, goals and settings. */
export async function budgetSuggestionContext(
  userId: string,
  today: string,
): Promise<BudgetSuggestionContext> {
  const month = today.slice(0, 7);
  const months = [-3, -2, -1].map((n) => addMonths(month, n));
  const [rows, categories, budgets, goals, settings] = await Promise.all([
    monthlySpendByCategory(userId, months[0]!, months[2]!),
    prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.budget.findMany({
      where: { userId },
      select: { scope: true, categoryId: true, limit: true, category: { select: { name: true } } },
    }),
    listGoals(userId),
    prisma.userSettings.findUnique({
      where: { userId },
      select: { aiLang: true, currency: true, numberFormat: true },
    }),
  ]);

  const history = months.map((m) => {
    const byCategory = rows
      .filter((r) => r.month === m)
      .map((r) => ({ category: r.category, spent: Number(r.spent) }));
    return { month: m, spent: round2(byCategory.reduce((s, c) => s + c.spent, 0)), byCategory };
  });

  return {
    months,
    history,
    categories,
    budgets: budgets.map((b) => ({
      scope: b.scope,
      categoryId: b.categoryId,
      name: b.category?.name ?? ALL_SPENDING,
      limit: b.limit.toFixed(2),
    })),
    goals: goals.map((g) => ({
      name: g.name,
      target: Number(g.target),
      saved: Number(g.saved),
      deadline: g.deadline,
    })),
    aiLang: settings?.aiLang ?? "EN",
    money: {
      currency: settings?.currency ?? DEFAULT_CURRENCY,
      numberFormat: settings?.numberFormat ?? "LAKH",
    },
  };
}
