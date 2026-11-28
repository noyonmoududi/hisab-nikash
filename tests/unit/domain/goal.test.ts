import { describe, expect, test } from "vitest";

import { isDeadlinePassed, neededPerMonth, stillToSave } from "@/lib/domain/goal";

const TODAY = "2026-11-28";

describe("stillToSave", () => {
  test("max(0, target − saved)", () => {
    expect(stillToSave(110000, 40000)).toBe(70000);
    expect(stillToSave(30000, 35000)).toBe(0);
  });
});

describe("neededPerMonth", () => {
  test("ceil(left ÷ (days to deadline ÷ 30.4))", () => {
    // 2026-11-28 → 2027-05-28 is 181 days → 5.954 months → 70,000 / 5.954 = 11,756.9 → 11,757
    expect(
      neededPerMonth({ target: 110000, saved: 40000, deadline: "2027-05-28", today: TODAY }),
    ).toBe(11757);
  });

  test("deadline under a month away divides by 1", () => {
    expect(
      neededPerMonth({ target: 30000, saved: 10000, deadline: "2026-12-10", today: TODAY }),
    ).toBe(20000);
  });

  test("null when reached, no deadline, or deadline passed", () => {
    expect(
      neededPerMonth({ target: 30000, saved: 30000, deadline: "2027-01-01", today: TODAY }),
    ).toBeNull();
    expect(neededPerMonth({ target: 30000, saved: 0, deadline: null, today: TODAY })).toBeNull();
    expect(
      neededPerMonth({ target: 30000, saved: 0, deadline: "2026-11-27", today: TODAY }),
    ).toBeNull();
  });
});

describe("isDeadlinePassed", () => {
  test("BR-4.5 passed deadline with money left", () => {
    expect(isDeadlinePassed(30000, 10000, "2026-11-27", TODAY)).toBe(true);
    expect(isDeadlinePassed(30000, 30000, "2026-11-27", TODAY)).toBe(false);
    expect(isDeadlinePassed(30000, 10000, TODAY, TODAY)).toBe(false);
    expect(isDeadlinePassed(30000, 10000, null, TODAY)).toBe(false);
  });
});
