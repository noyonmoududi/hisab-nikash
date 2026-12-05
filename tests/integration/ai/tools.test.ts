import { describe, expect, test } from "vitest";

import { getAiSnapshot } from "@/lib/ai/snapshot";
import { AI_TOOLS, runAiTool } from "@/lib/ai/tools";

import { testDb } from "../../helpers/db";
import { seedDebt } from "../../helpers/seed";
import { seedUser, type SeededUser } from "../helpers";

// Spec 08 FR-8.8 (snapshot) and the chat tools table; BR-8.2/BR-8.3; task T7.1.
// The chat route tests (AT-8.5, AT-8.6 end to end) are in chat.test.ts.

const TODAY = "2026-12-05";
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function expense(
  u: SeededUser,
  amount: string,
  date: string,
  category = "Food",
  note?: string,
) {
  await testDb.expense.create({
    data: {
      userId: u.id,
      amount,
      date: day(date),
      categoryId: u.categories[category]!,
      methodId: u.methods.bKash ?? null,
      note: note ?? null,
    },
  });
}

async function run(u: SeededUser, name: string, input: unknown = {}) {
  const result = await runAiTool(u.id, TODAY, name, input);
  return { ...result, data: result.isError ? null : JSON.parse(result.content) };
}

describe("getAiSnapshot", () => {
  test("this and last month by category, budgets, goals and open debts; no ids", async () => {
    const a = await seedUser("a");
    await expense(a, "1200.00", "2026-12-01");
    await expense(a, "300.00", "2026-12-05", "Transport");
    await expense(a, "999.00", "2026-12-06"); // after today: not in "this month so far"
    await expense(a, "5000.00", "2026-11-30", "Rent");
    await testDb.budget.create({ data: { userId: a.id, scope: "ALL", limit: "3000.00" } });
    await testDb.goal.create({ data: { userId: a.id, name: "Laptop", target: "80000.00" } });
    await seedDebt(a.id, {
      person: "Rakib",
      amount: "2000.00",
      date: "2026-11-01",
      dueDate: "2026-12-01",
    });

    const s = await getAiSnapshot(a.id, TODAY);

    expect(s).toMatchObject({ today: TODAY, weekday: "Saturday", dayOfMonth: 5, daysInMonth: 31 });
    expect(s.thisMonth).toEqual({
      month: "2026-12",
      spent: 1500,
      loanInterest: 0,
      byCategory: [
        { category: "Food", spent: 1200 },
        { category: "Transport", spent: 300 },
      ],
    });
    expect(s.lastMonth.spent).toBe(5000);
    expect(s.budgets).toEqual([{ name: "All spending", limit: 3000, spent: 2499, usedPct: 83 }]);
    expect(s.goals).toEqual([{ name: "Laptop", target: 80000, saved: 0, deadline: null }]);
    expect(s.openDebts).toMatchObject([
      { kind: "lent", person: "Rakib", remaining: 2000, overdue: true, counted: true },
    ]);
    // BR-8.3: no ids or emails anywhere in what goes to the model.
    const text = JSON.stringify(s);
    expect(text).not.toContain(a.id);
    expect(text).not.toContain(a.email!);
    expect(text).not.toMatch(/"(id|userId|personId|categoryId)"/);
  });
});

