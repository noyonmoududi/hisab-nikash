"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import type { z } from "zod";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";

import {
  alreadyExistsMessage,
  createCategoryInput,
  createMethodInput,
  createPersonInput,
  deleteOptionInput,
  deletePersonInput,
  recolorCategoryInput,
  renameCategoryInput,
  renameMethodInput,
  renamePersonInput,
  settingsPatch,
} from "./schema";

// Spec 09 › General preferences; Actions `updateSettings(partial)`; Revalidates
// `revalidatePath('/', 'layout')`. CLAUDE.md hard rules 1–5.

export async function updateSettings(raw: unknown): Promise<ActionResult> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const parsed = settingsPatch.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).filter(
        (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
      ),
    );
    return { ok: false, message: "That setting can't be saved.", fieldErrors };
  }
  const patch = parsed.data;

  try {
    if (patch.defaultMethodId) {
      const owned = await prisma.paymentMethod.count({
        where: { id: patch.defaultMethodId, userId: user.id },
      });
      if (owned !== 1) return NOT_FOUND;
    }
    await prisma.userSettings.upsert({
      where: { userId: user.id },
      update: patch,
      create: { userId: user.id, ...patch },
    });
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    const requestId = randomUUID();
    console.error(
      JSON.stringify({
        level: "error",
        action: "updateSettings",
        requestId,
        userId: user.id,
        error: String(error),
      }),
    );
    return { ok: false, message: UNEXPECTED_ERROR_MESSAGE };
  }
}

// ---------- Option lists ----------
// Spec 09 FR-9.1–9.8 and "Rename and delete effects". Every write is scoped by the session
// user; ids (and move targets) that aren't the user's → Not found. Multi-row writes run in one
// transaction (hard rule 6). Names are unique per user case-insensitively: checked up front for
// the friendly message, and the `lower(name)` unique index catches races (P2002).

type Parsed<T> = { ok: true; data: T } | { ok: false; result: ActionResult<never> };

function parse<S extends z.ZodTypeAny>(schema: S, raw: unknown): Parsed<z.output<S>> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors).filter(
      (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
    ),
  );
  const message = parsed.error.issues[0]?.message ?? "Check the name.";
  return { ok: false, result: { ok: false, message, fieldErrors } };
}

const records = (n: number) => `${n} ${n === 1 ? "record" : "records"}`;
/** AT-10.4 */
const stillUsed = (n: number) =>
  ({ ok: false, message: `It's still used on ${records(n)}.` }) as const;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Runs `write`; maps a duplicate-name race to the FR-9.4 message and logs anything else. */
async function guarded<T>(
  action: string,
  userId: string,
  name: string | null,
  write: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const result = await write();
    if (result.ok) revalidatePath("/", "layout");
    return result;
  } catch (error) {
    if (name !== null && isUniqueViolation(error)) {
      return { ok: false, message: alreadyExistsMessage(name) };
    }
    const requestId = randomUUID();
    console.error(
      JSON.stringify({ level: "error", action, requestId, userId, error: String(error) }),
    );
    return { ok: false, message: UNEXPECTED_ERROR_MESSAGE };
  }
}

/** Same-name filter, case-insensitive, ignoring the row being renamed. */
const sameName = (userId: string, name: string, exceptId?: string) => ({
  userId,
  name: { equals: name, mode: "insensitive" as const },
  ...(exceptId ? { id: { not: exceptId } } : {}),
});

const taken = (name: string) => ({ ok: false, message: alreadyExistsMessage(name) }) as const;
const OK = { ok: true, data: undefined } as const;

// ----- Categories -----

