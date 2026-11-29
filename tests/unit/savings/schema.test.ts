import { describe, expect, test } from "vitest";

import { createGoalInput, goalEntryInput, goalInput } from "@/features/savings/schema";

// Spec 04 BR-4.1 and the form's blank-field handling.

const CUID = "ckxxxxxxxxxxxxxxxxxxxxxxx";

describe("goal schemas", () => {
  test("blank deadline and opening amount mean not given; openingIsPre defaults to ticked", () => {
    expect(
      createGoalInput.parse({ name: " Fund ", target: "1000", deadline: "", openingAmount: "" }),
    ).toEqual({
      name: "Fund",
      target: 1000,
      deadline: undefined,
      openingAmount: undefined,
      openingIsPre: true,
    });
  });

  test("BR-4.1 name required, target > 0, at most 2 decimals, real dates", () => {
    const r = goalInput.safeParse({ name: "", target: "-1", deadline: "2026-02-30" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.flatten().fieldErrors).toEqual({
        name: ["Give the goal a name."],
        target: ["Enter a target above zero."],
        deadline: ["Pick a date."],
      });
    }
    expect(goalInput.safeParse({ name: "a", target: "10.005" }).success).toBe(false);
  });

  test("BR-4.1 entry amount > 0 and a valid direction", () => {
    const ok = { goalId: CUID, direction: "out", amount: "50", date: "2026-11-29", methodId: null };
    expect(goalEntryInput.parse(ok)).toMatchObject({ amount: 50, direction: "out" });
    const bad = goalEntryInput.safeParse({ ...ok, amount: "0", direction: "sideways" });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.error.flatten().fieldErrors.amount).toEqual(["Enter an amount above zero."]);
    }
  });
});
