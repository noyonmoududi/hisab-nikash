import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { addMonths, monthBounds } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";
import { DEFAULT_CURRENCY, type MoneySettings } from "@/lib/domain/money";

// Spec 04 UI, data & API: `listGoals(userId)` with summed entries, `monthlyGoalNet(userId, 6)`,
// and the options the add-money / withdraw dialogs need. Every query is scoped by `userId`.

export type GoalEntryView = {
  id: string;
  goalId: string;
  /** Signed Decimal as string: + deposit, − withdrawal. */
  amount: string;
  date: string; // YYYY-MM-DD
  methodId: string | null;
  methodName: string | null;
  isOpening: boolean;
};

export type GoalView = {
  id: string;
  name: string;
  target: string; // Decimal as string
  deadline: string | null; // YYYY-MM-DD
  /** Sum of the entries, computed in SQL. */
  saved: string;
  /** FR-4.6: total deposits and total withdrawals (positive), computed in SQL. */
  added: string;
  withdrawn: string;
  /** Newest first (FR-4.5). */
  entries: GoalEntryView[];
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export async function listGoals(userId: string): Promise<GoalView[]> {
  const [goals, sums] = await Promise.all([
    prisma.goal.findMany({
      where: { userId },
      orderBy: { id: "asc" }, // cuid: creation order
      select: {
        id: true,
        name: true,
        target: true,
        deadline: true,
        entries: {
          where: { userId },
          orderBy: [{ date: "desc" }, { id: "desc" }],
          select: {
            id: true,
            goalId: true,
            amount: true,
            date: true,
            methodId: true,
            isOpening: true,
            method: { select: { name: true } },
          },
        },
      },
    }),
    prisma.$queryRaw<
      { goalId: string; saved: Prisma.Decimal; added: Prisma.Decimal; withdrawn: Prisma.Decimal }[]
    >`
      SELECT "goalId",
             SUM(amount) AS saved,
             COALESCE(SUM(amount) FILTER (WHERE amount > 0), 0) AS added,
             COALESCE(-SUM(amount) FILTER (WHERE amount < 0), 0) AS withdrawn
      FROM "GoalEntry"
      WHERE "userId" = ${userId}
      GROUP BY "goalId"`,
  ]);
  const sumsByGoal = new Map(sums.map((s) => [s.goalId, s]));

  return goals.map((g) => ({
    id: g.id,
    name: g.name,
    target: g.target.toString(),
    deadline: g.deadline ? isoDay(g.deadline) : null,
    saved: sumsByGoal.get(g.id)?.saved.toString() ?? "0",
    added: sumsByGoal.get(g.id)?.added.toString() ?? "0",
    withdrawn: sumsByGoal.get(g.id)?.withdrawn.toString() ?? "0",
    entries: g.entries.map((e) => ({
      id: e.id,
      goalId: e.goalId,
      amount: e.amount.toString(),
      date: isoDay(e.date),
      methodId: e.methodId,
      methodName: e.method?.name ?? null,
      isOpening: e.isOpening,
    })),
  }));
}

export type MonthlyNet = { month: string; net: string };

/**
 * FR-4.8 / FR-4.7: net saved into goals per month (deposits − withdrawals), oldest first,
 * ending with the current month. BR-4.3: opening entries are left out.
 */
export async function monthlyGoalNet(
  userId: string,
  months = 6,
  today: string = todayInDhaka(),
): Promise<MonthlyNet[]> {
  const current = today.slice(0, 7);
  const keys = Array.from({ length: months }, (_, i) => addMonths(current, i - months + 1));
  const from = monthBounds(keys[0]!).from;
  const to = monthBounds(current).to;

  const rows = await prisma.$queryRaw<{ month: string; net: Prisma.Decimal }[]>`
    SELECT to_char(date, 'YYYY-MM') AS month, SUM(amount) AS net
    FROM "GoalEntry"
    WHERE "userId" = ${userId}
      AND NOT "isOpening"
      AND date >= ${from}::date
      AND date < ${to}::date
    GROUP BY 1`;
  const byMonth = new Map(rows.map((r) => [r.month, r.net.toString()]));
  return keys.map((month) => ({ month, net: byMonth.get(month) ?? "0" }));
}

/**
 * FR-4.8 (T4.3): the same monthly net per goal, for each card's mini graph. Every goal of the
 * user gets all `months` keys (oldest first, "0" for quiet months); openings left out (BR-4.3).
 */
export async function monthlyNetByGoal(
  userId: string,
  months = 6,
  today: string = todayInDhaka(),
): Promise<Record<string, MonthlyNet[]>> {
  const current = today.slice(0, 7);
  const keys = Array.from({ length: months }, (_, i) => addMonths(current, i - months + 1));
  const from = monthBounds(keys[0]!).from;
  const to = monthBounds(current).to;

  const [goals, rows] = await Promise.all([
    prisma.goal.findMany({ where: { userId }, select: { id: true } }),
    prisma.$queryRaw<{ goalId: string; month: string; net: Prisma.Decimal }[]>`
      SELECT "goalId", to_char(date, 'YYYY-MM') AS month, SUM(amount) AS net
      FROM "GoalEntry"
      WHERE "userId" = ${userId}
        AND NOT "isOpening"
        AND date >= ${from}::date
        AND date < ${to}::date
      GROUP BY 1, 2`,
  ]);
  const net = new Map(rows.map((r) => [`${r.goalId}:${r.month}`, r.net.toString()]));
  return Object.fromEntries(
    goals.map((g) => [
      g.id,
      keys.map((month) => ({ month, net: net.get(`${g.id}:${month}`) ?? "0" })),
    ]),
  );
}

/** FR-4.3: what the add-money / withdraw dialog needs. Matches `ExpenseFormOptions`' shape. */
export type GoalEntryOptions = {
  methods: { id: string; name: string }[];
  defaultMethodId: string | null;
  /** Today in Asia/Dhaka, computed on the server. */
  today: string;
  money: Required<MoneySettings>;
};

export async function getGoalEntryOptions(userId: string): Promise<GoalEntryOptions> {
  const [methods, settings] = await Promise.all([
    prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.userSettings.findUnique({
      where: { userId },
      select: { defaultMethodId: true, currency: true, numberFormat: true },
    }),
  ]);
  const defaultMethodId = methods.some((m) => m.id === settings?.defaultMethodId)
    ? settings!.defaultMethodId
    : null;
  return {
    methods,
    defaultMethodId,
    today: todayInDhaka(),
    money: {
      currency: settings?.currency ?? DEFAULT_CURRENCY,
      numberFormat: settings?.numberFormat ?? "LAKH",
    },
  };
}
