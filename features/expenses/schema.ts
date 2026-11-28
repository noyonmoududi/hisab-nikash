import { z } from "zod";

// Spec 02, Data & API. One schema for the form (react-hook-form) and the Server Actions.
// Messages: BR-2.1 copy from the spec; the rest follow the design prototype.

const AMOUNT_MESSAGE = "Enter an amount above zero.";

/** True when `n` has at most two decimals (tolerates float noise such as 1.15 * 100). */
function hasAtMostTwoDecimals(n: number): boolean {
  const cents = n * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

/** A real calendar day in `YYYY-MM-DD` form (rejects 2026-02-30). */
function isIsoDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export const expenseInput = z.object({
  amount: z.coerce
    .number({ invalid_type_error: AMOUNT_MESSAGE })
    .positive(AMOUNT_MESSAGE) // BR-2.1
    .max(1e10, "That amount is too large.")
    .refine(hasAtMostTwoDecimals, "Use at most 2 decimals."), // BR-2.1
  // Spec: regex /^\d{4}-\d{2}-\d{2}$/; also rejects impossible days. BR-2.2: future dates allowed.
  date: z.string().refine(isIsoDay, "Pick a date."),
  categoryId: z.string().cuid("Choose a category."),
  methodId: z.string().cuid("Choose a payment method.").nullable(),
  note: z.string().trim().max(120, "Keep the note under 120 characters.").optional(),
});

export type ExpenseInput = z.output<typeof expenseInput>;

/** Ids passed separately to `updateExpense` / `deleteExpense`. Malformed ids → Not found. */
export const expenseId = z.string().cuid();
