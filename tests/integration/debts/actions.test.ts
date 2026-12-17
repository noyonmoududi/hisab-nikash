import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { createDebt, deleteDebt, getDebtForEdit, updateDebt } from "@/features/debts/actions";
import { getDebtFormOptions, listDebts } from "@/features/debts/queries";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 05 FR-5.1–5.3, FR-5.9, BR-5.1–5.3, BR-5.5. CLAUDE.md hard rules 1–6.

const NOT_FOUND = { ok: false, message: "Not found" };

function input(user: SeededUser, over: Record<string, unknown> = {}) {
  return {
    kind: "LENT",
    personName: "Rakib",
    amount: "5000",
    date: "2026-11-01",
    dueDate: "",
    methodId: user.methods.bKash,
    note: "For his exam fees",
    countsInTotals: true,
    ...over,
  };
}

async function created(user: SeededUser, over: Record<string, unknown> = {}) {
  actAs(user);
  const result = await createDebt(input(user, over));
  if (!result.ok) throw new Error(result.message);
  return result.data.id;
}

describe("createDebt", () => {
  test("creates the record and its person; revalidates the five pages", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createDebt(input(a));

    expect(result.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const [debt] = await listDebts(a.id);
    expect(debt).toMatchObject({
      kind: "LENT",
      personName: "Rakib",
      amount: "5000",
      date: "2026-11-01",
      dueDate: null,
      methodName: "bKash",
      note: "For his exam fees",
      countsInTotals: true,
      ratePct: null,
      tenureMonths: null,
      paid: "0",
      paymentCount: 0,
    });
    for (const path of ["/debts", "/transactions", "/dashboard", "/budgets", "/analytics"]) {
      expect(revalidatePath).toHaveBeenCalledWith(path);
    }
  });

  test("FR-5.9 links an existing person case-insensitively instead of creating one", async () => {
    const a = await seedUser("a");
    const person = await testDb.person.create({ data: { userId: a.id, name: "Rakib" } });

    await created(a, { personName: "rakib" });
    await created(a, { personName: "RAKIB", kind: "BORROWED" });

    expect(await testDb.person.count({ where: { userId: a.id } })).toBe(1);
    const debts = await listDebts(a.id);
    expect(debts.map((d) => d.personId)).toEqual([person.id, person.id]);
  });

  test("FR-5.9 people are per user: the same name for another user is a new person", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await testDb.person.create({ data: { userId: b.id, name: "Rakib" } });

    await created(a);

    expect(await testDb.person.count({ where: { userId: a.id, name: "Rakib" } })).toBe(1);
    expect(await testDb.person.count()).toBe(2);
  });

  test("a loan keeps rate and tenure; other kinds drop the drafts (FR-5.2)", async () => {
    const a = await seedUser("a");
    await created(a, {
      kind: "LOAN",
      personName: "BRAC Bank",
      amount: "200000",
      ratePct: "11",
      tenureMonths: "24",
    });
    await created(a, { kind: "BORROWED", personName: "Karim", ratePct: "11", tenureMonths: "24" });

    const debts = await listDebts(a.id);
    expect(debts.map((d) => [d.kind, d.ratePct, d.tenureMonths])).toEqual([
      ["LOAN", "11", 24],
      ["BORROWED", null, null],
    ]);
  });

  test("AT-5.7 a loan saves its interest method; Flat when none is sent", async () => {
    const a = await seedUser("a");
    const loan = { kind: "LOAN", amount: "10000", ratePct: "10", tenureMonths: "12" };
    await created(a, { ...loan, personName: "IDLC", interestMethod: "REDUCING" });
    await created(a, { ...loan, personName: "BRAC Bank" });

    const debts = await listDebts(a.id);
    expect(debts.map((d) => [d.personName, d.interestMethod])).toEqual([
      ["IDLC", "REDUCING"],
      ["BRAC Bank", "FLAT"],
    ]);
  });

  test("AT-5.7 a bad interest method is a field error, nothing saved", async () => {
    const a = await seedUser("a");
    actAs(a);
    const result = await createDebt(input(a, { kind: "LOAN", interestMethod: "COMPOUND" }));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.fieldErrors?.interestMethod).toBeDefined();
    expect(await testDb.debt.count({ where: { userId: a.id } })).toBe(0);
  });

  test("BR-5.2 an old debt can be saved as not counted", async () => {
    const a = await seedUser("a");
    await created(a, { countsInTotals: false });
    expect((await listDebts(a.id))[0]!.countsInTotals).toBe(false);
  });

  test("BR-5.1 blank name and amount ≤ 0 → field errors, nothing written", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createDebt(input(a, { personName: " ", amount: "0" }));

    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        personName: ["Add a name."],
        amount: ["Enter an amount above zero."],
      },
    });
    expect(await testDb.debt.count()).toBe(0);
    expect(await testDb.person.count()).toBe(0);
  });

  test("rule 3: another user's method or person → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const bPerson = await testDb.person.create({ data: { userId: b.id, name: "Bina" } });
    actAs(a);

    expect(await createDebt(input(a, { methodId: b.methods.Cash }))).toEqual(NOT_FOUND);
    expect(await createDebt(input(a, { personName: undefined, personId: bPerson.id }))).toEqual(
      NOT_FOUND,
    );
    expect(await testDb.debt.count()).toBe(0);
    expect(await testDb.person.count({ where: { userId: a.id } })).toBe(0);
  });

  test("rule 2: a userId in the payload is ignored", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(a);

    await createDebt({ ...input(a), userId: b.id });

    expect(await testDb.debt.count({ where: { userId: a.id } })).toBe(1);
    expect(await testDb.debt.count({ where: { userId: b.id } })).toBe(0);
  });
});

