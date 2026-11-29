import { describe, expect, test } from "vitest";

import { goalColor, shortDay } from "@/features/savings/format";

describe("shortDay", () => {
  test("Today, Yesterday, day + month, year outside the current one", () => {
    expect(shortDay("2026-11-29", "2026-11-29")).toBe("Today");
    expect(shortDay("2026-11-28", "2026-11-29")).toBe("Yesterday");
    expect(shortDay("2026-06-30", "2026-11-29")).toBe("30 Jun");
    expect(shortDay("2025-12-31", "2026-01-01")).toBe("Yesterday");
    expect(shortDay("2025-12-01", "2026-01-01")).toBe("1 Dec 2025");
  });
});

describe("goalColor", () => {
  test("follows the prototype's palette order and wraps", () => {
    expect(goalColor(0)).toBe("#0b6b45");
    expect(goalColor(1)).toBe("#1c2b23");
    expect(goalColor(5)).toBe(goalColor(5 + 14));
  });
});
