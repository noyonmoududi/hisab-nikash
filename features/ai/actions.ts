"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { getSettings, moneySettingsOf } from "@/features/settings/queries";
import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";
import { todayInDhaka } from "@/lib/domain/dates";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";

import { openDebts } from "./queries";
import { applyQuickAddInput, matchByName, NAME_MAX, type NormalisedEntry } from "./quick-add";

// Spec 08 FR-8.6, FR-8.7, BR-8.2; task T7.2. `applyQuickAddEntries` writes the entries the user
// ticked in "Check before adding". The client's copy is re-validated (Zod + ownership of every
// category and method id, CLAUDE.md hard rules 2–5) and everything is written in one
// transaction (rule 6). A withdrawal with no goal or a repayment with no matching open record
// is skipped with a message; the other entries still go in.

const REVALIDATE = [
  "/dashboard",
  "/transactions",
  "/budgets",
  "/analytics",
  "/debts",
  "/savings",
] as const;

type Tx = Prisma.TransactionClient;

export type ApplyQuickAddResult = {
  /** Entries written. */
  added: number;
  /** One line per ticked entry, in order: what was added, or why it was skipped. */
  messages: string[];
  /** The lines of the entries that were skipped (FR-8.7 "skipped with a message"). */
  skipped: string[];
};

const decimal = (n: number) => new Prisma.Decimal(n.toFixed(2));
const day = (iso: string) => new Date(`${iso}T00:00:00Z`); // @db.Date: the calendar day

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Hard rule 3: every category and method id in the batch must be the user's. */
async function ownsReferences(userId: string, entries: NormalisedEntry[]): Promise<boolean> {
  const categoryIds = [...new Set(entries.flatMap((e) => (e.categoryId ? [e.categoryId] : [])))];
  const methodIds = [...new Set(entries.flatMap((e) => (e.methodId ? [e.methodId] : [])))];
  const [categories, methods] = await Promise.all([
    categoryIds.length
      ? prisma.category.count({ where: { userId, id: { in: categoryIds } } })
      : Promise.resolve(0),
    methodIds.length
      ? prisma.paymentMethod.count({ where: { userId, id: { in: methodIds } } })
      : Promise.resolve(0),
  ]);
  return categories === categoryIds.length && methods === methodIds.length;
}

