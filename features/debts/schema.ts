import { z } from "zod";

import { DEFAULT_INTEREST_METHOD, INTEREST_METHODS, type InterestMethod } from "@/lib/domain/debt";

// Spec 05, UI, data & API (`debtInput`) and BR-5.1. One schema for the debt dialog and the
// Server Actions. Stricter than the spec's sketch in the same ways as the savings schema:
// at most 2 decimals, an upper bound, real calendar days, blank form fields = not given.

const AMOUNT_MESSAGE = "Enter an amount above zero.";
const NAME_MESSAGE = "Add a name.";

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

/** Blank form fields ("" or null) mean "not given". */
const blankToUndefined = (v: unknown) =>
  v === "" || v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

const isoDay = z.string().refine(isIsoDay, "Pick a date.");

export const DEBT_KINDS = ["LENT", "BORROWED", "LOAN"] as const;
export type DebtKindValue = (typeof DEBT_KINDS)[number];

export const debtInput = z
  .object({
    kind: z.enum(DEBT_KINDS),
    personId: z.preprocess(blankToUndefined, z.string().cuid().optional()),
    personName: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .min(1, NAME_MESSAGE)
        .max(60, "Keep the name under 60 characters.")
        .optional(),
    ),
    amount: z.coerce
      .number({ invalid_type_error: AMOUNT_MESSAGE })
      .positive(AMOUNT_MESSAGE)
      .max(1e10, "That amount is too large.")
      .refine(hasAtMostTwoDecimals, "Use at most 2 decimals."),
    date: isoDay,
    dueDate: z.preprocess(blankToUndefined, isoDay.optional()),
    methodId: z.preprocess(
      (v) => (v === "" ? null : v),
      z.string().cuid("Choose a payment method.").nullable(),
    ),
    note: z.preprocess(
      blankToUndefined,
      z.string().trim().max(120, "Keep the note under 120 characters.").optional(),
    ),
    countsInTotals: z.boolean().default(true),
    ratePct: z.preprocess(
      blankToUndefined,
      z.coerce
        .number({ invalid_type_error: "Enter a rate between 0 and 100." })
        .min(0, "Enter a rate between 0 and 100.")
        .max(100, "Enter a rate between 0 and 100.")
        .refine(hasAtMostTwoDecimals, "Use at most 2 decimals.")
        .optional(),
    ),
    tenureMonths: z.preprocess(
      blankToUndefined,
      z.coerce
        .number({ invalid_type_error: "Enter whole months (0–600)." })
        .int("Enter whole months (0–600).")
        .min(0, "Enter whole months (0–600).")
        .max(600, "Enter whole months (0–600).")
        .optional(),
    ),
    /** Spec 05 Formulas: how the loan's interest is worked out. Missing = Flat. */
    interestMethod: z.preprocess(
      blankToUndefined,
      z
        .enum(INTEREST_METHODS, { message: "Choose how interest is charged." })
        .default(DEFAULT_INTEREST_METHOD),
    ),
  })
  .refine((d) => d.personId || d.personName, { message: NAME_MESSAGE, path: ["personName"] });

export type DebtInput = z.output<typeof debtInput>;

/**
 * Loan terms are only kept for loans; other kinds store null rate and tenure and the default
 * method (FR-5.2: drafts stay in the form).
 */
export function loanTerms(
  input: Pick<DebtInput, "kind" | "ratePct" | "tenureMonths"> & {
    interestMethod?: InterestMethod;
  },
): {
  ratePct: number | null;
  tenureMonths: number | null;
  interestMethod: InterestMethod;
} {
  if (input.kind !== "LOAN") {
    return { ratePct: null, tenureMonths: null, interestMethod: DEFAULT_INTEREST_METHOD };
  }
  return {
    ratePct: input.ratePct ?? null,
    tenureMonths: input.tenureMonths ?? null,
    interestMethod: input.interestMethod ?? DEFAULT_INTEREST_METHOD,
  };
}

/** Ids passed separately to the actions. Malformed ids → Not found. */
export const debtId = z.string().cuid();

// ---------- Payments (FR-5.4, BR-5.1, BR-5.4) ----------

/** FR-5.4: what a payment holds. BR-5.1 amount > 0; BR-5.4 overpaying is allowed. */
export const paymentFields = z.object({
  amount: z.coerce
    .number({ invalid_type_error: AMOUNT_MESSAGE })
    .positive(AMOUNT_MESSAGE)
    .max(1e10, "That amount is too large.")
    .refine(hasAtMostTwoDecimals, "Use at most 2 decimals."),
  date: isoDay,
  methodId: z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().cuid("Choose a payment method.").nullable(),
  ),
  note: z.preprocess(
    blankToUndefined,
    z.string().trim().max(120, "Keep the note under 120 characters.").optional(),
  ),
});

/** A new payment on the record `debtId`. */
export const paymentInput = paymentFields.extend({ debtId: z.string().cuid() });

export type PaymentFields = z.output<typeof paymentFields>;
export type PaymentInput = z.output<typeof paymentInput>;

export const paymentId = z.string().cuid();
