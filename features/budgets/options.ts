// FR-3.1, BR-3.2: what the budget dialog's Category select offers. Pure, shared by the
// dialog and unit tests.

export const ALL_SPENDING = "All spending";
/** Select value for the ALL budget (category ids are cuids, so it can't clash). */
export const ALL_VALUE = "ALL";

export type BudgetTargetOption = { value: string; label: string; color: string | null };

type Category = { id: string; name: string; color: string };
type ExistingBudget = { id: string; scope: "ALL" | "CATEGORY"; categoryId: string | null };

/**
 * "All spending" plus every category without a budget. The budget being edited keeps its
 * own target in the list.
 */
export function budgetTargetOptions(
  categories: Category[],
  budgets: ExistingBudget[],
  editingId?: string,
): BudgetTargetOption[] {
  const others = budgets.filter((b) => b.id !== editingId);
  const taken = new Set(others.map((b) => (b.scope === "ALL" ? ALL_VALUE : b.categoryId)));
  const all: BudgetTargetOption[] = [{ value: ALL_VALUE, label: ALL_SPENDING, color: null }];
  const cats = categories.map((c) => ({ value: c.id, label: c.name, color: c.color }));
  return [...all, ...cats].filter((o) => !taken.has(o.value));
}
