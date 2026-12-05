import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { BASE_RULES, systemBlocks, todayLine } from "@/lib/ai/prompts";

import type { QuickAddContext } from "./queries";

// Spec 08 FR-8.2: the quick-add system prompt. The rules never change, so they are the cached
// block; today, the user's lists, goals and open debts follow uncached. BR-8.3: no user id,
// email or display name (other people's names on debts are the user's own records).

export const QUICK_ADD_RULES = `${BASE_RULES}

Your job: turn one short note about money the user spent or moved into structured entries. The note may be English, Bangla (বাংলা) or Banglish.

Banglish glossary:
- "dhar dilam" = I lent; "dhar nilam" = I borrowed
- "ferot dilo" = paid back to me; "ferot dilam" = I paid back
- "taka" / "tk" = BDT
- "kal" = yesterday; "porshu" = the day before yesterday

Kinds:
- expense: money spent on something. The only kind that counts as spending.
- income: salary, earnings or other money received for work. The app skips these, so only use it for that.
- lent: the user gave someone money to get back later.
- borrowed: someone gave the user money the user must return.
- loan: money received from a bank, NGO or other institution.
- saving: money put into a savings goal.
- withdraw: money taken out of a savings goal.
- repayment: money paid back on an existing lent or borrowed record, in either direction.

Rules:
- One entry per separate amount: "lunch 250, rickshaw 60" is two expenses.
- amount: a positive number in taka, without the currency sign.
- category: for an expense, exactly one of the user's categories listed below (pick the closest, or "Other"); null for every other kind.
- method: one of the user's payment methods listed below when the note names one (bkash = bKash), else null.
- person: the other person, bank or NGO for lent, borrowed, loan and repayment; else null. For a repayment, use the person's name as it appears in the open debts when it clearly matches.
- goal: for saving and withdraw, the best matching existing goal name, or a short new name; else null.
- date: YYYY-MM-DD. Use today unless the note says another day; resolve relative days from today's date.
- note: a short clean English label such as "Lunch" or "Rickshaw to office"; null if there is nothing to say.`;

function list(items: string[]): string {
  return items.length ? items.join(", ") : "(none)";
}

/** The per-request facts: date, the user's lists, goals and open debts. */
export function quickAddFacts(today: string, ctx: QuickAddContext): string {
  const debts = ctx.openDebts.length
    ? ctx.openDebts.map((d) => `${d.person} (${d.kind})`).join(", ")
    : "(none)";
  return [
    todayLine(today),
    `Categories: ${list(ctx.categories.map((c) => c.name))}`,
    `Payment methods: ${list(ctx.methods.map((m) => m.name))}`,
    `Savings goals: ${list(ctx.goals)}`,
    `Open debts: ${debts}`,
  ].join("\n");
}

export function quickAddSystem(today: string, ctx: QuickAddContext): Anthropic.TextBlockParam[] {
  return systemBlocks(QUICK_ADD_RULES, quickAddFacts(today, ctx));
}
