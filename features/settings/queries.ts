import "server-only";

import type { AiLang, NumberFormat } from "@prisma/client";

import { prisma } from "@/lib/db";
import { DEFAULT_CURRENCY, type MoneySettings } from "@/lib/domain/money";

// Spec 09 › General preferences. Defaults match the UserSettings columns in prisma/schema.prisma.

export type UserSettingsView = {
  currency: string;
  numberFormat: NumberFormat;
  defaultMethodId: string | null;
  alertPct: number;
  aiLang: AiLang;
};

export const DEFAULT_SETTINGS: UserSettingsView = {
  currency: DEFAULT_CURRENCY,
  numberFormat: "LAKH",
  defaultMethodId: null,
  alertPct: 80,
  aiLang: "EN",
};

export async function getSettings(userId: string): Promise<UserSettingsView> {
  const row = await prisma.userSettings.findUnique({
    where: { userId },
    select: {
      currency: true,
      numberFormat: true,
      defaultMethodId: true,
      alertPct: true,
      aiLang: true,
    },
  });
  return row ?? DEFAULT_SETTINGS;
}

/** What `formatMoney` / `compactMoney` need. */
export function moneySettingsOf(s: Pick<UserSettingsView, "currency" | "numberFormat">) {
  return { currency: s.currency, numberFormat: s.numberFormat } satisfies MoneySettings;
}

export type MethodOption = { id: string; name: string };

// ---------- Option lists (FR-9.1–9.3) ----------

export type CategoryRow = {
  id: string;
  name: string;
  color: string;
  usage: number; // expenses
  hasBudget: boolean;
};
export type MethodRow = {
  id: string;
  name: string;
  usage: number; // expenses + debts + payments + goal entries
  isDefault: boolean;
};
export type PersonRow = { id: string; name: string; usage: number }; // debts

export type OptionLists = {
  categories: CategoryRow[];
  methods: MethodRow[];
  people: PersonRow[];
};

export async function getOptionLists(userId: string): Promise<OptionLists> {
  const [categories, methods, people, settings] = await Promise.all([
    prisma.category.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        color: true,
        budget: { select: { id: true } },
        _count: { select: { expenses: true } },
      },
    }),
    prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        _count: { select: { expenses: true, debts: true, payments: true, goalEntries: true } },
      },
    }),
    prisma.person.findMany({
      where: { userId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, _count: { select: { debts: true } } },
    }),
    prisma.userSettings.findUnique({ where: { userId }, select: { defaultMethodId: true } }),
  ]);

  return {
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      usage: c._count.expenses,
      hasBudget: c.budget !== null,
    })),
    methods: methods.map((m) => ({
      id: m.id,
      name: m.name,
      usage: m._count.expenses + m._count.debts + m._count.payments + m._count.goalEntries,
      isDefault: m.id === settings?.defaultMethodId,
    })),
    people: people
      .map((p) => ({ id: p.id, name: p.name, usage: p._count.debts }))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })),
  };
}

/** Spec 06 FR-6.9 / spec 10 Data card: any `isDemo` row, so the card offers "Remove example data". */
export async function hasDemoData(userId: string): Promise<boolean> {
  const where = { userId, isDemo: true };
  const found = await Promise.all([
    prisma.expense.findFirst({ where, select: { id: true } }),
    prisma.budget.findFirst({ where, select: { id: true } }),
    prisma.goal.findFirst({ where, select: { id: true } }),
    prisma.debt.findFirst({ where, select: { id: true } }),
  ]);
  return found.some(Boolean);
}
