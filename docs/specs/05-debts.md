# 05 Lent, borrowed & loans

One record type, `Debt`, covers money lent, money borrowed, and loans with interest. Each record has payments until nothing remains.

## User stories

- As a user, I record that I lent Rakib ৳5,000, log each time he pays back, and see what is still owed.
- As a user, I record a bank loan with rate, tenure and interest type (flat or reducing balance) and see the EMI, total payable and what's left.
- As a user, I see overdue items first and can open any record's full history.
- As a user, I add old debts from before I used the app without them counting as money moving now.

## Entry kinds

| Kind | Record creates | Payment creates | Payment button |
| --- | --- | --- | --- |
| LENT | lent (money out) | lent_back (money in) | Record money received |
| BORROWED | borrowed (money in) | repaid (money out) | Record payment |
| LOAN | loan_in (money in) | emi (money out; interest part counts as spending) | Record payment, Pay 1 EMI |

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-5.1 | One "+ Add record" button; type defaults to the open tab (Lent, Borrowed, Loans), otherwise Lent |
| FR-5.2 | Dialog has an I lent / I borrowed / Loan `ToggleGroup` with a one-line description. Switching keeps name, amount, date, due, method, note and checkbox; loan rate and tenure kept as drafts |
| FR-5.3 | Fields: person (Combobox, can create), amount ("Loan amount (principal)" for loans), date, due date, method ("Paid from" for lent, else "Received in"), note, "Count this…" checkbox; loans add interest type (Flat / Reducing balance `ToggleGroup`, default Flat), rate (% per year) and tenure (months) with a live EMI hint for the chosen type |
| FR-5.4 | Payment dialog: amount, date, method, note; shows remaining and, for loans, the interest share. "Pay 1 EMI" pre-fills min(EMI, remaining) |
| FR-5.5 | Card: one per person and kind (records of the same `Person` and kind are grouped, so "Rakib · You lent" and "Rakib · You borrowed" are separate cards). Shows kind badge, name, "n records" (or date · note when there is one), remaining summed ("to receive" / "to pay"), progress, paid of total, due chip (the group's earliest Overdue or Due date, or Settled), loan terms with interest type and EMI for a single loan ("৳10,000 at 10% flat for 12 months") or "EMI ৳X / month" summed for several, and a "View history (n)" button (n = payments + opening rows of the group) |
| FR-5.6 | "View history (n)" opens a modal (full screen on phones) titled "<name> · <kind badge>". Each record of the group is a section, latest record first (date, then the later created): date · note, remaining, progress, due chip, loan terms, actions ("Record money received" / "Record payment", "Pay 1 EMI", edit, delete) and its history: payments newest first, then the opening row, then "Received ৳X of ৳Y · ৳Z left". Payment rows: edit, delete; opening row: edit |
| FR-5.7 | Tabs: All, Lent, Borrowed, Loans (open only), Settled. Sort: overdue first, then due date, no due date last. A group lists the tab's records in that order and takes the place of its first record |
| FR-5.8 | Tiles: Others owe you, You borrowed, Loans outstanding (total EMI/month), Overdue count |
| FR-5.9 | Saving a record links an existing `Person` (case-insensitive match) or creates one in the same transaction |
| FR-5.10 | Search box (`?q=`, debounced, max 100 chars): keeps records whose person name or note contains the text, case-insensitive, within the open tab; switching tabs keeps it. Tiles ignore the search. No match: 'No records match "<q>".' |
| FR-5.11 | Phones (< sm): search box full width under the header, tabs scroll sideways, tiles a compact 2 × 2 grid, history modal full screen |

Checkbox copy:
- Lent: "Count this in my 'Money out' total" — "Keep ticked if you lent this after you started using HisabNikash. Untick if you lent it earlier: it is still tracked as owed to you, but it won't be counted as money going out now."
- Borrowed / Loan: "Count this in my 'Money back in' total" — "Keep ticked if you borrowed this / got this loan after you started using HisabNikash. Untick if it happened earlier: it is still tracked as money you owe, but it won't be counted as money coming in now."

## Formulas (`lib/domain/debt.ts`, pure, unit-tested)

Each loan saves its interest type (`Debt.interestMethod`), chosen in the dialog. Every screen, query and AI tool reads the loan's saved type and calls `lib/domain/debt.ts`; no other code does loan maths. `rate` is % per year, `n` is tenure in months.

```
FLAT (default):  Interest = P × rate/100 × n/12;   Total = P + Interest;   EMI = Total ÷ n
REDUCING:        EMI = P × r(1+r)^n / ((1+r)^n − 1),  r = rate / 1200;      Total = EMI × n
```

| Value | Formula |
| --- | --- |
| EMI at 0% | P ÷ n (both types) |
| Total (loan with tenure) | Flat: P + P × rate/100 × n/12. Reducing: EMI × n (from the unrounded EMI) |
| Total (others, or tenure 0) | amount |
| Remaining | max(0, total − sum of payments), 2 decimals |
| Settled | remaining ≤ 0.5 |
| Overdue | not settled and dueDate < today |
| Interest share | (total − principal) ÷ total, applied to each payment amount → "Loan interest" spending |

Check values, Flat: P 2,00,000, 13.29%, 12 months → interest 26,580, total 2,26,580, EMI 18,881.67; same for 24 months → total 2,53,160, EMI 10,548.33; P 10,000, 10%, 12 → total 11,000, EMI 916.67.
Check values, Reducing: P 10,000, 10%, 12 months → EMI 879.16, total 10,549.91. P 2,00,000, 11%, 24 → EMI 9,321.57.

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/debts?tab=all\|lent\|borrowed\|loan\|settled&q=<search>` (`Tabs` and search bound to URL) |
| Models | `Debt { kind, personId, amount, date, dueDate?, note?, methodId?, countsInTotals, ratePct?, tenureMonths?, interestMethod (FLAT \| REDUCING, default FLAT), isDemo }`, `DebtPayment { debtId, amount, date, methodId?, note? }`, `Person { name }` |
| Queries | `listDebts(userId, tab)` with payments; status via `lib/domain/debt.ts` |
| Actions | `createDebt`, `updateDebt`, `deleteDebt`, `addPayment`, `updatePayment`, `deletePayment` |
| Revalidates | `/debts`, `/transactions`, `/dashboard`, `/budgets`, `/analytics` |

```ts
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const debtInput = z.object({
  kind: z.enum(['LENT', 'BORROWED', 'LOAN']),
  personId: z.string().cuid().optional(),
  personName: z.string().trim().min(1).max(60).optional(),
  amount: z.coerce.number().positive(),
  date: isoDate, dueDate: isoDate.optional(),
  methodId: z.string().cuid().nullable(), note: z.string().max(120).optional(),
  countsInTotals: z.boolean().default(true),
  ratePct: z.coerce.number().min(0).max(100).optional(),
  tenureMonths: z.coerce.number().int().min(0).max(600).optional(),
  interestMethod: z.enum(['FLAT', 'REDUCING']).default('FLAT'),
}).refine(d => d.personId || d.personName, 'Add a name.');
```

## Business rules & validation

| ID | Rule |
| --- | --- |
| BR-5.1 | Name required; amount > 0; payment amount > 0 |
| BR-5.2 | `countsInTotals` default true. False keeps the record and remaining but excludes its opening and payments from money in/out totals ("not counted") |
| BR-5.3 | Changing kind on edit keeps payments; history labels follow the new kind |
| BR-5.4 | Overpayment allowed; remaining clamped to 0 |
| BR-5.5 | Deleting a record deletes its payments; deleting a payment asks for confirmation |
| BR-5.6 | AI "repayment" attaches to the first open debt whose person matches (partial, case-insensitive); no match → nothing added |
| BR-5.7 | Interest type is saved per loan and only read for LOAN records; other kinds store FLAT. Loans that existed before the field were migrated to FLAT; backups without it restore as FLAT |

## Edge cases

- Loan with tenure 0 behaves like borrowed: no EMI, no interest.
- Renaming a person in settings shows everywhere (FK).
- All records settled: default tab empty state; Settled lists them.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-5.1 | — | Loan ৳10,000, 10%, 12 months, Flat (default) | Hint "EMI ৳917 / month · total payable ৳11,000" |
| AT-5.2 | Name and amount typed | Switch Lent → Loan → Borrowed | Values kept; save creates Borrowed |
| AT-5.3 | Lent ৳5,000 | Record ৳5,000 received | Moves to Settled; toast "<name>: fully settled" |
| AT-5.4 | Due yesterday, unpaid | Open | First card, red Overdue; Overdue tile 1 |
| AT-5.5 | Old loan, box unticked | Open `/transactions` | Loan received row "not counted", excluded from Money back in |
| AT-5.6 | — | Loan ৳2,00,000, 13.29%, 12 months, Flat | Hint "EMI ৳18,882 / month · total payable ৳2,26,580"; each payment's interest share is 26,580 ÷ 2,26,580 |
| AT-5.7 | — | Same loan, Reducing balance, saved | Hint "EMI ৳17,891 / month · total payable ৳2,14,688"; card shows "reducing balance"; edit dialog opens on Reducing balance |
| AT-5.8 | Lent ৳1,000 and ৳2,000 to Rakib, borrowed ৳500 from Rakib | Open | One "You lent: Rakib" card with "2 records" and ৳3,000 to receive, a separate "You borrowed: Rakib" card; its "View history" modal lists both lent records |
| AT-5.9 | Records for Rakib and Karim (note "rent") | Type "RENT", then switch to Lent | Only Karim's card; URL has `q=RENT`; the tab switch keeps it; tiles unchanged |
