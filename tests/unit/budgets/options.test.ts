import { describe, expect, test } from "vitest";

import { ALL_VALUE, budgetTargetOptions } from "@/features/budgets/options";
import { budgetInput } from "@/features/budgets/schema";

// Spec 03 FR-3.1, BR-3.1, BR-3.2; AT-3.3.

const categories = [
  { id: "cfood", name: "Food", color: "#111111" },
  { id: "cgroc", name: "Groceries", color: "#222222" },
  { id: "ctrans", name: "Transport", color: "#333333" },
];

describe("budgetTargetOptions", () => {
  test("AT-3.3 Food budgeted → Food not in the list", () => {
    const labels = budgetTargetOptions(categories, [
      { id: "b1", scope: "CATEGORY", categoryId: "cfood" },
    ]).map((o) => o.label);
    expect(labels).toEqual(["All spending", "Groceries", "Transport"]);
  });

  test("an ALL budget hides “All spending”", () => {
    const values = budgetTargetOptions(categories, [
      { id: "b0", scope: "ALL", categoryId: null },
    ]).map((o) => o.value);
    expect(values).not.toContain(ALL_VALUE);
  });

  test("BR-3.2 editing keeps the budget's own category", () => {
    const budgets = [
      { id: "b1", scope: "CATEGORY" as const, categoryId: "cfood" },
      { id: "b2", scope: "CATEGORY" as const, categoryId: "cgroc" },
    ];
    const labels = budgetTargetOptions(categories, budgets, "b1").map((o) => o.label);
    expect(labels).toEqual(["All spending", "Food", "Transport"]);
  });
});

describe("budgetInput", () => {
  const cuid = "ckv9x1q2w0000a1b2c3d4e5f6";

  test("BR-3.1 limit must be above zero", () => {
    expect(budgetInput.safeParse({ scope: "ALL", limit: "0" }).success).toBe(false);
    expect(budgetInput.safeParse({ scope: "ALL", limit: "-5" }).success).toBe(false);
    expect(budgetInput.safeParse({ scope: "ALL", limit: "abc" }).success).toBe(false);
    expect(budgetInput.safeParse({ scope: "ALL", limit: "7000" }).success).toBe(true);
  });

  test("CATEGORY needs a category id; ALL drops any category id", () => {
    expect(budgetInput.safeParse({ scope: "CATEGORY", limit: 100 }).success).toBe(false);
    expect(
      budgetInput.safeParse({ scope: "CATEGORY", categoryId: cuid, limit: 100 }).success,
    ).toBe(true);
    const all = budgetInput.parse({ scope: "ALL", categoryId: cuid, limit: 100 });
    expect(all).toEqual({ scope: "ALL", limit: 100 });
  });

  test("at most 2 decimals", () => {
    expect(budgetInput.safeParse({ scope: "ALL", limit: "10.555" }).success).toBe(false);
    expect(budgetInput.safeParse({ scope: "ALL", limit: "10.55" }).success).toBe(true);
  });
});
