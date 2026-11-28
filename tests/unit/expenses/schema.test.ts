import { describe, expect, test } from "vitest";

import { expenseInput } from "@/features/expenses/schema";

// Spec 02, Data & API + BR-2.1, BR-2.2. The same schema runs in the form and the actions.

const CAT = "ckv9m2x1c0000abcd1234efgh";
const METHOD = "ckv9m2x1c0001abcd1234efgh";
const valid = { amount: "120", date: "2026-11-29", categoryId: CAT, methodId: METHOD, note: "" };

function messages(input: unknown): Record<string, string[] | undefined> {
  const result = expenseInput.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? {} : result.error.flatten().fieldErrors;
}

describe("expenseInput", () => {
  test("coerces the amount string from the form into a number", () => {
    const parsed = expenseInput.parse(valid);
    expect(parsed.amount).toBe(120);
    expect(parsed.methodId).toBe(METHOD);
  });

  test("BR-2.1 amount must be above zero", () => {
    for (const amount of ["0", "-5", "", "abc"]) {
      expect(messages({ ...valid, amount }).amount).toEqual(["Enter an amount above zero."]);
    }
  });

  test("BR-2.1 amount allows at most 2 decimals", () => {
    expect(expenseInput.parse({ ...valid, amount: "45.5" }).amount).toBe(45.5);
    expect(expenseInput.parse({ ...valid, amount: "0.29" }).amount).toBe(0.29);
    expect(expenseInput.parse({ ...valid, amount: "1.15" }).amount).toBe(1.15);
    expect(messages({ ...valid, amount: "12.345" }).amount).toEqual(["Use at most 2 decimals."]);
  });

  test("amount is capped at 1e10", () => {
    expect(expenseInput.safeParse({ ...valid, amount: "10000000000" }).success).toBe(true);
    expect(expenseInput.safeParse({ ...valid, amount: "10000000001" }).success).toBe(false);
  });

  test("BR-2.2 date is required, YYYY-MM-DD and a real day; future dates allowed", () => {
    expect(messages({ ...valid, date: "" }).date).toEqual(["Pick a date."]);
    expect(messages({ ...valid, date: "29/11/2026" }).date).toEqual(["Pick a date."]);
    expect(messages({ ...valid, date: "2026-02-30" }).date).toEqual(["Pick a date."]);
    expect(expenseInput.safeParse({ ...valid, date: "2030-01-01" }).success).toBe(true);
  });

  test("category is required; method may be null", () => {
    expect(messages({ ...valid, categoryId: "" }).categoryId).toEqual(["Choose a category."]);
    expect(expenseInput.parse({ ...valid, methodId: null }).methodId).toBeNull();
    expect(expenseInput.safeParse({ ...valid, methodId: "not-a-cuid" }).success).toBe(false);
  });

  test("note is trimmed and at most 120 characters", () => {
    expect(expenseInput.parse({ ...valid, note: "  Lunch  " }).note).toBe("Lunch");
    expect(expenseInput.safeParse({ ...valid, note: "x".repeat(121) }).success).toBe(false);
    expect(expenseInput.parse({ ...valid, note: undefined }).note).toBeUndefined();
  });
});
