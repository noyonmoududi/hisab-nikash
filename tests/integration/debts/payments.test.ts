import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { getBudgetProgress } from "@/features/budgets/queries";
import {
  addPayment,
  deletePayment,
  getPaymentForEdit,
  updatePayment,
} from "@/features/debts/actions";
import { getDebt, interestBetween, listDebts } from "@/features/debts/queries";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { seedDebt } from "../../helpers/seed";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 05 FR-5.4, FR-5.6, BR-5.1, BR-5.4, BR-5.5, Formulas (interest share); AT-5.3 (server
// side); spec 03 Formulas (ALL spent includes loan interest). CLAUDE.md hard rules 1–6.

const NOT_FOUND = { ok: false, message: "Not found" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function pay(user: SeededUser, debtId: string, over: Record<string, unknown> = {}) {
  return {
    debtId,
    amount: "2000",
    date: "2026-11-10",
    methodId: user.methods.bKash,
    note: "",
    ...over,
  };
}

async function payment(user: SeededUser, debtId: string, amount: string, date: string) {
  return testDb.debtPayment.create({
    data: { debtId, userId: user.id, amount, date: day(date) },
  });
}

describe("addPayment", () => {
  test("AT-5.3 lent ৳5,000, record ৳5,000 received → settled, with the person's name", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { person: "Rakib", amount: "5000", date: "2026-11-01" });
    actAs(a);

    const result = await addPayment(pay(a, debt.id, { amount: "5000" }));

    expect(result).toMatchObject({ ok: true, data: { personName: "Rakib", settled: true } });
    expect(requireUser).toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/debts");
    expect(revalidatePath).toHaveBeenCalledWith("/budgets");
    const view = await getDebt(a.id, debt.id);
    expect(view).toMatchObject({ paid: "5000", paymentCount: 1 });
    expect(view!.payments[0]).toMatchObject({ amount: "5000", methodName: "bKash", note: null });
  });

  test("a part payment is not settled; a payment on an already settled record isn't 'newly settled'", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    actAs(a);

    expect(await addPayment(pay(a, debt.id))).toMatchObject({ ok: true, data: { settled: false } });
    expect(await addPayment(pay(a, debt.id, { amount: "3000" }))).toMatchObject({
      data: { settled: true },
    });
    // BR-5.4: overpaying is allowed; remaining stays clamped at 0.
    expect(await addPayment(pay(a, debt.id, { amount: "100" }))).toMatchObject({
      ok: true,
      data: { settled: false },
    });
    expect((await getDebt(a.id, debt.id))!.paid).toBe("5100");
  });

  test("BR-5.1 amount ≤ 0 → field error, nothing written", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    actAs(a);

    const result = await addPayment(pay(a, debt.id, { amount: "0" }));

    expect(result).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(Array) } });
    expect(await testDb.debtPayment.count({ where: { debtId: debt.id } })).toBe(0);
  });

  test("rule 3: another user's record or method → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const debtA = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    const debtB = await seedDebt(b.id, { amount: "5000", date: "2026-11-01" });
    actAs(a);

    expect(await addPayment(pay(a, debtB.id))).toEqual(NOT_FOUND);
    expect(await addPayment(pay(a, debtA.id, { methodId: b.methods.bKash }))).toEqual(NOT_FOUND);
    expect(
      await testDb.debtPayment.count({ where: { debtId: { in: [debtA.id, debtB.id] } } }),
    ).toBe(0);
  });

  test("rule 2: a userId in the payload is ignored", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    actAs(a);

    await addPayment({ ...pay(a, debt.id), userId: b.id });

    expect(await testDb.debtPayment.count({ where: { userId: a.id } })).toBe(1);
    expect(await testDb.debtPayment.count({ where: { userId: b.id } })).toBe(0);
  });
});

describe("updatePayment / deletePayment", () => {
  test("FR-5.6 edits amount, date, method and note; the payment stays on its record", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    const other = await seedDebt(a.id, { amount: "100", date: "2026-11-01" });
    const p = await payment(a, debt.id, "2000", "2026-11-10");
    actAs(a);

    const result = await updatePayment(p.id, {
      ...pay(a, other.id, { amount: "2500", date: "2026-11-12", note: "Second part" }),
      methodId: a.methods.Cash,
    });

    expect(result).toEqual({ ok: true, data: { id: p.id } });
    const saved = await testDb.debtPayment.findUniqueOrThrow({ where: { id: p.id } });
    expect(saved).toMatchObject({ debtId: debt.id, note: "Second part", methodId: a.methods.Cash });
    expect(saved.amount.toString()).toBe("2500");
    expect(saved.date.toISOString().slice(0, 10)).toBe("2026-11-12");
  });

  test("BR-5.5 deletes one payment; the record and its other payments stay", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    const p1 = await payment(a, debt.id, "1000", "2026-11-10");
    await payment(a, debt.id, "2000", "2026-11-11");
    actAs(a);

    expect(await deletePayment(p1.id)).toEqual({ ok: true, data: undefined });
    expect(await getDebt(a.id, debt.id)).toMatchObject({ paid: "2000", paymentCount: 1 });
  });

  test("rule 3: another user's payment → Not found, unchanged; a malformed id → Not found", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const debtB = await seedDebt(b.id, { amount: "5000", date: "2026-11-01" });
    const pB = await payment(b, debtB.id, "1000", "2026-11-10");
    actAs(a);

    expect(await updatePayment(pB.id, pay(a, debtB.id, { amount: "1" }))).toEqual(NOT_FOUND);
    expect(await deletePayment(pB.id)).toEqual(NOT_FOUND);
    expect(await getPaymentForEdit(pB.id)).toEqual(NOT_FOUND);
    expect(await deletePayment("nope")).toEqual(NOT_FOUND);
    const kept = await testDb.debtPayment.findUniqueOrThrow({ where: { id: pB.id } });
    expect(kept.amount.toString()).toBe("1000");
  });

  test("getPaymentForEdit returns the payment, its record and the dialog options", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { person: "Tania", amount: "3000", date: "2026-11-01" });
    const p = await payment(a, debt.id, "1000", "2026-11-10");
    actAs(a);

    const result = await getPaymentForEdit(p.id);

    expect(result).toMatchObject({
      ok: true,
      data: {
        payment: { id: p.id, amount: "1000", date: "2026-11-10" },
        debt: { id: debt.id, personName: "Tania", paid: "1000" },
        options: { methods: expect.any(Array) },
      },
    });
  });
});

