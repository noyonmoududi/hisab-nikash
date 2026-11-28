import "server-only";

import { prisma } from "@/lib/db";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 02. `listLedger` (FR-2.4–2.9) comes in T2.2.

export type ExpenseFormOptions = {
  categories: { id: string; name: string; color: string }[];
  methods: { id: string; name: string }[];
  defaultMethodId: string | null;
  /** FR-2.1: today in Asia/Dhaka, computed on the server. */
  today: string;
};

/** Everything the expense form needs, scoped to `userId`. */
export async function getExpenseFormOptions(userId: string): Promise<ExpenseFormOptions> {
  const [categories, methods, settings] = await Promise.all([
    prisma.category.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, color: true },
    }),
    prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.userSettings.findUnique({ where: { userId }, select: { defaultMethodId: true } }),
  ]);

  const defaultMethodId = methods.some((m) => m.id === settings?.defaultMethodId)
    ? settings!.defaultMethodId
    : null;

  return { categories, methods, defaultMethodId, today: todayInDhaka() };
}
