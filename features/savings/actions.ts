"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import type { z } from "zod";

import { getSettings, moneySettingsOf } from "@/features/settings/queries";
import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";
import { todayInDhaka } from "@/lib/domain/dates";
import { formatMoney } from "@/lib/domain/money";

import {
  createGoalInput,
  goalEntryFields,
  goalEntryInput,
  goalInput,
  savingsId,
  type GoalEntryFields,
} from "./schema";

// Spec 04 FR-4.1–4.3, FR-4.5, BR-4.1, BR-4.2, BR-4.6, BR-4.7. Actions `createGoal`, `updateGoal`,
// `deleteGoal`, `addGoalEntry`, `updateGoalEntry`, `deleteGoalEntry`; revalidates `/savings`,
// `/transactions`, `/dashboard`. CLAUDE.md hard rules 1–7.
//
// Balance checks (BR-4.2, BR-4.7) run in an interactive transaction that first locks the goal
// row (`SELECT … FOR UPDATE`), so two concurrent withdrawals can't both pass the check.

const REVALIDATE = ["/savings", "/transactions", "/dashboard"] as const;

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

function validate<S extends z.ZodTypeAny>(schema: S, raw: unknown): Parsed<z.output<S>> {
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

async function ownsMethod(userId: string, methodId: string | null): Promise<boolean> {
  if (!methodId) return true;
  return (await prisma.paymentMethod.count({ where: { id: methodId, userId } })) === 1;
}

/** Locks the user's goal row for the rest of the transaction. False when not theirs. */
async function lockGoal(tx: Tx, goalId: string, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Goal" WHERE id = ${goalId} AND "userId" = ${userId} FOR UPDATE`;
  return rows.length === 1;
}

async function savedIn(tx: Tx, goalId: string): Promise<Prisma.Decimal> {
  const { _sum } = await tx.goalEntry.aggregate({ where: { goalId }, _sum: { amount: true } });
  return _sum.amount ?? new Prisma.Decimal(0);
}

/** Why a balance check failed (BR-4.2 / BR-4.7). */
type BalanceError = { error: "withdrawal"; available: Prisma.Decimal } | { error: "negative" };

async function balanceMessage(userId: string, e: BalanceError): Promise<string> {
  const money = moneySettingsOf(await getSettings(userId));
  if (e.error === "withdrawal") {
    return `You only have ${formatMoney(Math.max(0, e.available.toNumber()), money)} in this goal.`;
  }
  return `That would take the goal below ${formatMoney(0, money)}. Change its withdrawals first.`;
}

/**
 * The balance check for a goal whose other entries sum to `others`, after adding `signed`.
 * BR-4.2: a withdrawal can't exceed what's there; BR-4.7: nothing may leave the goal below 0.
 */
function checkBalance(
  others: Prisma.Decimal,
  signed: Prisma.Decimal,
  direction: GoalEntryFields["direction"],
): BalanceError | null {
  if (others.plus(signed).gte(0)) return null;
  return direction === "out" ? { error: "withdrawal", available: others } : { error: "negative" };
}

// ---------- Goals ----------

/** FR-4.1: creates the goal and, when given, its opening entry dated today. */
export async function createGoal(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const input = validate(createGoalInput, raw);
  if (!input.ok) return input.result;
  const { name, target, deadline, openingAmount, openingIsPre } = input.data;

  try {
    const goal = await prisma.$transaction(async (tx) => {
      const created = await tx.goal.create({
        data: {
          userId: user.id,
          name,
          target: decimal(target),
          deadline: deadline ? day(deadline) : null,
        },
        select: { id: true },
      });
      if (openingAmount) {
        await tx.goalEntry.create({
          data: {
            goalId: created.id,
            userId: user.id,
            amount: decimal(openingAmount),
            date: day(todayInDhaka()),
            methodId: null,
            isOpening: openingIsPre, // BR-4.3
          },
        });
      }
      return created;
    });
    revalidate();
    return { ok: true, data: { id: goal.id } };
  } catch (error) {
    return unexpected("createGoal", user.id, error);
  }
}

/** FR-4.2: name, target and date only. A blank date removes it. */
export async function updateGoal(id: unknown, raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsedId = savingsId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;
  const input = validate(goalInput, raw);
  if (!input.ok) return input.result;
  const { name, target, deadline } = input.data;

  try {
    const { count } = await prisma.goal.updateMany({
      where: { id: parsedId.data, userId: user.id },
      data: { name, target: decimal(target), deadline: deadline ? day(deadline) : null },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: { id: parsedId.data } };
  } catch (error) {
    return unexpected("updateGoal", user.id, error);
  }
}

/** BR-4.6: deleting a goal deletes its entries (FK cascade). */
export async function deleteGoal(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = savingsId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const { count } = await prisma.goal.deleteMany({
      where: { id: parsedId.data, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deleteGoal", user.id, error);
  }
}

// ---------- Entries ----------

/** FR-4.3 "Add money" / "Withdraw". BR-4.2 for withdrawals. */
export async function addGoalEntry(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const input = validate(goalEntryInput, raw);
  if (!input.ok) return input.result;
  const { goalId, direction, amount, date, methodId } = input.data;
  const signed = direction === "in" ? decimal(amount) : decimal(-amount);

  try {
    if (!(await ownsMethod(user.id, methodId))) return NOT_FOUND;
    const outcome = await prisma.$transaction(async (tx) => {
      if (!(await lockGoal(tx, goalId, user.id))) return { error: "not-found" as const };
      const failed = checkBalance(await savedIn(tx, goalId), signed, direction);
      if (failed) return failed;
      const entry = await tx.goalEntry.create({
        data: { goalId, userId: user.id, amount: signed, date: day(date), methodId },
        select: { id: true },
      });
      return { id: entry.id };
    });
    if (outcome.error) {
      if (outcome.error === "not-found") return NOT_FOUND;
      return { ok: false, message: await balanceMessage(user.id, outcome) };
    }
    revalidate();
    return { ok: true, data: { id: outcome.id } };
  } catch (error) {
    return unexpected("addGoalEntry", user.id, error);
  }
}

/** FR-4.5 edit. BR-4.2: the entry's own amount is added back before the check; BR-4.7. */
export async function updateGoalEntry(
  id: unknown,
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const parsedId = savingsId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;
  const input = validate(goalEntryFields, raw);
  if (!input.ok) return input.result;
  const { direction, amount, date, methodId } = input.data;
  const signed = direction === "in" ? decimal(amount) : decimal(-amount);

  try {
    if (!(await ownsMethod(user.id, methodId))) return NOT_FOUND;
    const outcome = await prisma.$transaction(async (tx) => {
      const entry = await tx.goalEntry.findFirst({
        where: { id: parsedId.data, userId: user.id },
        select: { goalId: true, amount: true, isOpening: true },
      });
      if (!entry || !(await lockGoal(tx, entry.goalId, user.id))) {
        return { error: "not-found" as const };
      }
      if (entry.isOpening && direction === "out") return { error: "opening" as const };
      // Re-read after the lock: the sum may have changed since `findFirst`.
      const current = await tx.goalEntry.findUnique({
        where: { id: parsedId.data },
        select: { amount: true },
      });
      if (!current) return { error: "not-found" as const };
      const others = (await savedIn(tx, entry.goalId)).minus(current.amount);
      const failed = checkBalance(others, signed, direction);
      if (failed) return failed;
      await tx.goalEntry.update({
        where: { id: parsedId.data },
        data: { amount: signed, date: day(date), methodId },
      });
      return { id: parsedId.data };
    });
    if (outcome.error) {
      if (outcome.error === "not-found") return NOT_FOUND;
      if (outcome.error === "opening") {
        return { ok: false, message: "Money saved before tracking can't become a withdrawal." };
      }
      return { ok: false, message: await balanceMessage(user.id, outcome) };
    }
    revalidate();
    return { ok: true, data: { id: outcome.id } };
  } catch (error) {
    return unexpected("updateGoalEntry", user.id, error);
  }
}

/** FR-4.5 delete. BR-4.7: removing a deposit can't leave the goal below 0. */
export async function deleteGoalEntry(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = savingsId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const entry = await tx.goalEntry.findFirst({
        where: { id: parsedId.data, userId: user.id },
        select: { goalId: true },
      });
      if (!entry || !(await lockGoal(tx, entry.goalId, user.id))) {
        return { error: "not-found" as const };
      }
      const current = await tx.goalEntry.findUnique({
        where: { id: parsedId.data },
        select: { amount: true },
      });
      if (!current) return { error: "not-found" as const };
      const after = (await savedIn(tx, entry.goalId)).minus(current.amount);
      if (after.lt(0)) return { error: "negative" as const };
      await tx.goalEntry.delete({ where: { id: parsedId.data } });
      return { ok: true as const };
    });
    if (outcome.error) {
      if (outcome.error === "not-found") return NOT_FOUND;
      return { ok: false, message: await balanceMessage(user.id, outcome) };
    }
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deleteGoalEntry", user.id, error);
  }
}