describe("listDebts payments (FR-5.6)", () => {
  test("payments newest first, per record, only the user's", async () => {
    const a = await seedUser("a");
    const debt = await seedDebt(a.id, { amount: "5000", date: "2026-11-01" });
    await payment(a, debt.id, "1000", "2026-11-05");
    await payment(a, debt.id, "2000", "2026-11-20");
    await payment(a, debt.id, "500", "2026-11-10");

    const [view] = await listDebts(a.id);

    expect(view!.payments.map((p) => [p.date, p.amount])).toEqual([
      ["2026-11-20", "2000"],
      ["2026-11-10", "500"],
      ["2026-11-05", "1000"],
    ]);
  });
});

describe("interestBetween (Loan interest)", () => {
  test("interest share of each loan's payments in [from, to]; lent/borrowed/tenure 0 add nothing", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const loan = await seedDebt(a.id, {
      kind: "LOAN",
      person: "BRAC Bank",
      amount: "200000",
      date: "2026-08-01",
      ratePct: "11",
      tenureMonths: 24,
      countsInTotals: false, // old loan: interest still counts as spending
    });
    const small = await seedDebt(a.id, {
      kind: "LOAN",
      person: "IDLC",
      amount: "10000",
      date: "2026-10-01",
      ratePct: "10",
      tenureMonths: 12,
      interestMethod: "REDUCING", // each loan's saved method is used
    });
    const flat = await seedDebt(a.id, {
      kind: "LOAN",
      person: "Uncle",
      amount: "50000",
      date: "2026-10-01",
      tenureMonths: 0,
    });
    const lent = await seedDebt(a.id, { amount: "5000", date: "2026-10-01" });
    await payment(a, loan.id, "9322", "2026-11-01");
    await payment(a, loan.id, "9322", "2026-11-30");
    await payment(a, loan.id, "9322", "2026-10-31"); // outside
    await payment(a, loan.id, "9322", "2026-12-01"); // outside
    await payment(a, small.id, "879.16", "2026-11-15");
    await payment(a, flat.id, "5000", "2026-11-15");
    await payment(a, lent.id, "5000", "2026-11-15");
    const loanB = await seedDebt(b.id, {
      kind: "LOAN",
      amount: "200000",
      date: "2026-08-01",
      ratePct: "11",
      tenureMonths: 24,
    });
    await payment(b, loanB.id, "9322", "2026-11-15"); // another user

    // Flat 2,00,000 at 11% for 24: total 2,44,000, share 44,000 ÷ 2,44,000 → 18,644 × share
    // = 3,362.03. Reducing 10,000 at 10% for 12: 879.16 × 0.052125 = 45.83.
    expect(await interestBetween(a.id, "2026-11-01", "2026-11-30")).toBe("3407.86");
    expect(await interestBetween(a.id, "2026-09-01", "2026-09-30")).toBe("0.00");
  });

  test("spec 03: the ALL budget's spent adds the month's loan interest; category budgets don't", async () => {
    const a = await seedUser("a");
    await testDb.budget.createMany({
      data: [
        { userId: a.id, scope: "ALL", limit: "45000.00" },
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Food, limit: "7000.00" },
      ],
    });
    await testDb.expense.create({
      data: {
        userId: a.id,
        amount: "1000",
        date: day("2026-11-03"),
        categoryId: a.categories.Food,
      },
    });
    const loan = await seedDebt(a.id, {
      kind: "LOAN",
      amount: "200000",
      date: "2026-08-01",
      ratePct: "11",
      tenureMonths: 24,
    });
    await payment(a, loan.id, "9322", "2026-11-30");
    await payment(a, loan.id, "9322", "2026-12-01"); // next month

    const rows = await getBudgetProgress(a.id, "2026-11");

    expect(rows.map((r) => [r.name, r.spent])).toEqual([
      ["All spending", "2681.02"], // 1,000 + flat interest 9,322 × 44,000 ÷ 2,44,000 = 1,681.02
      ["Food", "1000.00"],
    ]);
  });
});
