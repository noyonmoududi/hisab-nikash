import { describe, expect, test } from "vitest";

import {
  matchByName,
  normaliseEntries,
  normalisedEntry,
  recordEntries,
  type NormaliseContext,
} from "@/features/ai/quick-add";

// Spec 08 FR-8.3–FR-8.5 (quick-add normalisation); task T7.2.

const CAT = { food: "cmfood000000000000000000", other: "cmother00000000000000000" };
const METHOD = { cash: "cmcash000000000000000000", bkash: "cmbkash00000000000000000" };

const ctx: NormaliseContext = {
  today: "2026-12-05",
  categories: [
    { id: CAT.food, name: "Food" },
    { id: CAT.other, name: "Other" },
  ],
  methods: [
    { id: METHOD.cash, name: "Cash" },
    { id: METHOD.bkash, name: "bKash" },
  ],
  defaultMethodId: METHOD.cash,
};

const entry = (over: Record<string, unknown> = {}) => ({
  kind: "expense",
  amount: 100,
  category: "Food",
  date: "2026-12-05",
  note: "Lunch",
  method: null,
  person: null,
  goal: null,
  ...over,
});

const parse = (entries: unknown[]) => recordEntries.parse({ entries });

describe("normaliseEntries (FR-8.4)", () => {
  test("maps category and method names to the user's ids, case-insensitively", () => {
    const { entries } = normaliseEntries(
      parse([entry({ category: "food", method: "BKASH", amount: 60 })]),
      ctx,
    );
    expect(entries[0]).toMatchObject({
      kind: "expense",
      amount: 60,
      categoryId: CAT.food,
      categoryName: "Food",
      methodId: METHOD.bkash,
      methodName: "bKash",
    });
  });

  test("unknown category falls back to Other; unknown method to the default method", () => {
    const { entries } = normaliseEntries(
      parse([entry({ category: "Spaceships", method: "Upay" })]),
      ctx,
    );
    expect(entries[0]).toMatchObject({ categoryId: CAT.other, methodId: METHOD.cash });
  });

  test("unknown kind becomes expense; invalid date becomes today", () => {
    const { entries } = normaliseEntries(
      parse([entry({ kind: "gift", date: "2026-02-30" }), entry({ date: "yesterday" })]),
      ctx,
    );
    expect(entries.map((e) => [e.kind, e.date])).toEqual([
      ["expense", "2026-12-05"],
      ["expense", "2026-12-05"],
    ]);
  });

  test("non-expense kinds carry no category", () => {
    const { entries } = normaliseEntries(
      parse([entry({ kind: "lent", category: "Food", person: "Rakib" })]),
      ctx,
    );
    expect(entries[0]).toMatchObject({ kind: "lent", categoryId: null, person: "Rakib" });
  });

  test("clips note to 80 and names to 60 characters", () => {
    const { entries } = normaliseEntries(
      parse([
        entry({
          note: "n".repeat(200),
          kind: "saving",
          goal: "g".repeat(90),
          person: "p".repeat(70),
        }),
      ]),
      ctx,
    );
    expect(entries[0]!.note).toHaveLength(80);
    expect(entries[0]!.goal).toHaveLength(60);
    expect(entries[0]!.person).toHaveLength(60);
    expect(normalisedEntry.safeParse(entries[0]).success).toBe(true);
  });

  test("drops income and says so (FR-8.5)", () => {
    const only = normaliseEntries(parse([entry({ kind: "income", amount: 50000 })]), ctx);
    expect(only).toEqual({ entries: [], skippedIncome: true });

    const mixed = normaliseEntries(parse([entry({ kind: "income" }), entry()]), ctx);
    expect(mixed.entries).toHaveLength(1);
    expect(mixed.skippedIncome).toBe(true);
  });

  test("drops entries without a positive amount and rounds to 2 decimals", () => {
    const { entries, skippedIncome } = normaliseEntries(
      parse([entry({ amount: 0 }), entry({ amount: -5 }), entry({ amount: 12.345 })]),
      ctx,
    );
    expect(entries.map((e) => e.amount)).toEqual([12.35]);
    expect(skippedIncome).toBe(false);
  });

  test("a reply with odd field types still parses", () => {
    const raw = recordEntries.parse({ entries: [{ kind: 5, amount: "250", note: 7 }] });
    const { entries } = normaliseEntries(raw, ctx);
    expect(entries[0]).toMatchObject({
      kind: "expense",
      amount: 250,
      note: null,
      date: "2026-12-05",
    });
  });
});

describe("matchByName", () => {
  const people = [{ n: "Rakib Hasan" }, { n: "Rakibul" }, { n: "Sumi" }];
  test("prefers an exact match, else a contains match", () => {
    expect(matchByName(people, "rakibul", (p) => p.n)?.n).toBe("Rakibul");
    expect(matchByName(people, "rakib", (p) => p.n)?.n).toBe("Rakib Hasan");
    expect(matchByName(people, "Tanvir", (p) => p.n)).toBeUndefined();
  });
});
