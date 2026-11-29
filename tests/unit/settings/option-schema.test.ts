import { describe, expect, test } from "vitest";

import {
  categoryName,
  colorInput,
  createCategoryInput,
  deleteOptionInput,
  methodName,
  personName,
} from "@/features/settings/schema";

// Spec 09 › Option lists (FR-9.4) and the Validation row.

const CUID = "ckv9f1x2a0000abcd1234efgh";

describe("option names", () => {
  test("trimmed with inner spaces collapsed", () => {
    expect(categoryName.parse("  Food   &  Dining ")).toBe("Food & Dining");
    expect(methodName.parse(" bKash ")).toBe("bKash");
    expect(personName.parse(" Rakib \t Hasan ")).toBe("Rakib Hasan");
  });

  test("1–30 characters for categories and methods, 60 for people", () => {
    expect(categoryName.safeParse("   ").success).toBe(false);
    expect(categoryName.safeParse("x".repeat(30)).success).toBe(true);
    expect(categoryName.safeParse("x".repeat(31)).success).toBe(false);
    expect(methodName.safeParse("x".repeat(31)).success).toBe(false);
    expect(personName.safeParse("x".repeat(60)).success).toBe(true);
    expect(personName.safeParse("x".repeat(61)).success).toBe(false);
  });

  test("FR-9.4 'Loan interest' and 'All spending' are reserved, case-insensitively", () => {
    const loan = categoryName.safeParse("loan  INTEREST");
    expect(loan.success).toBe(false);
    expect(loan.error?.issues[0]?.message).toBe("“loan INTEREST” already exists");
    expect(categoryName.safeParse("All spending").success).toBe(false);
    // Only categories: a method or person may use these words.
    expect(methodName.safeParse("All spending").success).toBe(true);
  });
});

describe("colorInput", () => {
  test("accepts #RRGGBB, stores lower case", () => {
    expect(colorInput.parse("#2F7FB5")).toBe("#2f7fb5");
    expect(colorInput.safeParse("#fff").success).toBe(false);
    expect(colorInput.safeParse("red").success).toBe(false);
  });
});

describe("inputs", () => {
  test("reject unknown keys such as a smuggled userId", () => {
    expect(
      createCategoryInput.safeParse({ name: "Pets", color: "#123456", userId: CUID }).success,
    ).toBe(false);
  });

  test("deleteOptionInput: moveToId is optional and must be an id", () => {
    expect(deleteOptionInput.parse({ id: CUID })).toEqual({ id: CUID });
    expect(deleteOptionInput.safeParse({ id: CUID, moveToId: "x" }).success).toBe(false);
  });
});
