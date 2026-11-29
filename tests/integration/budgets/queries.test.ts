import { describe, expect, test } from "vitest";

import { getBudgetProgress, listBudgetMonths, resolveMonth } from "@/features/budgets/queries";

import { testDb } from "../../helpers/db";
import { seedUser, type SeededUser } from "../helpers";

// Spec 03 Formulas ("Spent"), FR-3.3, edge cases; scoped by userId (hard rule 2).

async function expense(user: SeededUser, category: string, amount: string, date: string) {
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount,
      date: new Date(`${date}T00:00:00Z`),
      categoryId: user.categories[category]!,
    },
  });
}

describe("getBudgetProgress", () => {
  test("sums each category's expenses in the month; ALL sums every expense in the month", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await testDb.budget.createMany({
      data: [
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Food, limit: "7000.00" },
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Transport, limit: "3500.00" },
        { userId: a.id, scope: "ALL", limit: "45000.00" },
      ],
    });
    await expense(a, "Food", "5000.00", "2026-11-01");
    await expense(a, "Food", "600.50", "2026-11-30");
    await expense(a, "Rent", "18000.00", "2026-11-02");
    await expense(a, "Food", "999.00", "2026-10-31"); // previous month
    await expense(a, "Food", "999.00", "2026-12-01"); // next month
    await expense(b, "Food", "777.00", "2026-11-15"); // another user

    const rows = await getBudgetProgress(a.id, "2026-11");

    expect(rows.map((r) => [r.name, r.scope, Number(r.limit), Number(r.spent)])).toEqual([
      ["All spending", "ALL", 45000, 23600.5],
      ["Food", "CATEGORY", 7000, 5600.5],
      ["Transport", "CATEGORY", 3500, 0],
    ]);
  });

  test("another user's budgets are never returned", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await testDb.budget.create({ data: { userId: a.id, scope: "ALL", limit: "1.00" } });

    expect(await getBudgetProgress(b.id, "2026-11")).toEqual([]);
  });
});

describe("listBudgetMonths / resolveMonth", () => {
  test("FR-3.3 months with expenses, the current one and the next 3, newest first", async () => {
    const a = await seedUser("a");
    await expense(a, "Food", "1.00", "2026-08-03");
    await expense(a, "Food", "1.00", "2026-08-20");
    await expense(a, "Food", "1.00", "2026-10-01");
    await expense(a, "Food", "1.00", "2027-06-01"); // future-dated expense far ahead

    expect(await listBudgetMonths(a.id, "2026-11-29")).toEqual([
      "2027-06",
      "2027-02",
      "2027-01",
      "2026-12",
      "2026-11",
      "2026-10",
      "2026-08",
    ]);
  });

  test("a month without data, a malformed one, or one too far ahead falls back to the current month", () => {
    const months = ["2027-02", "2027-01", "2026-12", "2026-11", "2026-10"];
    expect(resolveMonth("2026-10", months, "2026-11-29")).toBe("2026-10");
    expect(resolveMonth("2027-02", months, "2026-11-29")).toBe("2027-02");
    expect(resolveMonth("2027-03", months, "2026-11-29")).toBe("2026-11");
    expect(resolveMonth("2026-09", months, "2026-11-29")).toBe("2026-11");
    expect(resolveMonth("nope", months, "2026-11-29")).toBe("2026-11");
    expect(resolveMonth(undefined, months, "2026-11-29")).toBe("2026-11");
  });
});
