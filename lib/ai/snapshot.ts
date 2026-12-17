import "server-only";

import { spendByCategory } from "@/features/ai/queries";
import { getBudgetProgress } from "@/features/budgets/queries";
import { interestBetween, listDebts } from "@/features/debts/queries";
import { listGoals } from "@/features/savings/queries";
import { addMonths, monthBounds } from "@/lib/domain/budget";
import { addDays, dayOfMonth, daysInMonth } from "@/lib/domain/dates";
import { debtInfo, toDebtTerms } from "@/lib/domain/debt";
import { round2 } from "@/lib/domain/money";

import { weekdayOf } from "./prompts";

// Spec 08 FR-8.8: `getAiSnapshot(userId)`, the facts insights and the chat tool `get_overview`
// send to the model. Plain JSON with amounts as numbers. BR-8.3: no ids, no email, no display
// name (other people's names on debts are the user's own records and stay in).

export type AiMonthSpend = {
  month: string; // YYYY-MM
  /** Expenses + loan interest, as on the dashboard (spec 06). */
  spent: number;
  loanInterest: number;
  byCategory: { category: string; spent: number }[];
};

export type AiSnapshot = {
  today: string;
  weekday: string;
  dayOfMonth: number;
  daysInMonth: number;
  thisMonth: AiMonthSpend;
  lastMonth: AiMonthSpend;
  /** This month's limits (one-month overrides included, BR-3.8). */
  budgets: { name: string; limit: number; spent: number; usedPct: number }[];
  goals: { name: string; target: number; saved: number; deadline: string | null }[];
  /** Records not yet settled. */
  openDebts: {
    kind: "lent" | "borrowed" | "loan";
    person: string;
    amount: number;
    total: number;
    paid: number;
    remaining: number;
    dueDate: string | null;
    overdue: boolean;
    emi: number | null;
    ratePct: number | null;
    tenureMonths: number | null;
    /** Loans only: how the interest is worked out (spec 05 Formulas). */
    interestMethod: "flat" | "reducing" | null;
    /** BR-5.2: false = an old record kept out of money in/out totals. */
    counted: boolean;
  }[];
  settledDebtCount: number;
};

const num = (s: string) => Number(s);

/** Names the AI sees for `Debt.interestMethod`. */
export const INTEREST_METHOD_NAME = { FLAT: "flat", REDUCING: "reducing" } as const;
const KIND = { LENT: "lent", BORROWED: "borrowed", LOAN: "loan" } as const;

async function monthSpend(userId: string, month: string, lastDay: string): Promise<AiMonthSpend> {
  const { from } = monthBounds(month);
  const [byCategory, interest] = await Promise.all([
    spendByCategory(userId, from, addDays(lastDay, 1)),
    interestBetween(userId, from, lastDay),
  ]);
  const expenses = byCategory.reduce((sum, c) => sum + num(c.spent), 0);
  return {
    month,
    spent: round2(expenses + num(interest)),
    loanInterest: num(interest),
    byCategory: byCategory.map((c) => ({ category: c.category, spent: num(c.spent) })),
  };
}

/** Everything as of `today` (`YYYY-MM-DD`, Asia/Dhaka). This month runs up to today. */
export async function getAiSnapshot(userId: string, today: string): Promise<AiSnapshot> {
  const month = today.slice(0, 7);
  const previous = addMonths(month, -1);

  const [thisMonth, lastMonth, budgets, goals, debts] = await Promise.all([
    monthSpend(userId, month, today),
    monthSpend(userId, previous, addDays(monthBounds(previous).to, -1)),
    getBudgetProgress(userId, month),
    listGoals(userId),
    listDebts(userId),
  ]);

  const infos = debts.map((d) => ({
    d,
    info: debtInfo(toDebtTerms(d), num(d.paid), today),
  }));
  const open = infos.filter(({ info }) => !info.settled);

  return {
    today,
    weekday: weekdayOf(today),
    dayOfMonth: dayOfMonth(today),
    daysInMonth: daysInMonth(today),
    thisMonth,
    lastMonth,
    budgets: budgets.map((b) => {
      const limit = num(b.limit);
      const spent = num(b.spent);
      return {
        name: b.name,
        limit,
        spent,
        usedPct: limit > 0 ? Math.round((spent / limit) * 100) : 0,
      };
    }),
    goals: goals.map((g) => ({
      name: g.name,
      target: num(g.target),
      saved: num(g.saved),
      deadline: g.deadline,
    })),
    openDebts: open.map(({ d, info }) => ({
      kind: KIND[d.kind],
      person: d.personName,
      amount: num(d.amount),
      total: info.total,
      paid: info.paid,
      remaining: info.remaining,
      dueDate: d.dueDate,
      overdue: info.overdue,
      emi: info.emi,
      ratePct: d.ratePct === null ? null : num(d.ratePct),
      tenureMonths: d.tenureMonths,
      interestMethod: d.kind === "LOAN" ? INTEREST_METHOD_NAME[d.interestMethod] : null,
      counted: d.countsInTotals,
    })),
    settledDebtCount: infos.length - open.length,
  };
}
