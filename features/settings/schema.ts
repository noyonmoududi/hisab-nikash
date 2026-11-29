import { z } from "zod";

import { DEFAULT_CURRENCY } from "@/lib/domain/money";

// Spec 09 › General preferences and the Validation row. One schema for the settings form
// (per-field checks) and `updateSettings` on the server.

export const ALERT_PCTS = [60, 70, 75, 80, 85, 90, 95] as const;
export const NUMBER_FORMATS = ["LAKH", "INTL"] as const;
export const AI_LANGS = ["EN", "BN"] as const;

/** Trimmed; blank → ৳; 1–4 characters. */
export const currencyInput = z
  .string()
  .trim()
  .transform((s) => s || DEFAULT_CURRENCY)
  .pipe(z.string().max(4, "Use at most 4 characters."));

export const settingsPatch = z
  .object({
    currency: currencyInput,
    numberFormat: z.enum(NUMBER_FORMATS),
    defaultMethodId: z.string().cuid("Choose a payment method."),
    alertPct: z
      .number()
      .refine((n) => (ALERT_PCTS as readonly number[]).includes(n), "Choose a listed percentage."),
    aiLang: z.enum(AI_LANGS),
  })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to update.");

export type SettingsPatch = z.output<typeof settingsPatch>;
