import { describe, expect, test } from "vitest";

import { addDays } from "@/lib/domain/dates";
import {
  goalProgress,
  isDeadlinePassed,
  monthlyAverage,
  neededPerMonth,
  savingsTotals,
  stillToSave,
} from "@/lib/domain/goal";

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

test("AT-4.3 target ৳80,000, saved ৳30,000, deadline in 152 days → ৳10,000 per month", () => {
  expect(
    neededPerMonth({ target: 80000, saved: 30000, deadline: addDays(TODAY, 152), today: TODAY }),
  ).toBe(10000);
});

describe("goalProgress", () => {
  test("percentage capped at 100; reached at or above the target", () => {
    expect(goalProgress(60000, 30000)).toEqual({ pct: 50, reached: false });
    expect(goalProgress(60000, 60000)).toEqual({ pct: 100, reached: true });
    expect(goalProgress(60000, 90000)).toEqual({ pct: 100, reached: true });
    expect(goalProgress(60000, -10)).toEqual({ pct: 0, reached: false });
  });
});

describe("savingsTotals", () => {
  test("FR-4.7 saved, % of all targets and goals reached", () => {
    expect(
      savingsTotals([
        { target: 100000, saved: 25000 },
        { target: 20000, saved: 20000 },
      ]),
    ).toEqual({ saved: 45000, target: 120000, pctOfTarget: 38, reached: 1, count: 2 });
  });

  test("no goals → no percentage", () => {
    expect(savingsTotals([])).toEqual({
      saved: 0,
      target: 0,
      pctOfTarget: null,
      reached: 0,
      count: 0,
    });
  });
});

describe("monthlyAverage", () => {
  test("mean of the monthly nets, negatives included", () => {
    expect(monthlyAverage([0, 0, 3000, -1000, 2000, 2000])).toBe(1000);
    expect(monthlyAverage([])).toBe(0);
  });
});
