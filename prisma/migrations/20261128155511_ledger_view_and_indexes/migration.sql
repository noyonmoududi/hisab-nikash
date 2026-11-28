-- Source: docs/sql/ledger_entry_view.sql (copied verbatim). Keep both in sync.

-- LedgerEntry: one row per history entry, derived from the four source tables.
-- Add this to a migration with `prisma migrate dev --create-only`, paste, then apply.
-- flow: +1 = money comes back to the user, -1 = money goes out. Only kind = 'expense' is spending.

CREATE OR REPLACE VIEW "LedgerEntry" AS
-- 1. Expenses
SELECT
  'e:' || e.id                       AS "key",
  e."userId",
  'expense'                          AS "source",
  e.id                               AS "sourceId",
  NULL::text                         AS "parentId",
  'expense'                          AS "kind",
  -1                                 AS "flow",
  e.amount                           AS "amount",
  e.date                             AS "date",
  COALESCE(NULLIF(e.note, ''), c.name) AS "title",
  e."categoryId",
  e."methodId",
  e.note                             AS "note",
  TRUE                               AS "countsInTotals"
FROM "Expense" e
JOIN "Category" c ON c.id = e."categoryId"

UNION ALL
-- 2. Debt openings (lent / borrowed / loan received)
SELECT
  'd:' || d.id,
  d."userId",
  'debt',
  d.id,
  NULL,
  CASE d.kind WHEN 'LENT' THEN 'lent' WHEN 'BORROWED' THEN 'borrowed' ELSE 'loan_in' END,
  CASE d.kind WHEN 'LENT' THEN -1 ELSE 1 END,
  d.amount,
  d.date,
  CASE d.kind WHEN 'LENT' THEN 'Lent to ' || p.name
              WHEN 'BORROWED' THEN 'Borrowed from ' || p.name
              ELSE 'Loan from ' || p.name END,
  NULL,
  d."methodId",
  d.note,
  d."countsInTotals"
FROM "Debt" d
JOIN "Person" p ON p.id = d."personId"

UNION ALL
-- 3. Debt payments (received back / repaid / loan installment)
SELECT
  'p:' || dp.id,
  dp."userId",
  'payment',
  dp.id,
  d.id,
  CASE d.kind WHEN 'LENT' THEN 'lent_back' WHEN 'BORROWED' THEN 'repaid' ELSE 'emi' END,
  CASE d.kind WHEN 'LENT' THEN 1 ELSE -1 END,
  dp.amount,
  dp.date,
  CASE d.kind WHEN 'LENT' THEN p.name || ' paid back'
              WHEN 'BORROWED' THEN 'Repaid ' || p.name
              ELSE 'Installment · ' || p.name END,
  NULL,
  dp."methodId",
  dp.note,
  d."countsInTotals"
FROM "DebtPayment" dp
JOIN "Debt" d   ON d.id = dp."debtId"
JOIN "Person" p ON p.id = d."personId"

UNION ALL
-- 4. Savings goal entries (saved / withdrawn)
SELECT
  'g:' || ge.id,
  ge."userId",
  'goal',
  ge.id,
  g.id,
  CASE WHEN ge.amount >= 0 THEN 'saved' ELSE 'withdrawn' END,
  CASE WHEN ge.amount >= 0 THEN -1 ELSE 1 END,
  ABS(ge.amount),
  ge.date,
  CASE WHEN ge.amount >= 0 THEN 'Saved to ' || g.name ELSE 'Withdrew from ' || g.name END,
  NULL,
  ge."methodId",
  CASE WHEN ge."isOpening" THEN 'Already saved before tracking' END,
  NOT ge."isOpening"
FROM "GoalEntry" ge
JOIN "Goal" g ON g.id = ge."goalId";

-- Also in the same migration:
CREATE UNIQUE INDEX IF NOT EXISTS budget_one_all_per_user ON "Budget"("userId") WHERE scope = 'ALL';
CREATE UNIQUE INDEX IF NOT EXISTS category_name_ci   ON "Category"("userId", lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS method_name_ci     ON "PaymentMethod"("userId", lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS person_name_ci     ON "Person"("userId", lower(name));
