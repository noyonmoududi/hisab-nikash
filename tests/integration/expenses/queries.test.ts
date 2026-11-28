import { describe, expect, test } from "vitest";

import { listLedger } from "@/features/expenses/queries";

import { testDb } from "../../helpers/db";
import { seedUser, type SeededUser } from "../helpers";

// Spec 02 FR-2.4, FR-2.5, FR-2.7, FR-2.9, BR-2.4, BR-2.5; CLAUDE.md hard rule 2.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function expense(
  user: SeededUser,
  date: string,
  amount: string,
  category = "Food",
  note: string | null = null,
  method = "Cash",
) {
  return testDb.expense.create({
    data: {
      userId: user.id,
      amount,
      date: day(date),
      categoryId: user.categories[category]!,
      methodId: user.methods[method]!,
      note,
    },
  });
}

/** Expenses plus one of every other kind; one lent record is "not counted". */
async function mixedHistory(user: SeededUser) {
  await expense(user, "2026-11-29", "120.00", "Food", "Lunch");
  await expense(user, "2026-11-29", "60.00", "Transport", null, "bKash");
  await expense(user, "2026-11-20", "250.50", "Groceries", "Bazar 100%_off");

  const rakib = await testDb.person.create({ data: { userId: user.id, name: "Rakib" } });
  const bank = await testDb.person.create({ data: { userId: user.id, name: "City Bank" } });
  const lent = await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LENT",
      personId: rakib.id,
      amount: "2000",
      date: day("2026-11-25"),
    },
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: lent.id, amount: "500", date: day("2026-11-27") },
  });
  await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LENT",
      personId: rakib.id,
      amount: "9000",
      date: day("2026-11-10"),
      countsInTotals: false,
    },
  });
  const loan = await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "LOAN",
      personId: bank.id,
      amount: "50000",
      date: day("2026-11-05"),
    },
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: loan.id, amount: "4500", date: day("2026-11-26") },
  });
  const goal = await testDb.goal.create({
    data: { userId: user.id, name: "Eid", target: "10000" },
  });
  await testDb.goalEntry.create({
    data: { userId: user.id, goalId: goal.id, amount: "1000", date: day("2026-11-21") },
  });
  await testDb.goalEntry.create({
    data: { userId: user.id, goalId: goal.id, amount: "-300", date: day("2026-11-22") },
  });
}

