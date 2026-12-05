import { z } from "zod";

// Spec 03, UI, data & API. One schema for the budget form and `upsertBudget`.
// The spec's shape, plus messages and the 2-decimal money rule (BR-3.1: limit > 0).

const LIMIT_MESSAGE = "Enter a limit above zero.";

function hasAtMostTwoDecimals(n: number): boolean {
  const cents = n * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

const limit = z.coerce
  .number({ invalid_type_error: LIMIT_MESSAGE })
  .positive(LIMIT_MESSAGE)
  .max(1e10, "That limit is too large.")
  .refine(hasAtMostTwoDecimals, "Use at most 2 decimals.");

export const budgetInput = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("ALL"), limit }),
  z.object({
    scope: z.literal("CATEGORY"),
    categoryId: z.string().cuid("Choose a category."),
    limit,
  }),
]);

export type BudgetInput = z.output<typeof budgetInput>;

/** Spec 03 FR-3.8: a one-month limit. Which months are allowed (BR-3.6) is checked by the action. */
export const budgetOverrideInput = z.object({
  budgetId: z.string().cuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month."),
  limit,
});

export type BudgetOverrideInput = z.output<typeof budgetOverrideInput>;

/** Ids passed separately to `upsertBudget` / `deleteBudget`. Malformed ids → Not found. */
export const budgetId = z.string().cuid();

/** Spec 08 FR-8.13: the picked AI suggestions; each is a repeating limit for one target. */
export const budgetSuggestionsInput = z
  .array(budgetInput)
  .min(1, "Pick at least one budget.")
  .max(20, "Too many budgets.");

export type BudgetSuggestionsInput = z.output<typeof budgetSuggestionsInput>;
