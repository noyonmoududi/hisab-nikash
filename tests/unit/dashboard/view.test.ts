import { describe, expect, test } from "vitest";

import {
  averageLine,
  chartDayLabel,
  dashboardHeading,
  leftInBudget,
  paceLine,
  paceText,
  topBudgets,
  welcomeText,
} from "@/features/dashboard/view";
import { formatMoney } from "@/lib/domain/money";

describe("dashboard view (spec 06)", () => {
  test("AT-6.3 last month ৳30,000 over 30 days, day 10, spent ৳12,000 → ৳2,000 more", () => {
    const line = paceLine({
      spent: 12000,
      lastMonthTotal: 30000,
      lastMonthDays: 30,
      today: "2026-09-10",
    });
    expect(line.kind).toBe("more");
    expect(paceText(line)).toBe("৳2,000 more than last month at this point");
  });

  test("pace below last month reads 'less'", () => {
    const line = paceLine({
      spent: 8000,
      lastMonthTotal: 30000,
      lastMonthDays: 30,
      today: "2026-09-10",
    });
    expect(paceText(line)).toBe("৳2,000 less than last month at this point");
  });

  test("no last-month data → 'No data for last month'", () => {
    const line = paceLine({
      spent: 500,
      lastMonthTotal: 0,
      lastMonthDays: 31,
      today: "2026-11-05",
    });
    expect(line).toEqual({ kind: "none", text: "No data for last month" });
  });

  test("AT-6.4 ALL limit ৳45,000, spent ৳49,624 → −৳4,624, negative", () => {
    const left = leftInBudget(45000, 49624);
    expect(left).toEqual({ left: -4624, negative: true });
    expect(formatMoney(left!.left)).toBe("−৳4,624");
  });

  test("left in budget: positive, and null without an ALL budget", () => {
    expect(leftInBudget(45000, 40000)).toEqual({ left: 5000, negative: false });
    expect(leftInBudget(null, 40000)).toBeNull();
  });

  test("average per day: month spent ÷ today's day; day 1 divides by 1", () => {
    expect(averageLine(3000, "2026-11-10")).toBe("Average ৳300 a day this month");
    expect(averageLine(450, "2026-11-01")).toBe("Average ৳450 a day this month");
  });

  test("FR-6.1 heading and subtitle", () => {
    expect(dashboardHeading("2026-11-29", 42)).toEqual({
      title: "November 2026",
      subtitle: "Day 29 of 30 · 42 transactions so far",
    });
    expect(dashboardHeading("2026-02-01", 1).subtitle).toBe("Day 1 of 28 · 1 transaction so far");
  });

  test("FR-6.5 top 6 budgets by % used", () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      id: `b${i}`,
      name: `B${i}`,
      spent: String(i * 100),
      limit: "1000",
    }));
    const top = topBudgets(rows, 80);
    expect(top.map((b) => b.id)).toEqual(["b7", "b6", "b5", "b4", "b3", "b2"]);
    expect(top[0]).toMatchObject({ pct: 70, status: "ok", spent: 700, limit: 1000 });
    expect(topBudgets([{ id: "x", name: "X", spent: "1200", limit: "1000" }], 80)[0]!.status).toBe(
      "over",
    );
  });

  test("FR-6.8 welcome text uses the first name", () => {
    expect(welcomeText("Rahim Uddin")).toMatch(/^Welcome, Rahim! Your account has no entries yet/);
    expect(welcomeText(null)).toMatch(/^Welcome! /);
    expect(welcomeText("  ")).toMatch(/^Welcome! /);
  });

  test("chart day label", () => {
    expect(chartDayLabel("2026-11-29")).toBe("29 Nov");
  });
});
