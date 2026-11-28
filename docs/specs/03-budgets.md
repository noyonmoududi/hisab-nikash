# 03 Budgets

A budget is a monthly spending limit for one category, or for all spending, that resets each calendar month.

## User stories

- As a user, I set a monthly limit for Food and see how much is left.
- As a user, I am warned before I go over, and I see where I will land by month end at my current pace.
- As a user, I look back at how a past month went against the same limits.

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-3.1 | "+ Budget" opens a dialog: Category ("All spending" plus every category not yet budgeted) and Monthly limit |
| FR-3.2 | Edit and delete on each card; delete confirms that transactions stay |
| FR-3.3 | Month picker lists every month that has expenses plus the current one; default current month |
| FR-3.4 | Tiles: Budgeted (categories), Spent in those (% used), Left to spend (with ৳ per day for remaining days in the current month), Over budget (count) |
| FR-3.5 | Card: name, limit, spent (large), progress bar, status chip, amount left; in the current month a projection "At this pace by month end" |
| FR-3.6 | "Suggest with AI" proposes limits (spec 08) |
| FR-3.7 | Page subtitle states the current warning percentage from settings |

## Formulas

| Value | Formula |
| --- | --- |
| Spent (category) | Sum of that category's expenses in the month |
| Spent (All spending) | All expenses in the month + loan interest in the month (spec 05) |
| % used | spent ÷ limit × 100 |
| Projection | spent ÷ today's day × days in month (current month only) |
| Per day left | (total limit − total spent) ÷ (days in month − today + 1) |

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/budgets?month=YYYY-MM` |
| Components | `Card` + `Progress` (coloured by status), `Badge` chip, `Dialog` form with `Select` + `Input`, `AlertDialog` delete |
| Model | `Budget { scope CATEGORY\|ALL, categoryId?, limit, isDemo }`; partial unique index: one ALL budget per user |
| Query | `getBudgetProgress(userId, month)`: SQL `GROUP BY categoryId` over the month's expenses + loan interest, joined to budgets |
| Actions | `upsertBudget(input)`, `deleteBudget(id)`, `applyBudgetSuggestions(items[])` (one transaction) |
| Revalidates | `/budgets`, `/dashboard` |

```ts
export const budgetInput = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('ALL'), limit: z.coerce.number().positive() }),
  z.object({ scope: z.literal('CATEGORY'), categoryId: z.string().cuid(), limit: z.coerce.number().positive() }),
]);
```

## Business rules & validation

| ID | Rule |
| --- | --- |
| BR-3.1 | Limit > 0 |
| BR-3.2 | One budget per category and one ALL budget per user (unique indexes); the category list hides budgeted categories except the one being edited |
| BR-3.3 | Status: green below `alertPct`, amber from `alertPct` to 100%, red above 100% ("Over by ৳X") |
| BR-3.4 | "Budgeted (categories)" and "Left to spend" exclude the ALL budget |
| BR-3.5 | Deleting a category with a budget moves the budget to the target category, or deletes it if the target already has one (spec 09) |

## Edge cases

- No budgets: empty state suggesting "+ Budget" or AI suggestions.
- Past month: no projection, no per-day figure.
- Selected month no longer has data: fall back to the current month.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-3.1 | Food limit ৳7,000, spent ৳5,600 | Open | 80% used, amber (alertPct 80) |
| AT-3.2 | Food spent ৳7,500 | Open | Red "Over by ৳500"; Over budget = 1 |
| AT-3.3 | Food budgeted | Open "+ Budget" | Food not in the list |
| AT-3.4 | Day 10 of 30, spent ৳2,000 | View card | Projection ৳6,000 |
| AT-3.5 | alertPct 90 | View 85% card | Green |
