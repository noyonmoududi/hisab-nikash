import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { createExpense, deleteExpense, updateExpense } from "@/features/expenses/actions";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 02 FR-2.2, FR-2.3, BR-2.1, BR-2.3; spec 01 AT-1.3; CLAUDE.md hard rules 1–5.

const REVALIDATED = ["/transactions", "/dashboard", "/budgets", "/analytics"];

function input(user: SeededUser, overrides: Record<string, unknown> = {}) {
  return {
    amount: "120",
    date: "2026-11-29",
    categoryId: user.categories.Food,
    methodId: user.methods.Cash,
    note: "Lunch",
    ...overrides,
  };
}

async function expenseOf(user: SeededUser, overrides: Record<string, unknown> = {}) {
  return testDb.expense.create({
    data: {
      userId: user.id,
      amount: "250.00",
      date: new Date("2026-11-20T00:00:00Z"),
      categoryId: user.categories.Groceries,
      methodId: user.methods.bKash,
      note: "Bazar",
      ...overrides,
    },
  });
}

describe("createExpense", () => {
  test("FR-2.2 stores the expense for the session user and revalidates", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createExpense(input(a, { amount: "120.5" }));

    expect(result.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const rows = await testDb.expense.findMany({ where: { userId: a.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.amount.toFixed(2)).toBe("120.50");
    expect(rows[0]!.date.toISOString().slice(0, 10)).toBe("2026-11-29");
    expect(rows[0]!.categoryId).toBe(a.categories.Food);
    expect(rows[0]!.methodId).toBe(a.methods.Cash);
    expect(rows[0]!.note).toBe("Lunch");
    if (result.ok) expect(result.data.id).toBe(rows[0]!.id);
    for (const path of REVALIDATED) expect(revalidatePath).toHaveBeenCalledWith(path);
  });

  test("stores no method and an empty note as null", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createExpense(input(a, { methodId: null, note: "   " }));

    expect(result.ok).toBe(true);
    const row = await testDb.expense.findFirstOrThrow({ where: { userId: a.id } });
    expect(row.methodId).toBeNull();
    expect(row.note).toBeNull();
  });

  test("AT-2.6 another user's category id → { ok: false }, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await createExpense(input(b, { categoryId: a.categories.Food }));

    expect(result).toEqual({ ok: false, message: "Not found" });
    expect(await testDb.expense.count()).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("AT-2.6 another user's method id → { ok: false }, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await createExpense(input(b, { methodId: a.methods.Cash }));

    expect(result).toEqual({ ok: false, message: "Not found" });
    expect(await testDb.expense.count()).toBe(0);
  });

  test("BR-2.1 invalid input is rejected on the server with field errors", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createExpense(input(a, { amount: "0" }));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.amount).toEqual(["Enter an amount above zero."]);
    }
    expect(await testDb.expense.count()).toBe(0);
  });

  test("ignores a userId smuggled into the input (hard rule 2)", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await createExpense({ ...input(b), userId: a.id });

    expect(result.ok).toBe(true);
    expect(await testDb.expense.count({ where: { userId: a.id } })).toBe(0);
    expect(await testDb.expense.count({ where: { userId: b.id } })).toBe(1);
  });
});

describe("updateExpense", () => {
  test("FR-2.2 updates the owner's expense", async () => {
    const a = await seedUser("a");
    const existing = await expenseOf(a);
    actAs(a);

    const result = await updateExpense(existing.id, input(a, { amount: "99.99", note: "" }));

    expect(result).toEqual({ ok: true, data: { id: existing.id } });
    const row = await testDb.expense.findUniqueOrThrow({ where: { id: existing.id } });
    expect(row.amount.toFixed(2)).toBe("99.99");
    expect(row.date.toISOString().slice(0, 10)).toBe("2026-11-29");
    expect(row.categoryId).toBe(a.categories.Food);
    expect(row.methodId).toBe(a.methods.Cash);
    expect(row.note).toBeNull();
    for (const path of REVALIDATED) expect(revalidatePath).toHaveBeenCalledWith(path);
  });

  test("AT-1.3 user B updating user A's expense id → { ok: false }, record unchanged", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const existing = await expenseOf(a);
    actAs(b);

    const result = await updateExpense(existing.id, input(b, { amount: "1" }));

    expect(result).toEqual({ ok: false, message: "Not found" });
    const row = await testDb.expense.findUniqueOrThrow({ where: { id: existing.id } });
    expect(row).toEqual(existing);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("BR-2.3 the owner can't move an expense to another user's category", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const existing = await expenseOf(a);
    actAs(a);

    const result = await updateExpense(existing.id, input(a, { categoryId: b.categories.Food }));

    expect(result).toEqual({ ok: false, message: "Not found" });
    const row = await testDb.expense.findUniqueOrThrow({ where: { id: existing.id } });
    expect(row).toEqual(existing);
  });

  test("an unknown or malformed id → Not found", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect(await updateExpense("ckv9m2x1c0000abcd1234efgh", input(a))).toEqual({
      ok: false,
      message: "Not found",
    });
    expect(await updateExpense("../etc", input(a))).toEqual({ ok: false, message: "Not found" });
  });
});

describe("deleteExpense", () => {
  test("FR-2.3 deletes the owner's expense", async () => {
    const a = await seedUser("a");
    const existing = await expenseOf(a);
    actAs(a);

    const result = await deleteExpense(existing.id);

    expect(result.ok).toBe(true);
    expect(await testDb.expense.count()).toBe(0);
    for (const path of REVALIDATED) expect(revalidatePath).toHaveBeenCalledWith(path);
  });

  test("user B deleting user A's expense → { ok: false }, record kept", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const existing = await expenseOf(a);
    actAs(b);

    const result = await deleteExpense(existing.id);

    expect(result).toEqual({ ok: false, message: "Not found" });
    expect(await testDb.expense.findUnique({ where: { id: existing.id } })).toEqual(existing);
  });
});
