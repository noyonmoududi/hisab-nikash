import { describe, expect, test } from "vitest";

import {
  dayLabel,
  kindsFor,
  pageCount,
  pageItems,
  parseLedgerParams,
  presetFor,
  presetRange,
  updateLedgerSearch,
} from "@/features/expenses/filters";

// Spec 02 FR-2.5–2.8, BR-2.5.

describe("parseLedgerParams", () => {
  test("defaults: no filters, page 1, 25 per page", () => {
    expect(parseLedgerParams({})).toEqual({ filters: {}, page: 1, per: 25 });
  });

  test("FR-2.5 keeps valid params; BR-2.5 trims the search", () => {
    const parsed = parseLedgerParams({
      q: "  Lunch ",
      kind: "g:Lending",
      category: "ckabc123",
      method: "ckdef456",
      from: "2026-11-01",
      to: "2026-11-29",
      page: "3",
      per: "50",
    });
    expect(parsed).toEqual({
      filters: {
        q: "Lunch",
        kind: "g:Lending",
        category: "ckabc123",
        method: "ckdef456",
        from: "2026-11-01",
        to: "2026-11-29",
      },
      page: 3,
      per: 50,
    });
  });

  test("ignores malformed values instead of failing", () => {
    expect(
      parseLedgerParams({
        q: "   ",
        kind: "income",
        category: "x'; drop",
        from: "2026-02-30",
        to: "yesterday",
        page: "-2",
        per: "33",
      }),
    ).toEqual({ filters: {}, page: 1, per: 25 });
    expect(parseLedgerParams({ kind: "g:Nope" }).filters).toEqual({});
    expect(parseLedgerParams({ kind: "g:constructor" }).filters).toEqual({});
  });

  test("FR-2.6 swaps from > to", () => {
    expect(parseLedgerParams({ from: "2026-11-29", to: "2026-11-01" }).filters).toEqual({
      from: "2026-11-01",
      to: "2026-11-29",
    });
  });

  test("takes the first of repeated params", () => {
    expect(parseLedgerParams({ kind: ["lent", "saved"] }).filters.kind).toBe("lent");
  });
});

describe("kindsFor", () => {
  test("a kind or a group", () => {
    expect(kindsFor("emi")).toEqual(["emi"]);
    expect(kindsFor("g:Lending")).toEqual(["lent", "lent_back"]);
    expect(kindsFor("g:Borrowing")).toEqual(["borrowed", "repaid"]);
    expect(kindsFor("g:Loans")).toEqual(["loan_in", "emi"]);
    expect(kindsFor("g:Savings")).toEqual(["saved", "withdrawn"]);
    expect(kindsFor("")).toEqual([]);
  });
});

describe("updateLedgerSearch", () => {
  test("FR-2.8 a filter change drops page", () => {
    expect(updateLedgerSearch("page=3&q=tea", { kind: "expense" })).toBe("?q=tea&kind=expense");
  });

  test("BR-2.5 empty values are removed", () => {
    expect(updateLedgerSearch("q=tea&kind=lent", { q: "", kind: null })).toBe("");
  });

  test("changing only the page keeps the filters; page 1 is implicit", () => {
    expect(updateLedgerSearch("q=tea", { page: "2" })).toBe("?q=tea&page=2");
    expect(updateLedgerSearch("q=tea&page=2", { page: "1" })).toBe("?q=tea");
  });

  test("changing rows per page resets the page; 25 is implicit", () => {
    expect(updateLedgerSearch("page=4", { per: "50" })).toBe("?per=50");
    expect(updateLedgerSearch("per=50", { per: "25" })).toBe("");
  });
});

describe("date presets", () => {
  const today = "2026-11-29";

  test("FR-2.6 every preset relative to today", () => {
    expect(presetRange("today", today)).toEqual({ from: today, to: today });
    expect(presetRange("yesterday", today)).toEqual({ from: "2026-11-28", to: "2026-11-28" });
    expect(presetRange("7d", today)).toEqual({ from: "2026-11-23", to: today });
    expect(presetRange("30d", today)).toEqual({ from: "2026-10-31", to: today });
    expect(presetRange("m0", today)).toEqual({ from: "2026-11-01", to: today });
    expect(presetRange("m1", today)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(presetRange("y0", today)).toEqual({ from: "2026-01-01", to: today });
    expect(presetRange("all", today)).toEqual({ from: "", to: "" });
  });

  test("last month across a year boundary", () => {
    expect(presetRange("m1", "2027-01-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  test("presetFor recognises a preset range, else Custom", () => {
    expect(presetFor(undefined, undefined, today)).toBe("all");
    expect(presetFor("2026-11-23", today, today)).toBe("7d");
    expect(presetFor("2026-10-01", "2026-10-31", today)).toBe("m1");
    expect(presetFor("2026-11-02", today, today)).toBe("custom");
    expect(presetFor("2026-11-02", undefined, today)).toBe("custom");
  });
});

describe("pagination", () => {
  test("pageCount is at least 1", () => {
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(196, 25)).toBe(8);
    expect(pageCount(200, 25)).toBe(8);
  });

  test("FR-2.7 first, last, current ±1 with ellipses", () => {
    expect(pageItems(1, 1)).toEqual([1]);
    expect(pageItems(1, 8)).toEqual([1, 2, "…", 8]);
    expect(pageItems(5, 8)).toEqual([1, "…", 4, 5, 6, "…", 8]);
    expect(pageItems(3, 8)).toEqual([1, 2, 3, 4, "…", 8]);
    expect(pageItems(8, 8)).toEqual([1, "…", 7, 8]);
    expect(pageItems(2, 4)).toEqual([1, 2, 3, 4]);
  });
});

describe("dayLabel", () => {
  const today = "2026-11-29"; // a Sunday

  test("Today, Yesterday, then the date; the year only when it differs", () => {
    expect(dayLabel(today, today)).toBe("Today · Sunday");
    expect(dayLabel("2026-11-28", today)).toBe("Yesterday · Saturday");
    expect(dayLabel("2026-11-20", today)).toBe("20 Nov · Friday");
    expect(dayLabel("2025-12-31", today)).toBe("31 Dec 2025 · Wednesday");
  });
});
