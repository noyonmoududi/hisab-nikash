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

// ---------- Option lists (FR-9.1–9.8, Validation row) ----------

/** Trims, collapses inner whitespace, 1–`max` characters. */
const optionName = (max: number) =>
  z
    .string({ invalid_type_error: "Enter a name." })
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "Enter a name.").max(max, `Use at most ${max} characters.`));

/** FR-9.4: names the budgets and loans features use for themselves. */
export const RESERVED_CATEGORY_NAMES = ["Loan interest", "All spending"] as const;

export const alreadyExistsMessage = (name: string) => `“${name}” already exists`;

export const categoryName = optionName(30).superRefine((name, ctx) => {
  const lower = name.toLowerCase();
  if (RESERVED_CATEGORY_NAMES.some((r) => r.toLowerCase() === lower)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: alreadyExistsMessage(name) });
  }
});
export const methodName = optionName(30);
export const personName = optionName(60);

export const colorInput = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour.")
  .transform((s) => s.toLowerCase());

const optionId = z.string().cuid();

export const createCategoryInput = z.object({ name: categoryName, color: colorInput }).strict();
export const renameCategoryInput = z.object({ id: optionId, name: categoryName }).strict();
export const recolorCategoryInput = z.object({ id: optionId, color: colorInput }).strict();
export const createMethodInput = z.object({ name: methodName }).strict();
export const renameMethodInput = z.object({ id: optionId, name: methodName }).strict();
export const createPersonInput = z.object({ name: personName }).strict();
export const renamePersonInput = z.object({ id: optionId, name: personName }).strict();
export const deleteOptionInput = z.object({ id: optionId, moveToId: optionId.optional() }).strict();
export const deletePersonInput = z.object({ id: optionId }).strict();

/** Spec 10 FR-10.4: the word the user types to confirm "Delete all data". */
export const DELETE_ALL_WORD = "DELETE";
