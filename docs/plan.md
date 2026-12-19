# HisabNikash build plan

Work top to bottom. Full prompts for every step are in `docs/prompts.md`. One task per Claude Code session (run `/clear` between tasks). Each task lists the specs to read, what to build, and when it is done. Tick `[x]` when the task is merged.

**Prompt template for every task**

```text
Read CLAUDE.md, docs/plan.md task <ID>, and the specs it lists.
Plan first: list the files you will create or change and any open questions. Wait for my OK.
Then write the tests for the listed AT ids (they should fail), implement until they pass,
run `pnpm lint && pnpm test` (and the e2e tests listed), and tick the task in docs/plan.md.
Do not touch other features.
```

---

## Phase 0: Foundation

- [x] **T0.1 Scaffold the project**
  - Read: `docs/architecture.md` (Project structure, Stack)
  - Build: `create-next-app` (TS, App Router, Tailwind, ESLint, `src/` off), pnpm, Prettier, `shadcn init` (+ button, card, dialog, form, input, select, textarea, popover, calendar, dropdown-menu, alert-dialog, badge, progress, tabs, toggle-group, command, collapsible, pagination, skeleton, sonner, chart, sheet, checkbox, alert), next-themes, fonts via `next/font`, folder skeleton, `.env.example`
  - Done when: `pnpm dev` shows a placeholder page; `pnpm lint` passes
- [x] **T0.2 Database and Prisma**
  - Read: `docs/architecture.md` (Data model), `prisma/schema.prisma`, `docs/sql/ledger_entry_view.sql`, `docs/specs/10-persistence.md` (Database operations)
  - Read also: `docs/specs/10-persistence.md` ("Neon setup")
  - Build: `.env` from `.env.example` with the Neon `dev` and `test` URLs, `lib/db.ts`, first migration from the schema, a second raw-SQL migration with the view and indexes, scripts `db:migrate`, `db:test:migrate`, `db:seed`, `db:studio`, `prisma/seed.ts`
  - Done when: `pnpm db:migrate && pnpm db:seed` works against the `dev` branch and AT-10.5 passes against the `test` branch
- [x] **T0.3 Test harness**
  - Build: Vitest config, Playwright config, Firebase Auth Emulator in `firebase.json`, helpers to create a signed-in test user and truncate tables between tests (Neon `test` branch), GitHub Actions workflow (lint, unit, e2e on a temporary Neon branch created and deleted per run)
  - Done when: a sample unit test and a sample e2e test pass locally and in CI
- [x] **T0.4 Domain library**
  - Read: `docs/specs/05-debts.md` (Formulas), `docs/specs/06-dashboard.md` (Formulas), `docs/architecture.md` (Conventions)
  - Build: `lib/domain/{money.ts, dates.ts, debt.ts, pace.ts, goal.ts}`: `formatMoney`, `compactMoney`, `todayInDhaka`, `emi`, `debtInfo`, `interestShare`, `pace`, `neededPerMonth`
  - Done when: unit tests cover the check values in spec 05 (EMI 879.16 and 9,321.57) and lakh/international formatting

## Phase 1: Auth and shell

- [x] **T1.1 Firebase auth and sessions**
  - Read: `docs/specs/01-auth.md`
  - Build: `lib/auth/{firebase-client.ts, firebase-admin.ts, require-user.ts}`, `/api/auth/session` (POST, DELETE), `middleware.ts`, `/login` page, first-sign-in defaults transaction
  - Done when: AT-1.1, AT-1.2, AT-1.4, AT-1.5 pass
- [x] **T1.2 App shell**
  - Build: `(app)/layout.tsx` with sidebar (sheet on mobile), account menu, theme toggle, empty quick-add slot, `error.tsx` and `not-found.tsx`
  - Done when: every route renders a placeholder behind auth; keyboard navigation works

## Phase 2: Expenses

- [x] **T2.1 Expense CRUD**
  - Read: `docs/specs/02-expenses.md` (FR-2.1–2.3, Data & API, BR)
  - Build: `features/expenses/{schema.ts, actions.ts, components/ExpenseDialog.tsx}`, ownership checks
  - Done when: AT-2.1, AT-2.6, AT-1.3 pass
- [x] **T2.2 History, filters, pagination**
  - Read: spec 02 (FR-2.4–2.9, FR-2.11)
  - Build: `features/expenses/queries.ts` (`listLedger` on `LedgerEntry`), `/transactions` page, filters bar bound to search params, totals, pagination, kinds help
  - Done when: AT-2.2, AT-2.3, AT-2.4 pass
- [x] **T2.3 CSV export**
  - Read: spec 02 (FR-2.10)
  - Build: `/api/export/[kind]` for `csv` (streamed)
  - Done when: AT-2.5 passes

