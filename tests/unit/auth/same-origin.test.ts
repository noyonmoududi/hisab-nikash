import { describe, expect, test } from "vitest";

import { crossSite, isJsonRequest } from "@/lib/auth/same-origin";

// Plan T8.2 security review: Origin + content-type checks for state-changing Route Handlers.

const req = (headers: Record<string, string>) =>
  new Request("http://localhost:3002/api/x", { method: "POST", headers });

describe("crossSite", () => {
  test("same host → allowed", () => {
    expect(crossSite(req({ origin: "http://localhost:3002", host: "localhost:3002" }))).toBe(false);
  });

  test("no Origin header (non-browser client) → allowed", () => {
    expect(crossSite(req({ host: "localhost:3002" }))).toBe(false);
  });

  test("another site → refused", () => {
    expect(crossSite(req({ origin: "https://evil.example", host: "localhost:3002" }))).toBe(true);
  });

  test("a sibling subdomain (same site, other origin) → refused", () => {
    expect(crossSite(req({ origin: "https://x.hisabnikash.app", host: "hisabnikash.app" }))).toBe(
      true,
    );
  });

  test("behind a proxy, x-forwarded-host wins over host", () => {
    expect(
      crossSite(
        req({
          origin: "https://hisabnikash.app",
          host: "internal:3000",
          "x-forwarded-host": "hisabnikash.app, proxy",
        }),
      ),
    ).toBe(false);
  });

  test('Origin "null" (sandboxed iframe, file://) → refused', () => {
    expect(crossSite(req({ origin: "null", host: "localhost:3002" }))).toBe(true);
  });
});

describe("isJsonRequest", () => {
  test.each([
    ["application/json", true],
    ["application/json; charset=utf-8", true],
    ["Application/JSON", true],
    ["text/plain", false],
    ["application/x-www-form-urlencoded", false],
    ["multipart/form-data; boundary=x", false],
  ])("%s → %s", (type, expected) => {
    expect(isJsonRequest(req({ "content-type": type }))).toBe(expected);
  });

  test("no content type → false", () => {
    expect(isJsonRequest(req({}))).toBe(false);
  });
});
