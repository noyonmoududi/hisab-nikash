import { describe, expect, test } from "vitest";

import {
  normaliseSuggestions,
  roundLimit,
  suggestBudgets,
  suggestBudgetsSchema,
  type SuggestionContext,
} from "@/features/ai/budget-suggestions";

// Spec 08 FR-8.12; task T7.3. The model's `suggest_budgets` reply mapped onto the user's lists.

const ctx: SuggestionContext = {
  categories: [
    { id: "c-food", name: "Food" },
    { id: "c-transport", name: "Transport" },
    { id: "c-shopping", name: "Shopping" },
  ],
  budgets: [
    { scope: "ALL", categoryId: null, limit: "45000.00" },
    { scope: "CATEGORY", categoryId: "c-food", limit: "7000.00" },
  ],
};

const item = (category: string, limit: number, reason = "Because.") => ({
  category,
  limit,
  reason,
});

describe("roundLimit", () => {
  test("FR-8.12 rounds to the nearest ৳500, never below ৳500", () => {
    expect(roundLimit(7240)).toBe(7000);
    expect(roundLimit(7250)).toBe(7500);
    expect(roundLimit(42_760)).toBe(43_000);
    expect(roundLimit(120)).toBe(500);
  });
});

describe("normaliseSuggestions", () => {
  test("FR-8.12 maps names onto the user's categories, with the current limit and All spending first", () => {
    const out = normaliseSuggestions(
      suggestBudgets.parse({
        budgets: [
          item("food", 6600, "Food ran ৳7,400 a month."),
          item("All spending", 41_800),
          item("Transport", 3000),
        ],
      }),
      ctx,
    );

    expect(out).toEqual([
      {
        scope: "ALL",
        categoryId: null,
        name: "All spending",
        limit: 42_000,
        reason: "Because.",
        currentLimit: "45000.00",
      },
      {
        scope: "CATEGORY",
        categoryId: "c-food",
        name: "Food",
        limit: 6500,
        reason: "Food ran ৳7,400 a month.",
        currentLimit: "7000.00",
      },
      {
        scope: "CATEGORY",
        categoryId: "c-transport",
        name: "Transport",
        limit: 3000,
        reason: "Because.",
        currentLimit: null,
      },
    ]);
  });

  test("FR-8.12 drops unknown categories, non-positive limits, repeats and malformed items", () => {
    const out = normaliseSuggestions(
      suggestBudgets.parse({
        budgets: [
          item("Pets", 2000),
          item("Food", 0),
          item("Shopping", -100),
          { category: "Transport" }, // no limit
          item("Food", 5000),
          item("FOOD", 9000),
        ],
      }),
      ctx,
    );
    expect(out.map((s) => [s.name, s.limit])).toEqual([["Food", 5000]]);
  });

  test("FR-8.12 keeps at most 8 suggestions", () => {
    const many: SuggestionContext = {
      categories: Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `Cat ${i}` })),
      budgets: [],
    };
    const out = normaliseSuggestions(
      { budgets: many.categories.map((c) => item(c.name, 1000)) },
      many,
    );
    expect(out).toHaveLength(8);
  });

  test("a reply without a budgets array fails validation (BR-8.1)", () => {
    expect(suggestBudgets.safeParse({ items: [] }).success).toBe(false);
  });
});

test("FR-8.12 schema limits category to the allowed names", () => {
  const schema = suggestBudgetsSchema(["All spending", "Food"]) as {
    properties: { budgets: { items: { properties: { category: { enum: string[] } } } } };
  };
  expect(schema.properties.budgets.items.properties.category.enum).toEqual([
    "All spending",
    "Food",
  ]);
});
