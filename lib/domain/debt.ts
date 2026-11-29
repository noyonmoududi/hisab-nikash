// Debt formulas from docs/specs/05-debts.md ("Formulas"). Pure; money values are plain numbers.

import { round2 } from "./money";

export type DebtKind = "LENT" | "BORROWED" | "LOAN";

export type DebtTerms = {
  kind: DebtKind;
  /** Principal / amount lent or borrowed. */
  amount: number;
  ratePct?: number | null;
  tenureMonths?: number | null;
  /** `YYYY-MM-DD` */
  dueDate?: string | null;
};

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

/** Unrounded EMI. EMI = P·r(1+r)^n / ((1+r)^n − 1), r = rate/1200; P/n at 0%. */
function rawEmi(principal: number, ratePct: number, months: number): number {
  if (months <= 0) return principal;
  const r = ratePct / 1200;
  if (r === 0) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

/** Monthly instalment, rounded to 2 decimals. `emi(10000, 10, 12)` → 879.16. */
export function emi(principal: number, ratePct: number, months: number): number {
  return round2(rawEmi(principal, ratePct, months));
}

function isAmortisedLoan(d: DebtTerms): boolean {
  return d.kind === "LOAN" && (d.tenureMonths ?? 0) > 0;
}

/** Total payable: EMI × n for a loan with tenure (from the unrounded EMI), else the amount. */
export function debtTotal(d: DebtTerms): number {
  if (!isAmortisedLoan(d)) return round2(d.amount);
  const n = d.tenureMonths ?? 0;
  return round2(rawEmi(d.amount, d.ratePct ?? 0, n) * n);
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
    emi: amortised ? emi(d.amount, d.ratePct ?? 0, d.tenureMonths ?? 0) : null,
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
