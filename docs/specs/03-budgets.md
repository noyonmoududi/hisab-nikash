# 03 Budgets

A budget is a monthly spending limit for one category, or for all spending, that resets each calendar month.
A budget can also have a different limit for one specific month (an override), set ahead of time for the
current or an upcoming month.

## User stories

- As a user, I set a monthly limit for Food and see how much is left.
- As a user, I am warned before I go over, and I see where I will land by month end at my current pace.
- As a user, I look back at how a past month went against the same limits.
- As a user, I plan ahead: I raise Food to ৳10,000 for December only (Eid, a wedding) without changing my usual limit.

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-3.1 | "+ Budget" opens a dialog: Category ("All spending" plus every category not yet budgeted) and Monthly limit |
| FR-3.2 | Edit and delete on each card; delete confirms that transactions stay |
| FR-3.3 | Month picker lists every month that has expenses, the current month and the next 3 months (marked "upcoming"); default current month |
| FR-3.4 | Tiles: Budgeted (categories), Spent in those (% used), Left to spend (with ৳ per day for remaining days in the current month), Over budget (count) |
| FR-3.5 | Card: name, limit, spent (large), progress bar, status chip, amount left; in the current month a projection "At this pace by month end" |
| FR-3.6 | "Suggest with AI" proposes limits (spec 08) |
| FR-3.7 | Page subtitle states the current warning percentage from settings |
| FR-3.8 | In the current or an upcoming month, the edit dialog has "Apply to": "Every month" (default) or "Only <Month YYYY>". "Only" saves a one-month limit (override) for that budget; the category is locked while "Only" is chosen |
| FR-3.9 | A card whose month has an override shows "Monthly limit ৳X · <Month> only" and "usual ৳Y"; in the current or an upcoming month it has a "Use usual limit" action that removes the override |
| FR-3.10 | "+ Budget" always creates a repeating budget, whatever month is selected |

## Formulas

| Value | Formula |
| --- | --- |
| Limit (month) | That month's override for the budget if one exists, else the budget's repeating limit. Every "limit" below is the month's limit |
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
| Model | `Budget { scope CATEGORY\|ALL, categoryId?, limit, isDemo }`; partial unique index: one ALL budget per user. `BudgetOverride { userId, budgetId, month 'YYYY-MM', limit }`; unique `(budgetId, month)`; cascades when the budget is deleted |
| Query | `getBudgetProgress(userId, month)`: SQL `GROUP BY categoryId` over the month's expenses + loan interest, joined to budgets and to that month's overrides (returns the month's limit, the usual limit and whether it is overridden) |
| Actions | `upsertBudget(input, id?)` (no id: set the limit for that target, creating it if needed; with id: edit that budget), `deleteBudget(id)`, `setBudgetOverride(input)`, `clearBudgetOverride(budgetId, month)`, `applyBudgetSuggestions(items[])` (one transaction) |
| Revalidates | `/budgets`, `/dashboard` |

```ts
export const budgetInput = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('ALL'), limit: z.coerce.number().positive() }),
  z.object({ scope: z.literal('CATEGORY'), categoryId: z.string().cuid(), limit: z.coerce.number().positive() }),
]);

export const budgetOverrideInput = z.object({
  budgetId: z.string().cuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  limit: z.coerce.number().positive(),
});
```

## Business rules & validation

| ID | Rule |
| --- | --- |
| BR-3.1 | Limit > 0 |
| BR-3.2 | One budget per category and one ALL budget per user (unique indexes); the category list hides budgeted categories except the one being edited |
| BR-3.3 | Status: green below `alertPct`, amber from `alertPct` to 100%, red above 100% ("Over by ৳X") |
| BR-3.4 | "Budgeted (categories)" and "Left to spend" exclude the ALL budget |
| BR-3.5 | Deleting a category with a budget moves the budget to the target category, or deletes it if the target already has one (spec 09) |
| BR-3.6 | Overrides can be set or cleared only for the current month and the next 3 months (Asia/Dhaka). Past overrides stay read-only, so a past month shows the limit that applied then |
| BR-3.7 | Override limit > 0. Editing "Every month" never changes overrides. Deleting a budget deletes its overrides; the confirm says so when it has any |
| BR-3.8 | Wherever a budget limit is shown or used (dashboard, AI snapshot), it is the month's limit, overrides included. AI suggestions set repeating limits only |

## Edge cases

- No budgets: empty state suggesting "+ Budget" or AI suggestions.
- Past month: no projection, no per-day figure.
- Upcoming month: no projection, no per-day figure; spent is usually ৳0 but future-dated expenses count.
- Selected month no longer has data: fall back to the current month.
- Selected month more than 3 months ahead (typed in the URL): fall back to the current month.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-3.1 | Food limit ৳7,000, spent ৳5,600 | Open | 80% used, amber (alertPct 80) |
| AT-3.2 | Food spent ৳7,500 | Open | Red "Over by ৳500"; Over budget = 1 |
| AT-3.3 | Food budgeted | Open "+ Budget" | Food not in the list |
| AT-3.4 | Day 10 of 30, spent ৳2,000 | View card | Projection ৳6,000 |
| AT-3.5 | alertPct 90 | View 85% card | Green |
| AT-3.6 | Food ৳7,000; today in November | Pick December, edit Food, "Only December 2026", ৳10,000 | December card: "Monthly limit ৳10,000 · December only", "usual ৳7,000"; November and January show ৳7,000 |
| AT-3.7 | Food December override ৳10,000 | December, "Use usual limit" | December limit back to ৳7,000; override removed |
| AT-3.8 | Today 2026-11-29 | Open the month picker; call `setBudgetOverride` for 2027-03 and 2026-10 | Picker lists December 2026, January and February 2027 as upcoming; both overrides rejected |
| AT-3.9 | Food ৳7,000, December override ৳10,000 | Edit Food "Every month" to ৳8,000 | December stays ৳10,000; other months ৳8,000 |