## Phase 3: Settings

- [x] **T3.1 General preferences**
  - Read: `docs/specs/09-settings.md` (General preferences)
  - Build: `features/settings` general form; `formatMoney` reads settings
  - Done when: AT-9.4, AT-9.5 pass
- [x] **T3.2 Option lists**
  - Read: spec 09 (Option lists, Rename and delete effects)
  - Build: categories, methods, people lists with add, rename, recolour, delete-with-move
  - Done when: AT-9.1, AT-9.2, AT-9.3, AT-9.6, AT-10.4 pass

## Phase 4: Budgets and savings

- [x] **T4.1 Budgets**
  - Read: `docs/specs/03-budgets.md`
  - Done when: AT-3.1 – AT-3.5 pass
- [x] **T4.1b Upcoming-month budget overrides** (added 2026-11-29, outside the original plan)
  - Read: `docs/specs/03-budgets.md` (FR-3.3, FR-3.8–3.10, Formulas "Limit (month)", BR-3.6–3.8)
  - Build: `BudgetOverride` model + migration (dev and test branches), `budgetOverrideInput`, `setBudgetOverride` / `clearBudgetOverride`, override join in `getBudgetProgress`, picker with the next 3 months marked "upcoming", "Apply to" in the edit dialog, override label and "Use usual limit" on the card
  - Done when: AT-3.6 – AT-3.9 pass; AT-3.1 – AT-3.5 still pass
- [x] **T4.2 Savings goals**
  - Read: `docs/specs/04-savings.md`
  - Done when: AT-4.1 – AT-4.5 pass
- [x] **T4.3 Savings search and small chart on top (added)**
  - Read: spec 04 (FR-4.8, FR-4.10, AT-4.6)
  - Build: shared `lib/search-params.ts` + `components/shell/UrlSearch.tsx` (also used by /debts), goal search, compact `SavingsChart` under the tiles
  - Done when: AT-4.6 passes and the savings and debts e2e tests still pass

## Phase 5: Lent, borrowed & loans

- [x] **T5.1 Debt records and unified dialog**
  - Read: `docs/specs/05-debts.md` (FR-5.1–5.3, 5.5, 5.7–5.9)
  - Done when: AT-5.1, AT-5.2, AT-5.4 pass
- [x] **T5.2 Payments, EMI, history, loan interest**
  - Read: spec 05 (FR-5.4, 5.6, Formulas, BR)
  - Build: payments CRUD, Pay 1 EMI, collapsible history, `interestBetween` used by budgets and dashboard
  - Done when: AT-5.3, AT-5.5 pass
- [x] **T5.3 Loan interest type (added)**
  - Read: spec 05 (FR-5.3, FR-5.5, Formulas, BR-5.7)
  - Build: `Debt.interestMethod` (FLAT default, REDUCING) + migration (existing loans → FLAT); flat formula in `lib/domain/debt.ts`; every caller maps rows with `toDebtTerms`; dialog toggle, card label, AI snapshot/tools, backup, example data
  - Done when: AT-5.1, AT-5.6, AT-5.7 pass
- [x] **T5.4 Group by person, history modal, search, mobile (added)**
  - Read: spec 05 (FR-5.5 – FR-5.7, FR-5.10, FR-5.11)
  - Build: `groupDebts` / `matchesDebtQuery` in `features/debts/view.ts`, `DebtGroupCard` + `DebtGroupDialog`, `DebtSearch` (`?q=`), mobile layout
  - Done when: AT-5.8, AT-5.9 pass and the existing debt e2e tests pass through the modal
- [x] **T5.5 History modal on /savings; latest first in both modals (added)**
  - Read: spec 04 (FR-4.5, FR-4.9, AT-4.4), spec 05 (FR-5.6)
  - Build: shared `components/shell/HistoryDialog.tsx`, `GoalHistory` as a modal, `newestFirst` for debt records
  - Done when: AT-4.4 passes through the modal and the debt e2e tests still pass

## Phase 6: Dashboard and analytics

- [x] **T6.1 Dashboard**
  - Read: `docs/specs/06-dashboard.md`
  - Build: `getDashboard`, tiles, 30-day chart, budgets panel, recent list, welcome banner, `loadExampleData` / `removeExampleData`
  - Done when: AT-6.1 – AT-6.4 pass
- [x] **T6.2 Analytics**
  - Read: `docs/specs/07-analytics.md`
  - Done when: AT-7.1 – AT-7.4 pass

## Phase 7: AI

- [x] **T7.1 AI foundation**
  - Read: `docs/specs/08-ai.md` (Shared setup, BR)
  - Build: `lib/ai/{client.ts, quota.ts, snapshot.ts, tools.ts, prompts.ts}`, fake client for tests, `aiEnabled` flag in layout
  - Done when: AT-8.4 passes
