"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";

import { getDebt, getDebtFormOptions, type DebtFormOptions, type DebtView } from "./queries";
import { debtId, debtInput, loanTerms, type DebtInput } from "./schema";

// Spec 05 FR-5.1–5.3, FR-5.9, BR-5.1–5.3, BR-5.5. Actions `createDebt`, `updateDebt`,
// `deleteDebt` (payments are T5.2). Revalidates `/debts`, `/transactions`, `/dashboard`,
// `/budgets`, `/analytics`. CLAUDE.md hard rules 1–7.
//
// FR-5.9: the person is linked by a case-insensitive name match or created in the same
// transaction. `Person` has a unique index on ("userId", lower(name)); if two saves race to
// create the same name, the loser's transaction fails with P2002 and is retried once, when the
// match finds the winner's row.

const REVALIDATE = ["/debts", "/transactions", "/dashboard", "/budgets", "/analytics"] as const;

type Tx = Prisma.TransactionClient;

function revalidate() {
  for (const path of REVALIDATE) revalidatePath(path);
}

function unexpected(action: string, userId: string, error: unknown): ActionResult<never> {
  const requestId = randomUUID();
  console.error(
    JSON.stringify({ level: "error", action, requestId, userId, error: String(error) }),
  );
  return { ok: false, message: UNEXPECTED_ERROR_MESSAGE };
}

type Parsed = { ok: true; data: DebtInput } | { ok: false; result: ActionResult<never> };

function validate(raw: unknown): Parsed {
  const parsed = debtInput.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors as Record<string, unknown>).filter(
      (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
    ),
  );
  return {
    ok: false,
    result: { ok: false, message: "Check the highlighted fields.", fieldErrors },
  };
}

const decimal = (n: number) => new Prisma.Decimal(n.toFixed(2));
const day = (iso: string) => new Date(`${iso}T00:00:00Z`); // @db.Date: the calendar day

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

async function ownsMethod(userId: string, methodId: string | null): Promise<boolean> {
  if (!methodId) return true;
  return (await prisma.paymentMethod.count({ where: { id: methodId, userId } })) === 1;
}

/** FR-5.9: the user's person by id, or by case-insensitive name, or a new one. Null = not theirs. */
async function resolvePerson(tx: Tx, userId: string, input: DebtInput): Promise<string | null> {
  if (input.personId) {
    const owned = await tx.person.count({ where: { id: input.personId, userId } });
    return owned === 1 ? input.personId : null;
  }
  const name = input.personName!; // the schema requires one of the two
  const existing = await tx.person.findFirst({
    where: { userId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.person.create({ data: { userId, name }, select: { id: true } });
  return created.id;
}

function debtData(input: DebtInput) {
  const { ratePct, tenureMonths } = loanTerms(input);
  return {
    kind: input.kind,
    amount: decimal(input.amount),
    date: day(input.date),
    dueDate: input.dueDate ? day(input.dueDate) : null,
    note: input.note ?? null,
    methodId: input.methodId,
    countsInTotals: input.countsInTotals,
    ratePct: ratePct === null ? null : decimal(ratePct),
    tenureMonths,
  };
}

/** Runs `fn` in a transaction, retrying once when a concurrent save created the same person. */
async function withPersonRetry<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(fn);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return prisma.$transaction(fn);
  }
}

/** FR-5.1–5.3, FR-5.9: a new lent, borrowed or loan record. */
export async function createDebt(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const input = validate(raw);
  if (!input.ok) return input.result;

  try {
    if (!(await ownsMethod(user.id, input.data.methodId))) return NOT_FOUND;
    const outcome = await withPersonRetry(async (tx) => {
      const personId = await resolvePerson(tx, user.id, input.data);
      if (!personId) return null;
      return tx.debt.create({
        data: { userId: user.id, personId, ...debtData(input.data) },
        select: { id: true },
      });
    });
    if (!outcome) return NOT_FOUND;
    revalidate();
    return { ok: true, data: { id: outcome.id } };
  } catch (error) {
    return unexpected("createDebt", user.id, error);
  }
}

/** FR-5.2, BR-5.3: edit any field, including the kind; payments are kept. */
export async function updateDebt(id: unknown, raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsedId = debtId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;
  const input = validate(raw);
  if (!input.ok) return input.result;

  try {
    if (!(await ownsMethod(user.id, input.data.methodId))) return NOT_FOUND;
    const outcome = await withPersonRetry(async (tx) => {
      const owned = await tx.debt.count({ where: { id: parsedId.data, userId: user.id } });
      if (owned !== 1) return null;
      const personId = await resolvePerson(tx, user.id, input.data);
      if (!personId) return null;
      const { count } = await tx.debt.updateMany({
        where: { id: parsedId.data, userId: user.id },
        data: { personId, ...debtData(input.data) },
      });
      return count === 1 ? { id: parsedId.data } : null;
    });
    if (!outcome) return NOT_FOUND;
    revalidate();
    return { ok: true, data: outcome };
  } catch (error) {
    return unexpected("updateDebt", user.id, error);
  }
}

/** BR-5.5: deleting a record deletes its payments (FK cascade). The person stays. */
export async function deleteDebt(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = debtId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const { count } = await prisma.debt.deleteMany({
      where: { id: parsedId.data, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deleteDebt", user.id, error);
  }
}

/**
 * FR-2.11: a debt row on /transactions opens this record's editor. Read-only: returns the
 * record and the dialog's options, scoped to the session user.
 */
export async function getDebtForEdit(
  id: unknown,
): Promise<ActionResult<{ debt: DebtView; options: DebtFormOptions }>> {
  const user = await requireUser();
  const parsedId = debtId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const [debt, options] = await Promise.all([
      getDebt(user.id, parsedId.data),
      getDebtFormOptions(user.id),
    ]);
    if (!debt) return NOT_FOUND;
    return { ok: true, data: { debt, options } };
  } catch (error) {
    return unexpected("getDebtForEdit", user.id, error);
  }
}
