import { describe, expect, test } from "vitest";

import { countsLabel, emiHint, EMI_HINT_EMPTY, methodLabel } from "@/features/debts/copy";
import {
  debtsForTab,
  debtTiles,
  kindForTab,
  parseDebtTab,
  withInfo,
  type DebtFacts,
} from "@/features/debts/view";

// Spec 05 FR-5.1, FR-5.3 (EMI hint, AT-5.1), FR-5.7 (tabs, sort), FR-5.8 (tiles), AT-5.4.

const TODAY = "2026-11-29";

type Rec = DebtFacts & { id: string };

function rec(id: string, over: Partial<Rec> = {}): Rec {
  return {
    id,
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
