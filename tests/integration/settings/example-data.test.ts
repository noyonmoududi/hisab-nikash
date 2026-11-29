import { revalidatePath } from "next/cache";
import { describe, expect, test, vi } from "vitest";

import { getDashboard } from "@/features/dashboard/queries";
import { loadExampleData, removeExampleData } from "@/features/settings/actions";
import { EXAMPLE_ALREADY_LOADED, exampleData } from "@/features/settings/example-data";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../../helpers/db";
import { actAs, seedUser } from "../helpers";

// Spec 06 › Example data, FR-6.8, FR-6.9; AT-6.2.

const counts = async (userId: string) => ({
  expenses: await testDb.expense.count({ where: { userId } }),
  demoExpenses: await testDb.expense.count({ where: { userId, isDemo: true } }),
  budgets: await testDb.budget.count({ where: { userId } }),
  goals: await testDb.goal.count({ where: { userId } }),
  goalEntries: await testDb.goalEntry.count({ where: { userId } }),
  debts: await testDb.debt.count({ where: { userId } }),
  payments: await testDb.debtPayment.count({ where: { userId } }),
  people: await testDb.person.count({ where: { userId } }),
});

describe("loadExampleData / removeExampleData", () => {
  test("AT-6.2 inserts the example rows with isDemo; the dashboard sees them", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(a);

    const result = await loadExampleData();

    const expected = exampleData(todayInDhaka());
    expect(result).toEqual({
      ok: true,
      data: { expenses: expected.expenses.length, budgets: 6, goals: 3, debts: 4 },
    });
    const c = await counts(a.id);
    expect(c).toMatchObject({
      expenses: expected.expenses.length,
      demoExpenses: expected.expenses.length,
      budgets: 6,
      goals: 3,
      goalEntries: 7,
      debts: 4,
      payments: 4,
      people: 4,
    });
    expect(await testDb.budget.count({ where: { userId: a.id, isDemo: false } })).toBe(0);
    expect(await testDb.goal.count({ where: { userId: a.id, isDemo: false } })).toBe(0);
    expect(await testDb.debt.count({ where: { userId: a.id, isDemo: false } })).toBe(0);
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/", "layout");

    const d = await getDashboard(a.id, todayInDhaka());
    expect(d.hasDemo).toBe(true);
    expect(d.hasData).toBe(true);
    expect(d.allLimit).toBe(45000);

    // Another user is untouched.
    expect(await counts(b.id)).toMatchObject({ expenses: 0, budgets: 0, goals: 0, debts: 0 });
  });

  test("settings and option lists are untouched when everything exists", async () => {
    const a = await seedUser("a");
    actAs(a);
    const before = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    const cats = await testDb.category.count({ where: { userId: a.id } });

    await loadExampleData();

    expect(await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } })).toEqual(
      before,
    );
    expect(await testDb.category.count({ where: { userId: a.id } })).toBe(cats);
  });

  test("loading twice is refused", async () => {
    const a = await seedUser("a");
    actAs(a);
    await loadExampleData();
    const before = await counts(a.id);

    expect(await loadExampleData()).toEqual({ ok: false, message: EXAMPLE_ALREADY_LOADED });
    expect(await counts(a.id)).toEqual(before);
  });

  test("missing categories are created; existing budget targets are skipped", async () => {
    const a = await seedUser("a");
    actAs(a);
    await testDb.category.delete({ where: { id: a.categories.Rent! } });
    await testDb.category.update({
      where: { id: a.categories.Food! },
      data: { name: "food" }, // matched case-insensitively
    });
    await testDb.budget.createMany({
      data: [
        { userId: a.id, scope: "ALL", limit: "50000.00" },
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Food, limit: "9000.00" },
      ],
    });

    const result = await loadExampleData();

    expect(result.ok && result.data.budgets).toBe(4);
    const rent = await testDb.category.findFirstOrThrow({ where: { userId: a.id, name: "Rent" } });
    expect(await testDb.expense.count({ where: { userId: a.id, categoryId: rent.id } })).toBe(4);
    expect(await testDb.category.count({ where: { userId: a.id, name: "Food" } })).toBe(0);
    const all = await testDb.budget.findFirstOrThrow({ where: { userId: a.id, scope: "ALL" } });
    expect(all).toMatchObject({ isDemo: false });
    expect(Number(all.limit)).toBe(50000);
  });

  test("remove deletes only example rows and the example people left without debts", async () => {
    const a = await seedUser("a");
    actAs(a);
    const own = await testDb.expense.create({
      data: {
        userId: a.id,
        amount: "120.00",
        date: new Date("2026-11-01T00:00:00Z"),
        categoryId: a.categories.Food!,
      },
    });
    const ownBudget = await testDb.budget.create({
      data: { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Health, limit: "1000.00" },
    });
    await loadExampleData();
    // The user also records a real debt with Rakib: Rakib must stay.
    const rakib = await testDb.person.findFirstOrThrow({ where: { userId: a.id, name: "Rakib" } });
    await testDb.debt.create({
      data: {
        userId: a.id,
        kind: "LENT",
        personId: rakib.id,
        amount: "100.00",
        date: new Date("2026-11-01T00:00:00Z"),
      },
    });

    const result = await removeExampleData();

    expect(result.ok && result.data).toMatchObject({ budgets: 6, goals: 3, debts: 4 });
    expect(await counts(a.id)).toMatchObject({
      expenses: 1,
      demoExpenses: 0,
      budgets: 1,
      goals: 0,
      goalEntries: 0,
      debts: 1,
      payments: 0,
      people: 1,
    });
    expect(await testDb.expense.findUnique({ where: { id: own.id } })).not.toBeNull();
    expect(await testDb.budget.findUnique({ where: { id: ownBudget.id } })).not.toBeNull();
    expect((await getDashboard(a.id, todayInDhaka())).hasDemo).toBe(false);
  });

  test("remove only touches the signed-in user's example rows", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(a);
    await loadExampleData();
    actAs(b);

    expect(await removeExampleData()).toEqual({
      ok: true,
      data: { expenses: 0, budgets: 0, goals: 0, debts: 0 },
    });
    expect((await counts(a.id)).goals).toBe(3);
  });
});