- [x] **T7.2 Quick add**
  - Read: spec 08 (Quick add)
  - Done when: AT-8.1, AT-8.2, AT-8.3 pass
- [x] **T7.3 Insights and budget suggestions**
  - Read: spec 08 (Insights, Budget suggestions)
  - Done when: insights stream in the dashboard card; suggestions apply via `applyBudgetSuggestions`
- [x] **T7.4 Chat assistant**
  - Read: spec 08 (Chat assistant)
  - Done when: AT-8.5, AT-8.6 pass

## Phase 7b: Local AI with Ollama (added; keeps Phase 7 as is)

Phase 7 is done on the Claude API. Phase 7b adds a local Ollama model without changing features: T7.5 is a refactor with no behaviour change, T7.6 adds the Ollama adapter, T7.7 checks accuracy. Follow "Migrating an existing Phase 7 implementation" in spec 11. Rollback at any time with `AI_PROVIDER=anthropic`.

- [x] **T7.5 AI provider interface**
  - Read: `docs/specs/11-local-ai-ollama.md` (Architecture), `docs/specs/08-ai.md`
  - Build: `lib/ai/{provider.ts, index.ts, anthropic.ts, fake.ts}`; move the existing Claude calls into `anthropic.ts`; the four AI route handlers call `getProvider()`; AI tests use the fake provider
  - Done when: AT-11.1 passes, all Phase 7 tests still pass, the app behaves the same with `AI_PROVIDER=anthropic`, and no file outside `lib/ai/anthropic.ts` imports `@anthropic-ai/sdk`
- [x] **T7.6 Ollama adapter**
  - Read: spec 11 (Configuration, Ollama adapter requirements, Business rules)
  - Build: `lib/ai/ollama.ts` (json with `format`, streaming NDJSON, tool loop), env validation (BR-11.2), health check (FR-11.8), optional fallback (FR-11.9), Settings line (FR-11.10)
  - Done when: AT-11.2 – AT-11.8 pass with a mocked Ollama server, and the app works against Ollama on the LAN PC (`OLLAMA_ALLOW_LAN=true`)
- [x] **T7.7 Local model evaluation**
  - Read: spec 11 (Quality evaluation)
  - Build: `tests/ai-eval/quick-add.cases.json` (30+ phrases), `pnpm ai:eval`, `docs/ai-eval.md` with results per model tag
  - Done when: a model meets the accuracy targets and its tag is recorded in `.env.example`
  - Status: eval tooling done; `qwen3.5:4b` on the LAN PC did not meet the targets (timeouts, see `docs/ai-eval.md`), so quick add stays on Claude. Re-run `pnpm ai:eval` when a faster model or host is available.

## Phase 7c: Google Gemini provider (added; keeps Claude and Ollama as is)

- [ ] **T7.8 Gemini adapter**
  - Read: `docs/specs/12-gemini.md`, spec 11 (Architecture)
  - Build: `lib/ai/gemini.ts` (json with `responseJsonSchema`, streaming, tool loop via `runToolLoop`), `AI_PROVIDER=gemini`, `AI_FALLBACK_PROVIDER=gemini`, Settings line (FR-12.10), `.env.example`
  - Done when: AT-12.1 – AT-12.7 pass with a faked SDK client, all Phase 7/7b tests still pass, and the smoke test in spec 12 passes against the real API

## Phase 8: Data and release

- [x] **T8.1 Backup, restore, delete all**
  - Read: `docs/specs/10-persistence.md`
  - Done when: AT-10.1 – AT-10.3 pass
- [x] **T8.1c Import template; restore keeps categories, methods, people and settings**
  - Read: `docs/specs/10-persistence.md` (FR-10.2, FR-10.3, FR-10.6)
  - Build: `features/backup/template.ts`, `GET /api/export/template`, Restore dialog opens first with the template link, restore matches options by name, optional `settings`, loan rate checked as text
  - Done when: AT-10.1 – AT-10.3 and AT-10.6 – AT-10.8 pass
- [x] **T8.2 Hardening**
  - Build: security review (subagent: "find any query without userId, any client import of server code, any secret in client bundles"), accessibility pass (axe in Playwright), performance check with 10,000 seeded expenses
  - Done when: review findings fixed; NFR-4 measured
- [x] **T8.3 Deploy to production**
  - Read: `docs/specs/10-persistence.md` ("Neon setup", step 6)
  - Build: Vercel project with Neon `main` pooled + direct URLs, `prisma migrate deploy` in the build step, Firebase authorised domains, Sentry
  - Done when: AT-10.5 passes on `main`; production sign-in, add expense and AI quick add work end to end
