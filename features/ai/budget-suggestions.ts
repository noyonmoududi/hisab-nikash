import { z } from "zod";

import { ALL_SPENDING } from "@/features/budgets/options";

// Spec 08 Budget suggestions, FR-8.11–FR-8.14. Pure: shared by the Route Handler, the review
// dialog and unit tests. The model's output (`suggest_budgets`) is untrusted (BR-8.1): it is
// Zod-checked leniently, then `normaliseSuggestions` maps it onto the user's own categories.

export const SUGGESTIONS_MIN = 4;
export const SUGGESTIONS_MAX = 8;
export const LIMIT_STEP = 500;
export const REASON_MAX = 200;

export const SUGGESTION_MESSAGES = {
  /** FR-8.14 (422). */
  noHistory: "Add a month or so of expenses first, then AI can suggest budgets.",
  nothingBack: "No suggestions came back. Try again.",
} as const;

/** FR-8.12 `suggest_budgets`, sent as `output_config.format`. `targets` = "All spending" + categories. */
export function suggestBudgetsSchema(targets: string[]): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      budgets: {
        type: "array",
        items: {
          type: "object",
          properties: {
            category: { type: "string", enum: targets },
            limit: { type: "number" },
            reason: { type: "string" },
          },
          required: ["category", "limit", "reason"],
          additionalProperties: false,
        },
      },
    },
    required: ["budgets"],
    additionalProperties: false,
  };
}

/** The model's reply. Odd items become `null` and are dropped by `normaliseSuggestions`. */
export const suggestBudgets = z.object({
  budgets: z.array(
    z
      .object({
        category: z.string(),
        limit: z.number().finite(),
        reason: z.string().nullish().catch(null),
      })
      .nullable()
      .catch(null),
  ),
});
export type SuggestBudgetsOutput = z.output<typeof suggestBudgets>;

export type BudgetSuggestion = {
  scope: "ALL" | "CATEGORY";
  categoryId: string | null;
  /** Category name, or "All spending". */
  name: string;
  limit: number;
  reason: string;
  /** The current repeating limit for that target (Decimal string), if it has a budget. */
  currentLimit: string | null;
};

export type SuggestionContext = {
  categories: { id: string; name: string }[];
  /** Current budgets with their repeating limit. */
  budgets: { scope: "ALL" | "CATEGORY"; categoryId: string | null; limit: string }[];
};

/** Nearest multiple of 500, at least 500 (FR-8.12). */
export function roundLimit(n: number): number {
  return Math.max(LIMIT_STEP, Math.round(n / LIMIT_STEP) * LIMIT_STEP);
}

const key = (name: string) => name.trim().toLocaleLowerCase();

/**
 * FR-8.12: unknown categories and non-positive limits dropped, limits rounded to 500, one
 * suggestion per target (the first wins), at most 8. "All spending" first, then the model's order.
 */
export function normaliseSuggestions(
  raw: SuggestBudgetsOutput,
  ctx: SuggestionContext,
): BudgetSuggestion[] {
  const byName = new Map(ctx.categories.map((c) => [key(c.name), c]));
  const seen = new Set<string>();
  const out: BudgetSuggestion[] = [];

  for (const item of raw.budgets) {
    if (!item || !(item.limit > 0) || item.limit > 1e10) continue;
    const isAll = key(item.category) === key(ALL_SPENDING);
    const category = isAll ? null : byName.get(key(item.category));
    if (!isAll && !category) continue;
    const target = category?.id ?? "ALL";
    if (seen.has(target)) continue;
    seen.add(target);

    const current = ctx.budgets.find((b) =>
      isAll ? b.scope === "ALL" : b.scope === "CATEGORY" && b.categoryId === category!.id,
    );
    out.push({
      scope: isAll ? "ALL" : "CATEGORY",
      categoryId: category?.id ?? null,
      name: category?.name ?? ALL_SPENDING,
      limit: roundLimit(item.limit),
      reason: (item.reason ?? "").trim().slice(0, REASON_MAX),
      currentLimit: current?.limit ?? null,
    });
  }

  out.sort((a, b) => Number(b.scope === "ALL") - Number(a.scope === "ALL"));
  return out.slice(0, SUGGESTIONS_MAX);
}

export type BudgetSuggestionsResponse = {
  suggestions: BudgetSuggestion[];
  money: { currency: string; numberFormat: "LAKH" | "INTL" };
};
