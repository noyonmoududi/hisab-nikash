import { describe, expect, test } from "vitest";

import { FOOTER_NAV, MAIN_NAV, NAV_ITEMS, isNavActive, withAi } from "@/components/shell/nav-items";

describe("app shell navigation (T1.2)", () => {
  test("lists every (app) route once, in rail order", () => {
    expect(NAV_ITEMS.map((i) => i.href)).toEqual([
      "/dashboard",
      "/transactions",
      "/budgets",
      "/savings",
      "/debts",
      "/analytics",
      "/assistant",
      "/settings",
    ]);
  });

  test("main sections feed the mobile bottom nav; Settings is pinned to the footer", () => {
    expect(MAIN_NAV).toHaveLength(7);
    expect(MAIN_NAV.some((i) => i.href === "/settings")).toBe(false);
    expect(FOOTER_NAV.map((i) => i.href)).toEqual(["/settings"]);
  });

  test("BR-8.5 AI off hides the AI assistant entry only", () => {
    expect(withAi(MAIN_NAV, true)).toEqual(MAIN_NAV);
    expect(withAi(MAIN_NAV, false).map((i) => i.href)).toEqual([
      "/dashboard",
      "/transactions",
      "/budgets",
      "/savings",
      "/debts",
      "/analytics",
    ]);
    expect(withAi(FOOTER_NAV, false)).toEqual(FOOTER_NAV);
  });

  test("marks a route active on its own path and nested paths only", () => {
    expect(isNavActive("/transactions", "/transactions")).toBe(true);
    expect(isNavActive("/transactions/abc", "/transactions")).toBe(true);
    expect(isNavActive("/transactions-old", "/transactions")).toBe(false);
    expect(isNavActive("/dashboard", "/transactions")).toBe(false);
    expect(isNavActive(null, "/dashboard")).toBe(false);
  });
});
