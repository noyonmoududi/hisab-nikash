"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";

import { expenseId, expenseInput, type ExpenseInput } from "./schema";

// Spec 02 FR-2.2, FR-2.3, BR-2.1–2.3. CLAUDE.md hard rules 1–5, 7, 8:
// requireUser first, user id only from the session, ownership checked before writing,
// Zod on the server, money as Decimal from a 2-decimal string, dates as YYYY-MM-DD.

const REVALIDATE = ["/transactions", "/dashboard", "/budgets", "/analytics"] as const;

type Validated = { ok: true; data: ExpenseInput } | { ok: false; result: ActionResult<never> };

function validate(raw: unknown): Validated {
  const parsed = expenseInput.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors).filter(
      (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
    ),
  );
  return {
    ok: false,
    result: { ok: false, message: "Check the highlighted fields.", fieldErrors },
  };
}

/** BR-2.3: the category (and method, when given) must belong to the user. */
async function ownsReferences(userId: string, input: ExpenseInput): Promise<boolean> {
  const [categories, methods] = await Promise.all([
    prisma.category.count({ where: { id: input.categoryId, userId } }),
    input.methodId
      ? prisma.paymentMethod.count({ where: { id: input.methodId, userId } })
      : Promise.resolve(1),
  ]);
  return categories === 1 && methods === 1;
}

function toData(input: ExpenseInput) {
  return {
    amount: new Prisma.Decimal(input.amount.toFixed(2)),
    date: new Date(`${input.date}T00:00:00Z`), // @db.Date: the calendar day, no time zone
    categoryId: input.categoryId,
    methodId: input.methodId,
    note: input.note ? input.note : null,
  };
}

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

export async function createExpense(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const input = validate(raw);
  if (!input.ok) return input.result;

  try {
    if (!(await ownsReferences(user.id, input.data))) return NOT_FOUND;
    const expense = await prisma.expense.create({
      data: { userId: user.id, ...toData(input.data) },
      select: { id: true },
    });
    revalidate();
    return { ok: true, data: { id: expense.id } };
  } catch (error) {
    return unexpected("createExpense", user.id, error);
  }
}

export async function updateExpense(
  id: unknown,
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsedId = expenseId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;
  const input = validate(raw);
  if (!input.ok) return input.result;

  try {
    if (!(await ownsReferences(user.id, input.data))) return NOT_FOUND;
    // `userId` in the filter makes another user's id match nothing (AT-1.3).
    const { count } = await prisma.expense.updateMany({
      where: { id: parsedId.data, userId: user.id },
      data: toData(input.data),
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: { id: parsedId.data } };
  } catch (error) {
    return unexpected("updateExpense", user.id, error);
  }
}

export async function deleteExpense(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = expenseId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const { count } = await prisma.expense.deleteMany({
      where: { id: parsedId.data, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deleteExpense", user.id, error);
  }
}
