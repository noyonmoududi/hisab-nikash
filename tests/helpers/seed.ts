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