describe("updateDebt", () => {
  test("BR-5.3 changing the kind keeps the payments", async () => {
    const a = await seedUser("a");
    const id = await created(a);
    await testDb.debtPayment.create({
      data: { debtId: id, userId: a.id, amount: "2000", date: new Date("2026-11-10T00:00:00Z") },
    });

    const result = await updateDebt(id, input(a, { kind: "BORROWED", amount: "6000" }));

    expect(result).toEqual({ ok: true, data: { id } });
    const [debt] = await listDebts(a.id);
    expect(debt).toMatchObject({ kind: "BORROWED", amount: "6000", paid: "2000", paymentCount: 1 });
  });

  test("renaming to another name links or creates that person; the old one stays", async () => {
    const a = await seedUser("a");
    const id = await created(a);

    await updateDebt(id, input(a, { personName: "Sumon bhai", dueDate: "2026-12-15" }));

    const [debt] = await listDebts(a.id);
    expect(debt).toMatchObject({ personName: "Sumon bhai", dueDate: "2026-12-15" });
    expect(await testDb.person.count({ where: { userId: a.id } })).toBe(2);
  });

  test("switching a loan to borrowed clears its terms", async () => {
    const a = await seedUser("a");
    const id = await created(a, { kind: "LOAN", ratePct: "10", tenureMonths: "12" });

    await updateDebt(
      id,
      input(a, { kind: "BORROWED", ratePct: "10", tenureMonths: "12", interestMethod: "REDUCING" }),
    );

    expect((await listDebts(a.id))[0]).toMatchObject({
      ratePct: null,
      tenureMonths: null,
      interestMethod: "FLAT",
    });
  });

  test("rule 3: another user's record → Not found, unchanged", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await created(b);
    actAs(a);

    expect(await updateDebt(id, input(a, { amount: "1" }))).toEqual(NOT_FOUND);
    expect(await updateDebt("not-a-cuid", input(a))).toEqual(NOT_FOUND);
    expect((await listDebts(b.id))[0]!.amount).toBe("5000");
    expect(await testDb.person.count({ where: { userId: a.id } })).toBe(0);
  });
});

describe("deleteDebt", () => {
  test("BR-5.5 deletes the record and its payments; the person stays", async () => {
    const a = await seedUser("a");
    const id = await created(a);
    await testDb.debtPayment.create({
      data: { debtId: id, userId: a.id, amount: "100", date: new Date("2026-11-10T00:00:00Z") },
    });

    expect(await deleteDebt(id)).toEqual({ ok: true, data: undefined });
    expect(await testDb.debt.count()).toBe(0);
    expect(await testDb.debtPayment.count()).toBe(0);
    expect(await testDb.person.count()).toBe(1);
  });

  test("rule 3: another user's record → Not found, kept", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await created(b);
    actAs(a);

    expect(await deleteDebt(id)).toEqual(NOT_FOUND);
    expect(await testDb.debt.count()).toBe(1);
  });
});

describe("getDebtForEdit (FR-2.11)", () => {
  test("returns the record and the dialog options; another user's record → Not found", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await created(a, { kind: "LOAN", ratePct: "11", tenureMonths: "24" });

    const result = await getDebtForEdit(id);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.debt).toMatchObject({ id, kind: "LOAN", ratePct: "11", tenureMonths: 24 });
      expect(result.data.options.people).toEqual([{ id: expect.any(String), name: "Rakib" }]);
    }

    actAs(b);
    expect(await getDebtForEdit(id)).toEqual(NOT_FOUND);
  });
});

describe("getDebtFormOptions", () => {
  test("only the user's people, sorted by name; the default method", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await testDb.person.createMany({
      data: [
        { userId: a.id, name: "Sumon" },
        { userId: a.id, name: "Karim" },
        { userId: b.id, name: "Other" },
      ],
    });

    const options = await getDebtFormOptions(a.id);
    expect(options.people.map((p) => p.name)).toEqual(["Karim", "Sumon"]);
    expect(options.defaultMethodId).toBe(a.methods.Cash);
  });
});
