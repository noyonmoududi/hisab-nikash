import { describe, expect, test } from "vitest";

import { settingsPatch } from "@/features/settings/schema";

// Spec 09 › General preferences, Validation row.

const CUID = "ckv9f1x2a0000abcd1234efgh";

describe("settingsPatch", () => {
  test("accepts a partial update with one field", () => {
    expect(settingsPatch.parse({ numberFormat: "INTL" })).toEqual({ numberFormat: "INTL" });
    expect(settingsPatch.parse({ defaultMethodId: CUID })).toEqual({ defaultMethodId: CUID });
  });

  test("currency is trimmed, 1–4 chars, blank → ৳", () => {
    expect(settingsPatch.parse({ currency: " Tk " })).toEqual({ currency: "Tk" });
    expect(settingsPatch.parse({ currency: "   " })).toEqual({ currency: "৳" });
    expect(settingsPatch.parse({ currency: "" })).toEqual({ currency: "৳" });
    expect(settingsPatch.safeParse({ currency: "BDTTK" }).success).toBe(false);
  });

  test("alertPct is one of 60, 70, 75, 80, 85, 90, 95", () => {
    for (const pct of [60, 70, 75, 80, 85, 90, 95]) {
      expect(settingsPatch.parse({ alertPct: pct })).toEqual({ alertPct: pct });
    }
    expect(settingsPatch.safeParse({ alertPct: 65 }).success).toBe(false);
    expect(settingsPatch.safeParse({ alertPct: 100 }).success).toBe(false);
  });

  test("rejects unknown enum values, malformed ids, unknown keys and empty patches", () => {
    expect(settingsPatch.safeParse({ numberFormat: "EU" }).success).toBe(false);
    expect(settingsPatch.safeParse({ aiLang: "FR" }).success).toBe(false);
    expect(settingsPatch.safeParse({ defaultMethodId: "x" }).success).toBe(false);
    expect(settingsPatch.safeParse({ userId: CUID }).success).toBe(false);
    expect(settingsPatch.safeParse({}).success).toBe(false);
  });
});
