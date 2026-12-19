import { describe, expect, test } from "vitest";

import { countsLabel, emiHint, EMI_HINT_EMPTY, methodLabel } from "@/features/debts/copy";
import {
  debtsForTab,
  debtsHref,
  debtTiles,
  groupDebts,
  kindForTab,
  matchesDebtQuery,
  newestFirst,
  parseDebtQuery,
  parseDebtTab,
  withInfo,
  type DebtFacts,
} from "@/features/debts/view";

// Spec 05 FR-5.1, FR-5.3 (EMI hint, AT-5.1), FR-5.5 + FR-5.7 (groups, tabs, sort), FR-5.8 (tiles),
// FR-5.10 (search), AT-5.4, AT-5.8, AT-5.9.

const TODAY = "2026-11-29";

type Rec = DebtFacts & { id: string; personId: string; personName: string; note: string | null };

function rec(id: string, over: Partial<Rec> = {}): Rec {
  return {
    id,
    personId: `p-${id}`,
    personName: id,
    note: null,
    kind: "LENT",
    amount: "1000",
    ratePct: null,
    tenureMonths: null,
    dueDate: null,
    paid: "0",
    ...over,
  };
}

const ids = (list: { id: string }[]) => list.map((d) => d.id);

describe("tabs", () => {
  test("parseDebtTab falls back to all", () => {
    expect(parseDebtTab("loan")).toBe("loan");
    expect(parseDebtTab(["settled"])).toBe("settled");
    expect(parseDebtTab("nope")).toBe("all");
    expect(parseDebtTab(undefined)).toBe("all");
  });

  test("FR-5.1 + Add record type follows the open tab, otherwise Lent", () => {
    expect(kindForTab("borrowed")).toBe("BORROWED");
    expect(kindForTab("loan")).toBe("LOAN");
    expect(kindForTab("all")).toBe("LENT");
    expect(kindForTab("settled")).toBe("LENT");
  });

  test("FR-5.7 kind tabs list open records only; Settled lists settled ones", () => {
    const all = withInfo(
      [
        rec("lent-open"),
        rec("lent-settled", { paid: "999.6" }), // remaining 0.4 ≤ 0.5
        rec("borrowed", { kind: "BORROWED" }),
        rec("loan", { kind: "LOAN", ratePct: "10", tenureMonths: 12, amount: "10000" }),
      ],
      TODAY,
    );
    expect(ids(debtsForTab(all, "all"))).toEqual(["lent-open", "borrowed", "loan"]);
    expect(ids(debtsForTab(all, "lent"))).toEqual(["lent-open"]);
    expect(ids(debtsForTab(all, "borrowed"))).toEqual(["borrowed"]);
    expect(ids(debtsForTab(all, "loan"))).toEqual(["loan"]);
    expect(ids(debtsForTab(all, "settled"))).toEqual(["lent-settled"]);
  });

  test("AT-5.4 sort: overdue first, then due date, no due date last", () => {
    const all = withInfo(
      [
        rec("no-due"),
        rec("due-later", { dueDate: "2026-12-20" }),
        rec("due-soon", { dueDate: "2026-12-01" }),
        rec("overdue", { dueDate: "2026-11-28" }), // yesterday, unpaid
      ],
      TODAY,
    );
    expect(ids(debtsForTab(all, "all"))).toEqual(["overdue", "due-soon", "due-later", "no-due"]);
    expect(all.find((d) => d.id === "overdue")!.info.overdue).toBe(true);
    expect(all.find((d) => d.id === "due-soon")!.info.overdue).toBe(false);
  });

  test("a settled record past its due date is not overdue", () => {
    const [d] = withInfo([rec("x", { dueDate: "2026-01-01", paid: "1000" })], TODAY);
    expect(d!.info).toMatchObject({ settled: true, overdue: false });
  });
});

