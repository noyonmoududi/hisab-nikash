import { describe, expect, test } from "vitest";

import { parseSearchQuery, textMatches, withSearchQuery } from "@/lib/search-params";

// Spec 05 FR-5.10, spec 04 FR-4.10: the shared `?q=` helpers.

describe("search params", () => {
  test("parseSearchQuery trims, caps at 100 chars, takes the first of an array", () => {
    expect(parseSearchQuery("  rak ")).toBe("rak");
    expect(parseSearchQuery(["a", "b"])).toBe("a");
    expect(parseSearchQuery(undefined)).toBe("");
    expect(parseSearchQuery("x".repeat(150))).toHaveLength(100);
  });

  test("textMatches: any text, case-insensitive; empty search matches all", () => {
    expect(textMatches(["Karim", "House rent"], "RENT")).toBe(true);
    expect(textMatches(["Rakib", null], "rent")).toBe(false);
    expect(textMatches(["Rakib"], "  ")).toBe(true);
  });

  test("withSearchQuery sets or removes q and keeps the other params", () => {
    expect(withSearchQuery("?tab=lent", "rent")).toBe("?tab=lent&q=rent");
    expect(withSearchQuery("tab=lent&q=old", " new ")).toBe("?tab=lent&q=new");
    expect(withSearchQuery("?q=old", "")).toBe("");
    expect(withSearchQuery("", "a&b")).toBe("?q=a%26b");
  });
});
