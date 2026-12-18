import "server-only";

import { prisma } from "@/lib/db";

import type { Backup } from "./schema";

// Spec 10 FR-10.2: one transaction deletes the user's expenses, budgets, goals and debts and
// inserts the backup's with fresh database ids, remapping the file's references (BR-10.2).
// Categories, methods and people are kept: each one in the file is matched to the user's own by
// name (case-insensitive, like the unique indexes) or created after them. Settings change only
// when the file has them. Any failure rolls everything back, so a failed import changes nothing
// (BR-10.3). The backup must already be checked by `parseBackupFile`. AI usage rows (AiRequest)
// are not user data in the backup and stay.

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
const FALLBACK_COLOR = "#7a7f8c";

type Named = { id: string; name: string };

/**
 * file id → database id for `fileRows`, matched by name to `own` (the user's rows). Rows with a
 * new name are created by `create` (given their position after the user's own) and matched by
 * the names it returns.
 */
async function keepByName<T extends Named>(
  fileRows: T[],
  own: (Named & { sortOrder?: number })[],
  create: (rows: { row: T; sortOrder: number }[]) => Promise<Named[]>,
): Promise<{ ids: Map<string, string>; matched: { row: T; id: string }[] }> {
  const byName = new Map(own.map((r) => [r.name.toLowerCase(), r.id]));
  const matched: { row: T; id: string }[] = [];
  const fresh: T[] = [];
  for (const row of fileRows) {
    const id = byName.get(row.name.toLowerCase());
    if (id) matched.push({ row, id });
    else fresh.push(row);
  }
  let next = own.reduce((max, r) => Math.max(max, (r.sortOrder ?? -1) + 1), 0);
  const created = fresh.length
    ? await create(fresh.map((row) => ({ row, sortOrder: next++ })))
    : [];
  for (const r of created) byName.set(r.name.toLowerCase(), r.id);
  return {
    ids: new Map(fileRows.map((r) => [r.id, byName.get(r.name.toLowerCase())!])),
    matched,
  };
}

const bySortOrder = <T extends { sortOrder?: number }>(rows: T[]) =>
  rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.sortOrder ?? a.i) - (b.row.sortOrder ?? b.i) || a.i - b.i)
    .map(({ row }) => row);

export async function restoreBackup(userId: string, b: Backup): Promise<RestoreCounts> {
  return prisma.$transaction(
    async (tx) => {
      const where = { userId };
      await tx.expense.deleteMany({ where });
      await tx.budget.deleteMany({ where }); // overrides cascade
      await tx.goal.deleteMany({ where }); // entries cascade
      await tx.debt.deleteMany({ where }); // payments cascade

      const select = { id: true, name: true } as const;
      const [ownCategories, ownMethods, ownPeople] = await Promise.all([
        tx.category.findMany({ where, select: { ...select, sortOrder: true, color: true } }),
        tx.paymentMethod.findMany({ where, select: { ...select, sortOrder: true } }),
        tx.person.findMany({ where, select }),
      ]);

      const cat = await keepByName(bySortOrder(b.categories), ownCategories, (rows) =>
        tx.category.createManyAndReturn({
          data: rows.map(({ row, sortOrder }) => ({
            userId,
            name: row.name,
            color: row.color ?? FALLBACK_COLOR,
            sortOrder,
          })),
          select,
        }),
      );
      // A matched category takes the file's colour when it has one; its place stays.
      const colorOf = new Map(ownCategories.map((c) => [c.id, c.color]));
      for (const { row, id } of cat.matched) {
        if (row.color && row.color !== colorOf.get(id)) {
          await tx.category.update({ where: { id, userId }, data: { color: row.color } });
        }
      }
      const categories = cat.ids;

      const methods = (
        await keepByName(bySortOrder(b.methods), ownMethods, (rows) =>
          tx.paymentMethod.createManyAndReturn({
            data: rows.map(({ row, sortOrder }) => ({ userId, name: row.name, sortOrder })),
            select,
          }),
        )
      ).ids;
      const people = (
        await keepByName(b.people, ownPeople, (rows) =>
          tx.person.createManyAndReturn({
            data: rows.map(({ row }) => ({ userId, name: row.name })),
            select,
          }),
        )
      ).ids;
      const method = (id: string | null) => (id === null ? null : methods.get(id)!);

      if (b.settings) {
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
      }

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
