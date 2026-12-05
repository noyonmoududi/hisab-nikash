import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { BASE_RULES, languageRule, systemBlocks, todayLine, type AiLang } from "@/lib/ai/prompts";
import type { AiSnapshot } from "@/lib/ai/snapshot";

import type { BudgetSuggestionContext } from "./queries";

// Spec 08 FR-8.10 (insights) and FR-8.11–FR-8.12 (budget suggestions). Rules are the cached
// block; the date, language and the user's numbers follow uncached. BR-8.3: the snapshot and
// context carry no user id, email or display name.

export const INSIGHTS_RULES = `${BASE_RULES}

Your job: give the user a short, warm, practical read on their month, from the JSON data you are given.

Write 4 to 6 short bullet points, each starting with "- ", covering:
- how spending is pacing this month against last month, allowing for how far into the month it is (dayOfMonth of daysInMonth)
- categories that stand out
- budgets at risk (near or over their limit)
- progress on savings goals
- debts that need attention (overdue or due soon)
Skip a point when the data has nothing for it.

Then one final line that starts with "**This week:**" and gives one concrete, specific action.

Use real numbers from the data. Use **bold** sparingly. No headings, no preamble, no closing remarks, no tables, no links.`;

export function insightsSystem(snapshot: AiSnapshot, aiLang: AiLang): Anthropic.TextBlockParam[] {
  return systemBlocks(INSIGHTS_RULES, [todayLine(snapshot.today), languageRule(aiLang)].join("\n"));
}

export function insightsMessage(snapshot: AiSnapshot): string {
  return `Here is my data as JSON:\n${JSON.stringify(snapshot)}\n\nAnalyse my month.`;
}

export const SUGGESTIONS_RULES = `${BASE_RULES}

Your job: suggest realistic repeating monthly budgets from the user's last 3 full months of expenses.

Rules:
- Suggest 4 to 8 budgets. Always include "All spending" (a limit on total monthly spending).
- category: exactly one of the allowed names.
- Aim for limits slightly below the user's typical spending. Trim discretionary categories (eating out, shopping, entertainment) before essentials (rent, utilities, groceries, health, education).
- Keep savings goals in mind: a tighter total helps the user put money aside.
- limit: a number in taka, rounded to the nearest 500.
- reason: one short sentence that uses the user's own numbers.`;

export function suggestionsSystem(today: string, aiLang: AiLang): Anthropic.TextBlockParam[] {
  const reasonLang =
    aiLang === "BN"
      ? "Write each reason in Bangla (বাংলা script)."
      : "Write each reason in English.";
  return systemBlocks(SUGGESTIONS_RULES, [todayLine(today), reasonLang].join("\n"));
}

export function suggestionsMessage(ctx: BudgetSuggestionContext): string {
  const data = {
    lastThreeMonths: ctx.history,
    currentBudgets: ctx.budgets.map((b) => ({ category: b.name, limit: Number(b.limit) })),
    savingsGoals: ctx.goals,
  };
  return `Here is my data as JSON:\n${JSON.stringify(data)}\n\nSuggest my monthly budgets.`;
}
