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
