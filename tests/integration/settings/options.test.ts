import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { getExpenseFormOptions } from "@/features/expenses/queries";
import {
  createCategory,
  createMethod,
  createPerson,
  deleteCategory,
  deleteMethod,
  deletePerson,
  recolorCategory,
  renameCategory,
  renameMethod,
  renamePerson,
} from "@/features/settings/actions";
import { getOptionLists } from "@/features/settings/queries";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 09 › Option lists, Rename and delete effects; AT-9.1, AT-9.2, AT-9.3, AT-9.6;
// spec 10 AT-10.4. CLAUDE.md hard rules 1–6.

const day = (s: string) => new Date(`${s}T00:00:00Z`);

async function addExpenses(user: SeededUser, categoryId: string, n: number, methodId?: string) {
  await testDb.expense.createMany({
    data: Array.from({ length: n }, (_, i) => ({
      userId: user.id,
      amount: `${100 + i}.00`,
      date: day("2026-11-20"),
      categoryId,
      methodId: methodId ?? user.methods.Cash,
    })),
  });
}

async function addDebt(user: SeededUser, personName: string, methodId?: string) {
  const person = await testDb.person.create({ data: { userId: user.id, name: personName } });
  const debt = await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LENT",
      personId: person.id,
      amount: "2000.00",
      date: day("2026-11-01"),
      methodId,
    },
  });
  return { person, debt };
}

describe("categories", () => {
  test("AT-9.1 add category 'Pets': appears last and in the expense form", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createCategory({ name: "  Pets ", color: "#AA5500" });

    expect(result.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const options = await getExpenseFormOptions(a.id);
    expect(options.categories.at(-1)).toMatchObject({ name: "Pets", color: "#aa5500" });
    const lists = await getOptionLists(a.id);
    expect(lists.categories.at(-1)).toMatchObject({ name: "Pets", usage: 0 });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  test("AT-9.6 'food' exists → adding 'Food' is rejected", async () => {
    const a = await seedUser("a");
    actAs(a);
    expect((await renameCategory({ id: a.categories.Food, name: "food" })).ok).toBe(true);

    const result = await createCategory({ name: "Food", color: "#123456" });

    expect(result).toMatchObject({ ok: false, message: "“Food” already exists" });
    expect(await testDb.category.count({ where: { userId: a.id } })).toBe(14);
  });

  test("FR-9.4 reserved names are rejected; another user's names don't clash", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);
    expect((await createCategory({ name: "Pets", color: "#123456" })).ok).toBe(true);
    actAs(a);

    expect((await createCategory({ name: "Loan interest", color: "#123456" })).ok).toBe(false);
    expect((await createCategory({ name: "pets", color: "#123456" })).ok).toBe(true);
  });

  test("AT-9.2 rename Food (77 expenses) → all show the new name; one row updated", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Food, 77);
    const before = await testDb.expense.findMany({
      where: { userId: a.id },
      select: { id: true, updatedAt: true },
    });
    actAs(a);

    const result = await renameCategory({ id: a.categories.Food, name: "Food & Dining" });

    expect(result.ok).toBe(true);
    const shown = await testDb.expense.findMany({
      where: { userId: a.id },
      select: { id: true, updatedAt: true, category: { select: { name: true } } },
    });
    expect(shown).toHaveLength(77);
    expect(shown.every((e) => e.category.name === "Food & Dining")).toBe(true);
    // Expenses themselves were not touched: only the Category row changed.
    const updatedAt = new Map(before.map((e) => [e.id, e.updatedAt.getTime()]));
    expect(shown.every((e) => updatedAt.get(e.id) === e.updatedAt.getTime())).toBe(true);
  });

  test("rename to its own name in another case is allowed; to a sibling's name is not", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await renameCategory({ id: a.categories.Food, name: "FOOD" })).ok).toBe(true);
    expect(await renameCategory({ id: a.categories.Food, name: "groceries" })).toMatchObject({
      ok: false,
      message: "“groceries” already exists",
    });
  });

  test("recolour updates Category.color", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await recolorCategory({ id: a.categories.Food, color: "#00FF00" })).ok).toBe(true);
    const row = await testDb.category.findUniqueOrThrow({ where: { id: a.categories.Food } });
    expect(row.color).toBe("#00ff00");
  });

  test("delete unused category deletes it", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await deleteCategory(a.categories.Rent)).ok).toBe(true);
    expect(await testDb.category.count({ where: { id: a.categories.Rent } })).toBe(0);
  });

  test("an unused category with a budget is deleted with its budget", async () => {
    const a = await seedUser("a");
    await testDb.budget.create({
      data: { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Rent, limit: "500.00" },
    });
    actAs(a);

    expect((await deleteCategory(a.categories.Rent)).ok).toBe(true);
    expect(await testDb.budget.count({ where: { userId: a.id } })).toBe(0);
  });

  test("AT-10.4 used category, delete without target → still used on n records", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Transport, 3);
    actAs(a);

    const result = await deleteCategory(a.categories.Transport);

    expect(result).toEqual({ ok: false, message: "It's still used on 3 records." });
    expect(await testDb.category.count({ where: { id: a.categories.Transport } })).toBe(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("AT-9.3 Transport used with a budget → move to Other: expenses and budget move", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Transport, 4);
    await addExpenses(a, a.categories.Other, 1);
    await testDb.budget.create({
      data: {
        userId: a.id,
        scope: "CATEGORY",
        categoryId: a.categories.Transport,
        limit: "3500.00",
      },
    });
    actAs(a);

    const result = await deleteCategory(a.categories.Transport, a.categories.Other);

    expect(result.ok).toBe(true);
    expect(await testDb.category.count({ where: { id: a.categories.Transport } })).toBe(0);
    expect(await testDb.expense.count({ where: { categoryId: a.categories.Other } })).toBe(5);
    const budget = await testDb.budget.findFirstOrThrow({ where: { userId: a.id } });
    expect(budget).toMatchObject({ categoryId: a.categories.Other });
    expect(budget.limit.toFixed(2)).toBe("3500.00");
  });

  test("AT-9.3 target already has a budget → the moved category's budget is dropped", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Transport, 2);
    await testDb.budget.createMany({
      data: [
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Transport, limit: "3500.00" },
        { userId: a.id, scope: "CATEGORY", categoryId: a.categories.Other, limit: "1000.00" },
      ],
    });
    actAs(a);

    expect((await deleteCategory(a.categories.Transport, a.categories.Other)).ok).toBe(true);

    const budgets = await testDb.budget.findMany({ where: { userId: a.id } });
    expect(budgets).toHaveLength(1);
    expect(budgets[0]).toMatchObject({ categoryId: a.categories.Other });
    expect(budgets[0]!.limit.toFixed(2)).toBe("1000.00");
    expect(await testDb.expense.count({ where: { categoryId: a.categories.Other } })).toBe(2);
  });

  test("move target must be another category owned by the user", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await addExpenses(a, a.categories.Transport, 2);
    actAs(a);

    expect(await deleteCategory(a.categories.Transport, b.categories.Other)).toEqual({
      ok: false,
      message: "Not found",
    });
    expect(await deleteCategory(a.categories.Transport, a.categories.Transport)).toMatchObject({
      ok: false,
    });
    expect(await testDb.expense.count({ where: { categoryId: a.categories.Transport } })).toBe(2);
  });

  test("FR-9.7 the last category cannot be deleted", async () => {
    const a = await seedUser("a");
    await testDb.category.deleteMany({
      where: { userId: a.id, id: { not: a.categories.Food } },
    });
    actAs(a);

    const result = await deleteCategory(a.categories.Food);

    expect(result).toEqual({ ok: false, message: "You need at least one category." });
    expect(await testDb.category.count({ where: { userId: a.id } })).toBe(1);
  });

  test("another user's category → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    expect(await renameCategory({ id: a.categories.Food, name: "Mine" })).toEqual({
      ok: false,
      message: "Not found",
    });
    expect(await recolorCategory({ id: a.categories.Food, color: "#000000" })).toEqual({
      ok: false,
      message: "Not found",
    });
    expect(await deleteCategory(a.categories.Rent)).toEqual({ ok: false, message: "Not found" });
    const row = await testDb.category.findUniqueOrThrow({ where: { id: a.categories.Food } });
    expect(row.name).toBe("Food");
    expect(await testDb.category.count({ where: { id: a.categories.Rent } })).toBe(1);
  });
});

