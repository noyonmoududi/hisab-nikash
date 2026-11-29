import { describe, expect, test } from "vitest";

import {
  addRunningInterest,
  categoryColor,
  categorySlices,
  chartMonths,
  cumulativeSeries,
  inclusiveDays,
  LOAN_INTEREST,
  LOAN_INTEREST_COLOR,
  parsePeriod,
  periodRange,
  sharePct,
  UNKNOWN_COLOR,
  vsPrevious,
} from "@/features/analytics/view";

// Spec 07 › Periods, Formulas, FR-7.2–7.4.

const TODAY = "2026-11-29";

describe("parsePeriod", () => {
  test.each(["m0", "m1", "3", "6", "12"])("%s is kept", (p) => expect(parsePeriod(p)).toBe(p));
  test.each([undefined, "", "9", "M0", ["6"]])("%j falls back to m0", (p) =>
    expect(parsePeriod(p)).toBe("m0"),
  );
});

describe("periodRange", () => {
  test("This month: 1st → today, compared with the whole previous month", () => {
    expect(periodRange("m0", TODAY)).toEqual({
      from: "2026-11-01",
      to: TODAY,
      months: ["2026-11"],
      previous: { from: "2026-10-01", to: "2026-10-31" },
      label: "November 2026",
    });
  });

  test("Last month: the whole month, compared with the month before", () => {
    const r = periodRange("m1", "2026-03-15");
    expect(r).toMatchObject({
      from: "2026-02-01",
      to: "2026-02-28",
      months: ["2026-02"],
      previous: { from: "2026-01-01", to: "2026-01-31" },
      label: "February 2026",
    });
  });

  test("6 months: 1st of the month 5 months ago → today, vs the 6 months before", () => {
    const r = periodRange("6", TODAY);
    expect(r.from).toBe("2026-06-01");
    expect(r.to).toBe(TODAY);
    expect(r.months).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(r.previous).toEqual({ from: "2025-12-01", to: "2026-05-31" });
    expect(r.label).toBe("Jun 2026 – Nov 2026");
  });

  test("3 and 12 months cross the year boundary", () => {
    expect(periodRange("3", "2026-01-10")).toMatchObject({
      from: "2025-11-01",
      previous: { from: "2025-08-01", to: "2025-10-31" },
    });
    expect(periodRange("12", TODAY)).toMatchObject({
      from: "2025-12-01",
      previous: { from: "2024-12-01", to: "2025-11-30" },
    });
    expect(periodRange("12", TODAY).months).toHaveLength(12);
  });
});

describe("chartMonths (FR-7.2: at least 6 bars)", () => {
  test("AT-7.1 6 months → 6 bars, latest last", () => {
    const m = chartMonths(periodRange("6", TODAY));
    expect(m).toHaveLength(6);
    expect(m.at(-1)).toBe("2026-11");
  });
  test("shorter periods show the 6 months ending with their last month", () => {
    expect(chartMonths(periodRange("m0", TODAY))).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(chartMonths(periodRange("m1", TODAY)).at(-1)).toBe("2026-10");
    expect(chartMonths(periodRange("3", TODAY))).toHaveLength(6);
  });
  test("12 months → 12 bars", () => {
    expect(chartMonths(periodRange("12", TODAY))).toHaveLength(12);
  });
});

describe("Formulas", () => {
  test("average per day uses inclusive days", () => {
    expect(inclusiveDays({ from: "2026-11-01", to: "2026-11-29" })).toBe(29);
    expect(inclusiveDays({ from: "2026-11-01", to: "2026-11-01" })).toBe(1);
  });

  test("vs previous: rounded %, null when previous = 0", () => {
    expect(vsPrevious(12000, 10000)).toBe(20);
    expect(vsPrevious(9000, 10000)).toBe(-10);
    expect(vsPrevious(10001, 30000)).toBe(-67);
    expect(vsPrevious(500, 0)).toBeNull();
  });

  test("share %", () => {
    expect(sharePct(250, 1000)).toBe(25);
    expect(sharePct(1, 0)).toBe(0);
  });

  test("category colour: DB colour, else grey", () => {
    expect(categoryColor("#2f7fb5")).toBe("#2f7fb5");
    expect(categoryColor(null)).toBe(UNKNOWN_COLOR);
    expect(categoryColor("red")).toBe(UNKNOWN_COLOR);
  });
});

describe("categorySlices (FR-7.3)", () => {
  const rows = [
    { id: "a", name: "Food", color: "#0b6b45", amount: 300 },
    { id: "b", name: "Rent", color: "#1c2b23", amount: 18000 },
  ];

  test("AT-7.2 loan interest > 0 adds a 'Loan interest' slice in #a33b5c, sorted by amount", () => {
    const s = categorySlices(rows, 500);
    expect(s.map((x) => x.name)).toEqual(["Rent", LOAN_INTEREST, "Food"]);
    expect(s[1]!.color).toBe(LOAN_INTEREST_COLOR);
  });

  test("no interest → no slice", () => {
    expect(categorySlices(rows, 0).map((x) => x.name)).toEqual(["Rent", "Food"]);
  });

  test("AT-7.3 uses the category's current colour", () => {
    const s = categorySlices([{ id: "a", name: "Food", color: "#123456", amount: 1 }], 0);
    expect(s[0]!.color).toBe("#123456");
  });
});

describe("cumulativeSeries (FR-7.4)", () => {
  test("x = 1…max days; this month stops at today; gaps for shorter months", () => {
    const running = new Map<string, number>([
      ["2026-02-01", 100],
      ["2026-02-28", 900],
      ["2026-03-01", 50],
      ["2026-03-02", 80],
    ]);
    const s = cumulativeSeries(running, "2026-03-02");
    expect(s).toHaveLength(31);
    expect(s[0]).toEqual({ day: 1, current: 50, previous: 100 });
    expect(s[1]).toEqual({ day: 2, current: 80, previous: 0 });
    expect(s[2]!.current).toBeNull();
    expect(s[27]!.previous).toBe(900);
    expect(s[28]!.previous).toBeNull(); // February has no 29th
  });

  test("addRunningInterest adds interest cumulatively within each month", () => {
    const running = new Map([
      ["2026-10-31", 1000],
      ["2026-11-01", 0],
      ["2026-11-02", 100],
    ]);
    const interest = new Map([
      ["2026-10-31", 50],
      ["2026-11-01", 20],
    ]);
    expect([...addRunningInterest(running, interest)]).toEqual([
      ["2026-10-31", 1050],
      ["2026-11-01", 20],
      ["2026-11-02", 120],
    ]);
  });
});
