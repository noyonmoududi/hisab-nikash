import { describe, expect, test } from "vitest";

import {
  addDays,
  dayOfMonth,
  daysBetween,
  daysInMonth,
  startOfPreviousMonth,
  todayInDhaka,
} from "@/lib/domain/dates";

describe("todayInDhaka", () => {
  test("uses Asia/Dhaka (UTC+6), not UTC", () => {
    // 2026-11-28 19:30 UTC is already 2026-11-29 01:30 in Dhaka.
    expect(todayInDhaka(new Date("2026-11-28T19:30:00Z"))).toBe("2026-11-29");
    // 2026-11-28 17:59 UTC is still 23:59 on the 28th in Dhaka.
    expect(todayInDhaka(new Date("2026-11-28T17:59:00Z"))).toBe("2026-11-28");
  });

  test("returns YYYY-MM-DD", () => {
    expect(todayInDhaka()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("calendar helpers", () => {
  test("dayOfMonth and daysInMonth", () => {
    expect(dayOfMonth("2026-11-09")).toBe(9);
    expect(daysInMonth("2026-11-15")).toBe(30);
    expect(daysInMonth("2026-02-01")).toBe(28);
    expect(daysInMonth("2028-02-10")).toBe(29);
  });

  test("startOfPreviousMonth crosses years", () => {
    expect(startOfPreviousMonth("2026-03-31")).toBe("2026-02-01");
    expect(startOfPreviousMonth("2026-01-15")).toBe("2025-12-01");
  });

  test("daysBetween", () => {
    expect(daysBetween("2026-11-28", "2026-12-28")).toBe(30);
    expect(daysBetween("2026-11-28", "2026-11-27")).toBe(-1);
  });

  test("rejects malformed dates", () => {
    expect(() => dayOfMonth("28/11/2026")).toThrow();
  });
});

describe("addDays", () => {
  test("crosses month, year and leap-day boundaries", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-29", -6)).toBe("2026-11-23");
    expect(addDays("2026-11-29", 0)).toBe("2026-11-29");
  });
});
