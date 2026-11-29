import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  clearBudgetOverride,
  deleteBudget,
  setBudgetOverride,
  upsertBudget,
} from "@/features/budgets/actions";
import { getBudgetProgress, listBudgetMonths } from "@/features/budgets/queries";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 03 FR-3.3, FR-3.8, FR-3.9, BR-3.6, BR-3.7; AT-3.6 – AT-3.9. "Today" is 2026-11-29 in Dhaka.

const NOT_FOUND = { ok: false, message: "Not found" };
const LOCKED = { ok: false, message: "You can only change the current month and the next 3." };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); // only Date: Prisma still needs real timers
  vi.setSystemTime(new Date("2026-11-29T06:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function foodBudget(user: SeededUser): Promise<string> {
  actAs(user);
  const result = await upsertBudget({
    scope: "CATEGORY",
    categoryId: user.categories.Food,
    limit: 7000,
  });
  if (!result.ok) throw new Error(result.message);
  return result.data.id;
}

async function foodLimit(user: SeededUser, month: string) {
  const row = (await getBudgetProgress(user.id, month)).find((r) => r.name === "Food")!;
  return { limit: Number(row.limit), usual: Number(row.usualLimit), overridden: row.overridden };
}

describe("setBudgetOverride", () => {
  test("AT-3.6 December override ৳10,000: December uses it, November and January don't", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);

    const result = await setBudgetOverride({ budgetId: id, month: "2026-12", limit: "10000" });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(await foodLimit(a, "2026-12")).toEqual({ limit: 10000, usual: 7000, overridden: true });
    expect(await foodLimit(a, "2026-11")).toEqual({ limit: 7000, usual: 7000, overridden: false });
    expect(await foodLimit(a, "2027-01")).toEqual({ limit: 7000, usual: 7000, overridden: false });
    expect(revalidatePath).toHaveBeenCalledWith("/budgets");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  test("setting the same month again replaces the override", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 10000 });
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 9000 });

    expect(await testDb.budgetOverride.count()).toBe(1);
    expect((await foodLimit(a, "2026-12")).limit).toBe(9000);
  });

  test("AT-3.8 BR-3.6 months before the current one or more than 3 ahead are rejected", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);

    expect(await setBudgetOverride({ budgetId: id, month: "2027-03", limit: 1 })).toEqual(LOCKED);
    expect(await setBudgetOverride({ budgetId: id, month: "2026-10", limit: 1 })).toEqual(LOCKED);
    expect((await setBudgetOverride({ budgetId: id, month: "2027-02", limit: 1 })).ok).toBe(true);
    expect((await setBudgetOverride({ budgetId: id, month: "2026-11", limit: 1 })).ok).toBe(true);
    expect(await testDb.budgetOverride.count()).toBe(2);
  });

  test("BR-3.7 limit ≤ 0 → field error", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);

    const result = await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 0 });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.limit?.[0]).toBe("Enter a limit above zero.");
    expect(await testDb.budgetOverride.count()).toBe(0);
  });

  test("another user's budget → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await foodBudget(a);
    actAs(b);

    expect(await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 1 })).toEqual(
      NOT_FOUND,
    );
    expect(await setBudgetOverride({ budgetId: "nope", month: "2026-12", limit: 1 })).toEqual(
      NOT_FOUND,
    );
    expect(await testDb.budgetOverride.count()).toBe(0);
  });
});

describe("clearBudgetOverride", () => {
  test("AT-3.7 “Use usual limit” removes the December override", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 10000 });

    expect(await clearBudgetOverride(id, "2026-12")).toEqual({ ok: true, data: undefined });
    expect(await foodLimit(a, "2026-12")).toEqual({ limit: 7000, usual: 7000, overridden: false });
    expect(await testDb.budgetOverride.count()).toBe(0);
  });

  test("BR-3.6 a past override is read-only; another user's → Not found", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await foodBudget(a);
    await testDb.budgetOverride.create({
      data: { userId: a.id, budgetId: id, month: "2026-10", limit: "5000.00" },
    });
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 10000 });

    expect(await clearBudgetOverride(id, "2026-10")).toEqual(LOCKED);
    expect((await foodLimit(a, "2026-10")).limit).toBe(5000); // past month keeps its limit
    actAs(b);
    expect(await clearBudgetOverride(id, "2026-12")).toEqual(NOT_FOUND);
    expect(await testDb.budgetOverride.count()).toBe(2);
  });
});

describe("overrides and the repeating budget", () => {
  test("AT-3.9 editing “Every month” to ৳8,000 keeps the December override", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 10000 });

    await upsertBudget({ scope: "CATEGORY", categoryId: a.categories.Food, limit: 8000 }, id);

    expect(await foodLimit(a, "2026-12")).toEqual({ limit: 10000, usual: 8000, overridden: true });
    expect((await foodLimit(a, "2026-11")).limit).toBe(8000);
    expect((await foodLimit(a, "2027-01")).limit).toBe(8000);
  });

  test("BR-3.7 deleting a budget deletes its overrides; overrideCount feeds the confirm", async () => {
    const a = await seedUser("a");
    const id = await foodBudget(a);
    await setBudgetOverride({ budgetId: id, month: "2026-12", limit: 10000 });
    await setBudgetOverride({ budgetId: id, month: "2027-01", limit: 9000 });

    const [row] = await getBudgetProgress(a.id, "2026-11");
    expect(row?.overrideCount).toBe(2);

    expect((await deleteBudget(id)).ok).toBe(true);
    expect(await testDb.budgetOverride.count()).toBe(0);
  });

  test("AT-3.8 FR-3.3 the month list includes the next 3 months", async () => {
    const a = await seedUser("a");
    expect(await listBudgetMonths(a.id, "2026-11-29")).toEqual([
      "2027-02",
      "2027-01",
      "2026-12",
      "2026-11",
    ]);
  });
});
