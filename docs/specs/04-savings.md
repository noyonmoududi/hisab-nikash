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
| FR-4.4 | Card: colour stripe, name, target, saved with % badge ("Reached" at 100%), progress, still to save, needed per month, mini graph (FR-4.8), actions |
| FR-4.5 | "View history (n)" opens a modal titled "<goal> history" ("n entries · saved ৳X of ৳Y"), listing entries latest first (date, then the later created): Added / Withdrawn · date, method, "saved before tracking", signed amount, edit and delete |
| FR-4.6 | History footer: total added, total withdrawn, current saved |
| FR-4.7 | Tiles: Saved in goals (% of all targets), Saved this month (deposits − withdrawals), Monthly average (last 6 months), Goals reached (x of n) |
| FR-4.8 | Each goal card has its own mini bar graph (about 56 px, "Saved per month · last 6 months"): that goal's net saved per month (deposits − withdrawals, openings excluded), positive months in the goal's stripe colour, negative in the money-out colour; no Y axis or grid, a zero line, the tooltip shows each month's amount. No page-wide chart |
| FR-4.9 | The history modal is centred on sm and up and full screen on phones (same modal as /debts, spec 05 FR-5.6) |
| FR-4.10 | Search box above the goals (`?q=`, debounced, max 100 chars) keeps goals whose name contains the text, case-insensitive; the heading shows "Goals x of n". Tiles and chart ignore it; each goal keeps its stripe colour. No match: 'No goals match "<q>".' |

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
| Route | `/savings?q=<search>` |
| Components | Goal `Card` with stripe, `Progress`, `Badge`; `Dialog` forms; `Collapsible` history with `DropdownMenu` per row; Recharts `BarChart` |
| Models | `Goal { name, target, deadline?, isDemo }`, `GoalEntry { goalId, amount (signed), date, methodId?, isOpening }` |
| Queries | `listGoals(userId)` with summed entries; `monthlyGoalNet(userId, 6)` (tiles); `monthlyNetByGoal(userId, 6)` (each card's mini graph) |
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
| AT-4.4 | Goal with an opening entry and a later deposit | Click "View history (2)" | Modal "<goal> history", latest entry first, rows with edit/delete; Close returns to the card |
| AT-4.5 | Deposit ৳1,000 today | Open `/transactions` | "Saved to <goal>" row, −৳1,000 |
| AT-4.6 | Goals "Emergency fund", "New phone", "Phone case" | Type "PHONE" | Only the two phone goals; URL has `q=PHONE`; heading "Goals 2 of 3"; tiles unchanged; "zzz" → 'No goals match "zzz".' |
