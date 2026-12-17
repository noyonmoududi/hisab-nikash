import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { loanInterest, toDebtTerms, type DebtKind, type InterestMethod } from "@/lib/domain/debt";
import { todayInDhaka } from "@/lib/domain/dates";
import { DEFAULT_CURRENCY, round2, type MoneySettings } from "@/lib/domain/money";

// Spec 05 UI, data & API: `listDebts(userId)` with its payments and the payment sums computed in
// SQL, `interestBetween` (Loan interest spending), and the options the debt dialog needs. Status, tabs and tiles come from lib/domain/debt.ts and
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
  /** Spec 05 Formulas: how this loan's interest is worked out (saved with the record). */
  interestMethod: InterestMethod;
  /** Sum of the payments, computed in SQL. */
  paid: string;
  paymentCount: number;
  /** FR-5.6: payments newest first. */
  payments: DebtPaymentView[];
};

export type DebtPaymentView = {
  id: string;
  debtId: string;
  amount: string; // Decimal as string
  date: string; // YYYY-MM-DD
  methodId: string | null;
  methodName: string | null;
  note: string | null;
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
  interestMethod: true,
  person: { select: { name: true } },
  method: { select: { name: true } },
} satisfies Prisma.DebtSelect;

type DebtRow = Prisma.DebtGetPayload<{ select: typeof debtSelect }>;

const paymentSelect = {
  id: true,
  debtId: true,
  amount: true,
  date: true,
  methodId: true,
  note: true,
  method: { select: { name: true } },
} satisfies Prisma.DebtPaymentSelect;

type PaymentRow = Prisma.DebtPaymentGetPayload<{ select: typeof paymentSelect }>;

/** FR-5.6: newest first; same-day payments newest-created first. */
const paymentOrder = [
  { date: "desc" },
  { id: "desc" },
] satisfies Prisma.DebtPaymentOrderByWithRelationInput[];

function toPaymentView(p: PaymentRow): DebtPaymentView {
  return {
    id: p.id,
    debtId: p.debtId,
    amount: p.amount.toString(),
    date: isoDay(p.date),
    methodId: p.methodId,
    methodName: p.method?.name ?? null,
    note: p.note,
  };
}

function toView(
  d: DebtRow,
  sum: { paid: Prisma.Decimal; count: bigint } | undefined,
  payments: DebtPaymentView[],
): DebtView {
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
    interestMethod: d.interestMethod,
    paid: sum?.paid.toString() ?? "0",
    paymentCount: Number(sum?.count ?? 0),
    payments,
  };
}

/** All of the user's records with their payments, oldest first; the page filters and sorts them (FR-5.7). */
export async function listDebts(userId: string): Promise<DebtView[]> {
  const [debts, sums, payments] = await Promise.all([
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
    prisma.debtPayment.findMany({
      where: { userId },
      orderBy: paymentOrder,
      select: paymentSelect,
    }),
  ]);
  const byDebt = new Map(sums.map((s) => [s.debtId, s]));
  const paymentsByDebt = new Map<string, DebtPaymentView[]>();
  for (const p of payments) {
    const list = paymentsByDebt.get(p.debtId) ?? [];
    list.push(toPaymentView(p));
    paymentsByDebt.set(p.debtId, list);
  }
  return debts.map((d) => toView(d, byDebt.get(d.id), paymentsByDebt.get(d.id) ?? []));
}

/** One record, or null when it isn't the user's. */
export async function getDebt(userId: string, id: string): Promise<DebtView | null> {
  const [debt, sums, payments] = await Promise.all([
    prisma.debt.findFirst({ where: { id, userId }, select: debtSelect }),
    prisma.$queryRaw<{ paid: Prisma.Decimal; count: bigint }[]>`
      SELECT COALESCE(SUM(amount), 0) AS paid, COUNT(*) AS count
      FROM "DebtPayment"
      WHERE "userId" = ${userId} AND "debtId" = ${id}`,
    prisma.debtPayment.findMany({
      where: { userId, debtId: id },
      orderBy: paymentOrder,
      select: paymentSelect,
    }),
  ]);
  return debt ? toView(debt, sums[0], payments.map(toPaymentView)) : null;
}

/** One payment, or null when it isn't the user's. */
export async function getPayment(userId: string, id: string): Promise<DebtPaymentView | null> {
  const payment = await prisma.debtPayment.findFirst({
    where: { id, userId },
    select: paymentSelect,
  });
  return payment ? toPaymentView(payment) : null;
}

/** One loan's saved terms and the sum of its payments in a period, from SQL. */
type InterestTerms = {
  amount: Prisma.Decimal;
  ratePct: Prisma.Decimal | null;
  tenureMonths: number;
  interestMethod: InterestMethod;
  paid: Prisma.Decimal;
};

/** Interest part of `r.paid` using the loan's own saved method (lib/domain/debt.ts). */
function interestOf(r: InterestTerms): number {
  return loanInterest(toDebtTerms({ kind: "LOAN", ...r }), Number(r.paid));
}

/**
 * "Loan interest" spending of payments dated in [from, to] (inclusive `YYYY-MM-DD`), as a
 * 2-decimal string. Each loan's payments in the period are summed in SQL; the loan's interest
 * share (spec 05 Formulas) is applied to that sum in lib/domain/debt.ts. Interest counts as
 * spending even when the loan is "not counted" (BR-5.2 only concerns money in/out totals),
 * as in the design prototype. Used by budgets (spec 03), the dashboard (06) and analytics (07).
 */
export async function interestBetween(userId: string, from: string, to: string): Promise<string> {
  const rows = await prisma.$queryRaw<InterestTerms[]>`
    SELECT d."amount", d."ratePct", d."tenureMonths", d."interestMethod"::text AS "interestMethod",
           SUM(dp."amount") AS "paid"
    FROM "DebtPayment" dp
    JOIN "Debt" d ON d."id" = dp."debtId" AND d."userId" = dp."userId"
    WHERE dp."userId" = ${userId}
      AND d."kind" = 'LOAN' AND d."tenureMonths" > 0
      AND dp."date" >= ${from}::date AND dp."date" <= ${to}::date
    GROUP BY d."id"`;
  const total = rows.reduce((sum, r) => sum + interestOf(r), 0);
  return round2(total).toFixed(2);
}

type InterestRow = InterestTerms & { date: string };

/**
 * Loan interest per payment date in [from, to] (inclusive), from each loan's payments summed
 * per day. Used where interest is spread over days or months (dashboard chart, analytics).
 */
export async function interestByDay(
  userId: string,
  from: string,
  to: string,
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<InterestRow[]>`
    SELECT to_char(dp."date", 'YYYY-MM-DD') AS "date",
           d."amount", d."ratePct", d."tenureMonths", d."interestMethod"::text AS "interestMethod",
           SUM(dp."amount") AS "paid"
    FROM "DebtPayment" dp
    JOIN "Debt" d ON d."id" = dp."debtId" AND d."userId" = dp."userId"
    WHERE dp."userId" = ${userId}
      AND d."kind" = 'LOAN' AND d."tenureMonths" > 0
      AND dp."date" >= ${from}::date AND dp."date" <= ${to}::date
    GROUP BY d."id", dp."date"`;
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const interest = interestOf(r);
    byDay.set(r.date, round2((byDay.get(r.date) ?? 0) + interest));
  }
  return byDay;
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
