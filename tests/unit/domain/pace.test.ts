import { describe, expect, test } from "vitest";

import { formatMoney } from "@/lib/domain/money";
import { averagePerDay, pace } from "@/lib/domain/pace";

describe("pace", () => {
  test("AT-6.3 last month ৳30,000 over 30 days, day 10, spent ৳12,000 → ৳2,000 more", () => {
    const p = pace({ spent: 12000, lastMonthTotal: 30000, lastMonthDays: 30, today: 10 });
    expect(p).toBe(2000);
    expect(formatMoney(Math.abs(p!))).toBe("৳2,000");
  });

  test("negative when spending less than last month's pace", () => {
    expect(pace({ spent: 5000, lastMonthTotal: 31000, lastMonthDays: 31, today: 10 })).toBe(-5000);
  });

  test("no last-month data → null", () => {
    expect(pace({ spent: 5000, lastMonthTotal: null, lastMonthDays: 31, today: 10 })).toBeNull();
    expect(pace({ spent: 5000, lastMonthTotal: 0, lastMonthDays: 31, today: 10 })).toBeNull();
  });
});

describe("averagePerDay", () => {
  test("month spent ÷ today's day; day 1 divides by 1", () => {
    expect(averagePerDay(12000, 10)).toBe(1200);
    expect(averagePerDay(750, 1)).toBe(750);
    expect(averagePerDay(1000, 3)).toBe(333.33);
  });
});