/** FR-5.9 style: the user's person by case-insensitive name, or a new one. */
async function personId(tx: Tx, userId: string, name: string): Promise<string> {
  const existing = await tx.person.findFirst({
    where: { userId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) return existing.id;
  return (await tx.person.create({ data: { userId, name }, select: { id: true } })).id;
}

async function findGoal(tx: Tx, userId: string, name: string) {
  const goals = await tx.goal.findMany({
    where: { userId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return matchByName(goals, name, (g) => g.name);
}

/** Locks the user's row (`SELECT … FOR UPDATE`) so balance checks hold under concurrency. */
async function lock(tx: Tx, table: "Goal" | "Debt", id: string, userId: string) {
  if (table === "Goal") {
    await tx.$queryRaw`SELECT id FROM "Goal" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT id FROM "Debt" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  }
}

const DEBT_KIND = { lent: "LENT", borrowed: "BORROWED", loan: "LOAN" } as const;
const DEBT_LABEL = { lent: "Lent", borrowed: "Borrowed", loan: "Loan" } as const;

/** Writes one entry. Returns the toast line and whether anything was written. */
async function applyEntry(
  tx: Tx,
  userId: string,
  e: NormalisedEntry,
  today: string,
  money: MoneySettings,
): Promise<{ written: boolean; message: string }> {
  const amount = formatMoney(e.amount, money);

  switch (e.kind) {
    case "expense": {
      await tx.expense.create({
        data: {
          userId,
          amount: decimal(e.amount),
          date: day(e.date),
          categoryId: e.categoryId!, // the schema refine guarantees it for expenses
          methodId: e.methodId,
          note: e.note,
        },
      });
      return { written: true, message: `Expense of ${amount} added` };
    }

    case "lent":
    case "borrowed":
    case "loan": {
      const name = e.person ?? (e.kind === "loan" ? "Loan" : "Someone");
      const isLoan = e.kind === "loan";
      await tx.debt.create({
        data: {
          userId,
          kind: DEBT_KIND[e.kind],
          personId: await personId(tx, userId, name),
          amount: decimal(e.amount),
          date: day(e.date),
          note: e.note,
          methodId: e.methodId,
          countsInTotals: true,
          // FR-8.7: rate 0, tenure 0 (only loans carry terms; spec 05 loanTerms).
          ratePct: isLoan ? decimal(0) : null,
          tenureMonths: isLoan ? 0 : null,
        },
      });
      return { written: true, message: `${DEBT_LABEL[e.kind]} ${amount} recorded` };
    }

    case "saving": {
      const name = (e.goal ?? e.note ?? "Savings").slice(0, NAME_MAX);
      let goal = await findGoal(tx, userId, name);
      goal ??= await tx.goal.create({
        data: { userId, name, target: decimal(e.amount) },
        select: { id: true, name: true },
      });
      await lock(tx, "Goal", goal.id, userId);
      await tx.goalEntry.create({
        data: {
          goalId: goal.id,
          userId,
          amount: decimal(e.amount),
          date: day(e.date),
          methodId: e.methodId,
        },
      });
      return { written: true, message: `${amount} saved to ${goal.name}` };
    }

    case "withdraw": {
      const goal = e.goal ? await findGoal(tx, userId, e.goal) : undefined;
      if (!goal) {
        return {
          written: false,
          message: `No savings goal found for ${e.goal ?? "that withdrawal"}, so nothing was withdrawn`,
        };
      }
      await lock(tx, "Goal", goal.id, userId);
      const { _sum } = await tx.goalEntry.aggregate({
        where: { goalId: goal.id },
        _sum: { amount: true },
      });
      const saved = _sum.amount ?? new Prisma.Decimal(0);
      const take = Prisma.Decimal.min(decimal(e.amount), saved); // FR-8.7: capped at saved
      if (take.lte(0)) {
        return { written: false, message: `${goal.name} has nothing saved to withdraw` };
      }
      await tx.goalEntry.create({
        data: {
          goalId: goal.id,
          userId,
          amount: take.neg(),
          date: day(e.date),
          methodId: e.methodId,
        },
      });
      return {
        written: true,
        message: `${formatMoney(take.toNumber(), money)} withdrawn from ${goal.name}`,
      };
    }

    case "repayment": {
      const open = e.person ? await openDebts(userId, today, tx) : [];
      const debt = e.person ? matchByName(open, e.person, (d) => d.personName) : undefined;
      if (!debt) {
        return {
          written: false,
          message: `No open lent or borrowed record found for ${e.person ?? "that person"}, so nothing was added`,
        };
      }
      await lock(tx, "Debt", debt.id, userId);
      await tx.debtPayment.create({
        data: {
          debtId: debt.id,
          userId,
          amount: decimal(e.amount),
          date: day(e.date),
          methodId: e.methodId,
          note: e.note,
        },
      });
      return { written: true, message: `Repayment of ${amount} recorded for ${debt.personName}` };
    }
  }
}

/** FR-8.6 / FR-8.7: writes the ticked quick-add entries in one transaction. */
export async function applyQuickAddEntries(
  raw: unknown,
): Promise<ActionResult<ApplyQuickAddResult>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const parsed = applyQuickAddInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Those entries don't look right. Try again." };
  const entries = parsed.data;
  if (entries.some((e) => e.kind === "expense" && !e.categoryId)) {
    return { ok: false, message: "Those entries don't look right. Try again." };
  }

  try {
    if (!(await ownsReferences(user.id, entries))) return NOT_FOUND;
    const money = moneySettingsOf(await getSettings(user.id));
    const today = todayInDhaka();

    const run = () =>
      prisma.$transaction(async (tx) => {
        const results = [];
        for (const e of entries) results.push(await applyEntry(tx, user.id, e, today, money));
        return results;
      });
    let results;
    try {
      results = await run();
    } catch (error) {
      // Two saves created the same person at once (unique lower(name)): retry once.
      if (!isUniqueViolation(error)) throw error;
      results = await run();
    }

    const added = results.filter((r) => r.written).length;
    if (added > 0) for (const path of REVALIDATE) revalidatePath(path);
    return {
      ok: true,
      data: {
        added,
        messages: results.map((r) => r.message),
        skipped: results.filter((r) => !r.written).map((r) => r.message),
      },
    };
  } catch (error) {
    const requestId = randomUUID();
    console.error(
      JSON.stringify({
        level: "error",
        action: "applyQuickAddEntries",
        requestId,
        userId: user.id,
        error: String(error),
      }),
    );
    return { ok: false, message: UNEXPECTED_ERROR_MESSAGE };
  }
}
