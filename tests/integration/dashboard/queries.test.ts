import { describe, expect, test } from "vitest";

import { CHART_DAYS, getDashboard, RECENT_ROWS } from "@/features/dashboard/queries";
import { leftInBudget, paceLine, paceText } from "@/features/dashboard/view";
import { formatMoney } from "@/lib/domain/money";

import { testDb } from "../../helpers/db";
import { seedUser, type SeededUser } from "../helpers";

// Spec 06 › Formulas, FR-6.1–6.6, FR-6.8, FR-6.9; scoped by userId (hard rule 2).

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function expense(user: SeededUser, amount: string, date: string, category = "Food") {
  await testDb.expense.create({
    data: { userId: user.id, amount, date: day(date), categoryId: user.categories[category]! },
  });
}

describe("getDashboard", () => {
  test("AT-6.3 last month ৳30,000 over 30 days, day 10, spent ৳12,000 → ৳2,000 more", async () => {
    const a = await seedUser("a");
    // September has 30 days; today is 10 October.
    await expense(a, "20000.00", "2026-09-05");
    await expense(a, "10000.00", "2026-09-30");
    await expense(a, "7000.00", "2026-10-01");
    await expense(a, "5000.00", "2026-10-10");

    const d = await getDashboard(a.id, "2026-10-10");

    expect(d.monthSpent).toBe(12000);
    expect(d.lastMonthSpent).toBe(30000);
    expect(d.lastMonthDays).toBe(30);
    const line = paceLine({
      spent: d.monthSpent,
      lastMonthTotal: d.lastMonthSpent,
      lastMonthDays: d.lastMonthDays,
      today: d.today,
    });
    expect(paceText(line)).toBe("৳2,000 more than last month at this point");
  });

  test("AT-6.4 ALL limit ৳45,000, spent ৳49,624 → left −৳4,624", async () => {
    const a = await seedUser("a");
    await testDb.budget.create({ data: { userId: a.id, scope: "ALL", limit: "45000.00" } });
    await expense(a, "18000.00", "2026-11-02", "Rent");
    await expense(a, "31624.00", "2026-11-20");

    const d = await getDashboard(a.id, "2026-11-29");

    expect(d.allLimit).toBe(45000);
    const left = leftInBudget(d.allLimit, d.monthSpent)!;
    expect(left.negative).toBe(true);
    expect(formatMoney(left.left)).toBe("−৳4,624");
  });

  test("Left in budget uses the month's override (BR-3.8)", async () => {
    const a = await seedUser("a");
    const all = await testDb.budget.create({
      data: { userId: a.id, scope: "ALL", limit: "45000.00" },
    });
    await testDb.budgetOverride.create({
      data: { userId: a.id, budgetId: all.id, month: "2026-11", limit: "60000.00" },
    });

    expect((await getDashboard(a.id, "2026-11-29")).allLimit).toBe(60000);
  });

  test("spending adds loan interest; today, 30-day series, count, sums and recent rows", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await expense(a, "250.00", "2026-11-29");
    await expense(a, "100.00", "2026-11-28");
    await expense(a, "999.00", "2026-10-30"); // outside the 30 days
    await expense(b, "777.00", "2026-11-29"); // another user

    // A flat 24-month loan at 11% (total 2,44,000): each payment is part interest (spec 05).
    const person = await testDb.person.create({ data: { userId: a.id, name: "BRAC Bank" } });
    const loan = await testDb.debt.create({
      data: {
        userId: a.id,
        kind: "LOAN",
        personId: person.id,
        amount: "200000.00",
        date: day("2026-06-01"),
        ratePct: "11.00",
        tenureMonths: 24,
        countsInTotals: false,
      },
    });
    await testDb.debtPayment.create({
      data: { userId: a.id, debtId: loan.id, amount: "9321.62", date: day("2026-11-29") },
    });
    const lent = await testDb.debt.create({
      data: {
        userId: a.id,
        kind: "LENT",
        personId: person.id,
        amount: "5000.00",
        date: day("2026-11-01"),
      },
    });
    await testDb.debtPayment.create({
      data: { userId: a.id, debtId: lent.id, amount: "2000.00", date: day("2026-11-10") },
    });
    const goal = await testDb.goal.create({
      data: { userId: a.id, name: "Laptop", target: "110000.00" },
    });
    await testDb.goalEntry.createMany({
      data: [
        { userId: a.id, goalId: goal.id, amount: "15000.00", date: day("2026-11-01") },
        { userId: a.id, goalId: goal.id, amount: "-2000.00", date: day("2026-11-05") },
      ],
    });

    const d = await getDashboard(a.id, "2026-11-29");

    // Interest share of 200,000 at 11% over 24 months, applied to one EMI.
    const interest = d.todaySpent - 250;
    expect(interest).toBeCloseTo(1680.95, 2); // 9,321.62 × 44,000 ÷ 2,44,000
    expect(d.monthSpent).toBeCloseTo(350 + interest, 2);
    expect(d.daily).toHaveLength(CHART_DAYS);
    expect(d.daily[0]!.date).toBe("2026-10-31");
    expect(d.daily.at(-1)).toEqual({ date: "2026-11-29", spent: d.todaySpent });
    expect(d.daily.at(-2)).toEqual({ date: "2026-11-28", spent: 100 });
    // this month's ledger rows: 2 expenses + loan payment + lent + lent_back + 2 goal entries
    expect(d.entryCount).toBe(7);
    expect(d.savings).toEqual({ saved: 13000, goals: 1 });
    expect(d.debts.owedToYou).toBe(3000);
    expect(d.debts.youOwe).toBeGreaterThan(200000);
    expect(d.recent).toHaveLength(RECENT_ROWS);
    expect(d.recent[0]!.date).toBe("2026-11-29");
    expect(d.hasData).toBe(true);
    expect(d.hasDemo).toBe(false);
  });

  test("FR-6.8 empty account: no data, zeros, no budgets", async () => {
    const a = await seedUser("a");
    const d = await getDashboard(a.id, "2026-11-29");
    expect(d).toMatchObject({
      monthSpent: 0,
      lastMonthSpent: 0,
      todaySpent: 0,
      entryCount: 0,
      budgets: [],
      allLimit: null,
      savings: { saved: 0, goals: 0 },
      debts: { owedToYou: 0, youOwe: 0 },
      recent: [],
      hasData: false,
      hasDemo: false,
    });
    expect(d.daily.every((x) => x.spent === 0)).toBe(true);
  });

  test("another user's rows never show up", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await expense(a, "500.00", "2026-11-29");
    await testDb.budget.create({ data: { userId: a.id, scope: "ALL", limit: "1000.00" } });

    const d = await getDashboard(b.id, "2026-11-29");
    expect(d.monthSpent).toBe(0);
    expect(d.recent).toEqual([]);
    expect(d.budgets).toEqual([]);
    expect(d.hasData).toBe(false);
  });
});
