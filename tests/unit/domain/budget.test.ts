import { describe, expect, test } from "vitest";

import {
  addMonths,
  budgetStatus,
  isEditableMonth,
  upcomingMonths,
  budgetTotals,
  isMonthKey,
  monthBounds,
  perDayLeft,
  projection,
} from "@/lib/domain/budget";
import { formatMoney } from "@/lib/domain/money";

// Spec 03 Formulas, BR-3.3, BR-3.4; AT-3.1, AT-3.2, AT-3.4, AT-3.5.

describe("budgetStatus", () => {
  test("AT-3.1 Food limit ৳7,000, spent ৳5,600 → 80% used, amber (alertPct 80)", () => {
    expect(budgetStatus(5600, 7000, 80)).toEqual({ pct: 80, status: "warn", left: 1400 });
  });

  test("AT-3.2 Food spent ৳7,500 → over, “Over by ৳500”", () => {
    const s = budgetStatus(7500, 7000, 80);
    expect(s.status).toBe("over");
    expect(s.left).toBe(-500);
    expect(formatMoney(-s.left)).toBe("৳500");
  });

  test("AT-3.5 alertPct 90: an 85% card is green", () => {
    expect(budgetStatus(850, 1000, 90).status).toBe("ok");
  });

  test("BR-3.3 boundaries: alertPct exactly → amber, 100% → amber, just above → over", () => {
    expect(budgetStatus(799.99, 1000, 80).status).toBe("ok");
    expect(budgetStatus(800, 1000, 80).status).toBe("warn");
    expect(budgetStatus(1000, 1000, 80).status).toBe("warn");
    expect(budgetStatus(1000.01, 1000, 80).status).toBe("over");
  });

  test("nothing spent → 0%, green, full limit left", () => {
    expect(budgetStatus(0, 3500, 80)).toEqual({ pct: 0, status: "ok", left: 3500 });
  });
});

describe("projection", () => {
  test("AT-3.4 day 10 of 30, spent ৳2,000 → ৳6,000", () => {
    expect(projection(2000, "2026-11-10")).toBe(6000);
  });

  test("day 1 divides by 1; last day equals spent", () => {
    expect(projection(300, "2026-02-01")).toBe(8400);
    expect(projection(4500, "2026-11-30")).toBe(4500);
  });
});

describe("perDayLeft", () => {
  test("(total limit − total spent) ÷ (days in month − today + 1)", () => {
    // 30-day month, day 10 → 21 days including today.
    expect(perDayLeft(10500, 6300, "2026-11-10")).toEqual({ amount: 200, days: 21 });
    expect(perDayLeft(1000, 0, "2026-11-30")).toEqual({ amount: 1000, days: 1 });
  });

  test("already over → 0 per day", () => {
    expect(perDayLeft(1000, 1500, "2026-11-10")).toEqual({ amount: 0, days: 21 });
  });
});

describe("budgetTotals", () => {
  const rows = [
    { scope: "ALL" as const, limit: 45000, spent: 49624 },
    { scope: "CATEGORY" as const, limit: 7000, spent: 7500 },
    { scope: "CATEGORY" as const, limit: 3500, spent: 1400 },
  ];

  test("BR-3.4 Budgeted and Left exclude the ALL budget; Over budget counts every card", () => {
    expect(budgetTotals(rows)).toEqual({
      budgeted: 10500,
      spent: 8900,
      pctUsed: 85,
      left: 1600,
      overCount: 2,
    });
  });

  test("AT-3.2 one category over → Over budget = 1", () => {
    expect(budgetTotals([rows[1]!, rows[2]!]).overCount).toBe(1);
  });

  test("no category budgets → % used is null", () => {
    expect(budgetTotals([rows[0]!])).toMatchObject({ budgeted: 0, pctUsed: null, left: 0 });
  });
});

describe("months", () => {
  test("isMonthKey accepts YYYY-MM with a real month only", () => {
    expect(isMonthKey("2026-11")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
  });

  test("addMonths crosses year ends", () => {
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  test("AT-3.8 today 2026-11-29 → upcoming December 2026 – February 2027", () => {
    expect(upcomingMonths("2026-11-29")).toEqual(["2026-12", "2027-01", "2027-02"]);
  });

  test("AT-3.8 BR-3.6 overrides only for the current month and the next 3", () => {
    expect(isEditableMonth("2026-11", "2026-11-29")).toBe(true);
    expect(isEditableMonth("2027-02", "2026-11-29")).toBe(true);
    expect(isEditableMonth("2027-03", "2026-11-29")).toBe(false);
    expect(isEditableMonth("2026-10", "2026-11-29")).toBe(false);
    expect(isEditableMonth("bad", "2026-11-29")).toBe(false);
  });

  test("monthBounds gives the first day and the first day of the next month", () => {
    expect(monthBounds("2026-11")).toEqual({ from: "2026-11-01", to: "2026-12-01" });
    expect(monthBounds("2026-12")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  });
});
