import { describe, expect, test } from "vitest";

import { debtInput, loanTerms, paymentFields, paymentInput } from "@/features/debts/schema";

// Spec 05 debtInput, BR-5.1, BR-5.2 and the form's blank-field handling.

const CUID = "ckxxxxxxxxxxxxxxxxxxxxxxx";

const base = {
  kind: "LENT",
  personName: "Rakib",
  amount: "5000",
  date: "2026-11-01",
  methodId: CUID,
};

describe("debtInput", () => {
  test("blank optional fields mean not given; countsInTotals defaults to ticked (BR-5.2)", () => {
    expect(
      debtInput.parse({
        ...base,
        personName: " Rakib ",
        dueDate: "",
        note: "  ",
        ratePct: "",
        tenureMonths: "",
      }),
    ).toEqual({
      kind: "LENT",
      personName: "Rakib",
      personId: undefined,
      amount: 5000,
      date: "2026-11-01",
      dueDate: undefined,
      methodId: CUID,
      note: undefined,
      countsInTotals: true,
      ratePct: undefined,
      tenureMonths: undefined,
      interestMethod: "FLAT",
    });
  });

  test("BR-5.1 a name is required: 'Add a name.'", () => {
    const r = debtInput.safeParse({ ...base, personName: "   " });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.flatten().fieldErrors.personName).toEqual(["Add a name."]);
  });

  test("a personId alone is enough", () => {
    expect(debtInput.safeParse({ ...base, personName: undefined, personId: CUID }).success).toBe(
      true,
    );
  });

  test("BR-5.1 amount > 0, at most 2 decimals; real dates", () => {
    const r = debtInput.safeParse({ ...base, amount: "0", date: "2026-02-30", dueDate: "x" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.flatten().fieldErrors).toMatchObject({
        amount: ["Enter an amount above zero."],
        date: ["Pick a date."],
        dueDate: ["Pick a date."],
      });
    }
    expect(debtInput.safeParse({ ...base, amount: "10.555" }).success).toBe(false);
    expect(debtInput.safeParse({ ...base, amount: "10.55" }).success).toBe(true);
  });

  test("loan terms: rate 0–100, tenure whole months 0–600", () => {
    const loan = { ...base, kind: "LOAN" };
    expect(debtInput.parse({ ...loan, ratePct: "11", tenureMonths: "24" })).toMatchObject({
      ratePct: 11,
      tenureMonths: 24,
    });
    expect(debtInput.safeParse({ ...loan, ratePct: "101" }).success).toBe(false);
    expect(debtInput.safeParse({ ...loan, tenureMonths: "12.5" }).success).toBe(false);
    expect(debtInput.safeParse({ ...loan, tenureMonths: "601" }).success).toBe(false);
  });

  test("AT-5.7 interest method: Flat by default, Reducing when chosen, nothing else", () => {
    const loan = { ...base, kind: "LOAN" };
    expect(debtInput.parse(loan).interestMethod).toBe("FLAT");
    expect(debtInput.parse({ ...loan, interestMethod: "" }).interestMethod).toBe("FLAT");
    expect(debtInput.parse({ ...loan, interestMethod: "REDUCING" }).interestMethod).toBe(
      "REDUCING",
    );
    expect(debtInput.safeParse({ ...loan, interestMethod: "COMPOUND" }).success).toBe(false);
  });

  test("method may be null (no method) but not a malformed id", () => {
    expect(debtInput.safeParse({ ...base, methodId: null }).success).toBe(true);
    expect(debtInput.safeParse({ ...base, methodId: "nope" }).success).toBe(false);
  });
});

describe("loanTerms", () => {
  test("only loans keep rate and tenure (FR-5.2 drafts are not stored)", () => {
    expect(
      loanTerms({ kind: "BORROWED", ratePct: 10, tenureMonths: 12, interestMethod: "REDUCING" }),
    ).toEqual({ ratePct: null, tenureMonths: null, interestMethod: "FLAT" });
    expect(
      loanTerms({ kind: "LOAN", ratePct: 10, tenureMonths: 12, interestMethod: "REDUCING" }),
    ).toEqual({ ratePct: 10, tenureMonths: 12, interestMethod: "REDUCING" });
    expect(loanTerms({ kind: "LOAN" })).toEqual({
      ratePct: null,
      tenureMonths: null,
      interestMethod: "FLAT",
    });
  });
});

describe("paymentInput (FR-5.4)", () => {
  const pay = { debtId: CUID, amount: "5000", date: "2026-11-20", methodId: CUID, note: "" };

  test("blank note = not given; blank method = none", () => {
    expect(paymentInput.parse({ ...pay, methodId: "" })).toEqual({
      debtId: CUID,
      amount: 5000,
      date: "2026-11-20",
      methodId: null,
    });
  });

  test("BR-5.1 payment amount > 0, at most 2 decimals; a real date", () => {
    for (const amount of ["0", "-5", "abc", "1.234"]) {
      expect(paymentFields.safeParse({ ...pay, amount }).success).toBe(false);
    }
    expect(paymentFields.safeParse({ ...pay, date: "2026-02-30" }).success).toBe(false);
    expect(paymentFields.parse({ ...pay, amount: "879.16" }).amount).toBe(879.16);
  });

  test("needs a well-formed debt id", () => {
    expect(paymentInput.safeParse({ ...pay, debtId: "x" }).success).toBe(false);
  });
});
