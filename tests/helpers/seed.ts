// Option lists for e2e users. `createTestUser` only creates the `User` row, and
// lib/auth/first-sign-in.ts can't be imported here (`server-only`), so this keeps a short
// copy of the defaults: enough categories and methods for the expense form.

import { testDb } from "./db";

const CATEGORIES = [
  { name: "Food", color: "#2f7fb5" },
  { name: "Groceries", color: "#e07b39" },
  { name: "Transport", color: "#3aa676" },
];
const METHODS = ["Cash", "bKash", "Nagad"];

export type SeededOptions = {
  categories: Record<string, string>; // name → id
  methods: Record<string, string>; // name → id
};

/** Creates categories, methods and settings (default method Cash) for `userId`. */
export async function seedOptions(userId: string): Promise<SeededOptions> {
  return testDb.$transaction(async (tx) => {
    const categories: Record<string, string> = {};
    for (const [i, c] of CATEGORIES.entries()) {
      const row = await tx.category.create({ data: { userId, ...c, sortOrder: i } });
      categories[c.name] = row.id;
    }
    const methods: Record<string, string> = {};
    for (const [i, name] of METHODS.entries()) {
      const row = await tx.paymentMethod.create({ data: { userId, name, sortOrder: i } });
      methods[name] = row.id;
    }
    await tx.userSettings.create({ data: { userId, defaultMethodId: methods.Cash } });
    return { categories, methods };
  });
}

export type SeedDebt = {
  kind?: "LENT" | "BORROWED" | "LOAN";
  person?: string;
  amount: string;
  date: string; // YYYY-MM-DD
  dueDate?: string;
  note?: string;
  methodId?: string | null;
  countsInTotals?: boolean;
  ratePct?: string;
  tenureMonths?: number;
  /** Default: the column default (FLAT). */
  interestMethod?: "FLAT" | "REDUCING";
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Creates a debt record (and its person, reusing one with the same name) for `userId`. */
export async function seedDebt(userId: string, d: SeedDebt) {
  const name = d.person ?? "Rakib";
  const person =
    (await testDb.person.findFirst({ where: { userId, name } })) ??
    (await testDb.person.create({ data: { userId, name } }));
  return testDb.debt.create({
    data: {
      userId,
      personId: person.id,
      kind: d.kind ?? "LENT",
      amount: d.amount,
      date: day(d.date),
      dueDate: d.dueDate ? day(d.dueDate) : null,
      note: d.note ?? null,
      methodId: d.methodId ?? null,
      countsInTotals: d.countsInTotals ?? true,
      ratePct: d.ratePct ?? null,
      tenureMonths: d.tenureMonths ?? null,
      ...(d.interestMethod ? { interestMethod: d.interestMethod } : {}),
    },
  });
}
