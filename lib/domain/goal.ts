// Savings goal formulas from docs/specs/04-savings.md ("Formulas"). Pure.

import { daysBetween } from "./dates";
import { round2 } from "./money";

/** Average month length used by "needed per month". */
export const DAYS_PER_MONTH = 30.4;

/** max(0, target − saved). */
export function stillToSave(target: number, saved: number): number {
  return round2(Math.max(0, target - saved));
}

export type NeededPerMonthInput = {
  target: number;
  saved: number;
  /** `YYYY-MM-DD`, optional. */
  deadline?: string | null;
  /** `YYYY-MM-DD`, today in Asia/Dhaka. */
  today: string;
};

/**
 * ceil(left ÷ max(1, days to deadline ÷ 30.4)).
 * Null when the goal is reached, has no deadline, or the deadline has passed (BR-4.5 shows a chip instead).
 */
export function neededPerMonth({
  target,
  saved,
  deadline,
  today,
}: NeededPerMonthInput): number | null {
  const left = stillToSave(target, saved);
  if (left <= 0 || !deadline || deadline < today) return null;
  const months = Math.max(1, daysBetween(today, deadline) / DAYS_PER_MONTH);
  return Math.ceil(left / months);
}

/** BR-4.5: deadline passed with money still to save. */
export function isDeadlinePassed(
  target: number,
  saved: number,
  deadline: string | null | undefined,
  today: string,
): boolean {
  return !!deadline && deadline < today && stillToSave(target, saved) > 0;
}

/** FR-4.4: progress for the bar (capped at 100) and the badge ("Reached" at 100%). */
export function goalProgress(target: number, saved: number): { pct: number; reached: boolean } {
  const reached = target > 0 && saved >= target;
  const pct = target > 0 ? Math.min(100, Math.max(0, (saved / target) * 100)) : 0;
  return { pct, reached };
}

export type SavingsTotals = {
  saved: number;
  target: number;
  /** Saved as a whole % of all targets; null without goals. */
  pctOfTarget: number | null;
  reached: number;
  count: number;
};

/** FR-4.7 "Saved in goals" and "Goals reached". */
export function savingsTotals(goals: { target: number; saved: number }[]): SavingsTotals {
  let saved = 0;
  let target = 0;
  let reached = 0;
  for (const g of goals) {
    saved += g.saved;
    target += g.target;
    if (goalProgress(g.target, g.saved).reached) reached += 1;
  }
  return {
    saved: round2(saved),
    target: round2(target),
    pctOfTarget: target > 0 ? Math.round((saved / target) * 100) : null,
    reached,
    count: goals.length,
  };
}

/** FR-4.7 "Monthly average": the mean of the monthly nets (BR-4.3: openings already excluded). */
export function monthlyAverage(nets: number[]): number {
  if (nets.length === 0) return 0;
  return round2(nets.reduce((a, n) => a + n, 0) / nets.length);
}
