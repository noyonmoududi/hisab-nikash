// Debt formulas from docs/specs/05-debts.md ("Formulas"). Pure; money values are plain numbers.
// The only place loan maths lives: every screen, query and AI tool goes through these functions
// with the loan's saved terms (rate, tenure, interest method).

import { round2 } from "./money";

export type DebtKind = "LENT" | "BORROWED" | "LOAN";

/**
 * How a loan's interest is worked out; saved on each loan (`Debt.interestMethod`).
 * FLAT: interest = P × rate% × months ÷ 12 on the full principal; EMI = total ÷ months.
 * REDUCING: bank EMI on the reducing balance, EMI = P·r(1+r)^n / ((1+r)^n − 1).
 */
export const INTEREST_METHODS = ["FLAT", "REDUCING"] as const;
export type InterestMethod = (typeof INTEREST_METHODS)[number];
export const DEFAULT_INTEREST_METHOD: InterestMethod = "FLAT";

export type DebtTerms = {
  kind: DebtKind;
  /** Principal / amount lent or borrowed. */
  amount: number;
  ratePct?: number | null;
  tenureMonths?: number | null;
  /** Loans only; missing = `DEFAULT_INTEREST_METHOD`. */
  interestMethod?: InterestMethod | null;
  /** `YYYY-MM-DD` */
  dueDate?: string | null;
};

/** A numeric value as stored or sent: number, Decimal string or Prisma Decimal. */
type Numeric = number | string | { toString(): string };

/**
 * One mapping from a stored record (Prisma row, view, SQL row) to `DebtTerms`, so every
 * caller reads the loan's saved terms the same way.
 */
export function toDebtTerms(row: {
  kind: DebtKind;
  amount: Numeric;
  ratePct?: Numeric | null;
  tenureMonths?: number | null;
  interestMethod?: InterestMethod | null;
  dueDate?: string | null;
}): DebtTerms {
  return {
    kind: row.kind,
    amount: Number(row.amount),
    ratePct: row.ratePct === null || row.ratePct === undefined ? null : Number(row.ratePct),
    tenureMonths: row.tenureMonths ?? null,
    interestMethod: row.interestMethod ?? DEFAULT_INTEREST_METHOD,
    dueDate: row.dueDate ?? null,
  };
}

export type DebtStatus = "settled" | "overdue" | "due" | "open";

export type DebtInfo = {
  /** EMI rounded to 2 decimals; null unless a loan with tenure > 0. */
  emi: number | null;
  total: number;
  paid: number;
  remaining: number;
  settled: boolean;
  overdue: boolean;
  /** settled > overdue > due (has a due date) > open (no due date). */
  status: DebtStatus;
  /** Share of each payment that is interest (0 for non-loans). */
  interestShare: number;
};

/** Remaining at or below this counts as settled (BR: "Settled = remaining ≤ 0.5"). */
export const SETTLED_THRESHOLD = 0.5;

/** Flat interest for the whole tenure: P × rate% × months ÷ 12 (rate is % per year). */
function flatInterest(principal: number, ratePct: number, months: number): number {
  return (principal * ratePct * months) / 1200;
}

/** Unrounded total payable for a loan with tenure `months` > 0. */
function rawLoanTotal(
  principal: number,
  ratePct: number,
  months: number,
  method: InterestMethod,
): number {
  if (method === "FLAT") return principal + flatInterest(principal, ratePct, months);
  return rawEmi(principal, ratePct, months, method) * months;
}

/**
 * Unrounded EMI. FLAT: (P + P × rate% × n ÷ 12) ÷ n. REDUCING: P·r(1+r)^n / ((1+r)^n − 1),
 * r = rate/1200. Both are P/n at 0%; P when n ≤ 0.
 */
function rawEmi(
  principal: number,
  ratePct: number,
  months: number,
  method: InterestMethod,
): number {
  if (months <= 0) return principal;
  if (method === "FLAT") return (principal + flatInterest(principal, ratePct, months)) / months;
  const r = ratePct / 1200;
  if (r === 0) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

/**
 * Monthly instalment, rounded to 2 decimals.
 * Flat (default): `emi(200000, 13.29, 12)` → 18,881.67 (total 2,26,580).
 * Reducing: `emi(10000, 10, 12, "REDUCING")` → 879.16.
 */
export function emi(
  principal: number,
  ratePct: number,
  months: number,
  method: InterestMethod = DEFAULT_INTEREST_METHOD,
): number {
  return round2(rawEmi(principal, ratePct, months, method));
}

function isAmortisedLoan(d: DebtTerms): boolean {
  return d.kind === "LOAN" && (d.tenureMonths ?? 0) > 0;
}

function methodOf(d: DebtTerms): InterestMethod {
  return d.interestMethod ?? DEFAULT_INTEREST_METHOD;
}

/**
 * Total payable for a loan with tenure: FLAT = P + P × rate% × n ÷ 12; REDUCING = EMI × n
 * (from the unrounded EMI). Anything else: the amount.
 */
export function debtTotal(d: DebtTerms): number {
  if (!isAmortisedLoan(d)) return round2(d.amount);
  return round2(rawLoanTotal(d.amount, d.ratePct ?? 0, d.tenureMonths ?? 0, methodOf(d)));
}

/** (total − principal) ÷ total. 0 when total is not positive. */
export function interestShare(total: number, principal: number): number {
  if (total <= 0) return 0;
  return Math.max(0, (total - principal) / total);
}

/** Interest part of one payment, rounded to 2 decimals ("Loan interest" spending). */
export function interestPart(paymentAmount: number, share: number): number {
  return round2(paymentAmount * share);
}

/** Totals and status for one debt given the sum of its payments and today's date. */
export function debtInfo(d: DebtTerms, paidSum: number, today: string): DebtInfo {
  const total = debtTotal(d);
  const paid = round2(paidSum);
  const remaining = round2(Math.max(0, total - paid));
  const settled = remaining <= SETTLED_THRESHOLD;
  // ISO dates compare correctly as strings.
  const overdue = !settled && !!d.dueDate && d.dueDate < today;
  const status: DebtStatus = settled ? "settled" : overdue ? "overdue" : d.dueDate ? "due" : "open";
  const amortised = isAmortisedLoan(d);
  return {
    emi: amortised ? emi(d.amount, d.ratePct ?? 0, d.tenureMonths ?? 0, methodOf(d)) : null,
    total,
    paid,
    remaining,
    settled,
    overdue,
    status,
    interestShare: amortised ? interestShare(total, d.amount) : 0,
  };
}

/**
 * Interest part of `paidSum` paid on one record: (total − principal) ÷ total × paid,
 * 2 decimals. 0 for anything but a loan with tenure (spec 05 edge case: tenure 0 = no interest).
 * Callers sum each loan's payments in SQL for the period and pass that sum here.
 */
export function loanInterest(d: DebtTerms, paidSum: number): number {
  if (!isAmortisedLoan(d)) return 0;
  return interestPart(paidSum, interestShare(debtTotal(d), d.amount));
}

/** FR-5.4 "Pay 1 EMI": min(EMI, remaining). Null when the record has no EMI. */
export function emiPreset(info: Pick<DebtInfo, "emi" | "remaining">): number | null {
  if (info.emi === null) return null;
  return round2(Math.min(info.emi, info.remaining));
}
