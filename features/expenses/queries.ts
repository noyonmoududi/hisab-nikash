import "server-only";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { todayInDhaka } from "@/lib/domain/dates";
import { DEFAULT_CURRENCY, type MoneySettings } from "@/lib/domain/money";

import { kindsFor, pageCount, type LedgerFilters, type LedgerKind } from "./filters";

// Spec 02 Data & API: form options (FR-2.1) and `listLedger` on the LedgerEntry view (FR-2.4–2.9).

export type ExpenseFormOptions = {
  categories: { id: string; name: string; color: string }[];
  methods: { id: string; name: string }[];
  defaultMethodId: string | null;
  /** FR-2.1: today in Asia/Dhaka, computed on the server. */
  today: string;
  /** Spec 09: currency symbol and number format for every amount on screen. */
  money: Required<MoneySettings>;
};

/** Everything the expense form needs, scoped to `userId`. */
export async function getExpenseFormOptions(userId: string): Promise<ExpenseFormOptions> {
  const [categories, methods, settings] = await Promise.all([
    prisma.category.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, color: true },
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

  const money = {
    currency: settings?.currency ?? DEFAULT_CURRENCY,
    numberFormat: settings?.numberFormat ?? "LAKH",
  };

  return { categories, methods, defaultMethodId, today: todayInDhaka(), money };
}

// ---------- History (FR-2.4–2.9) ----------

export type LedgerRow = {
  key: string;
  source: "expense" | "debt" | "payment" | "goal";
  sourceId: string;
  parentId: string | null;
  kind: LedgerKind;
  flow: 1 | -1;
  amount: string; // Decimal(14,2) as text
  date: string; // YYYY-MM-DD
  title: string;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  methodId: string | null;
  methodName: string | null;
  note: string | null;
  countsInTotals: boolean;
};

export type DayGroup = {
  date: string;
  /** Expense total of this day over the whole filtered set, not just this page. */
  spent: string;
  entries: LedgerRow[];
};

export type LedgerTotals = {
  spending: string; // kind = expense
  moneyOut: string; // flow −1, counted only (BR-2.4)
  moneyIn: string; // flow +1, counted only (BR-2.4)
  entries: number;
};

export type LedgerPage = {
  days: DayGroup[];
  total: number;
  totals: LedgerTotals;
  /** The page actually shown: out-of-range pages clamp to the last page (FR-2.7). */
  page: number;
  pages: number;
  per: number;
  /** 0-based index of the first row on this page in the filtered set. */
  offset: number;
  rowCount: number;
};

/** ILIKE pattern for a literal substring: escapes `\`, `%` and `_`. */
function containsPattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

/** WHERE clause over `"LedgerEntry" l LEFT JOIN "Category" c`. Always scoped to `userId`. */
function whereSql(userId: string, f: LedgerFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`l."userId" = ${userId}`];
  if (f.q) {
    const pattern = containsPattern(f.q); // BR-2.5: case-insensitive
    parts.push(
      Prisma.sql`(l."title" ILIKE ${pattern} OR l."note" ILIKE ${pattern} OR c."name" ILIKE ${pattern})`,
    );
  }
  if (f.kind) {
    const kinds = kindsFor(f.kind);
    if (kinds.length > 0) parts.push(Prisma.sql`l."kind" IN (${Prisma.join([...kinds])})`);
  }
  if (f.category) parts.push(Prisma.sql`l."categoryId" = ${f.category}`);
  if (f.method) parts.push(Prisma.sql`l."methodId" = ${f.method}`);
  if (f.from) parts.push(Prisma.sql`l."date" >= ${f.from}::date`);
  if (f.to) parts.push(Prisma.sql`l."date" <= ${f.to}::date`);
  return Prisma.join(parts, " AND ");
}

const FROM = Prisma.sql`
  FROM "LedgerEntry" l
  LEFT JOIN "Category" c ON c."id" = l."categoryId" AND c."userId" = l."userId"`;

/** Columns of a `LedgerRow`; needs `m` = `LEFT JOIN "PaymentMethod" m`. */
const ROW_COLUMNS = Prisma.sql`
  l."key", l."source", l."sourceId", l."parentId", l."kind", l."flow",
  l."amount"::text AS "amount",
  to_char(l."date", 'YYYY-MM-DD') AS "date",
  l."title", l."categoryId",
  c."name" AS "categoryName", c."color" AS "categoryColor",
  l."methodId", m."name" AS "methodName",
  l."note", l."countsInTotals"`;

type TotalsRow = { entries: number; spending: string; moneyOut: string; moneyIn: string };
type DayRow = { date: string; spent: string };

/**
 * One page of the user's history. Totals and the entry count come from one aggregate over
 * the full filtered set (FR-2.9); rows are ordered `date DESC, key DESC` (FR-2.4) and grouped
 * by day here on the server.
 */
