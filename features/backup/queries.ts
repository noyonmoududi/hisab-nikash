import "server-only";

import type { Prisma } from "@prisma/client";

import { DEFAULT_SETTINGS } from "@/features/settings/queries";
import { prisma } from "@/lib/db";

import { BACKUP_VERSION, type Backup } from "./schema";

// Spec 10 FR-10.1: everything the user owns, as a version 1 backup. Every query is scoped by
// `userId`. Ids are the database ids; a restore treats them as file-local labels (BR-10.2).

const iso = (d: Date) => d.toISOString().slice(0, 10);
const isoOrNull = (d: Date | null) => (d ? iso(d) : null);
const money = (d: Prisma.Decimal) => d.toFixed(2);

export async function buildBackup(userId: string, now: Date = new Date()): Promise<Backup> {
  const where = { userId };
  const [
    settings,
    categories,
    methods,
    people,
    expenses,
    budgets,
    budgetOverrides,
    goals,
    goalEntries,
    debts,
    payments,
  ] = await Promise.all([
    prisma.userSettings.findUnique({ where }),
    prisma.category.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.paymentMethod.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.person.findMany({ where, orderBy: { name: "asc" } }),
    prisma.expense.findMany({
      where,
      orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.budget.findMany({ where, orderBy: { id: "asc" } }),
    prisma.budgetOverride.findMany({ where, orderBy: [{ month: "asc" }, { id: "asc" }] }),
    prisma.goal.findMany({ where, orderBy: { id: "asc" } }),
    prisma.goalEntry.findMany({ where, orderBy: [{ date: "asc" }, { id: "asc" }] }),
    prisma.debt.findMany({ where, orderBy: [{ date: "asc" }, { id: "asc" }] }),
    prisma.debtPayment.findMany({ where, orderBy: [{ date: "asc" }, { id: "asc" }] }),
  ]);

  const s = settings ?? DEFAULT_SETTINGS;
  const methodIds = new Set(methods.map((m) => m.id));

  return {
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    settings: {
      currency: s.currency,
      numberFormat: s.numberFormat,
      // A stale default (method gone) would make the file fail its own check.
      defaultMethodId:
        s.defaultMethodId && methodIds.has(s.defaultMethodId) ? s.defaultMethodId : null,
      alertPct: s.alertPct,
      aiLang: s.aiLang,
    },
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      sortOrder: c.sortOrder,
    })),
    methods: methods.map((m) => ({ id: m.id, name: m.name, sortOrder: m.sortOrder })),
    people: people.map((p) => ({ id: p.id, name: p.name })),
    expenses: expenses.map((e) => ({
      id: e.id,
      amount: money(e.amount),
      date: iso(e.date),
      categoryId: e.categoryId,
      methodId: e.methodId,
      note: e.note,
      isDemo: e.isDemo,
    })),
    budgets: budgets.map((b) => ({
      id: b.id,
      scope: b.scope,
      categoryId: b.categoryId,
      limit: money(b.limit),
      isDemo: b.isDemo,
    })),
    budgetOverrides: budgetOverrides.map((o) => ({
      id: o.id,
      budgetId: o.budgetId,
      month: o.month,
      limit: money(o.limit),
    })),
    goals: goals.map((g) => ({
      id: g.id,
      name: g.name,
      target: money(g.target),
      deadline: isoOrNull(g.deadline),
      isDemo: g.isDemo,
    })),
    goalEntries: goalEntries.map((e) => ({
      id: e.id,
      goalId: e.goalId,
      amount: money(e.amount),
      date: iso(e.date),
      methodId: e.methodId,
      isOpening: e.isOpening,
    })),
    debts: debts.map((d) => ({
      id: d.id,
      kind: d.kind,
      personId: d.personId,
      amount: money(d.amount),
      date: iso(d.date),
      dueDate: isoOrNull(d.dueDate),
      note: d.note,
      methodId: d.methodId,
      countsInTotals: d.countsInTotals,
      ratePct: d.ratePct === null ? null : d.ratePct.toFixed(2),
      tenureMonths: d.tenureMonths,
      interestMethod: d.interestMethod,
      isDemo: d.isDemo,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      debtId: p.debtId,
      amount: money(p.amount),
      date: iso(p.date),
      methodId: p.methodId,
      note: p.note,
    })),
  };
}