describe("payment methods", () => {
  test("add appears last; duplicates rejected case-insensitively", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await createMethod({ name: "Upay" })).ok).toBe(true);
    expect(await createMethod({ name: "BKASH" })).toMatchObject({
      ok: false,
      message: "“BKASH” already exists",
    });
    const lists = await getOptionLists(a.id);
    expect(lists.methods.map((m) => m.name)).toEqual([
      "Cash",
      "bKash",
      "Nagad",
      "Rocket",
      "Bank",
      "Card",
      "Upay",
    ]);
  });

  test("usage counts expenses, debts, payments and goal entries; default flagged", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Food, 2, a.methods.bKash);
    const { debt } = await addDebt(a, "Rakib", a.methods.bKash);
    await testDb.debtPayment.create({
      data: {
        userId: a.id,
        debtId: debt.id,
        amount: "500.00",
        date: day("2026-11-10"),
        methodId: a.methods.bKash,
      },
    });
    const goal = await testDb.goal.create({
      data: { userId: a.id, name: "Laptop", target: "80000.00" },
    });
    await testDb.goalEntry.create({
      data: {
        userId: a.id,
        goalId: goal.id,
        amount: "1000.00",
        date: day("2026-11-05"),
        methodId: a.methods.bKash,
      },
    });

    const lists = await getOptionLists(a.id);

    expect(lists.methods.find((m) => m.id === a.methods.bKash)).toMatchObject({
      usage: 5,
      isDefault: false,
    });
    expect(lists.methods.find((m) => m.id === a.methods.Cash)).toMatchObject({
      usage: 0,
      isDefault: true,
    });
  });

  test("rename updates one row", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await renameMethod({ id: a.methods.Bank, name: "City Bank" })).ok).toBe(true);
    const row = await testDb.paymentMethod.findUniqueOrThrow({ where: { id: a.methods.Bank } });
    expect(row.name).toBe("City Bank");
  });

  test("delete used method → target moves every reference and the default", async () => {
    const a = await seedUser("a");
    await addExpenses(a, a.categories.Food, 2, a.methods.Cash);
    const { debt } = await addDebt(a, "Rakib", a.methods.Cash);
    await testDb.debtPayment.create({
      data: {
        userId: a.id,
        debtId: debt.id,
        amount: "500.00",
        date: day("2026-11-10"),
        methodId: a.methods.Cash,
      },
    });
    const goal = await testDb.goal.create({
      data: { userId: a.id, name: "Laptop", target: "80000.00" },
    });
    await testDb.goalEntry.create({
      data: {
        userId: a.id,
        goalId: goal.id,
        amount: "1000.00",
        date: day("2026-11-05"),
        methodId: a.methods.Cash,
      },
    });
    actAs(a);

    expect(await deleteMethod(a.methods.Cash)).toEqual({
      ok: false,
      message: "It's still used on 5 records.",
    });
    const result = await deleteMethod(a.methods.Cash, a.methods.Nagad);

    expect(result.ok).toBe(true);
    const nagad = a.methods.Nagad;
    expect(await testDb.expense.count({ where: { methodId: nagad } })).toBe(2);
    expect(await testDb.debt.count({ where: { methodId: nagad } })).toBe(1);
    expect(await testDb.debtPayment.count({ where: { methodId: nagad } })).toBe(1);
    expect(await testDb.goalEntry.count({ where: { methodId: nagad } })).toBe(1);
    const settings = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    expect(settings.defaultMethodId).toBe(nagad);
  });

  test("delete unused default method → default becomes the first remaining method", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await deleteMethod(a.methods.Cash)).ok).toBe(true);

    const settings = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    expect(settings.defaultMethodId).toBe(a.methods.bKash);
  });

  test("FR-9.7 the last method cannot be deleted", async () => {
    const a = await seedUser("a");
    await testDb.paymentMethod.deleteMany({
      where: { userId: a.id, id: { not: a.methods.Cash } },
    });
    actAs(a);

    expect(await deleteMethod(a.methods.Cash)).toEqual({
      ok: false,
      message: "You need at least one payment method.",
    });
  });

  test("another user's method or target → Not found", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await addExpenses(b, b.categories.Food, 1, b.methods.Cash);
    actAs(b);

    expect(await renameMethod({ id: a.methods.Cash, name: "X" })).toEqual({
      ok: false,
      message: "Not found",
    });
    expect(await deleteMethod(a.methods.Card)).toEqual({ ok: false, message: "Not found" });
    expect(await deleteMethod(b.methods.Cash, a.methods.Card)).toEqual({
      ok: false,
      message: "Not found",
    });
  });
});