describe("FR-5.8 tiles", () => {
  test("sums open remaining per kind, EMI per month and the overdue count", () => {
    const all = withInfo(
      [
        rec("a", { amount: "5000", paid: "2000", dueDate: "2026-11-28" }),
        rec("b", { amount: "1500" }),
        rec("settled", { amount: "700", paid: "700" }),
        rec("c", { kind: "BORROWED", amount: "3000" }),
        rec("loan", { kind: "LOAN", amount: "10000", ratePct: "10", tenureMonths: 12 }),
        rec("old-loan", { kind: "LOAN", amount: "2000", tenureMonths: 0 }),
      ],
      TODAY,
    );
    expect(debtTiles(all)).toEqual({
      owedToYou: 4500,
      lentOpen: 2,
      youOwe: 3000,
      borrowedOpen: 1,
      loansOutstanding: 13000, // flat: 10,000 + 1,000 interest, plus the 2,000 old loan
      loansOpen: 2,
      emiPerMonth: 916.67,
      overdue: 1,
    });
  });

  test("AT-5.4 one record due yesterday → Overdue tile 1", () => {
    const all = withInfo([rec("x", { dueDate: "2026-11-28" })], TODAY);
    expect(debtTiles(all).overdue).toBe(1);
  });
});

describe("FR-5.3 copy", () => {
  test("AT-5.1 Loan ৳10,000, 10%, 12 months, Flat → EMI ৳917 / month · total payable ৳11,000", () => {
    expect(emiHint("10000", "10", "12", "FLAT")).toBe("EMI ৳917 / month · total payable ৳11,000");
  });

  test("AT-5.6 Loan ৳2,00,000, 13.29%, 12 months, Flat → total payable ৳2,26,580", () => {
    expect(emiHint("200000", "13.29", "12", "FLAT")).toBe(
      "EMI ৳18,882 / month · total payable ৳2,26,580",
    );
  });

  test("AT-5.7 Reducing balance → EMI ৳879 / month · total payable ৳10,550", () => {
    expect(emiHint("10000", "10", "12", "REDUCING")).toBe(
      "EMI ৳879 / month · total payable ৳10,550",
    );
  });

  test("hint waits for amount and tenure; blank rate means 0%", () => {
    expect(emiHint("", "10", "12", "FLAT")).toBe(EMI_HINT_EMPTY);
    expect(emiHint("10000", "10", "", "FLAT")).toBe(EMI_HINT_EMPTY);
    expect(emiHint("10000", "10", "0", "FLAT")).toBe(EMI_HINT_EMPTY);
    expect(emiHint("12000", "", "12", "FLAT")).toBe("EMI ৳1,000 / month · total payable ৳12,000");
  });

  test("labels follow the kind", () => {
    expect(methodLabel("LENT")).toBe("Paid from");
    expect(methodLabel("LOAN")).toBe("Received in");
    expect(countsLabel("LENT")).toBe("Count this in my 'Money out' total");
    expect(countsLabel("BORROWED")).toBe("Count this in my 'Money back in' total");
  });
});

