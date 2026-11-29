// Spec 06 › Formulas and FR-6.1, FR-6.5, FR-6.8: the dashboard's text and numbers. Pure.

import { budgetStatus, monthName, type BudgetState } from "@/lib/domain/budget";
import { dayOfMonth, daysInMonth } from "@/lib/domain/dates";
import { formatMoney, round2, type MoneySettings } from "@/lib/domain/money";
import { averagePerDay, pace } from "@/lib/domain/pace";

/** FR-6.1: "November 2026" and "Day d of N · x transactions so far". */
export function dashboardHeading(today: string, entryCount: number) {
  const n = entryCount;
  return {
    title: monthName(today.slice(0, 7)),
    subtitle: `Day ${dayOfMonth(today)} of ${daysInMonth(today)} · ${n} ${
      n === 1 ? "transaction" : "transactions"
    } so far`,
  };
}

export type PaceLine =
  { kind: "none"; text: string } | { kind: "more" | "less"; amount: string; rest: string };

const PACE_REST = "than last month at this point";

/**
 * "Spent this month" sub-line: pace = spent − (last month total ÷ last month days × today's
 * day). Over → "৳X more", otherwise "৳X less"; no last-month data → "No data for last month".
 */
export function paceLine(
  input: { spent: number; lastMonthTotal: number; lastMonthDays: number; today: string },
  money?: MoneySettings,
): PaceLine {
  const p = pace({
    spent: input.spent,
    lastMonthTotal: input.lastMonthTotal,
    lastMonthDays: input.lastMonthDays,
    today: dayOfMonth(input.today),
  });
  if (p === null) return { kind: "none", text: "No data for last month" };
  return {
    kind: p > 0 ? "more" : "less",
    amount: `${formatMoney(Math.abs(p), money)} ${p > 0 ? "more" : "less"}`,
    rest: PACE_REST,
  };
}

export function paceText(line: PaceLine): string {
  return line.kind === "none" ? line.text : `${line.amount} ${line.rest}`;
}

/** "Average ৳X a day this month" (day 1 → ÷ 1). */
export function averageLine(spent: number, today: string, money?: MoneySettings): string {
  return `Average ${formatMoney(averagePerDay(spent, dayOfMonth(today)), money)} a day this month`;
}

/** "Left in budget": the month's ALL limit − month spent; null without an ALL budget. */
export function leftInBudget(
  allLimit: number | null,
  spent: number,
): { left: number; negative: boolean } | null {
  if (allLimit === null) return null;
  const left = round2(allLimit - spent);
  return { left, negative: left < 0 };
}

export type DashboardBudget = {
  id: string;
  name: string;
  spent: number;
  limit: number;
  pct: number;
  status: BudgetState;
};

/** FR-6.5: up to `n` budgets, highest % used first (ties keep their list order). */
export function topBudgets(
  rows: { id: string; name: string; spent: string; limit: string }[],
  alertPct: number,
  n = 6,
): DashboardBudget[] {
  return rows
    .map((r) => {
      const spent = Number(r.spent);
      const limit = Number(r.limit);
      const { pct, status } = budgetStatus(spent, limit, alertPct);
      return { id: r.id, name: r.name, spent, limit, pct, status };
    })
    .sort((a, b) => b.pct - a.pct)
    .slice(0, n);
}

/** FR-6.8: "Welcome, <first name>! …", or "Welcome! …" without a name. */
export function welcomeText(name: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return `Welcome${first ? `, ${first}` : ""}! Your account has no entries yet. Add your first expense, or load example data to explore.`;
}

/** "29 Nov" for the chart axis. */
export function chartDayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}