describe("people", () => {
  test("add, sorted by name, usage counts debts; duplicates rejected", async () => {
    const a = await seedUser("a");
    await addDebt(a, "Rakib");
    actAs(a);

    expect((await createPerson({ name: "  BRAC  Bank " })).ok).toBe(true);
    expect(await createPerson({ name: "rakib" })).toMatchObject({
      ok: false,
      message: "“rakib” already exists",
    });

    const lists = await getOptionLists(a.id);
    expect(lists.people).toEqual([
      expect.objectContaining({ name: "BRAC Bank", usage: 0 }),
      expect.objectContaining({ name: "Rakib", usage: 1 }),
    ]);
  });

  test("rename updates one row", async () => {
    const a = await seedUser("a");
    const { person } = await addDebt(a, "Rakib");
    actAs(a);

    expect((await renamePerson({ id: person.id, name: "Rakib Hasan" })).ok).toBe(true);
    const row = await testDb.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(row.name).toBe("Rakib Hasan");
  });

  test("FR-9.8 a person used on a debt cannot be deleted; an unused one can", async () => {
    const a = await seedUser("a");
    const { person } = await addDebt(a, "Rakib");
    const unused = await testDb.person.create({ data: { userId: a.id, name: "Sumi" } });
    actAs(a);

    expect(await deletePerson(person.id)).toEqual({
      ok: false,
      message: "Used on 1 record. Rename it instead.",
    });
    expect((await deletePerson(unused.id)).ok).toBe(true);
    expect(await testDb.person.count({ where: { userId: a.id } })).toBe(1);
  });

  test("another user's person → Not found", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const sumi = await testDb.person.create({ data: { userId: a.id, name: "Sumi" } });
    actAs(b);

    expect(await deletePerson(sumi.id)).toEqual({ ok: false, message: "Not found" });
    expect(await renamePerson({ id: sumi.id, name: "X" })).toEqual({
      ok: false,
      message: "Not found",
    });
  });
});
