import { describe, expect, test } from "vitest";

import { DEFAULT_AFTER_LOGIN, safeNextPath } from "@/lib/auth/safe-next";

describe("safeNextPath (FR-1.1 next param, open-redirect guard)", () => {
  test("keeps same-origin app paths with query and hash", () => {
    expect(safeNextPath("/transactions")).toBe("/transactions");
    expect(safeNextPath("/transactions?page=2&kind=expense#top")).toBe(
      "/transactions?page=2&kind=expense#top",
    );
  });

  test("falls back to /dashboard for missing or empty values", () => {
    expect(DEFAULT_AFTER_LOGIN).toBe("/dashboard");
    expect(safeNextPath(undefined)).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("")).toBe("/dashboard");
  });

  test.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "dashboard",
    "/%2F%2Fevil.example",
    " /dashboard",
  ])("rejects %s", (value) => {
    expect(safeNextPath(value)).toBe("/dashboard");
  });

  test("never sends the user back to /login or the session API", () => {
    expect(safeNextPath("/login")).toBe("/dashboard");
    expect(safeNextPath("/login?next=/x")).toBe("/dashboard");
    expect(safeNextPath("/api/auth/session")).toBe("/dashboard");
  });
});
