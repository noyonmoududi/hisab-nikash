"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";
import { isEditableMonth, isMonthKey } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

import {
  budgetId,
  budgetInput,
  budgetOverrideInput,
  budgetSuggestionsInput,
  type BudgetInput,
} from "./schema";

// Spec 03 FR-3.1, FR-3.2, FR-3.8, FR-3.9, BR-3.1, BR-3.2, BR-3.6, BR-3.7;
// Actions `upsertBudget`, `deleteBudget`, `setBudgetOverride`, `clearBudgetOverride`,
// `applyBudgetSuggestions` (spec 08 FR-8.13, task T7.3);
// Revalidates `/budgets`, `/dashboard`. CLAUDE.md hard rules 1–5, 7.

const REVALIDATE = ["/budgets", "/dashboard"] as const;

const ALL_TAKEN = "You already have an All spending budget.";
const categoryTaken = (name: string) => `${name} already has a budget.`;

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

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Without `id`: sets the limit of the user's budget for that target, creating it if there is
 * none. With `id`: edits that budget, including moving it to another target (BR-3.2: the
 * target must not have a budget yet).
 */
export async function upsertBudget(
  raw: unknown,
  id?: unknown,
): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js

  let editId: string | undefined;
  if (id !== undefined) {
    const parsedId = budgetId.safeParse(id);
    if (!parsedId.success) return NOT_FOUND;
    editId = parsedId.data;
  }

  const parsed = budgetInput.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).filter(
        (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
      ),
    );
    return { ok: false, message: "Check the highlighted fields.", fieldErrors };
  }
  const input: BudgetInput = parsed.data;
  const categoryId = input.scope === "CATEGORY" ? input.categoryId : null;
  const data = {
    scope: input.scope,
    categoryId,
    limit: new Prisma.Decimal(input.limit.toFixed(2)),
  };

  try {
    // Hard rule 3: the category must belong to the user.
    let categoryName = "";
    if (categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: categoryId, userId: user.id },
        select: { name: true },
      });
      if (!category) return NOT_FOUND;
      categoryName = category.name;
    }
    const taken = input.scope === "ALL" ? ALL_TAKEN : categoryTaken(categoryName);

    const existing = await prisma.budget.findFirst({
      where:
        input.scope === "ALL" ? { userId: user.id, scope: "ALL" } : { userId: user.id, categoryId },
      select: { id: true },
    });

    if (editId) {
      if (existing && existing.id !== editId) return { ok: false, message: taken };
      const { count } = await prisma.budget.updateMany({
        where: { id: editId, userId: user.id },
        data,
      });
      if (count === 0) return NOT_FOUND;
      revalidate();
      return { ok: true, data: { id: editId } };
    }

    if (existing) {
      await prisma.budget.update({ where: { id: existing.id }, data: { limit: data.limit } });
      revalidate();
      return { ok: true, data: { id: existing.id } };
    }

    try {
      const created = await prisma.budget.create({
        data: { userId: user.id, ...data },
        select: { id: true },
      });
      revalidate();
      return { ok: true, data: { id: created.id } };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, message: taken }; // lost a race
      throw error;
    }
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, message: "That budget already exists." };
    return unexpected("upsertBudget", user.id, error);
  }
}

const MONTH_LOCKED = "You can only change the current month and the next 3.";

/** FR-3.8, BR-3.6, BR-3.7: sets a one-month limit for the user's budget. */
export async function setBudgetOverride(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = budgetOverrideInput.safeParse(raw);
  if (!parsed.success) {
    const { fieldErrors } = parsed.error.flatten();
    if (fieldErrors.budgetId) return NOT_FOUND;
    const errors = Object.fromEntries(
      Object.entries(fieldErrors).filter(
        (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
      ),
    );
    return { ok: false, message: "Check the highlighted fields.", fieldErrors: errors };
  }
  const { budgetId: id, month, limit } = parsed.data;
  if (!isEditableMonth(month, todayInDhaka())) return { ok: false, message: MONTH_LOCKED };

  try {
    const owned = await prisma.budget.count({ where: { id, userId: user.id } });
    if (owned !== 1) return NOT_FOUND;
    const value = new Prisma.Decimal(limit.toFixed(2));
    await prisma.budgetOverride.upsert({
      where: { budgetId_month: { budgetId: id, month } },
      update: { limit: value },
      create: { userId: user.id, budgetId: id, month, limit: value },
    });
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("setBudgetOverride", user.id, error);
  }
}

/** FR-3.9 "Use usual limit": removes the month's override. */
export async function clearBudgetOverride(
  budgetIdRaw: unknown,
  monthRaw: unknown,
): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = budgetId.safeParse(budgetIdRaw);
  if (!parsedId.success || !isMonthKey(monthRaw)) return NOT_FOUND;
  if (!isEditableMonth(monthRaw, todayInDhaka())) return { ok: false, message: MONTH_LOCKED };

  try {
    const { count } = await prisma.budgetOverride.deleteMany({
      where: { budgetId: parsedId.data, month: monthRaw, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("clearBudgetOverride", user.id, error);
  }
}

/** FR-3.2: removes the budget only; transactions stay. */
export async function deleteBudget(id: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsedId = budgetId.safeParse(id);
  if (!parsedId.success) return NOT_FOUND;

  try {
    const { count } = await prisma.budget.deleteMany({
      where: { id: parsedId.data, userId: user.id },
    });
    if (count === 0) return NOT_FOUND;
    revalidate();
    return { ok: true, data: undefined };
  } catch (error) {
    return unexpected("deleteBudget", user.id, error);
  }
}

/**
 * Spec 08 FR-8.13, spec 03 BR-3.8: sets the picked AI suggestions as repeating limits, in one
 * transaction. A target with a budget gets the new limit; one without gets a new budget.
 * One-month overrides are left as they are. Every category must belong to the user.
 */
export async function applyBudgetSuggestions(
  raw: unknown,
): Promise<ActionResult<{ applied: number }>> {
  const user = await requireUser();
  const parsed = budgetSuggestionsInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the budgets." };
  }

  // One write per target; a repeated target keeps its last limit.
  const byTarget = new Map<string, BudgetInput>();
  for (const item of parsed.data) {
    byTarget.set(item.scope === "ALL" ? "ALL" : item.categoryId, item);
  }
  const items = [...byTarget.values()];
  const categoryIds = items.flatMap((i) => (i.scope === "CATEGORY" ? [i.categoryId] : []));

  try {
    // Hard rule 3: every category must be the user's.
    if (categoryIds.length) {
      const owned = await prisma.category.count({
        where: { id: { in: categoryIds }, userId: user.id },
      });
      if (owned !== categoryIds.length) return NOT_FOUND;
    }

    await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const categoryId = item.scope === "CATEGORY" ? item.categoryId : null;
        const limit = new Prisma.Decimal(item.limit.toFixed(2));
        const existing = await tx.budget.findFirst({
          where:
            item.scope === "ALL"
              ? { userId: user.id, scope: "ALL" }
              : { userId: user.id, categoryId },
          select: { id: true },
        });
        if (existing) {
          await tx.budget.update({ where: { id: existing.id }, data: { limit } });
        } else {
          await tx.budget.create({
            data: { userId: user.id, scope: item.scope, categoryId, limit },
          });
        }
      }
    });
    revalidate();
    return { ok: true, data: { applied: items.length } };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, message: "Your budgets changed meanwhile. Try again." };
    }
    return unexpected("applyBudgetSuggestions", user.id, error);
  }
}
