import { describe, expect, test } from "vitest";

import { compactMoney, formatMoney, round2 } from "@/lib/domain/money";

const LAKH = { currency: "৳", numberFormat: "LAKH" } as const;
const INTL = { currency: "৳", numberFormat: "INTL" } as const;

describe("formatMoney", () => {
  test("lakh grouping is the default", () => {
    expect(formatMoney(100000)).toBe("৳1,00,000");
    expect(formatMoney(12345678, LAKH)).toBe("৳1,23,45,678");
    expect(formatMoney(200000, LAKH)).toBe("৳2,00,000");
  });

  test("AT-9.5 international format shows ৳1,00,000 as ৳100,000", () => {
    expect(formatMoney(100000, INTL)).toBe("৳100,000");
    expect(formatMoney(12345678, INTL)).toBe("৳12,345,678");
  });

  test("no decimals at ≥ 100", () => {
    expect(formatMoney(879.16, LAKH)).toBe("৳879");
    expect(formatMoney(10549.91, LAKH)).toBe("৳10,550");
    expect(formatMoney(99.995, LAKH)).toBe("৳100");
  });

  test("below 100 keeps cents only when present", () => {
    expect(formatMoney(45.5, LAKH)).toBe("৳45.50");
    expect(formatMoney(45, LAKH)).toBe("৳45");
    expect(formatMoney(0, LAKH)).toBe("৳0");
  });

  test("AT-6.4 negatives use the minus sign −", () => {
    expect(formatMoney(45000 - 49624, LAKH)).toBe("−৳4,624");
    expect(formatMoney(-0.001, LAKH)).toBe("৳0");
  });

  test("custom symbol; blank symbol falls back to ৳", () => {
    expect(formatMoney(1500, { currency: "Tk ", numberFormat: "LAKH" })).toBe("Tk1,500");
    expect(formatMoney(1500, { currency: "$", numberFormat: "INTL" })).toBe("$1,500");
    expect(formatMoney(1500, { currency: "  ", numberFormat: "LAKH" })).toBe("৳1,500");
    expect(formatMoney(1500, { currency: null })).toBe("৳1,500");
  });
});

describe("compactMoney", () => {
  test("lakh: k, L, Cr", () => {
    expect(compactMoney(500, LAKH)).toBe("৳500");
    expect(compactMoney(1500, LAKH)).toBe("৳1.5k");
    expect(compactMoney(45000, LAKH)).toBe("৳45k");
    expect(compactMoney(150000, LAKH)).toBe("৳1.5L");
    expect(compactMoney(200000, LAKH)).toBe("৳2L");
    expect(compactMoney(25000000, LAKH)).toBe("৳2.5Cr");
  });

  test("AT-9.5 international axes use k/M", () => {
    expect(compactMoney(150000, INTL)).toBe("৳150k");
    expect(compactMoney(2500000, INTL)).toBe("৳2.5M");
    expect(compactMoney(25000000, INTL)).toBe("৳25M");
  });

  test("negatives and symbol-less axes", () => {
    expect(compactMoney(-4624, LAKH)).toBe("−৳4.6k");
    expect(compactMoney(150000, LAKH, { symbol: false })).toBe("1.5L");
  });
});

describe("round2", () => {
  test("rounds half away from zero without float artefacts", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(10549.907)).toBe(10549.91);
  });
});
