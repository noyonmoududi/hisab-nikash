import { describe, expect, test } from "vitest";

import {
  accuracy,
  emptyTotals,
  meetsTargets,
  scoreCase,
  type EvalContext,
} from "@/tests/ai-eval/score";

// Spec 11 Quality evaluation (T7.7): pure scoring behind `pnpm ai:eval`.

const ctx: EvalContext = {
  today: "2026-12-10",
  categories: ["Food", "Transport", "Health", "Other"],
};

const raw = (e: Partial<Record<string, unknown>>) => ({
  kind: "expense",
  amount: 0,
  category: null,
  date: "2026-12-10",
  person: null,
  ...e,
});

describe("scoreCase", () => {
  test("all fields right on a two-entry expense note", () => {
    const r = scoreCase(
      [
        { kind: "expense", amount: 250, category: "Food" },
        { kind: "expense", amount: 60, category: "Transport" },
      ],
      [raw({ amount: 60, category: "transport" }), raw({ amount: 250, category: "Food" })],
      ctx,
    );
    expect(r.fields.kind).toEqual({ correct: 2, total: 2 });
    expect(r.fields.amount).toEqual({ correct: 2, total: 2 });
    expect(r.fields.category).toEqual({ correct: 2, total: 2 });
    expect(r.fields.date).toEqual({ correct: 2, total: 2 });
    expect(r.fields.person).toEqual({ correct: 0, total: 0 });
    expect(r.exact).toBe(true);
    expect(r.problems).toEqual([]);
  });

  test("a missing entry fails every field it would have scored", () => {
    const r = scoreCase(
      [
        { kind: "expense", amount: 250, category: "Food" },
        { kind: "lent", amount: 100, person: "Rahim" },
      ],
      [raw({ amount: 250, category: "Food" })],
      ctx,
    );
    expect(r.fields.kind).toEqual({ correct: 1, total: 2 });
    expect(r.fields.person).toEqual({ correct: 0, total: 1 });
    expect(r.exact).toBe(false);
    expect(r.problems.join(" ")).toMatch(/missing/i);
  });

  test("extra entries are counted and break exactness", () => {
    const r = scoreCase(
      [{ kind: "expense", amount: 30, category: "Food" }],
      [raw({ amount: 30, category: "Food" }), raw({ amount: 30, category: "Food" })],
      ctx,
    );
    expect(r.fields.amount).toEqual({ correct: 1, total: 1 });
    expect(r.extra).toBe(1);
    expect(r.exact).toBe(false);
  });

  test("unknown category maps to Other, like normaliseEntries", () => {
    const r = scoreCase(
      [{ kind: "expense", amount: 99, category: "Other" }],
      [raw({ amount: 99, category: "Snacks" })],
      ctx,
    );
    expect(r.fields.category).toEqual({ correct: 1, total: 1 });
  });

  test("a list of categories accepts any of them", () => {
    const r = scoreCase(
      [{ kind: "expense", amount: 99, category: ["Food", "Health"] }],
      [raw({ amount: 99, category: "Health" })],
      ctx,
    );
    expect(r.fields.category.correct).toBe(1);
  });

  test("date defaults to today; a bad model date counts as today", () => {
    const r = scoreCase(
      [
        { kind: "expense", amount: 1, category: "Food" },
        { kind: "expense", amount: 2, category: "Food", date: "2026-12-09" },
      ],
      [
        raw({ amount: 1, category: "Food", date: "not a date" }),
        raw({ amount: 2, category: "Food", date: "2026-12-10" }),
      ],
      ctx,
    );
    expect(r.fields.date).toEqual({ correct: 1, total: 2 });
  });

  test("person matches case-insensitively, also when one name contains the other", () => {
    const r = scoreCase(
      [
        { kind: "repayment", amount: 1500, person: "Rahim" },
        { kind: "loan", amount: 50000, person: "BRAC" },
      ],
      [
        raw({ kind: "Repayment", amount: 1500, person: "rahim" }),
        raw({ kind: "loan", amount: 50000, person: "BRAC Bank" }),
      ],
      ctx,
    );
    expect(r.fields.kind.correct).toBe(2);
    expect(r.fields.person).toEqual({ correct: 2, total: 2 });
  });

  test("income is scored as its own kind; category only counts for expenses", () => {
    const r = scoreCase(
      [{ kind: "income", amount: 45000 }],
      [raw({ kind: "expense", amount: 45000, category: "Other" })],
      ctx,
    );
    expect(r.fields.kind).toEqual({ correct: 0, total: 1 });
    expect(r.fields.category.total).toBe(0);
  });

  test("an expense with the wrong kind fails its category too", () => {
    const r = scoreCase(
      [{ kind: "expense", amount: 500, category: "Food" }],
      [raw({ kind: "lent", amount: 500, category: "Food" })],
      ctx,
    );
    expect(r.fields.category).toEqual({ correct: 0, total: 1 });
  });

  test("amounts compare to 2 decimals", () => {
    const r = scoreCase(
      [{ kind: "expense", amount: 12.5, category: "Food" }],
      [raw({ amount: 12.499999, category: "Food" })],
      ctx,
    );
    expect(r.fields.amount.correct).toBe(1);
  });
});

describe("targets", () => {
  test("kind and amount ≥ 95%, category ≥ 85%", () => {
    const t = emptyTotals();
    t.kind = { correct: 95, total: 100 };
    t.amount = { correct: 96, total: 100 };
    t.category = { correct: 85, total: 100 };
    expect(meetsTargets(t)).toBe(true);
    t.category = { correct: 84, total: 100 };
    expect(meetsTargets(t)).toBe(false);
  });

  test("accuracy of an empty field is n/a", () => {
    expect(accuracy({ correct: 0, total: 0 })).toBeNull();
    expect(accuracy({ correct: 1, total: 4 })).toBe(0.25);
  });
});
