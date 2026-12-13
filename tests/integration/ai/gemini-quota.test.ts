import { describe, expect, test } from "vitest";

import {
  MINUTE_MS,
  nextDailyReset,
  parseModelLimits,
  parseModelList,
  QuotaTracker,
  quotaDay,
  readQuotaError,
  type ModelLimits,
} from "@/lib/ai/gemini-quota";

import { apiError, quotaError } from "../../helpers/fake-gemini";

// Spec 12 FR-12.12: the Gemini quota tracker (lib/ai/gemini-quota.ts). Pure logic with an
// injected clock; lives in the integration suite only because lib/ai modules are server-only.

const T0 = Date.parse("2026-12-13T10:00:00Z"); // 02:00 Pacific (PST, UTC-8)

function tracker(limits: Record<string, ModelLimits> = {}) {
  let now = T0;
  const t = new QuotaTracker(
    () => new Map(Object.entries(limits)),
    () => now,
  );
  return {
    t,
    advance: (ms: number) => (now += ms),
    setNow: (ms: number) => (now = ms),
  };
}

describe("configuration", () => {
  test("GEMINI_FALLBACK_MODELS is an ordered, comma-separated list", () => {
    expect(parseModelList(" a, b ,,c ")).toEqual(["a", "b", "c"]);
    expect(parseModelList(undefined)).toEqual([]);
  });

  test("GEMINI_MODEL_LIMITS is model=rpm/tpm/rpd; - or empty leaves a limit unchecked", () => {
    const limits = parseModelLimits(
      "gemini-3.8-flash=5/250000/20, gemini-3.1-flash-lite=15/-/500,x=//1",
    );
    expect(limits.get("gemini-3.8-flash")).toEqual({ rpm: 5, tpm: 250_000, rpd: 20 });
    expect(limits.get("gemini-3.1-flash-lite")).toEqual({ rpm: 15, tpm: undefined, rpd: 500 });
    expect(limits.get("x")).toEqual({ rpm: undefined, tpm: undefined, rpd: 1 });
  });

  test("a malformed GEMINI_MODEL_LIMITS is a configuration error", () => {
    expect(() => parseModelLimits("gemini-3.8-flash=5/250000")).toThrow(/model=rpm\/tpm\/rpd/);
    expect(() => parseModelLimits("gemini-3.8-flash")).toThrow(/model=rpm\/tpm\/rpd/);
    expect(() => parseModelLimits("m=five/1/1")).toThrow(/whole numbers/);
    expect(() => parseModelLimits("m=0/1/1")).toThrow(/whole numbers/);
  });
});

describe("Pacific-time quota days", () => {
  test("the day resets at midnight Pacific, in winter and in summer", () => {
    expect(new Date(nextDailyReset(T0)).toISOString()).toBe("2026-12-14T08:00:00.000Z");
    expect(quotaDay(T0)).toBe("2026-12-13");
    expect(quotaDay(Date.parse("2026-12-14T07:59:59Z"))).toBe("2026-12-13");
    expect(quotaDay(Date.parse("2026-12-14T08:00:00Z"))).toBe("2026-12-14");
    expect(new Date(nextDailyReset(Date.parse("2027-07-01T12:00:00Z"))).toISOString()).toBe(
      "2027-07-02T07:00:00.000Z",
    );
  });

  test("DST switch days", () => {
    // 2027-03-14: clocks go forward at 02:00, so the next midnight is PDT.
    expect(new Date(nextDailyReset(Date.parse("2027-03-14T12:00:00Z"))).toISOString()).toBe(
      "2027-03-15T07:00:00.000Z",
    );
    // 2027-11-07: clocks go back at 02:00, so the next midnight is PST.
    expect(new Date(nextDailyReset(Date.parse("2027-11-07T12:00:00Z"))).toISOString()).toBe(
      "2027-11-08T08:00:00.000Z",
    );
  });
});

describe("readQuotaError (Google's 429 details)", () => {
  test("per-model, per-minute, with RetryInfo", () => {
    expect(
      readQuotaError(quotaError({ model: "m", window: "Minute", retryDelay: "12.5s" })),
    ).toEqual({
      scope: "model",
      window: "minute",
      retryAfterMs: 12_500,
      noAccess: false,
      detail: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
    });
  });

  test("per-model, per-day", () => {
    expect(readQuotaError(quotaError({ window: "Day" }))).toMatchObject({
      scope: "model",
      window: "day",
      retryAfterMs: undefined,
    });
  });

  test("a limit without a model dimension is project-wide", () => {
    expect(readQuotaError(quotaError({ window: "Minute", perModel: false }))).toMatchObject({
      scope: "project",
      window: "minute",
    });
  });

  test("a limit of 0 means the key can't use the model", () => {
    expect(readQuotaError(quotaError({ window: "Day", quotaValue: "0" }))?.noAccess).toBe(true);
  });

  test("a 429 without details counts as this model's own limit; other statuses are not quota", () => {
    expect(readQuotaError({ status: 429, message: "Too Many Requests" })).toMatchObject({
      scope: "model",
      window: "unknown",
    });
    expect(readQuotaError(apiError(503))).toBeNull();
    expect(readQuotaError(apiError(400))).toBeNull();
  });
});