describe("chat tools", () => {
  test("definitions: the four spec tools, read-only, no id parameters", () => {
    expect(AI_TOOLS.map((t) => t.name)).toEqual([
      "get_overview",
      "search_transactions",
      "monthly_totals",
      "list_debts",
    ]);
    expect(JSON.stringify(AI_TOOLS)).not.toMatch(/userId|"id"/);
  });

  test("AT-8.6 tools only ever see the session user's rows", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await expense(a, "500.00", "2026-12-02", "Food", "A's biryani");
    await expense(b, "80.00", "2026-12-03", "Food", "B's tea");
    await seedDebt(a.id, { person: "Rakib", amount: "1000.00", date: "2026-11-01" });

    const search = await run(b, "search_transactions", { text: "biryani" });
    expect(search.data).toMatchObject({ count: 0, rows: [] });

    const food = await run(b, "search_transactions", { category: "food" });
    expect(food.data.count).toBe(1);
    expect(food.data.rows).toMatchObject([{ title: "B's tea", amount: 80, category: "Food" }]);

    expect((await run(b, "list_debts")).data).toEqual({ debts: [] });
    expect((await run(b, "get_overview")).data.thisMonth.spent).toBe(80);
    const months = (await run(b, "monthly_totals", { months: 1 })).data.months;
    expect(months).toEqual([
      {
        month: "2026-12",
        spent: 80,
        loanInterest: 0,
        byCategory: [{ category: "Food", spent: 80 }],
      },
    ]);
  });

  test("search_transactions filters, totals and limit", async () => {
    const a = await seedUser("a");
    await expense(a, "100.00", "2026-11-10");
    await expense(a, "200.00", "2026-12-01");
    await expense(a, "300.00", "2026-12-04", "Transport");
    await seedDebt(a.id, { amount: "1000.00", date: "2026-12-02" });

    const dec = await run(a, "search_transactions", {
      from: "2026-12-01",
      to: "2026-12-31",
      limit: 2,
    });
    expect(dec.data.count).toBe(3);
    expect(dec.data.spending).toBe(500);
    expect(dec.data.rows.map((r: { date: string }) => r.date)).toEqual([
      "2026-12-04",
      "2026-12-02",
    ]);

    const lent = await run(a, "search_transactions", { kind: "lent" });
    expect(lent.data).toMatchObject({
      count: 1,
      spending: 0,
      rows: [{ kind: "lent", amount: 1000 }],
    });

    const byMethod = await run(a, "search_transactions", { method: "BKASH" });
    expect(byMethod.data.count).toBe(3);
  });

  test("monthly_totals has every month, oldest first, with loan interest", async () => {
    const a = await seedUser("a");
    await expense(a, "100.00", "2026-10-15");
    const loan = await seedDebt(a.id, {
      kind: "LOAN",
      person: "Bank",
      amount: "10000.00",
      date: "2026-10-01",
      ratePct: "10",
      tenureMonths: 12,
    });
    await testDb.debtPayment.create({
      data: { userId: a.id, debtId: loan.id, amount: "879.16", date: day("2026-11-01") },
    });

    const { months } = (await run(a, "monthly_totals", { months: 3 })).data;

    expect(months.map((m: { month: string }) => m.month)).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(months[0]).toMatchObject({ spent: 100, loanInterest: 0 });
    expect(months[1].loanInterest).toBeGreaterThan(0);
    expect(months[1].spent).toBe(months[1].loanInterest);
    expect(months[2]).toEqual({ month: "2026-12", spent: 0, loanInterest: 0, byCategory: [] });
  });

  test("list_debts has terms, EMI, paid, remaining and payments", async () => {
    const a = await seedUser("a");
    const d = await seedDebt(a.id, {
      kind: "BORROWED",
      person: "Mitu",
      amount: "3000.00",
      date: "2026-11-01",
    });
    await testDb.debtPayment.create({
      data: { userId: a.id, debtId: d.id, amount: "1000.00", date: day("2026-11-20") },
    });

    const { debts } = (await run(a, "list_debts")).data;

    expect(debts).toMatchObject([
      {
        kind: "borrowed",
        person: "Mitu",
        amount: 3000,
        emi: null,
        paid: 1000,
        remaining: 2000,
        settled: false,
        overdue: false,
        payments: [{ date: "2026-11-20", amount: 1000, note: null }],
      },
    ]);
  });

  test("bad input and unknown names come back as tool errors, not throws", async () => {
    const a = await seedUser("a");

    expect(await run(a, "drop_tables")).toMatchObject({ isError: true });
    expect(await run(a, "search_transactions", { limit: 500 })).toMatchObject({ isError: true });
    expect(await run(a, "monthly_totals", { months: 0 })).toMatchObject({ isError: true });
    const unknown = await run(a, "search_transactions", { category: "Yachts" });
    expect(unknown.isError).toBe(true);
    expect(unknown.content).toContain("Unknown category");
    expect(unknown.content).toContain("Food");
  });
});
