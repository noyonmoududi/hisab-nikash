import { describe, expect, test } from "vitest";

import {
  debtInfo,
  debtTotal,
  emi,
  emiPreset,
  interestPart,
  interestShare,
  loanInterest,
} from "@/lib/domain/debt";
import { formatMoney } from "@/lib/domain/money";

const TODAY = "2026-11-28";

describe("emi", () => {
  test("check value: P 10,000, 10%, 12 months → 879.16", () => {
    expect(emi(10000, 10, 12)).toBe(879.16);
  });

  test("check value: P 2,00,000, 11%, 24 months → 9,321.57", () => {
    expect(emi(200000, 11, 24)).toBe(9321.57);
  });

  test("0% → P ÷ n", () => {
    expect(emi(12000, 0, 12)).toBe(1000);
    expect(emi(10000, 0, 3)).toBe(3333.33);
  });
});

describe("debtTotal", () => {
  test("check value: loan 10,000 at 10% for 12 → total 10,549.91", () => {
    expect(debtTotal({ kind: "LOAN", amount: 10000, ratePct: 10, tenureMonths: 12 })).toBe(
      10549.91,
    );
  });

  test("lent / borrowed / loan with tenure 0 → amount", () => {
    expect(debtTotal({ kind: "LENT", amount: 5000 })).toBe(5000);
    expect(debtTotal({ kind: "BORROWED", amount: 3000, ratePct: 10, tenureMonths: 12 })).toBe(3000);
    expect(debtTotal({ kind: "LOAN", amount: 50000, ratePct: 12, tenureMonths: 0 })).toBe(50000);
  });

  test("AT-5.1 hint values: EMI ৳879 / month · total payable ৳10,550", () => {
    const info = debtInfo({ kind: "LOAN", amount: 10000, ratePct: 10, tenureMonths: 12 }, 0, TODAY);
    expect(`EMI ${formatMoney(info.emi!)} / month · total payable ${formatMoney(info.total)}`).toBe(
      "EMI ৳879 / month · total payable ৳10,550",
    );
  });
});

describe("interestShare", () => {
  test("(total − principal) ÷ total", () => {
    expect(interestShare(10549.91, 10000)).toBeCloseTo(549.91 / 10549.91, 10);
    expect(interestPart(879.16, interestShare(10549.91, 10000))).toBe(45.83);
  });

  test("0 for no interest or non-positive total", () => {
    expect(interestShare(5000, 5000)).toBe(0);
    expect(interestShare(0, 0)).toBe(0);
  });
});

describe("debtInfo", () => {
  test("remaining = max(0, total − payments)", () => {
    const info = debtInfo({ kind: "LENT", amount: 5000 }, 2000, TODAY);
    expect(info).toMatchObject({ total: 5000, paid: 2000, remaining: 3000, settled: false });
    expect(info.emi).toBeNull();
    expect(info.interestShare).toBe(0);
  });

  test("AT-5.3 fully paid → settled", () => {
    const info = debtInfo({ kind: "LENT", amount: 5000, dueDate: "2026-01-01" }, 5000, TODAY);
    expect(info).toMatchObject({ remaining: 0, settled: true, overdue: false, status: "settled" });
  });

  test("BR-5.4 overpayment clamps remaining to 0", () => {
    expect(debtInfo({ kind: "BORROWED", amount: 3000 }, 3500, TODAY).remaining).toBe(0);
  });

  test("settled when remaining ≤ 0.5", () => {
    expect(debtInfo({ kind: "LENT", amount: 1000 }, 999.5, TODAY).settled).toBe(true);
    expect(debtInfo({ kind: "LENT", amount: 1000 }, 999.49, TODAY).settled).toBe(false);
  });

  test("loan paid by 12 EMIs settles despite rounding", () => {
    const info = debtInfo(
      { kind: "LOAN", amount: 10000, ratePct: 10, tenureMonths: 12 },
      879.16 * 12,
      TODAY,
    );
    expect(info.settled).toBe(true);
  });

  test("AT-5.4 due yesterday and unpaid → overdue", () => {
    const info = debtInfo({ kind: "LENT", amount: 1500, dueDate: "2026-11-27" }, 0, TODAY);
    expect(info).toMatchObject({ overdue: true, status: "overdue" });
  });

  test("due today is not overdue; no due date is open", () => {
    expect(debtInfo({ kind: "LENT", amount: 1500, dueDate: TODAY }, 0, TODAY).status).toBe("due");
    expect(debtInfo({ kind: "LENT", amount: 1500 }, 0, TODAY).status).toBe("open");
  });

  test("loan exposes EMI and interest share; tenure 0 behaves like borrowed", () => {
    const loan = debtInfo(
      { kind: "LOAN", amount: 200000, ratePct: 11, tenureMonths: 24 },
      0,
      TODAY,
    );
    expect(loan.emi).toBe(9321.57);
    expect(loan.interestShare).toBeGreaterThan(0);

    const flat = debtInfo({ kind: "LOAN", amount: 50000, ratePct: 11, tenureMonths: 0 }, 0, TODAY);
    expect(flat).toMatchObject({ emi: null, total: 50000, interestShare: 0 });
  });
});

describe("loanInterest (Loan interest spending)", () => {
  const loan = { kind: "LOAN" as const, amount: 10000, ratePct: 10, tenureMonths: 12 };

  test("interest share of the paid sum: one EMI of ৳879.16 on P 10,000, 10%, 12 → ৳45.83", () => {
    // share = (10,549.91 − 10,000) ÷ 10,549.91 = 0.052124…
    expect(loanInterest(loan, 879.16)).toBe(45.83);
  });

  test("all 12 EMIs → total interest ≈ total − principal", () => {
    expect(loanInterest(loan, 10549.91)).toBe(549.91);
  });

  test("0 for lent, borrowed, a loan with tenure 0 and a 0% loan", () => {
    expect(loanInterest({ kind: "LENT", amount: 5000 }, 1000)).toBe(0);
    expect(loanInterest({ kind: "BORROWED", amount: 5000 }, 1000)).toBe(0);
    expect(loanInterest({ ...loan, tenureMonths: 0 }, 1000)).toBe(0);
    expect(loanInterest({ ...loan, ratePct: 0 }, 1000)).toBe(0);
  });
});

describe("emiPreset (FR-5.4 Pay 1 EMI)", () => {
  test("min(EMI, remaining)", () => {
    expect(emiPreset({ emi: 879.16, remaining: 5000 })).toBe(879.16);
    expect(emiPreset({ emi: 879.16, remaining: 300.5 })).toBe(300.5);
  });

  test("null without an EMI", () => {
    expect(emiPreset({ emi: null, remaining: 5000 })).toBeNull();
  });
});
