import "server-only";

import { prisma } from "@/lib/db";

import type { Backup } from "./schema";

// Spec 10 FR-10.2: one transaction deletes the user's current data and inserts the backup with
// fresh database ids, remapping the file's references (BR-10.2). Any failure rolls everything
// back, so a failed import changes nothing (BR-10.3). The backup must already be checked by
// `parseBackupFile`. AI usage rows (AiRequest) are not user data in the backup and stay.

export type RestoreCounts = {
  categories: number;
  methods: number;
  people: number;
  expenses: number;
  budgets: number;
  goals: number;
  debts: number;
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const EXPENSE_CHUNK = 5_000;

export async function restoreBackup(userId: string, b: Backup): Promise<RestoreCounts> {
  return prisma.$transaction(
    async (tx) => {
      const where = { userId };
      // Children first: expenses and debts hold Restrict references to categories, methods, people.
      await tx.expense.deleteMany({ where });
      await tx.budget.deleteMany({ where }); // overrides cascade
      await tx.goal.deleteMany({ where }); // entries cascade
      await tx.debt.deleteMany({ where }); // payments cascade
      await tx.person.deleteMany({ where });
      await tx.category.deleteMany({ where });
      await tx.paymentMethod.deleteMany({ where });

      /** file id → new database id, matched through the (unique, case-insensitive) name. */
      const remap = (
        fileRows: { id: string; name: string }[],
        dbRows: { id: string; name: string }[],
      ) => {
        const byName = new Map(dbRows.map((r) => [r.name.toLowerCase(), r.id]));
        return new Map(fileRows.map((r) => [r.id, byName.get(r.name.toLowerCase())!]));
      };
      const select = { id: true, name: true } as const;

      const categories = remap(
        b.categories,
        await tx.category.createManyAndReturn({
          data: b.categories.map(({ name, color, sortOrder }) => ({
            userId,
            name,
            color,
            sortOrder,
          })),
          select,
        }),
      );
      const methods = remap(
        b.methods,
        await tx.paymentMethod.createManyAndReturn({
          data: b.methods.map(({ name, sortOrder }) => ({ userId, name, sortOrder })),
          select,
        }),
      );
      const people = remap(
        b.people,
        await tx.person.createManyAndReturn({
          data: b.people.map(({ name }) => ({ userId, name })),
          select,
        }),
      );
      const method = (id: string | null) => (id === null ? null : methods.get(id)!);

      const settings = {
        currency: b.settings.currency,
        numberFormat: b.settings.numberFormat,
        defaultMethodId: method(b.settings.defaultMethodId),
        alertPct: b.settings.alertPct,
        aiLang: b.settings.aiLang,
      };
      await tx.userSettings.upsert({
        where: { userId },
        update: settings,
        create: { userId, ...settings },
      });

      for (let i = 0; i < b.expenses.length; i += EXPENSE_CHUNK) {
        await tx.expense.createMany({
          data: b.expenses.slice(i, i + EXPENSE_CHUNK).map((e) => ({
            userId,
            amount: e.amount,
            date: day(e.date),
            categoryId: categories.get(e.categoryId)!,
            methodId: method(e.methodId),
            note: e.note,
            isDemo: e.isDemo,
          })),
        });
      }

      const budgets = new Map<string, string>();
      for (const x of b.budgets) {
        const row = await tx.budget.create({
          data: {
            userId,
            scope: x.scope,
            categoryId: x.categoryId === null ? null : categories.get(x.categoryId)!,
            limit: x.limit,
            isDemo: x.isDemo,
          },
          select: { id: true },
        });
        budgets.set(x.id, row.id);
      }
      await tx.budgetOverride.createMany({
        data: b.budgetOverrides.map((o) => ({
          userId,
          budgetId: budgets.get(o.budgetId)!,
          month: o.month,
          limit: o.limit,
        })),
      });

      for (const g of b.goals) {
        await tx.goal.create({
          data: {
            userId,
            name: g.name,
            target: g.target,
            deadline: g.deadline === null ? null : day(g.deadline),
            isDemo: g.isDemo,
            entries: {
              createMany: {
                data: b.goalEntries
                  .filter((e) => e.goalId === g.id)
                  .map((e) => ({
                    userId,
                    amount: e.amount,
                    date: day(e.date),
                    methodId: method(e.methodId),
                    isOpening: e.isOpening,
                  })),
              },
            },
          },
          select: { id: true },
        });
      }

      for (const d of b.debts) {
        await tx.debt.create({
          data: {
            userId,
            kind: d.kind,
            personId: people.get(d.personId)!,
            amount: d.amount,
            date: day(d.date),
            dueDate: d.dueDate === null ? null : day(d.dueDate),
            note: d.note,
            methodId: method(d.methodId),
            countsInTotals: d.countsInTotals,
            ratePct: d.ratePct,
            tenureMonths: d.tenureMonths,
            interestMethod: d.interestMethod,
            isDemo: d.isDemo,
            payments: {
              createMany: {
                data: b.payments
                  .filter((p) => p.debtId === d.id)
                  .map((p) => ({
                    userId,
                    amount: p.amount,
                    date: day(p.date),
                    methodId: method(p.methodId),
                    note: p.note,
                  })),
              },
            },
          },
          select: { id: true },
        });
      }

      return {
        categories: b.categories.length,
        methods: b.methods.length,
        people: b.people.length,
        expenses: b.expenses.length,
        budgets: b.budgets.length,
        goals: b.goals.length,
        debts: b.debts.length,
      };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
