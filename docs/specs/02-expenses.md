# 02 Expenses & transaction history

Expenses are the only stored transaction type. `/transactions` shows them together with debt and savings movements from the `LedgerEntry` view, filtered and paginated on the server.

## User stories

- As a user, I add an expense with amount, date, category, payment method and note.
- As a user, I edit or delete any entry from the history list.
- As a user, I filter by text, type, category, method and date range, and page through long lists.
- As a user, I download the filtered list as a CSV file.

## UI (shadcn components)

| Area | Components |
| --- | --- |
| Expense form | `Dialog` + `Form`, `Input` (amount, `inputMode=decimal`), date `Popover` + `Calendar`, `Select` category and method, `Textarea` note |
| Filters bar | debounced (300 ms) search `Input`, type `Select` (with `SelectGroup` for Lending, Borrowing, Loans, Savings), category `Select`, method `Select`, date preset `Select`, two date pickers, "Clear filters" `Button` |
| Totals | Four `Card` tiles |
| List | Day groups with header (date · weekday · Spent ৳X); rows with icon, title, kind `Badge`, method, amount, `DropdownMenu` (Edit, Delete) |
| Pagination | shadcn `Pagination` + rows-per-page `Select` |
| Delete | `AlertDialog` |
| Kinds help | `Collapsible` with the kinds table (architecture.md) |

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-2.1 | "+ Expense" on dashboard and history opens the form with today's date (Asia/Dhaka) and the default method |
| FR-2.2 | Submit calls `createExpense` / `updateExpense`; toast "Expense of ৳X added" / "Expense updated"; revalidate `/transactions`, `/dashboard`, `/budgets`, `/analytics` |
| FR-2.3 | Delete confirms (note or category · amount · date), calls `deleteExpense`, toasts "Transaction deleted"; row removed optimistically |
| FR-2.4 | History reads `LedgerEntry` for the user, ordered `date DESC, key DESC`, grouped by day on the server |
| FR-2.5 | Filters map to search params: `q` (title, note, category name, ILIKE), `kind` (a kind or `g:Lending` / `g:Borrowing` / `g:Loans` / `g:Savings`), `category` (id), `method` (id), `from`, `to` |
| FR-2.6 | Date presets: All dates, Today, Yesterday, Last 7 days, Last 30 days, This month, Last month, This year, Custom; choosing one sets `from`/`to`; editing a date sets Custom; `from > to` is swapped |
| FR-2.7 | Pagination: `page` (1-based), `per` (10, 25 default, 50, 100); page numbers show first, last, current ±1 with ellipses; out-of-range pages clamp to last page |
| FR-2.8 | Any filter change drops `page` from the URL (resets to 1) |
| FR-2.9 | Totals from one aggregate query over the full filtered set: Spending (expenses), Money out and Money back in (counted entries only), Entries |
| FR-2.10 | "Download CSV" → `GET /api/export/csv?<same params>` streams `text/csv`, `Content-Disposition: attachment; filename=hisabnikash-YYYY-MM-DD.csv` |
| FR-2.11 | Rows for debts, payments and goal entries open their own editors (specs 04, 05) |

Kind groups: Lending = lent, lent_back; Borrowing = borrowed, repaid; Loans = loan_in, emi; Savings = saved, withdrawn.

## Data & API

```ts
// features/expenses/schema.ts
export const expenseInput = z.object({
  amount: z.coerce.number().positive().max(1e10),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  categoryId: z.string().cuid(),
  methodId: z.string().cuid().nullable(),
  note: z.string().trim().max(120).optional(),
});
// actions: createExpense(input), updateExpense(id, input), deleteExpense(id) -> ActionResult
// queries: listLedger(userId, filters, page, per) -> { days: DayGroup[], total: number, totals }
```

CSV columns: Date, Type, Description, Category, In/Out, Amount, Method, Counted, Note.

## Business rules & validation

| ID | Rule |
| --- | --- |
| BR-2.1 | Amount > 0 ("Enter an amount above zero."), at most 2 decimals |
| BR-2.2 | Date required; future dates allowed |
| BR-2.3 | `categoryId` and `methodId` must belong to the user |
| BR-2.4 | Money out / Money back in exclude rows where `countsInTotals = false` |
| BR-2.5 | Search is case-insensitive and trimmed; empty params removed from the URL |

## Edge cases

- No match: "Nothing matches these filters." plus "Try a wider date range." when dates are set.
- Deleting the last row on the last page: page clamps after revalidation.
- Large exports: CSV streamed in batches of 1,000 rows.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-2.1 | Empty account | Add ৳120 Food today | Appears under Today; Spending ৳120 |
| AT-2.2 | 196 entries | Open `/transactions` | "Showing 1–25 of 196"; `?page=2` shows 26–50 |
| AT-2.3 | Any data | Choose Last 7 days | URL `from`=today−6, `to`=today; list filtered |
| AT-2.4 | `?page=3` | Change type | URL has no `page`; page 1 shown |
| AT-2.5 | Lending filter | Download CSV | Header + only lending rows |
| AT-2.6 | Another user's category id | `createExpense` | `{ ok: false }`, nothing written |
