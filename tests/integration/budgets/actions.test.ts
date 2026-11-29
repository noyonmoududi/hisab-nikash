import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { deleteBudget, upsertBudget } from "@/features/budgets/actions";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { actAs, seedUser } from "../helpers";

// Spec 03 FR-3.1, FR-3.2, BR-3.1, BR-3.2. CLAUDE.md hard rules 1–5.

const NOT_FOUND = { ok: false, message: "Not found" };

describe("upsertBudget", () => {
  test("creates a category budget and an ALL budget; revalidates /budgets and /dashboard", async () => {
    const a = await seedUser("a");
    actAs(a);

    const food = await upsertBudget({
      scope: "CATEGORY",
      categoryId: a.categories.Food,
      limit: "7000",
    });
    const all = await upsertBudget({ scope: "ALL", limit: 45000 });

    expect(food.ok && all.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const rows = await testDb.budget.findMany({
      where: { userId: a.id },
      orderBy: { scope: "asc" },
    });
    expect(rows.map((r) => [r.scope, r.categoryId, r.limit.toString()])).toEqual([
      ["CATEGORY", a.categories.Food, "7000"],
      ["ALL", null, "45000"],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/budgets");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  test("without id, an existing target gets its limit updated (no duplicate)", async () => {
    const a = await seedUser("a");
    actAs(a);
    await upsertBudget({ scope: "CATEGORY", categoryId: a.categories.Food, limit: 7000 });
    await upsertBudget({ scope: "CATEGORY", categoryId: a.categories.Food, limit: 8000 });
    await upsertBudget({ scope: "ALL", limit: 1000 });
    await upsertBudget({ scope: "ALL", limit: 2000 });

    const rows = await testDb.budget.findMany({ where: { userId: a.id } });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.limit.toString()).sort()).toEqual(["2000", "8000"]);
  });

  test("edit moves a budget to another category and changes the limit", async () => {
    const a = await seedUser("a");
    actAs(a);
    const created = await upsertBudget({
      scope: "CATEGORY",
      categoryId: a.categories.Food,
      limit: 7000,
    });
    if (!created.ok) throw new Error(created.message);

    const edited = await upsertBudget(
      { scope: "CATEGORY", categoryId: a.categories.Transport, limit: 3500 },
      created.data.id,
    );

    expect(edited).toEqual({ ok: true, data: { id: created.data.id } });
    const row = await testDb.budget.findUniqueOrThrow({ where: { id: created.data.id } });
    expect(row.categoryId).toBe(a.categories.Transport);
    expect(row.limit.toString()).toBe("3500");
  });

  test("BR-3.2 edit onto a category that already has a budget is rejected", async () => {
    const a = await seedUser("a");
    actAs(a);
    const food = await upsertBudget({ scope: "CATEGORY", categoryId: a.categories.Food, limit: 1 });
    await upsertBudget({ scope: "CATEGORY", categoryId: a.categories.Transport, limit: 2 });
    await upsertBudget({ scope: "ALL", limit: 3 });
    if (!food.ok) throw new Error(food.message);

    expect(
      await upsertBudget(
        { scope: "CATEGORY", categoryId: a.categories.Transport, limit: 5 },
        food.data.id,
      ),
    ).toEqual({ ok: false, message: "Transport already has a budget." });
    expect(await upsertBudget({ scope: "ALL", limit: 5 }, food.data.id)).toEqual({
      ok: false,
      message: "You already have an All spending budget.",
    });
    const row = await testDb.budget.findUniqueOrThrow({ where: { id: food.data.id } });
    expect(row.categoryId).toBe(a.categories.Food);
  });

  test("BR-3.1 limit ≤ 0 → field error, nothing written", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await upsertBudget({ scope: "ALL", limit: "0" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.limit?.[0]).toBe("Enter a limit above zero.");
    expect(await testDb.budget.count()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("another user's category → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await upsertBudget({
      scope: "CATEGORY",
      categoryId: a.categories.Food,
      limit: 100,
    });

    expect(result).toEqual(NOT_FOUND);
    expect(await testDb.budget.count()).toBe(0);
  });

  test("editing another user's budget → Not found, budget unchanged", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(a);
    const created = await upsertBudget({ scope: "ALL", limit: 1000 });
    if (!created.ok) throw new Error(created.message);

    actAs(b);
    expect(await upsertBudget({ scope: "ALL", limit: 1 }, created.data.id)).toEqual(NOT_FOUND);
    expect(await upsertBudget({ scope: "ALL", limit: 1 }, "not-an-id")).toEqual(NOT_FOUND);

    const row = await testDb.budget.findUniqueOrThrow({ where: { id: created.data.id } });
    expect(row.limit.toString()).toBe("1000");
    expect(await testDb.budget.count({ where: { userId: b.id } })).toBe(0);
  });
});

describe("deleteBudget", () => {
  test("FR-3.2 deletes the budget; the category's expenses stay", async () => {
    const a = await seedUser("a");
    actAs(a);
    await testDb.expense.create({
      data: {
        userId: a.id,
        amount: "250.00",
        date: new Date("2026-11-20T00:00:00Z"),
        categoryId: a.categories.Food,
      },
    });
    const created = await upsertBudget({
      scope: "CATEGORY",
      categoryId: a.categories.Food,
      limit: 7000,
    });
    if (!created.ok) throw new Error(created.message);

    expect(await deleteBudget(created.data.id)).toEqual({ ok: true, data: undefined });
    expect(await testDb.budget.count()).toBe(0);
    expect(await testDb.expense.count({ where: { userId: a.id } })).toBe(1);
    expect(revalidatePath).toHaveBeenCalledWith("/budgets");
  });

  test("another user's budget → Not found, budget kept", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(a);
    const created = await upsertBudget({ scope: "ALL", limit: 1000 });
    if (!created.ok) throw new Error(created.message);

    actAs(b);
    expect(await deleteBudget(created.data.id)).toEqual(NOT_FOUND);
    expect(await testDb.budget.count()).toBe(1);
  });
});
