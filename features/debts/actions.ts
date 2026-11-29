"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import type { z } from "zod";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";

import { debtInfo } from "@/lib/domain/debt";
import { todayInDhaka } from "@/lib/domain/dates";

import {
  getDebt,
  getDebtFormOptions,
  getPayment,
  type DebtFormOptions,
  type DebtPaymentView,
  type DebtView,
} from "./queries";
import {
  debtId,
  debtInput,
  loanTerms,
  paymentFields,
  paymentId,
  paymentInput,
  type DebtInput,
  type PaymentFields,
} from "./schema";

// Spec 05 FR-5.1–5.4, FR-5.6, FR-5.9, BR-5.1–5.5. Actions `createDebt`, `updateDebt`,
// `deleteDebt`, `addPayment`, `updatePayment`, `deletePayment`. Revalidates `/debts`,
// `/transactions`, `/dashboard`, `/budgets`, `/analytics`. CLAUDE.md hard rules 1–7.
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

type Parsed<T> = { ok: true; data: T } | { ok: false; result: ActionResult<never> };

function validate(raw: unknown): Parsed<DebtInput> {
  return validateWith(debtInput, raw);
}

function validateWith<S extends z.ZodTypeAny>(schema: S, raw: unknown): Parsed<z.output<S>> {
  const parsed = schema.safeParse(raw);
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

// ---------- Payments (FR-5.4, FR-5.6, BR-5.1, BR-5.4, BR-5.5) ----------

/**
 * Locks the user's record for the rest of the transaction and returns what the settle check
 * needs. Null when it isn't theirs. The lock keeps "fully settled" (AT-5.3) right when two
 * payments land at once.
 */
async function lockDebt(tx: Tx, id: string, userId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Debt" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  if (rows.length !== 1) return null;
  return tx.debt.findUniqueOrThrow({
    where: { id },
    select: {
      kind: true,
      amount: true,
      ratePct: true,
      tenureMonths: true,
      person: { select: { name: true } },
    },
  });
}

async function paidOn(tx: Tx, debtId: string): Promise<number> {
  const { _sum } = await tx.debtPayment.aggregate({ where: { debtId }, _sum: { amount: true } });
  return Number(_sum.amount ?? 0);
}

function paymentData(input: PaymentFields) {
  return {
    amount: decimal(input.amount),
    date: day(input.date),
    methodId: input.methodId,
    note: input.note ?? null,
  };
}

export type AddPaymentResult = {
  id: string;
  personName: string;
  /** AT-5.3: this payment took the record from open to settled. */
  settled: boolean;
};

/** FR-5.4: a payment on one of the user's records. BR-5.4: overpaying is allowed. */
export async function addPayment(raw: unknown): Promise<ActionResult<AddPaymentResult>> {
  const user = await requireUser();
  const input = validateWith(paymentInput, raw);
  if (!input.ok) return input.result;
  const { debtId: recordId, ...fields } = input.data;

  try {
    if (!(await ownsMethod(user.id, fields.methodId))) return NOT_FOUND;
    const today = todayInDhaka();
    const outcome = await prisma.$transaction(async (tx) => {
      const debt = await lockDebt(tx, recordId, user.id);
      if (!debt) return null;
      const terms = {
        kind: debt.kind,
        amount: Number(debt.amount),
        ratePct: debt.ratePct === null ? null : Number(debt.ratePct),
        tenureMonths: debt.tenureMonths,
      };
      const before = debtInfo(terms, await paidOn(tx, recordId), today);
      const payment = await tx.debtPayment.create({
        data: { debtId: recordId, userId: user.id, ...paymentData(fields) },
        select: { id: true },
      });
      const after = debtInfo(terms, await paidOn(tx, recordId), today);
      return {
        id: payment.id,
        personName: debt.person.name,
        settled: !before.settled && after.settled,
      };
    });
    if (!outcome) return NOT_FOUND;
    revalidate();
    return { ok: true, data: outcome };
  } catch (error) {
    return unexpected("addPayment", user.id, error);
  }
}

/** FR-5.6: edit a payment's amount, date, method and note. It stays on its record. */
export async function updatePayment(
  id: unknown,
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsedId = paymentId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;
  const input = validateWith(paymentFields, raw);
  if (!input.ok) return input.result;

  try {
    if (!(await ownsMethod(user.id, input.data.methodId))) return NOT_FOUND;
    const { count } = await prisma.debtPayment.updateMany({
      where: { id: parsedId.data, userId: user.id },
      data: paymentData(input.data),
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: { id: parsedId.data } };
  } catch (error) {
    return unexpected("updatePayment", user.id, error);
  }
}

/** FR-5.6, BR-5.5: deletes one payment (the UI confirms first). */
export async function deletePayment(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = paymentId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const { count } = await prisma.debtPayment.deleteMany({
      where: { id: parsedId.data, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deletePayment", user.id, error);
  }
}

/**
 * FR-2.11: a payment row on /transactions opens the payment editor. Read-only: returns the
 * payment, its record (for the remaining and interest share) and the dialog options.
 */
export async function getPaymentForEdit(
  id: unknown,
): Promise<ActionResult<{ payment: DebtPaymentView; debt: DebtView; options: DebtFormOptions }>> {
  const user = await requireUser();
  const parsedId = paymentId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const payment = await getPayment(user.id, parsedId.data);
    if (!payment) return NOT_FOUND;
    const [debt, options] = await Promise.all([
      getDebt(user.id, payment.debtId),
      getDebtFormOptions(user.id),
    ]);
    if (!debt) return NOT_FOUND;
    return { ok: true, data: { payment, debt, options } };
  } catch (error) {
    return unexpected("getPaymentForEdit", user.id, error);
  }
}
