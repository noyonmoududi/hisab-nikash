import { describe, expect, test } from "vitest";

import {
  EXAMPLE_CATEGORIES,
  EXAMPLE_METHODS,
  EXAMPLE_PEOPLE,
  exampleData,
  seededRandom,
} from "@/features/settings/example-data";
import { emi } from "@/lib/domain/debt";

const TODAY = "2026-11-15";

describe("example data (spec 06)", () => {
  test("seeded generator (seed 7) repeats", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first[0]).toBeCloseTo(117649 / 2147483647, 12);
  });

  test("same today → same rows", () => {
    expect(exampleData(TODAY)).toEqual(exampleData(TODAY));
  });

  test("4 months of expenses, none after today", () => {
    const { expenses } = exampleData(TODAY);
    const months = new Set(expenses.map((e) => e.date.slice(0, 7)));
    expect([...months].sort()).toEqual(["2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(expenses.every((e) => e.date <= TODAY)).toBe(true);
    expect(expenses.filter((e) => e.category === "Rent")).toHaveLength(4);
    expect(expenses.find((e) => e.category === "Rent")!.amount).toBe("18000");
    expect(expenses.every((e) => /^\d+$/.test(e.amount) && Number(e.amount) > 0)).toBe(true);
  });

  test("uses only the listed categories and methods", () => {
    const { expenses } = exampleData(TODAY);
    for (const e of expenses) {
      expect(EXAMPLE_CATEGORIES).toContain(e.category);
      expect(EXAMPLE_METHODS).toContain(e.method);
    }
  });

  test("budgets, goals and debts as in the spec", () => {
    const { budgets, goals, debts } = exampleData(TODAY);
    expect(budgets).toEqual([
      { category: "Food", limit: "7000" },
      { category: "Groceries", limit: "8000" },
      { category: "Transport", limit: "3500" },
      { category: "Shopping", limit: "3000" },
      { category: "Entertainment", limit: "2000" },
      { category: null, limit: "45000" },
    ]);
    expect(goals.map((g) => [g.name, g.target])).toEqual([
      ["Emergency fund", "150000"],
      ["New laptop", "110000"],
      ["Eid trip to Cox's Bazar", "30000"],
    ]);
    expect(goals.every((g) => g.deadline > TODAY)).toBe(true);

    const [rakib, sumon, tania, loan] = debts;
    expect(rakib).toMatchObject({ kind: "LENT", person: "Rakib", amount: "5000" });
    expect(rakib!.payments.map((p) => p.amount)).toEqual(["2000"]);
    expect(sumon).toMatchObject({ kind: "LENT", person: "Sumon bhai", amount: "1500" });
    expect(tania).toMatchObject({ kind: "BORROWED", person: "Tania", amount: "3000" });
    expect(loan).toMatchObject({
      kind: "LOAN",
      person: "BRAC Bank",
      amount: "200000",
      ratePct: "11",
      tenureMonths: 24,
      countsInTotals: false,
    });
    expect(loan!.payments).toHaveLength(3);
    expect(loan!.payments[0]!.amount).toBe(emi(200000, 11, 24).toFixed(2));
    expect(debts.map((d) => d.person)).toEqual([...EXAMPLE_PEOPLE]);
    for (const d of debts) {
      expect(d.date <= TODAY).toBe(true);
      expect(d.payments.every((p) => p.date <= TODAY)).toBe(true);
    }
  });

  test("on day 1 the current month only has rows dated today", () => {
    const { expenses } = exampleData("2026-11-01");
    const current = expenses.filter((e) => e.date.startsWith("2026-11"));
    expect(current.every((e) => e.date === "2026-11-01")).toBe(true);
  });
});
