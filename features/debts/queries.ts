import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import type { DebtKind } from "@/lib/domain/debt";
import { todayInDhaka } from "@/lib/domain/dates";
import { DEFAULT_CURRENCY, type MoneySettings } from "@/lib/domain/money";

// Spec 05 UI, data & API: `listDebts(userId)` with the payment sums computed in SQL, and the
// options the debt dialog needs. Status, tabs and tiles come from lib/domain/debt.ts and
// features/debts/view.ts. Every query is scoped by `userId`.

export type DebtView = {
  id: string;
  kind: DebtKind;
  personId: string;
  personName: string;
  amount: string; // Decimal as string
  date: string; // YYYY-MM-DD
  dueDate: string | null;
  note: string | null;
  methodId: string | null;
  methodName: string | null;
  countsInTotals: boolean;
  ratePct: string | null;
  tenureMonths: number | null;
  /** Sum of the payments, computed in SQL. */
  paid: string;
  paymentCount: number;
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

const debtSelect = {
  id: true,
  kind: true,
  personId: true,
  amount: true,
  date: true,
  dueDate: true,
  note: true,
  methodId: true,
  countsInTotals: true,
  ratePct: true,
  tenureMonths: true,
  person: { select: { name: true } },
  method: { select: { name: true } },
} satisfies Prisma.DebtSelect;

type DebtRow = Prisma.DebtGetPayload<{ select: typeof debtSelect }>;

function toView(d: DebtRow, sum?: { paid: Prisma.Decimal; count: bigint }): DebtView {
  return {
    id: d.id,
    kind: d.kind,
    personId: d.personId,
    personName: d.person.name,
    amount: d.amount.toString(),
    date: isoDay(d.date),
    dueDate: d.dueDate ? isoDay(d.dueDate) : null,
    note: d.note,
    methodId: d.methodId,
    methodName: d.method?.name ?? null,
    countsInTotals: d.countsInTotals,
    ratePct: d.ratePct?.toString() ?? null,
    tenureMonths: d.tenureMonths,
    paid: sum?.paid.toString() ?? "0",
    paymentCount: Number(sum?.count ?? 0),
  };
}

/** All of the user's records, oldest first; the page filters and sorts them (FR-5.7). */
export async function listDebts(userId: string): Promise<DebtView[]> {
  const [debts, sums] = await Promise.all([
    prisma.debt.findMany({
      where: { userId },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: debtSelect,
    }),
    prisma.$queryRaw<{ debtId: string; paid: Prisma.Decimal; count: bigint }[]>`
      SELECT "debtId", SUM(amount) AS paid, COUNT(*) AS count
      FROM "DebtPayment"
      WHERE "userId" = ${userId}
      GROUP BY "debtId"`,
  ]);
  const byDebt = new Map(sums.map((s) => [s.debtId, s]));
  return debts.map((d) => toView(d, byDebt.get(d.id)));
}

/** One record, or null when it isn't the user's. */
export async function getDebt(userId: string, id: string): Promise<DebtView | null> {
  const [debt, sums] = await Promise.all([
    prisma.debt.findFirst({ where: { id, userId }, select: debtSelect }),
    prisma.$queryRaw<{ paid: Prisma.Decimal; count: bigint }[]>`
      SELECT COALESCE(SUM(amount), 0) AS paid, COUNT(*) AS count
      FROM "DebtPayment"
      WHERE "userId" = ${userId} AND "debtId" = ${id}`,
  ]);
  return debt ? toView(debt, sums[0]) : null;
}

/** FR-5.3: what the debt dialog needs. Same shape as `ExpenseFormOptions` plus people. */
export type DebtFormOptions = {
  people: { id: string; name: string }[];
  methods: { id: string; name: string }[];
  defaultMethodId: string | null;
  /** Today in Asia/Dhaka, computed on the server. */
  today: string;
  money: Required<MoneySettings>;
};

export async function getDebtFormOptions(userId: string): Promise<DebtFormOptions> {
  const [people, methods, settings] = await Promise.all([
    prisma.person.findMany({
      where: { userId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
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
    people,
    methods,
    defaultMethodId,
    today: todayInDhaka(),
    money: {
      currency: settings?.currency ?? DEFAULT_CURRENCY,
      numberFormat: settings?.numberFormat ?? "LAKH",
    },
  };
}
