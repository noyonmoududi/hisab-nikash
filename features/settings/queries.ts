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

export async function listMethods(userId: string): Promise<MethodOption[]> {
  return prisma.paymentMethod.findMany({
    where: { userId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
}