export async function listLedger(
  userId: string,
  filters: LedgerFilters,
  page: number,
  per: number,
): Promise<LedgerPage> {
  const where = whereSql(userId, filters);

  const [agg] = await prisma.$queryRaw<TotalsRow[]>`
    SELECT
      COUNT(*)::int AS "entries",
      COALESCE(SUM(l."amount") FILTER (WHERE l."kind" = 'expense'), 0)::text AS "spending",
      COALESCE(SUM(l."amount") FILTER (WHERE l."countsInTotals" AND l."flow" < 0), 0)::text AS "moneyOut",
      COALESCE(SUM(l."amount") FILTER (WHERE l."countsInTotals" AND l."flow" > 0), 0)::text AS "moneyIn"
    ${FROM}
    WHERE ${where}`;
  const totals: LedgerTotals = agg ?? { entries: 0, spending: "0", moneyOut: "0", moneyIn: "0" };

  const pages = pageCount(totals.entries, per);
  const current = Math.min(Math.max(1, page), pages);
  const offset = (current - 1) * per;

  const rows =
    totals.entries === 0
      ? []
      : await prisma.$queryRaw<LedgerRow[]>`
          SELECT ${ROW_COLUMNS}
          ${FROM}
          LEFT JOIN "PaymentMethod" m ON m."id" = l."methodId" AND m."userId" = l."userId"
          WHERE ${where}
          ORDER BY l."date" DESC, l."key" DESC
          LIMIT ${per} OFFSET ${offset}`;

  const spentByDay = new Map<string, string>();
  if (rows.length > 0) {
    const newest = rows[0]!.date;
    const oldest = rows.at(-1)!.date;
    const daySums = await prisma.$queryRaw<DayRow[]>`
      SELECT to_char(l."date", 'YYYY-MM-DD') AS "date",
             COALESCE(SUM(l."amount") FILTER (WHERE l."kind" = 'expense'), 0)::text AS "spent"
      ${FROM}
      WHERE ${where} AND l."date" BETWEEN ${oldest}::date AND ${newest}::date
      GROUP BY l."date"`;
    for (const d of daySums) spentByDay.set(d.date, d.spent);
  }

  const days: DayGroup[] = [];
  for (const row of rows) {
    const last = days.at(-1);
    if (last?.date === row.date) last.entries.push(row);
    else days.push({ date: row.date, spent: spentByDay.get(row.date) ?? "0", entries: [row] });
  }

  return {
    days,
    total: totals.entries,
    totals,
    page: current,
    pages,
    per,
    offset,
    rowCount: rows.length,
  };
}

/** The `limit` newest rows of the user's history (dashboard FR-6.6), same order as FR-2.4. */
export async function listRecentLedger(userId: string, limit: number): Promise<LedgerRow[]> {
  return prisma.$queryRaw<LedgerRow[]>`
    SELECT ${ROW_COLUMNS}
    ${FROM}
    LEFT JOIN "PaymentMethod" m ON m."id" = l."methodId" AND m."userId" = l."userId"
    WHERE l."userId" = ${userId}
    ORDER BY l."date" DESC, l."key" DESC
    LIMIT ${limit}`;
}

/** Spec 07 FR-7.6: the `limit` biggest expenses dated in [from, to] (inclusive). */
export async function listTopExpenses(
  userId: string,
  from: string,
  to: string,
  limit: number,
): Promise<LedgerRow[]> {
  return prisma.$queryRaw<LedgerRow[]>`
    SELECT ${ROW_COLUMNS}
    ${FROM}
    LEFT JOIN "PaymentMethod" m ON m."id" = l."methodId" AND m."userId" = l."userId"
    WHERE l."userId" = ${userId} AND l."kind" = 'expense'
      AND l."date" >= ${from}::date AND l."date" <= ${to}::date
    ORDER BY l."amount" DESC, l."date" DESC, l."key" DESC
    LIMIT ${limit}`;
}

// ---------- CSV export (FR-2.10) ----------

export const EXPORT_BATCH_SIZE = 1000;

/**
 * Every row of the filtered history in list order (`date DESC, key DESC`), in batches of
 * `batchSize` (spec 02 edge cases: large exports stream in batches of 1,000). Keyset
 * pagination on `(date, key)`, so rows added mid-export never shift or repeat a batch.
 */
export async function* ledgerBatches(
  userId: string,
  filters: LedgerFilters,
  batchSize = EXPORT_BATCH_SIZE,
): AsyncGenerator<LedgerRow[]> {
  const where = whereSql(userId, filters);
  let after: { date: string; key: string } | null = null;
  for (;;) {
    const cursor: Prisma.Sql = after
      ? Prisma.sql`AND (l."date", l."key") < (${after.date}::date, ${after.key})`
      : Prisma.empty;
    const rows: LedgerRow[] = await prisma.$queryRaw<LedgerRow[]>`
      SELECT ${ROW_COLUMNS}
      ${FROM}
      LEFT JOIN "PaymentMethod" m ON m."id" = l."methodId" AND m."userId" = l."userId"
      WHERE ${where} ${cursor}
      ORDER BY l."date" DESC, l."key" DESC
      LIMIT ${batchSize}`;
    if (rows.length > 0) yield rows;
    if (rows.length < batchSize) return;
    const last = rows.at(-1)!;
    after = { date: last.date, key: last.key };
  }
}
