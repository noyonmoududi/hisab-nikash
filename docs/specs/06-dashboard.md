# 06 Dashboard

The dashboard answers "how is this month going?" in one screen: spending so far vs last month's pace, budgets at risk, what is owed, and recent activity.

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-6.1 | Heading = current month name (e.g. "November 2026"); subtitle "Day d of N · x transactions so far" |
| FR-6.2 | "+ Expense" opens the expense dialog (spec 02) |
| FR-6.3 | Six tiles in order: Spent this month (accent, with pace), Spent today (with average per day), Left in budget, In savings goals, Others owe you, You owe |
| FR-6.4 | Daily spending bar chart, last 30 days; today's bar full accent, others 50% opacity |
| FR-6.5 | Budgets panel: up to 6 budgets sorted by % used, spent / limit + coloured bar; empty state links to `/budgets` |
| FR-6.6 | Recent: 7 newest `LedgerEntry` rows with date; "See all" → `/transactions` |
| FR-6.7 | AI insights card (spec 08), hidden when AI is disabled |
| FR-6.8 | Welcome banner when the user has no expenses, budgets, goals or debts: "Welcome, <first name>! …" with "Load example data" and "+ Add first expense" |
| FR-6.9 | Example-data banner while any `isDemo = true` rows exist, with "Remove example data" |

## Formulas

| Tile | Value | Sub-line |
| --- | --- | --- |
| Spent this month | Expenses this month + loan interest | Pace = spent − (last month total ÷ last month days × today's day); "৳X more" (red) / "৳X less" (green) "than last month at this point" |
| Spent today | Expenses dated today | "Average ৳X a day this month" = month spent ÷ today's day |
| Left in budget | ALL limit for this month (override included, spec 03 BR-3.8) − month spent (red if negative) | "of ৳X for the month", or "Set an All spending budget" |
| In savings goals | Sum of all goals' saved | "n goals" |
| Others owe you | Remaining on open LENT debts | "Money you lent" |
| You owe | Remaining on BORROWED + LOAN | "Borrowed + loans" |

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/dashboard` (Server Component; sections in `Suspense` with `Skeleton`) |
| Components | Six stat `Card`s; Recharts `BarChart` in `ChartContainer`; budget list with `Progress`; recent list reusing the history row; insights `Card` (client); welcome/example `Alert`s |
| Query | `getDashboard(userId, today)`: month + last-month totals, today's total, 30-day daily totals (`generate_series` left join), top 6 budgets, goal and debt sums, 7 latest ledger rows — in parallel with `Promise.all` |
| Actions | `loadExampleData()`, `removeExampleData()` (spec 09) |

## Example data

`loadExampleData()` inserts 4 months of realistic Dhaka-style rows in one transaction with a seeded generator (seed 7), so tests are repeatable: rent ৳18,000, DESCO and gas bills, groceries, daily food and transport (Rickshaw, CNG, Pathao), family transfers; 6 budgets (Food 7,000, Groceries 8,000, Transport 3,500, Shopping 3,000, Entertainment 2,000, All spending 45,000); 3 goals (Emergency fund 1,50,000; New laptop 1,10,000; Eid trip to Cox's Bazar 30,000); 4 debts (lent Rakib 5,000 with 2,000 back; lent Sumon bhai 1,500; borrowed Tania 3,000; BRAC Bank loan 2,00,000 at 11% for 24 months, not counted, 3 EMIs paid). Every row `isDemo = true`; settings untouched.

## Edge cases

- No last-month data: "No data for last month".
- Day 1: average = spent ÷ 1.
- More than 6 budgets: show the 6 with highest % used.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-6.1 | Empty account | Open | Welcome banner with first name |
| AT-6.2 | Welcome banner | Load example data | Rows inserted with `isDemo`; example banner shown |
| AT-6.3 | Last month ৳30,000 over 30 days, day 10, spent ৳12,000 | Open | "৳2,000 more than last month at this point" |
| AT-6.4 | ALL limit ৳45,000, spent ৳49,624 | Open | Left in budget −৳4,624 in red |