describe("QuotaTracker", () => {
  test("RPM: full after the limit, free again a minute after the oldest request", () => {
    const { t, advance } = tracker({ m: { rpm: 2 } });
    t.recordRequest("m");
    advance(10_000);
    t.recordRequest("m");
    expect(t.check("m")).toEqual({ ok: false, until: T0 + MINUTE_MS, reason: "2 requests/minute" });
    expect(t.check("other")).toEqual({ ok: true });

    advance(MINUTE_MS - 10_000);
    expect(t.check("m")).toEqual({ ok: true });
  });

  test("TPM: counts input + output tokens over the last minute", () => {
    const { t, advance } = tracker({ m: { tpm: 1000 } });
    t.recordTokens("m", 600);
    expect(t.check("m").ok).toBe(true);
    t.recordTokens("m", 400);
    expect(t.check("m")).toMatchObject({ ok: false, reason: "1000 tokens/minute" });
    advance(MINUTE_MS);
    expect(t.check("m").ok).toBe(true);
  });

  test("RPD: full for the rest of the Pacific day, free after midnight Pacific", () => {
    const { t, advance, setNow } = tracker({ m: { rpd: 3, rpm: 100 } });
    for (let i = 0; i < 3; i++) {
      t.recordRequest("m");
      advance(MINUTE_MS); // spread out, so only the daily limit applies
    }
    expect(t.check("m")).toEqual({
      ok: false,
      until: Date.parse("2026-12-14T08:00:00Z"),
      reason: "3 requests/day",
    });
    setNow(Date.parse("2026-12-14T08:00:00Z"));
    expect(t.check("m").ok).toBe(true);
  });

  test("limits are tracked per model, independently", () => {
    const { t } = tracker({ a: { rpm: 1 }, b: { rpm: 1 } });
    t.recordRequest("a");
    expect(t.check("a").ok).toBe(false);
    expect(t.check("b").ok).toBe(true);
  });

  test("a model-level 429 benches only that model, for RetryInfo's delay or a minute", () => {
    const { t, advance } = tracker();
    const until = t.benchFromError(
      "a",
      readQuotaError(quotaError({ window: "Minute", retryDelay: "20s" }))!,
    );
    expect(until).toBe(T0 + 20_000);
    expect(t.check("a")).toMatchObject({ ok: false, until: T0 + 20_000 });
    expect(t.check("b").ok).toBe(true);

    t.benchFromError("b", { scope: "model", window: "unknown", noAccess: false, detail: "x" });
    expect(t.check("b")).toMatchObject({ ok: false, until: T0 + MINUTE_MS });

    advance(20_000);
    expect(t.check("a").ok).toBe(true);
  });

  test("a daily 429, or no access, benches the model until midnight Pacific", () => {
    const { t } = tracker();
    t.benchFromError("a", readQuotaError(quotaError({ window: "Day", retryDelay: "5s" }))!);
    t.benchFromError("b", readQuotaError(quotaError({ window: "Minute", quotaValue: "0" }))!);
    const midnight = Date.parse("2026-12-14T08:00:00Z");
    expect(t.check("a")).toMatchObject({ ok: false, until: midnight });
    expect(t.check("b")).toMatchObject({ ok: false, until: midnight });
  });

  test("a project-wide 429 benches every model, including ones never called", () => {
    const { t, advance } = tracker();
    t.benchFromError(
      "a",
      readQuotaError(quotaError({ window: "Minute", perModel: false, retryDelay: "30s" }))!,
    );
    expect(t.check("a")).toMatchObject({ ok: false, until: T0 + 30_000 });
    expect(t.check("never-called")).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/^project limit/),
    });
    advance(30_000);
    expect(t.check("never-called").ok).toBe(true);
  });

  test("a shorter bench never shortens a longer one", () => {
    const { t } = tracker();
    t.bench("a", T0 + 50_000, "long");
    t.bench("a", T0 + 10_000, "short");
    expect(t.check("a")).toEqual({ ok: false, until: T0 + 50_000, reason: "long" });
  });
});