export async function createCategory(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const input = parse(createCategoryInput, raw);
  if (!input.ok) return input.result;
  const { name, color } = input.data;

  return guarded("createCategory", user.id, name, async () => {
    if (await prisma.category.count({ where: sameName(user.id, name) })) return taken(name);
    const last = await prisma.category.aggregate({
      where: { userId: user.id },
      _max: { sortOrder: true },
    });
    const row = await prisma.category.create({
      data: { userId: user.id, name, color, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select: { id: true },
    });
    return { ok: true, data: row };
  });
}

export async function renameCategory(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(renameCategoryInput, raw);
  if (!input.ok) return input.result;
  const { id, name } = input.data;

  return guarded("renameCategory", user.id, name, async () => {
    if (await prisma.category.count({ where: sameName(user.id, name, id) })) return taken(name);
    const { count } = await prisma.category.updateMany({
      where: { id, userId: user.id },
      data: { name },
    });
    return count === 1 ? OK : NOT_FOUND;
  });
}

export async function recolorCategory(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(recolorCategoryInput, raw);
  if (!input.ok) return input.result;
  const { id, color } = input.data;

  return guarded("recolorCategory", user.id, null, async () => {
    const { count } = await prisma.category.updateMany({
      where: { id, userId: user.id },
      data: { color },
    });
    return count === 1 ? OK : NOT_FOUND;
  });
}

/**
 * FR-9.6/9.7. Unused → delete (a budget on it goes too, via the FK cascade).
 * Used → needs `moveToId`: move expenses, move the budget or drop it if the target already has
 * one, then delete; all in one transaction.
 */
export async function deleteCategory(id: unknown, moveToId?: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(deleteOptionInput, { id, moveToId });
  if (!input.ok) return NOT_FOUND;
  const { id: categoryId, moveToId: targetId } = input.data;
  const userId = user.id;

  return guarded("deleteCategory", userId, null, () =>
    prisma.$transaction(async (tx): Promise<ActionResult> => {
      const category = await tx.category.findFirst({
        where: { id: categoryId, userId },
        select: { budget: { select: { id: true } }, _count: { select: { expenses: true } } },
      });
      if (!category) return NOT_FOUND;
      if ((await tx.category.count({ where: { userId } })) <= 1) {
        return { ok: false, message: "You need at least one category." };
      }
      const used = category._count.expenses;
      if (used > 0 && !targetId) return stillUsed(used);

      if (targetId) {
        if (targetId === categoryId) return { ok: false, message: "Choose another category." };
        const target = await tx.category.findFirst({
          where: { id: targetId, userId },
          select: { budget: { select: { id: true } } },
        });
        if (!target) return NOT_FOUND;
        await tx.expense.updateMany({
          where: { userId, categoryId },
          data: { categoryId: targetId },
        });
        if (category.budget && target.budget) {
          await tx.budget.delete({ where: { id: category.budget.id } });
        } else if (category.budget) {
          await tx.budget.update({
            where: { id: category.budget.id },
            data: { categoryId: targetId },
          });
        }
      }
      await tx.category.delete({ where: { id: categoryId } });
      return OK;
    }),
  );
}

// ----- Payment methods -----

export async function createMethod(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const input = parse(createMethodInput, raw);
  if (!input.ok) return input.result;
  const { name } = input.data;

  return guarded("createMethod", user.id, name, async () => {
    if (await prisma.paymentMethod.count({ where: sameName(user.id, name) })) return taken(name);
    const last = await prisma.paymentMethod.aggregate({
      where: { userId: user.id },
      _max: { sortOrder: true },
    });
    const row = await prisma.paymentMethod.create({
      data: { userId: user.id, name, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select: { id: true },
    });
    return { ok: true, data: row };
  });
}

export async function renameMethod(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(renameMethodInput, raw);
  if (!input.ok) return input.result;
  const { id, name } = input.data;

  return guarded("renameMethod", user.id, name, async () => {
    if (await prisma.paymentMethod.count({ where: sameName(user.id, name, id) })) {
      return taken(name);
    }
    const { count } = await prisma.paymentMethod.updateMany({
      where: { id, userId: user.id },
      data: { name },
    });
    return count === 1 ? OK : NOT_FOUND;
  });
}

/**
 * FR-9.6/9.7. Used → needs `moveToId`: update `methodId` on expenses, debts, payments and goal
 * entries, then delete. A default method's default moves to the target, or (when nothing was
 * moved) to the first remaining method, so it never points at a deleted row.
 */
export async function deleteMethod(id: unknown, moveToId?: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(deleteOptionInput, { id, moveToId });
  if (!input.ok) return NOT_FOUND;
  const { id: methodId, moveToId: targetId } = input.data;
  const userId = user.id;

  return guarded("deleteMethod", userId, null, () =>
    prisma.$transaction(async (tx): Promise<ActionResult> => {
      const method = await tx.paymentMethod.findFirst({
        where: { id: methodId, userId },
        select: {
          _count: { select: { expenses: true, debts: true, payments: true, goalEntries: true } },
        },
      });
      if (!method) return NOT_FOUND;
      if ((await tx.paymentMethod.count({ where: { userId } })) <= 1) {
        return { ok: false, message: "You need at least one payment method." };
      }
      const c = method._count;
      const used = c.expenses + c.debts + c.payments + c.goalEntries;
      if (used > 0 && !targetId) return stillUsed(used);

      if (targetId) {
        if (targetId === methodId) return { ok: false, message: "Choose another method." };
        if ((await tx.paymentMethod.count({ where: { id: targetId, userId } })) !== 1) {
          return NOT_FOUND;
        }
        const move = { where: { userId, methodId }, data: { methodId: targetId } };
        await tx.expense.updateMany(move);
        await tx.debt.updateMany(move);
        await tx.debtPayment.updateMany(move);
        await tx.goalEntry.updateMany(move);
      }

      const settings = await tx.userSettings.findUnique({
        where: { userId },
        select: { defaultMethodId: true },
      });
      if (settings?.defaultMethodId === methodId) {
        const fallback = await tx.paymentMethod.findFirst({
          where: { userId, id: { not: methodId } },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true },
        });
        await tx.userSettings.update({
          where: { userId },
          data: { defaultMethodId: targetId ?? fallback?.id ?? null },
        });
      }
      await tx.paymentMethod.delete({ where: { id: methodId } });
      return OK;
    }),
  );
}

// ----- People -----

export async function createPerson(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const input = parse(createPersonInput, raw);
  if (!input.ok) return input.result;
  const { name } = input.data;

  return guarded("createPerson", user.id, name, async () => {
    if (await prisma.person.count({ where: sameName(user.id, name) })) return taken(name);
    const row = await prisma.person.create({
      data: { userId: user.id, name },
      select: { id: true },
    });
    return { ok: true, data: row };
  });
}

export async function renamePerson(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(renamePersonInput, raw);
  if (!input.ok) return input.result;
  const { id, name } = input.data;

  return guarded("renamePerson", user.id, name, async () => {
    if (await prisma.person.count({ where: sameName(user.id, name, id) })) return taken(name);
    const { count } = await prisma.person.updateMany({
      where: { id, userId: user.id },
      data: { name },
    });
    return count === 1 ? OK : NOT_FOUND;
  });
}

/** FR-9.8: a person used on any debt cannot be deleted. */
export async function deletePerson(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const input = parse(deletePersonInput, { id });
  if (!input.ok) return NOT_FOUND;
  const personId = input.data.id;

  return guarded("deletePerson", user.id, null, async () => {
    const person = await prisma.person.findFirst({
      where: { id: personId, userId: user.id },
      select: { _count: { select: { debts: true } } },
    });
    if (!person) return NOT_FOUND;
    const used = person._count.debts;
    if (used > 0) return { ok: false, message: `Used on ${records(used)}. Rename it instead.` };
    await prisma.person.delete({ where: { id: personId } });
    return OK;
  });
}
