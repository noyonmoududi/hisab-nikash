// Dashboard pace from docs/specs/06-dashboard.md ("Formulas"). Pure.

import { round2 } from "./money";

export type PaceInput = {
  /** Spent so far this month (expenses + loan interest). */
  spent: number;
  /** Last month's total; null or 0 means "No data for last month". */
  lastMonthTotal: number | null;
  lastMonthDays: number;
  /** Today's day of the month, 1-based. */
  today: number;
};

/**
 * Pace = spent − (last month total ÷ last month days × today's day).
 * Positive → "৳X more than last month at this point", negative → "less". Null when no data.
 */
export function pace({ spent, lastMonthTotal, lastMonthDays, today }: PaceInput): number | null {
  if (!lastMonthTotal || lastMonthTotal <= 0 || lastMonthDays <= 0) return null;
  return round2(spent - (lastMonthTotal / lastMonthDays) * today);
}

/** "Average ৳X a day this month" = month spent ÷ today's day (day 1 → ÷ 1). */
export function averagePerDay(spent: number, today: number): number {
  return round2(spent / Math.max(1, today));
}