describe("FR-5.5 groups by person and kind", () => {
  const rakib = { personId: "p-rakib", personName: "Rakib" };

  test("AT-5.8 two lent to Rakib → one group; borrowed from him is a separate group", () => {
    const all = withInfo(
      [
        rec("l1", { ...rakib, amount: "1000" }),
        rec("karim", { personId: "p-karim", personName: "Karim", dueDate: "2026-12-05" }),
        rec("l2", { ...rakib, amount: "2000", paid: "500", dueDate: "2026-12-10" }),
        rec("b1", { ...rakib, kind: "BORROWED", amount: "500" }),
      ],
      TODAY,
    );
    const groups = groupDebts(debtsForTab(all, "all"));
    expect(groups.map((g) => [g.key, ids(g.debts)])).toEqual([
      ["p-karim:LENT", ["karim"]],
      ["p-rakib:LENT", ["l2", "l1"]], // placed by its first record (due 12-10)
      ["p-rakib:BORROWED", ["b1"]],
    ]);
    expect(groups[1]).toMatchObject({
      kind: "LENT",
      personName: "Rakib",
      total: 3000,
      paid: 500,
      remaining: 2500,
      dueDate: "2026-12-10",
      overdue: false,
      settled: false,
      emiPerMonth: 0,
      historyCount: 2, // two opening rows, no payment rows in this fixture
    });
  });

  test("group is overdue if any record is; due date is the earliest open one", () => {
    const all = withInfo(
      [
        rec("a", { ...rakib, dueDate: "2026-12-20" }),
        rec("b", { ...rakib, dueDate: "2026-11-01" }),
        rec("c", { ...rakib, dueDate: "2026-10-01", paid: "1000" }), // settled
      ],
      TODAY,
    );
    const [g] = groupDebts(all);
    expect(g).toMatchObject({ overdue: true, dueDate: "2026-11-01", settled: false });
  });

  test("loans sum their EMIs; a fully settled group is settled with no due date", () => {
    const loans = withInfo(
      [
        rec("x", { ...rakib, kind: "LOAN", amount: "10000", ratePct: "10", tenureMonths: 12 }),
        rec("y", { ...rakib, kind: "LOAN", amount: "12000", ratePct: "0", tenureMonths: 12 }),
      ],
      TODAY,
    );
    expect(groupDebts(loans)[0]!.emiPerMonth).toBe(1916.67);
    const settled = withInfo([rec("s", { ...rakib, dueDate: "2026-01-01", paid: "1000" })], TODAY);
    expect(groupDebts(settled)[0]).toMatchObject({ settled: true, dueDate: null, remaining: 0 });
  });

  test("FR-5.6 the modal lists records latest first (date, then creation)", () => {
    const list = [
      { id: "c1", date: "2026-11-01" },
      { id: "c3", date: "2026-12-01" },
      { id: "c2", date: "2026-12-01" },
      { id: "c4", date: "2026-10-15" },
    ];
    expect(ids(newestFirst(list))).toEqual(["c3", "c2", "c1", "c4"]);
    expect(ids(list)).toEqual(["c1", "c3", "c2", "c4"]); // not mutated
  });

  test("history count = payments + one opening row per record", () => {
    const all = withInfo([rec("a", rakib), rec("b", rakib)], TODAY).map((d, i) => ({
      ...d,
      paymentCount: i + 1,
    }));
    expect(groupDebts(all)[0]!.historyCount).toBe(5);
  });
});

describe("FR-5.10 search", () => {
  test("parseDebtQuery trims, caps at 100 chars, ignores arrays past the first", () => {
    expect(parseDebtQuery("  rak ")).toBe("rak");
    expect(parseDebtQuery(["a", "b"])).toBe("a");
    expect(parseDebtQuery(undefined)).toBe("");
    expect(parseDebtQuery("x".repeat(150))).toHaveLength(100);
  });

  test("AT-5.9 debtsHref keeps tab and search together; defaults stay out of the URL", () => {
    expect(debtsHref("/debts", "all", "")).toBe("/debts");
    expect(debtsHref("/debts", "lent", "")).toBe("/debts?tab=lent");
    expect(debtsHref("/debts", "lent", " RENT ")).toBe("/debts?tab=lent&q=RENT");
    expect(debtsHref("/debts", "all", "a&b")).toBe("/debts?q=a%26b");
  });

  test("AT-5.9 matches name or note, case-insensitive; empty matches all", () => {
    const karim = { personName: "Karim", note: "House rent" };
    const rakib = { personName: "Rakib", note: null };
    expect(matchesDebtQuery(karim, "RENT")).toBe(true);
    expect(matchesDebtQuery(rakib, "RENT")).toBe(false);
    expect(matchesDebtQuery(rakib, "rak")).toBe(true);
    expect(matchesDebtQuery(rakib, "")).toBe(true);
  });
});
