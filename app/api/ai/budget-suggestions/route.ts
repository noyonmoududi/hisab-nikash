import { suggestionsMessage, suggestionsSystem } from "@/features/ai/analysis-prompts";
import {
  SUGGESTION_MESSAGES,
  normaliseSuggestions,
  suggestBudgets,
  suggestBudgetsSchema,
  type BudgetSuggestionsResponse,
} from "@/features/ai/budget-suggestions";
import { budgetSuggestionContext } from "@/features/ai/queries";
import { ALL_SPENDING } from "@/features/budgets/options";
import { aiEnabled, getProvider } from "@/lib/ai";
import { aiErrorResponse } from "@/lib/ai/errors";
import { askJson } from "@/lib/ai/run";
import { requireUser } from "@/lib/auth/require-user";
import { crossSite } from "@/lib/auth/same-origin";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 08 FR-8.11–FR-8.14; task T7.3. `POST /api/ai/budget-suggestions` → the last 3 full
// months by category, current budgets and goals go to the main model (structured output
// `suggest_budgets`); the server keeps only the user's own categories and answers
// `{ suggestions, money }`. Nothing is written here: the user picks in the review dialog and
// `applyBudgetSuggestions` writes (BR-8.2).

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const user = await requireUser();
  if (crossSite(request)) return Response.json({ message: "Not allowed." }, { status: 403 });
  if (!aiEnabled()) return Response.json({ message: "Not found" }, { status: 404 });

  try {
    const today = todayInDhaka();
    const ctx = await budgetSuggestionContext(user.id, today);
    if (ctx.history.every((m) => m.byCategory.length === 0)) {
      return Response.json(
        { message: SUGGESTION_MESSAGES.noHistory },
        { status: 422, headers: NO_STORE },
      );
    }

    const raw = await askJson(getProvider(), {
      userId: user.id,
      feature: "budget-suggestions",
      tier: "main",
      system: suggestionsSystem(today, ctx.aiLang),
      user: suggestionsMessage(ctx),
      name: "suggest_budgets",
      schema: suggestBudgetsSchema([
        ...new Set([ALL_SPENDING, ...ctx.categories.map((c) => c.name)]),
      ]),
      parse: suggestBudgets,
      maxTokens: 4096,
      effort: "low",
    });
    const body: BudgetSuggestionsResponse = {
      suggestions: normaliseSuggestions(raw, ctx),
      money: ctx.money,
    };
    return Response.json(body, { headers: NO_STORE });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
