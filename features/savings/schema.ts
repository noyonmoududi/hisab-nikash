import { z } from "zod";

// Spec 04, UI, data & API. One set of schemas for the goal forms and the Server Actions.
// BR-4.1: name required, target > 0, each amount > 0. Messages follow the design prototype.

const TARGET_MESSAGE = "Enter a target above zero.";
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

const money = (message: string) =>
  z.coerce
    .number({ invalid_type_error: message })
    .positive(message)
    .max(1e10, "That amount is too large.")
    .refine(hasAtMostTwoDecimals, "Use at most 2 decimals.");

const isoDay = z.string().refine(isIsoDay, "Pick a date.");

/** Blank form fields ("" or null) mean "not given". */
const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** FR-4.2: what editing a goal changes. */
export const goalInput = z.object({
  name: z
    .string({ required_error: "Give the goal a name." })
    .trim()
    .min(1, "Give the goal a name.")
    .max(60, "Keep the name under 60 characters."),
  target: money(TARGET_MESSAGE),
  deadline: z.preprocess(blankToUndefined, isoDay.optional()),
});

export type GoalInput = z.output<typeof goalInput>;

/** FR-4.1: a new goal, with an optional opening amount. */
export const createGoalInput = goalInput.extend({
  openingAmount: z.preprocess(blankToUndefined, money(AMOUNT_MESSAGE).optional()),
  /** "I saved this before I started using HisabNikash" (BR-4.3). */
  openingIsPre: z.boolean().default(true),
});

export type CreateGoalInput = z.output<typeof createGoalInput>;

/** FR-4.3: one "Add money" (in) or "Withdraw" (out) entry. */
export const goalEntryFields = z.object({
  direction: z.enum(["in", "out"]),
  amount: money(AMOUNT_MESSAGE),
  date: isoDay,
  methodId: z.string().cuid("Choose a payment method.").nullable(),
});

export const goalEntryInput = goalEntryFields.extend({ goalId: z.string().cuid() });

export type GoalEntryInput = z.output<typeof goalEntryInput>;
export type GoalEntryFields = z.output<typeof goalEntryFields>;

/** Ids passed separately to the actions. Malformed ids → Not found. */
export const savingsId = z.string().cuid();
