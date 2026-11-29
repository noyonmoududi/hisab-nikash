// Budget maths from docs/specs/03-budgets.md ("Formulas", BR-3.3, BR-3.4). Pure.

import { dayOfMonth, daysInMonth } from "./dates";
import { round2 } from "./money";

export type BudgetState = "ok" | "warn" | "over";

export type BudgetStatus = {
  /** spent ÷ limit × 100, 2 decimals. */
  pct: number;
  /** BR-3.3: green below alertPct, amber from alertPct to 100%, red above 100%. */
  status: BudgetState;
  /** limit − spent; negative when over ("Over by ৳X" = −left). */
  left: number;
};

export function budgetStatus(spent: number, limit: number, alertPct: number): BudgetStatus {
  const pct = limit > 0 ? round2((spent / limit) * 100) : 0;
  // Compare in cents so float noise can't flip a boundary (e.g. 800 of 1,000 at 80%).
  const spentC = Math.round(spent * 100);
  const limitC = Math.round(limit * 100);
  const status: BudgetState =
    spentC > limitC ? "over" : spentC * 100 >= alertPct * limitC ? "warn" : "ok";
  return { pct, status, left: round2(limit - spent) };
}

/** "At this pace by month end" = spent ÷ today's day × days in month (current month only). */
export function projection(spent: number, today: string): number {
  return round2((spent / dayOfMonth(today)) * daysInMonth(today));
}

/** Per day left = (total limit − total spent) ÷ (days in month − today + 1), never below 0. */
export function perDayLeft(
  totalLimit: number,
  totalSpent: number,
  today: string,
): { amount: number; days: number } {
  const days = daysInMonth(today) - dayOfMonth(today) + 1;
  return { amount: Math.max(0, round2((totalLimit - totalSpent) / days)), days };
}

export type BudgetTotalsInput = { scope: "ALL" | "CATEGORY"; limit: number; spent: number };

export type BudgetTotals = {
  /** BR-3.4: category budgets only. */
  budgeted: number;
  spent: number;
  /** Whole percent of `budgeted` used; null without category budgets. */
  pctUsed: number | null;
  left: number;
  /** Every budget over its limit, the ALL budget included. */
  overCount: number;
};

/** FR-3.4 tiles. Display-only sums of a handful of per-budget SQL totals. */
export function budgetTotals(rows: BudgetTotalsInput[]): BudgetTotals {
  const cats = rows.filter((r) => r.scope === "CATEGORY");
  const budgeted = round2(cats.reduce((a, r) => a + r.limit, 0));
  const spent = round2(cats.reduce((a, r) => a + r.spent, 0));
  return {
    budgeted,
    spent,
    pctUsed: budgeted > 0 ? Math.round((spent / budgeted) * 100) : null,
    left: round2(budgeted - spent),
    overCount: rows.filter((r) => Math.round(r.spent * 100) > Math.round(r.limit * 100)).length,
  };
}

// ---------- Months (`?month=YYYY-MM`) ----------

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(s: unknown): s is string {
  return typeof s === "string" && MONTH_KEY.test(s);
}

/** "December 2026" (or "December" with `short`) for a `YYYY-MM` key. */
export function monthName(month: string, opts: { short?: boolean } = {}): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: opts.short ? undefined : "numeric",
    timeZone: "UTC",
  });
}

/** `month` shifted by `n` months, e.g. `addMonths("2026-11", 2)` → `2027-01`. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** BR-3.6 / FR-3.3: how many months after the current one can be planned. */
export const UPCOMING_MONTHS = 3;

/** Months after the current one, oldest first: the next `UPCOMING_MONTHS`. */
export function upcomingMonths(today: string): string[] {
  const current = today.slice(0, 7);
  return Array.from({ length: UPCOMING_MONTHS }, (_, i) => addMonths(current, i + 1));
}

/** BR-3.6: overrides can be set or cleared for the current month and the upcoming ones. */
export function isEditableMonth(month: string, today: string): boolean {
  const current = today.slice(0, 7);
  return isMonthKey(month) && month >= current && month <= addMonths(current, UPCOMING_MONTHS);
}

/** `[from, to)` as `YYYY-MM-DD`: the month's first day and the next month's first day. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return { from: `${month}-01`, to: next };
}
