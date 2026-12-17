import { describe, expect, test } from "vitest";

import { getAnalytics, TOP_EXPENSES } from "@/features/analytics/queries";
import { LOAN_INTEREST, LOAN_INTEREST_COLOR } from "@/features/analytics/view";

import { testDb } from "../../helpers/db";
import { seedUser, type SeededUser } from "../helpers";

// Spec 07 › Formulas, FR-7.1–7.6; scoped by userId (hard rule 2).

const TODAY = "2026-11-29";
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function expense(
  user: SeededUser,
  amount: string,
  date: string,
  category = "Food",
  method: string | null = "Cash",
) {
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount,
      date: day(date),
      categoryId: user.categories[category]!,
      methodId: method ? user.methods[method]! : null,
    },
  });
}

/** A flat 24-month loan at 11% (total 2,44,000) with one payment on `paidOn`. */
async function loanWithPayment(user: SeededUser, paidOn: string) {
  const person = await testDb.person.create({ data: { userId: user.id, name: "BRAC Bank" } });
  const loan = await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LOAN",
      personId: person.id,
      amount: "200000.00",
      date: day("2026-06-01"),
      ratePct: "11.00",
      tenureMonths: 24,
    },
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: loan.id, amount: "9321.62", date: day(paidOn) },
  });
}

