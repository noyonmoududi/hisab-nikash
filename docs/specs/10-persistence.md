# 10 Persistence, backup & errors

All data lives in PostgreSQL behind Prisma. Writes go through Server Actions in transactions; schema changes go through Prisma Migrate; users can export, import and delete their data.

## Database operations

| Item | Details |
| --- | --- |
| Connection | `lib/db.ts`: one Prisma client (global singleton in dev). App uses the branch's pooled `DATABASE_URL`; migrations use the direct `DIRECT_URL`. Both include `sslmode=require&connect_timeout=15` |
| Migrations | `prisma migrate dev` against the Neon `dev` branch; `prisma migrate deploy` against `test` before tests; `prisma migrate deploy` in CI before deploy. A raw-SQL migration applies `docs/sql/ledger_entry_view.sql` (view + partial/CI unique indexes) |
| Seeds | `prisma/seed.ts` creates a test user with defaults; example data via `loadExampleData()` |
| Transactions | Multi-row writes use `prisma.$transaction` (interactive when a read decides the write) |
| Concurrency | Last write wins per row; no locking needed at personal scale |
| Backups | Neon point-in-time restore on `main` (keep the history window at 7 days or more); before risky migrations create a branch of `main` as a restore point. Users can also export JSON |

## Neon setup

1. Create a Neon project `hisabnikash` (Postgres 16, region near users, e.g. Singapore). The default branch is `main` (production).
2. Create branches `dev` and `test` from `main`.
3. From Console → Connect, copy the pooled and direct URLs of `dev` into `.env` (`DATABASE_URL`, `DIRECT_URL`) and the direct URL of `test` into `TEST_DATABASE_URL`. Add `&connect_timeout=15`.
4. Run `pnpm db:migrate` (creates and applies migrations on `dev`), then `pnpm db:test:migrate`.
5. CI: the workflow creates a temporary branch from `main` with `neondatabase/create-branch-action`, runs `prisma migrate deploy` and the tests on it, then deletes it with `neondatabase/delete-branch-action`.
6. Production (plan T8.3): put `main`'s pooled and direct URLs in Vercel production env; the build runs `prisma migrate deploy`. Production data stays on `main` and is never copied to `dev` or `test`.

Done when: AT-10.5 passes on `dev`, `test` and `main`.

## Error handling

| Case | Server | User sees |
| --- | --- | --- |
| Zod fails | `{ ok: false, fieldErrors }` | Messages under fields |
| Id not owned | `{ ok: false, message: 'Not found' }` | Toast "That item no longer exists." |
| Prisma `P2002` | Mapped to a field error | "“X” already exists" |
| Prisma `P2003` | Mapped to a message | "It's still used on n records." |
| DB unreachable | Logged with request id; `{ ok: false }` | Toast "Couldn't save. Try again."; nothing changed |
| Session expired | Redirect `/login?next=` | Sign-in page |

Each route segment has `error.tsx` (with `reset()` "Try again") and `not-found.tsx`.

## Backup, import & delete

| ID | Requirement |
| --- | --- |
| FR-10.1 | "Download backup" → `GET /api/export/backup` returns JSON `{ version: 1, exportedAt, settings, categories, methods, people, expenses, budgets, budgetOverrides, goals, goalEntries, debts, payments }` as `hisabnikash-backup-YYYY-MM-DD.json` |
| FR-10.2 | "Restore backup" uploads to `POST /api/import/backup` (≤ 5 MB). Zod validates the whole file; one transaction deletes the current expenses, budgets (with overrides), goals (with entries) and debts (with payments) and inserts the file's with fresh ids, remapping references. Categories, methods and people are **kept**: each one in the file is matched to the user's by name (case-insensitive) or created after the user's own (category `color` and `sortOrder` are optional; a matched category takes the file's colour when given and keeps its place). `settings` is optional: when present it replaces the user's settings, when absent they stay |
| FR-10.3 | "Restore backup" opens an `AlertDialog` first, with a "Download import template" link (FR-10.6) and "Choose file"; once a file is picked it confirms: "This replaces your expenses, budgets, goals and debts. Your categories, payment methods, people and settings are kept." |
| FR-10.4 | "Delete all data" (`AlertDialog`, type DELETE) deletes expenses, budgets (with their overrides), goals, debts and people in one transaction; settings, categories, methods stay |
| FR-10.6 | "Download import template" → `GET /api/export/template` returns `hisabnikash-import-template.json`: a version 1 file with a short `_readme` (format guide; ignored on restore), no `settings`, none of the default categories or methods, and one example row per section with only the required fields (category "Food", method "Cash", person "Rakib"). Restoring it unchanged is valid |
| FR-10.5 | A backup from the claude.ai prototype (`tx`, `budgets`, `goals`, `debts`, `settings`) is accepted as `version: 0` and converted (categories and methods created by name) |

Prototype backup shape (version 0):

```json
{ "tx": [{ "id": "…", "type": "expense", "amount": 250, "category": "Food", "date": "2026-11-27", "method": "bKash", "note": "Lunch" }],
  "budgets": [{ "id": "…", "category": "Food", "limit": 7000 }],
  "goals": [{ "id": "…", "name": "Emergency fund", "target": 150000, "deadline": "2027-06-30",
              "history": [{ "id": "…", "date": "2026-08-29", "amount": 25000, "opening": true }] }],
  "debts": [{ "id": "…", "kind": "loan", "person": "BRAC Bank", "amount": 200000, "rate": 11, "tenure": 24,
              "date": "2026-08-19", "due": "", "note": "", "method": "Bank", "affectsBalance": false,
              "payments": [{ "id": "…", "date": "2026-09-18", "amount": 9322, "method": "Bank" }] }],
  "settings": { "currency": "৳", "numberFormat": "lakh", "defaultMethod": "Cash", "alertPct": 80, "aiLang": "en",
                "categories": [{ "name": "Food", "color": "#2f7fb5" }], "methods": ["Cash"], "people": ["Rakib"] } }
```

Mapping: `tx[type=expense]` → Expense (ignore `type=income`); `budgets.category = 'All spending'` → scope ALL; `goals.history.opening` → `isOpening`; `debts.kind` lower-case → enum; `affectsBalance` → `countsInTotals`; `rate`/`tenure` → `ratePct`/`tenureMonths`; no interest type → `interestMethod` FLAT (also for v1 files without it); `due ''` → null.

## Business rules

| ID | Rule |
| --- | --- |
| BR-10.1 | No user data in localStorage, IndexedDB or cookies other than the session cookie |
| BR-10.2 | Every write scoped by `userId`; imports never trust ids in the file |
| BR-10.3 | A failed import changes nothing |
| BR-10.4 | Deleting the user (later phase) cascades through every table |

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-10.1 | Data exists | Download backup, delete all, restore | All records return with same values |
| AT-10.2 | File with one invalid expense | Restore | 400 with error path; data unchanged |
| AT-10.3 | Prototype backup | Restore | Converted; categories/methods created by name |
| AT-10.4 | Category used | Delete without target | "It's still used on n records." |
| AT-10.5 | Fresh DB | `prisma migrate deploy` | Tables, view and indexes exist |
| AT-10.6 | Import template | Download it and restore it unchanged | Valid; one example row of each kind; existing categories and methods kept, "Food"/"Cash" matched, not duplicated |
| AT-10.7 | Own categories, methods, people and settings | Restore a file without `settings` that lists a new category and "food" | Settings unchanged; nothing deleted; "food" matched to "Food" (file colour); the new category is added last |
| AT-10.8 | Loan rate 0.07 in a backup | Restore | Accepted (no float rounding error) |