describe("listLedger", () => {
  test("FR-2.4 all kinds, newest first, grouped by day, with method and category names", async () => {
    const a = await seedUser("a");
    await mixedHistory(a);

    const result = await listLedger(a.id, {}, 1, 25);

    expect(result.total).toBe(10);
    const dates = result.days.map((d) => d.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Set(dates).size).toBe(dates.length);
    const today = result.days[0]!;
    expect(today.date).toBe("2026-11-29");
    expect(today.spent).toBe("180.00");
    expect(today.entries.map((e) => e.title).sort()).toEqual(["Lunch", "Transport"]);
    const ride = today.entries.find((e) => e.title === "Transport")!;
    expect(ride).toMatchObject({
      source: "expense",
      kind: "expense",
      flow: -1,
      amount: "60.00",
      categoryName: "Transport",
      methodName: "bKash",
      countsInTotals: true,
    });
    const kinds = result.days.flatMap((d) => d.entries.map((e) => e.kind)).sort();
    expect(kinds).toEqual(
      [
        "emi",
        "expense",
        "expense",
        "expense",
        "lent",
        "lent",
        "lent_back",
        "loan_in",
        "saved",
        "withdrawn",
      ].sort(),
    );
  });

  test("FR-2.9 / BR-2.4 totals over the filtered set; not-counted rows left out of money in/out", async () => {
    const a = await seedUser("a");
    await mixedHistory(a);

    const { totals } = await listLedger(a.id, {}, 1, 10);

    expect(totals.entries).toBe(10);
    expect(Number(totals.spending)).toBe(430.5);
    // out: expenses 430.50 + lent 2000 + emi 4500 + saved 1000 (the 9000 lent is not counted)
    expect(Number(totals.moneyOut)).toBe(7930.5);
    // in: lent_back 500 + loan_in 50000 + withdrawn 300
    expect(Number(totals.moneyIn)).toBe(50800);
  });

  test("FR-2.5 kind groups and single kinds", async () => {
    const a = await seedUser("a");
    await mixedHistory(a);

    const lending = await listLedger(a.id, { kind: "g:Lending" }, 1, 25);
    expect(lending.total).toBe(3);
    expect(lending.days.flatMap((d) => d.entries.map((e) => e.kind)).sort()).toEqual([
      "lent",
      "lent",
      "lent_back",
    ]);
    expect(Number(lending.totals.spending)).toBe(0);

    const emi = await listLedger(a.id, { kind: "emi" }, 1, 25);
    expect(emi.total).toBe(1);
    expect(emi.days[0]!.entries[0]!.title).toBe("Installment · City Bank");
  });

  test("BR-2.5 search is case-insensitive over title, note and category; wildcards are literal", async () => {
    const a = await seedUser("a");
    await mixedHistory(a);

    expect((await listLedger(a.id, { q: "lunch" }, 1, 25)).total).toBe(1);
    expect((await listLedger(a.id, { q: "GROCER" }, 1, 25)).total).toBe(1); // category name
    expect((await listLedger(a.id, { q: "rakib" }, 1, 25)).total).toBe(3); // debt titles
    expect((await listLedger(a.id, { q: "100%_" }, 1, 25)).total).toBe(1);
    expect((await listLedger(a.id, { q: "%" }, 1, 25)).total).toBe(1);
  });

  test("FR-2.5 category, method and date range", async () => {
    const a = await seedUser("a");
    await mixedHistory(a);

    expect((await listLedger(a.id, { category: a.categories.Food }, 1, 25)).total).toBe(1);
    expect((await listLedger(a.id, { method: a.methods.bKash }, 1, 25)).total).toBe(1);
    const range = await listLedger(a.id, { from: "2026-11-21", to: "2026-11-26" }, 1, 25);
    expect(range.days.map((d) => d.date)).toEqual([
      "2026-11-26",
      "2026-11-25",
      "2026-11-22",
      "2026-11-21",
    ]);
  });

  test("FR-2.7 pages, and an out-of-range page clamps to the last page", async () => {
    const a = await seedUser("a");
    for (let i = 1; i <= 12; i++) {
      await expense(a, `2026-11-${String(i).padStart(2, "0")}`, `${i}.00`);
    }

    const second = await listLedger(a.id, {}, 2, 5);
    expect(second).toMatchObject({ page: 2, pages: 3, offset: 5, rowCount: 5, total: 12 });
    expect(second.days.map((d) => d.date)).toEqual([
      "2026-11-07",
      "2026-11-06",
      "2026-11-05",
      "2026-11-04",
      "2026-11-03",
    ]);

    const clamped = await listLedger(a.id, {}, 99, 5);
    expect(clamped).toMatchObject({ page: 3, offset: 10, rowCount: 2 });

    const empty = await listLedger(a.id, { q: "nothing" }, 4, 5);
    expect(empty).toMatchObject({ page: 1, pages: 1, total: 0, days: [] });
  });

  test("day totals count the whole filtered day, even when it spans two pages", async () => {
    const a = await seedUser("a");
    for (let i = 0; i < 4; i++) await expense(a, "2026-11-29", "10.00");

    const first = await listLedger(a.id, {}, 1, 3);
    const second = await listLedger(a.id, {}, 2, 3);
    expect(first.days[0]!.spent).toBe("40.00");
    expect(second.days[0]!.spent).toBe("40.00");
  });

  test("hard rule 2: never returns another user's rows, even with their category id", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await mixedHistory(a);

    const result = await listLedger(b.id, { category: a.categories.Food }, 1, 25);
    expect(result.total).toBe(0);
    expect((await listLedger(b.id, {}, 1, 25)).total).toBe(0);
  });
});
