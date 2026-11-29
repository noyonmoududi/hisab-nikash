# 04 Savings goals

A savings goal has a target and an optional date. Money moved in and out is logged as `GoalEntry` rows and appears as Saved / Withdrawn entries in history.

## User stories

- As a user, I create a goal such as "Emergency fund ৳1,50,000 by June" and record what I already have.
- As a user, I add or withdraw money and see progress and how much I need each month.
- As a user, I open a goal's history to fix or delete a wrong entry.

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-4.1 | "+ Savings goal" dialog: Goal name, Target, Target date (optional), Already saved (optional), checkbox (ticked) "I saved this before I started using HisabNikash" |
| FR-4.2 | Edit changes name, target and date only; the opening amount is edited from history |
| FR-4.3 | "Add money" and "Withdraw" dialogs: Amount, Date, Moved from / Moved to (method) |
| FR-4.4 | Card: colour stripe, name, target, saved with % badge ("Reached" at 100%), progress, still to save, needed per month, actions |
| FR-4.5 | "Show history (n)" expands entries newest first: Added / Withdrawn · date, method, "saved before tracking", signed amount, edit and delete |
| FR-4.6 | History footer: total added, total withdrawn, current saved |
| FR-4.7 | Tiles: Saved in goals (% of all targets), Saved this month (deposits − withdrawals), Monthly average (last 6 months), Goals reached (x of n) |
| FR-4.8 | Chart: net saved into goals per month for the last 6 months, green positive, red negative |

## Formulas

| Value | Formula |
| --- | --- |
| Saved | Sum of entry amounts (deposits +, withdrawals −) |
| Still to save | max(0, target − saved) |
| Needed per month | ceil(left ÷ max(1, days to deadline ÷ 30.4)) |
| Monthly net | Sum of non-opening entries in that month |

## UI, data & API

| Item | Details |
| --- | --- |
| Route | `/savings` |
| Components | Goal `Card` with stripe, `Progress`, `Badge`; `Dialog` forms; `Collapsible` history with `DropdownMenu` per row; Recharts `BarChart` |
| Models | `Goal { name, target, deadline?, isDemo }`, `GoalEntry { goalId, amount (signed), date, methodId?, isOpening }` |
| Queries | `listGoals(userId)` with summed entries; `monthlyGoalNet(userId, 6)` |
| Actions | `createGoal({ name, target, deadline?, openingAmount?, openingIsPre })`, `updateGoal`, `deleteGoal`, `addGoalEntry({ goalId, direction: 'in'\|'out', amount, date, methodId })`, `updateGoalEntry`, `deleteGoalEntry` |
| Revalidates | `/savings`, `/transactions`, `/dashboard` |

The withdrawal check (BR-4.2) runs in an interactive transaction: read the goal's current sum, reject if the withdrawal exceeds it, then insert.

## Business rules & validation

| ID | Rule |
| --- | --- |
| BR-4.1 | Name required; target > 0; each amount > 0 |
| BR-4.2 | A withdrawal cannot exceed the saved amount ("You only have ৳X in this goal."); when editing, the entry's own amount is added back first |
| BR-4.7 | Editing or deleting a deposit cannot leave the goal below ৳0 ("That would take the goal below ৳0. Change its withdrawals first.") |
| BR-4.3 | `isOpening` entries count toward the goal but not toward money out or monthly figures |
| BR-4.4 | Deposit = money out, withdrawal = money back in; neither is spending |
| BR-4.5 | Passed deadline with money left → red "Passed <date>" chip instead of needed per month |
| BR-4.6 | Deleting a goal deletes its entries (confirmation shows the saved amount) |

## Edge cases

- Target reached: badge "Reached", needed-per-month hidden.
- AI quick add "saving" to an unknown goal creates it with target = amount.
- AI quick add "withdraw" is capped at the saved amount.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-4.1 | New goal, ৳10,000 already saved, box ticked | Save | Saved ৳10,000; Saved this month ৳0 |
| AT-4.2 | Goal with ৳5,000 | Withdraw ৳6,000 | Error; nothing saved |
| AT-4.3 | Target ৳80,000, saved ৳30,000, deadline in 152 days (5 × 30.4) | View | Needed per month ৳10,000 |
| AT-4.4 | History closed | Click "Show history" | List with edit/delete; label "Hide history" |
| AT-4.5 | Deposit ৳1,000 today | Open `/transactions` | "Saved to <goal>" row, −৳1,000 |