describe("getAnalytics", () => {
  test("tiles, previous period, methods, top 5 and scoping (This month)", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await expense(a, "18000.00", "2026-11-02", "Rent", "Bank");
    await expense(a, "250.00", "2026-11-29", "Food", null);
    await expense(a, "120.00", "2026-11-10");
    await expense(a, "60.00", "2026-11-11", "Transport");
    await expense(a, "40.00", "2026-11-12", "Transport");
    await expense(a, "30.00", "2026-11-13", "Transport");
    await expense(a, "15000.00", "2026-10-05", "Rent"); // previous month
    await expense(b, "99999.00", "2026-11-15"); // another user
    // Lending and savings never count (spec 07 intro).
    const person = await testDb.person.create({ data: { userId: a.id, name: "Rakib" } });
    await testDb.debt.create({
      data: {
        userId: a.id,
        kind: "LENT",
        personId: person.id,
        amount: "5000.00",
        date: day(TODAY),
      },
    });
    const goal = await testDb.goal.create({ data: { userId: a.id, name: "Laptop", target: "1" } });
    await testDb.goalEntry.create({
      data: { userId: a.id, goalId: goal.id, amount: "3000.00", date: day(TODAY) },
    });

    const d = await getAnalytics(a.id, "2026-11", TODAY);

    expect(d.spent).toBe(18500);
    expect(d.expenseCount).toBe(6);
    expect(d.previousSpent).toBe(15000);
    expect(d.biggest).toBe(18000);
    expect(d.days).toBe(29);
    expect(d.categories.map((c) => c.name)).toEqual(["Rent", "Food", "Transport"]);
    expect(d.categories[1]!.amount).toBe(370);
    expect(d.methods).toEqual([
      { name: "Bank", spent: 18000 },
      { name: "Cash", spent: 250 }, // ties by name, "Unspecified" last
      { name: "Unspecified", spent: 250 },
    ]);
    expect(d.top).toHaveLength(TOP_EXPENSES);
    expect(d.top.map((r) => r.amount)).toEqual(["18000.00", "250.00", "120.00", "60.00", "40.00"]);
    expect(d.top.every((r) => r.kind === "expense")).toBe(true);
  });

  test("AT-7.1 6 months → 6 monthly bars; totals cover the whole period", async () => {
    const a = await seedUser("a");
    await expense(a, "1000.00", "2026-06-01");
    await expense(a, "2000.00", "2026-09-15");
    await expense(a, "3000.00", "2026-11-20");
    await expense(a, "500.00", "2026-05-31"); // previous period
    await expense(a, "700.00", "2025-12-01"); // previous period, first day

    const six = await getAnalytics(a.id, "6", TODAY);
    expect(six.monthly.map((m) => m.month)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(six.monthly.map((m) => m.spent)).toEqual([1000, 0, 0, 2000, 0, 3000]);
    expect(six.spent).toBe(6000);
    expect(six.previousSpent).toBe(1200);
    expect(six.days).toBe(182);

    const m0 = await getAnalytics(a.id, "2026-11", TODAY);
    expect(m0.monthly).toHaveLength(6);
    expect(m0.spent).toBe(3000);
  });

  test("AT-7.2 loan payments this month → 'Loan interest' in the categories", async () => {
    const a = await seedUser("a");
    await expense(a, "250.00", "2026-11-29");
    await loanWithPayment(a, "2026-11-10");

    const d = await getAnalytics(a.id, "2026-11", TODAY);

    const slice = d.categories.find((c) => c.name === LOAN_INTEREST)!;
    expect(slice.color).toBe(LOAN_INTEREST_COLOR);
    // 9,321.62 × 44,000 ÷ 2,44,000 (flat interest share)
    expect(slice.amount).toBe(1680.95);
    expect(d.spent).toBeCloseTo(250 + slice.amount, 2);
    expect(d.expenseCount).toBe(1);
    expect(d.monthly.at(-1)!.spent).toBeCloseTo(d.spent, 2);
    // Payment methods count expenses only.
    expect(d.methods).toEqual([{ name: "Cash", spent: 250 }]);
    // Cumulative: interest joins this month's running total on day 10.
    expect(d.cumulative[8]!.current).toBe(0);
    expect(d.cumulative[9]!.current).toBe(slice.amount);
  });

  test("AT-7.3 a changed category colour is what the chart gets", async () => {
    const a = await seedUser("a");
    await expense(a, "100.00", "2026-11-03");
    await testDb.category.update({
      where: { id: a.categories.Food! },
      data: { color: "#123abc" },
    });

    const d = await getAnalytics(a.id, "2026-11", TODAY);
    expect(d.categories).toEqual([
      { key: a.categories.Food!, name: "Food", color: "#123abc", amount: 100 },
    ]);
  });

  test("cumulative: this month vs last month, ALL limit with this month's override", async () => {
    const a = await seedUser("a");
    await expense(a, "100.00", "2026-10-01");
    await expense(a, "50.00", "2026-10-31");
    await expense(a, "30.00", "2026-11-02");
    const all = await testDb.budget.create({
      data: { userId: a.id, scope: "ALL", limit: "45000.00" },
    });
    await testDb.budgetOverride.create({
      data: { userId: a.id, budgetId: all.id, month: "2026-11", limit: "50000.00" },
    });

    const d = await getAnalytics(a.id, "2026-11", TODAY);

    expect(d.cumulative).toHaveLength(31);
    expect(d.cumulative[0]).toEqual({ day: 1, current: 0, previous: 100 });
    expect(d.cumulative[1]).toEqual({ day: 2, current: 30, previous: 100 });
    expect(d.cumulative[28]!.current).toBe(30);
    expect(d.cumulative[29]!.current).toBeNull();
    expect(d.cumulative[30]!.previous).toBe(150);
    expect(d.allLimit).toBe(50000);
    expect(d.focusMonth).toBe("2026-11");

    // A range keeps the cumulative chart on this month.
    const six = await getAnalytics(a.id, "6", TODAY);
    expect(six.focusMonth).toBe("2026-11");
    expect(six.cumulative[1]).toEqual({ day: 2, current: 30, previous: 100 });
  });

  test("a picked past month: whole-month totals; cumulative is that month vs the one before", async () => {
    const a = await seedUser("a");
    await expense(a, "40.00", "2026-08-31"); // the month before
    await expense(a, "100.00", "2026-09-01");
    await expense(a, "60.00", "2026-09-30");
    await expense(a, "999.00", "2026-10-01"); // after the picked month: not counted
    const all = await testDb.budget.create({
      data: { userId: a.id, scope: "ALL", limit: "45000.00" },
    });
    await testDb.budgetOverride.create({
      data: { userId: a.id, budgetId: all.id, month: "2026-09", limit: "30000.00" },
    });

    const d = await getAnalytics(a.id, "2026-09", TODAY);

    expect(d.range).toMatchObject({
      from: "2026-09-01",
      to: "2026-09-30",
      label: "September 2026",
    });
    expect(d.spent).toBe(160);
    expect(d.expenseCount).toBe(2);
    expect(d.previousSpent).toBe(40);
    expect(d.days).toBe(30);
    expect(d.monthly.at(-1)).toEqual({ month: "2026-09", spent: 160 });
    expect(d.monthly).toHaveLength(6);
    expect(d.focusMonth).toBe("2026-09");
    // September (30 days) vs August (31 days): the whole month is drawn, no "after today" gap.
    expect(d.cumulative).toHaveLength(31);
    expect(d.cumulative[0]).toEqual({ day: 1, current: 100, previous: 0 });
    expect(d.cumulative[29]).toEqual({ day: 30, current: 160, previous: 0 });
    expect(d.cumulative[30]).toEqual({ day: 31, current: null, previous: 40 });
    expect(d.allLimit).toBe(30000);
  });

  test("no expenses → empty breakdowns and '—' values", async () => {
    const a = await seedUser("a");
    const d = await getAnalytics(a.id, "2026-10", TODAY);
    expect(d.spent).toBe(0);
    expect(d.biggest).toBeNull();
    expect(d.categories).toEqual([]);
    expect(d.methods).toEqual([]);
    expect(d.top).toEqual([]);
    expect(d.allLimit).toBeNull();
    expect(d.days).toBe(31);
    expect(d.monthly.at(-1)!.month).toBe("2026-10");
  });
});
