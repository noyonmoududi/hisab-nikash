// Plan T8.2, NFR-4: one user with 10,000 expenses over ~2 years, plus budgets for every
// category, a goal with 24 deposits and a loan with 12 payments.

import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../helpers/db";

export const EXPENSES = 10_000;
const DAYS = 730;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
function addDays(iso: string, n: number) {
  const d = day(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Seeds the data for `userId`, who must already have categories and payment methods. */
export async function seed10k(userId: string) {
  const today = todayInDhaka();
  const [cats, methods] = await Promise.all([
    testDb.category.findMany({ where: { userId }, select: { id: true } }),
    testDb.paymentMethod.findMany({ where: { userId }, select: { id: true } }),
  ]);
  const catIds = cats.map((c) => c.id);
  const methodIds = methods.map((m) => m.id);
  const rows = Array.from({ length: EXPENSES }, (_, i) => ({
    userId,
    amount: (50 + ((i * 7919) % 4950)).toFixed(2),
    date: day(addDays(today, -(i % DAYS))),
    categoryId: catIds[i % catIds.length]!,
    methodId: methodIds[i % methodIds.length]!,
    note: i % 3 === 0 ? `Expense ${i}` : null,
  }));
  for (let i = 0; i < rows.length; i += 2000) {
    await testDb.expense.createMany({ data: rows.slice(i, i + 2000) });
  }
  await testDb.budget.create({ data: { userId, scope: "ALL", limit: "60000.00" } });
  await testDb.budget.createMany({
    data: catIds.map((id) => ({
      userId,
      scope: "CATEGORY" as const,
      categoryId: id,
      limit: "15000.00",
    })),
  });
  const goal = await testDb.goal.create({
    data: { userId, name: "Emergency fund", target: "200000.00" },
  });
  await testDb.goalEntry.createMany({
    data: Array.from({ length: 24 }, (_, i) => ({
      userId,
      goalId: goal.id,
      amount: "5000.00",
      date: day(addDays(today, -30 * i)),
    })),
  });
  const person = await testDb.person.create({ data: { userId, name: "Bank" } });
  const loan = await testDb.debt.create({
    data: {
      userId,
      personId: person.id,
      kind: "LOAN",
      amount: "300000.00",
      date: day(addDays(today, -365)),
      ratePct: "9.00",
      tenureMonths: 36,
    },
  });
  await testDb.debtPayment.createMany({
    data: Array.from({ length: 12 }, (_, i) => ({
      userId,
      debtId: loan.id,
      amount: "9540.00",
      date: day(addDays(today, -30 * i)),
    })),
  });
}

export const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};
