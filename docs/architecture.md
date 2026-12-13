# HisabNikash Architecture

HisabNikash is a private, single-user spending tracker for people in Bangladesh, built as a Next.js web app with a PostgreSQL database. This file covers architecture; each feature has its own spec in `docs/specs/`.

## Scope, goals & non-goals

**Goals**

1. Log a daily expense in under 10 seconds, by form or by a typed sentence in English, Bangla or Banglish.
2. Track money lent, borrowed and loans (with EMI) and savings goals alongside spending, from one history.
3. Keep each person's data private to their own account (Firebase sign-in), with nothing stored in the browser.
4. Show where money goes: budgets, pace vs last month, category and payment-method breakdowns.

**Non-goals**

- Income, net worth or a cash-balance figure (product decision).
- Bank or bKash sync, receipts or file attachments.
- Shared household ledgers or multi-user editing of one dataset.

| Item | Value |
| --- | --- |
| Primary user | An individual tracking personal spending in BDT (৳) |
| Payment methods (default) | Cash, bKash, Nagad, Rocket, Bank, Card |
| Number format (default) | Lakh grouping, 1,00,000 |
| Devices | Desktop and phone browsers; responsive from 360 px; Tailwind `sm` 640, `md` 768, `lg` 1024 |
| Environments | Neon PostgreSQL for everything, using branches: `dev` (development), `test` (automated tests), temporary branches in CI, `main` (production). Vercel hosts the app. Firebase project for auth |
| Prototype | The claude.ai artifact https://claude.ai/artifact/KuaYSnXDiV6q7D6tQVdpTM is the functional reference for every behaviour in the specs |

## System context

The browser talks only to our Next.js server; the server talks to PostgreSQL, Firebase Admin and the Claude API. Secrets never reach the browser.

```text
Browser (Client Components, shadcn forms, Recharts, Firebase client SDK)
   │  1. sign in with Firebase → ID token
   │  2. POST /api/auth/session → httpOnly __session cookie
   ▼
Next.js on Vercel (server)
   ├─ middleware.ts          → redirect to /login without cookie
   ├─ Pages (Server Components) → features/*/queries.ts → Prisma → PostgreSQL
   ├─ Server Actions         → Zod → Prisma ($transaction) → revalidatePath
   └─ Route Handlers         → /api/auth, /api/ai (→ Claude API), /api/export, /api/import
```

| Layer | Choice | Version (pin at project start) |
| --- | --- | --- |
| Framework | Next.js App Router, Server Components, Server Actions, Route Handlers | Next.js 15, React 19 |
| Language | TypeScript `strict: true` | 5.x |
| UI | Tailwind CSS + shadcn/ui (Radix), lucide-react, Sonner, next-themes | Tailwind 4 |
| Charts | shadcn `Chart` components (Recharts) | Recharts 2.x |
| Forms & validation | react-hook-form + Zod; same schemas on the server | Zod 3.x |
| Database | PostgreSQL on Neon (branches per environment) | 16 |
| ORM | Prisma Client + Prisma Migrate | 6.x |
| Auth | Firebase Authentication + Firebase Admin (session cookies) | firebase 11, firebase-admin 13 |
| AI | Provider interface: Claude API via `@anthropic-ai/sdk` (default), local Ollama via `ollama` npm client (spec 11), or Google Gemini via `@google/genai` (spec 12); server-side only | latest |
| Testing | Vitest, Playwright, Firebase Auth Emulator, Neon `test` branch | — |
| Tooling | pnpm, ESLint, Prettier, GitHub Actions | — |

## Environments

All environments use one Neon project (`hisabnikash`, Postgres 16, region near users, e.g. Singapore) with a branch each. A branch is a full copy-on-write database with its own connection strings.

| Environment | Neon branch | Connection | Notes |
| --- | --- | --- | --- |
| Production | `main` | Pooled `DATABASE_URL` + direct `DIRECT_URL` in Vercel env | Migrations only via `prisma migrate deploy` in the Vercel build |
| Development | `dev` (branched from `main`) | Same two URLs in your local `.env` | `pnpm db:migrate` creates and applies migrations here |
| Tests (local) | `test` (branched from `main`) | `TEST_DATABASE_URL` (direct) | Tests truncate tables between runs; never point tests at `dev` or `main` |
| Tests (CI) | Temporary branch per run | Created by the Neon GitHub Action, deleted after | Needs `NEON_API_KEY`, `NEON_PROJECT_ID` secrets |

Rules: use the pooled URL for the app and the direct URL for migrations; add `connect_timeout=15` so a scaled-to-zero compute can wake up. Reset a broken `dev` branch by resetting it from its parent in the Neon Console instead of hand-editing data.

## Project structure

```text
hisabnikash/
├─ app/
│  ├─ (auth)/login/page.tsx            # Firebase sign-in UI
│  ├─ (app)/layout.tsx                 # sidebar, account menu, quick-add bar; requires session
│  ├─ (app)/dashboard/page.tsx
│  ├─ (app)/transactions/page.tsx      # filters + pagination via searchParams
│  ├─ (app)/budgets/page.tsx
│  ├─ (app)/savings/page.tsx
│  ├─ (app)/debts/page.tsx
│  ├─ (app)/analytics/page.tsx
│  ├─ (app)/assistant/page.tsx
│  ├─ (app)/settings/page.tsx
│  └─ api/
│     ├─ auth/session/route.ts         # POST create cookie, DELETE logout
│     ├─ ai/quick-add/route.ts
│     ├─ ai/insights/route.ts          # streamed
│     ├─ ai/budget-suggestions/route.ts
│     ├─ ai/chat/route.ts              # streamed, tool use
│     ├─ export/[kind]/route.ts        # csv | backup downloads
│     └─ import/backup/route.ts
├─ features/<feature>/                  # expenses, budgets, savings, debts, settings, ai, dashboard, analytics
│  ├─ components/
│  ├─ actions.ts                        # 'use server' mutations
│  ├─ queries.ts                        # server-only reads
│  └─ schema.ts                         # Zod schemas shared by form + action
├─ components/ui/                       # shadcn generated
├─ lib/
│  ├─ auth/                             # firebase client, firebase-admin, requireUser()
│  ├─ db.ts                             # Prisma singleton
│  ├─ domain/                           # emi(), debtInfo(), pace(), formatMoney() … pure
│  └─ ai/                               # provider.ts, anthropic.ts, ollama.ts, fake.ts, prompts, tools, quota
├─ prisma/schema.prisma, prisma/migrations/, prisma/seed.ts
├─ middleware.ts
└─ tests/unit, tests/e2e
```

Rules: `lib/domain` is pure and unit-tested. Prisma is imported only in `queries.ts`, `actions.ts` and route handlers (`import 'server-only'`). Client components never import server modules.

## Rendering, data flow & routing

**Read path**

1. `middleware.ts` redirects to `/login` when the `__session` cookie is missing.
2. The page calls `requireUser()`, which verifies the cookie with `verifySessionCookie(cookie, true)` and loads the `User` row by `firebaseUid`.
3. `queries.ts` functions take `userId` and return plain serialisable objects (amounts as numbers or strings, dates as `YYYY-MM-DD`).
4. Server Components render; interactive parts are small Client Components receiving data as props.

**Write path**

1. A client form (react-hook-form + Zod resolver) calls a Server Action.
2. The action calls `requireUser()`, parses input with the same Zod schema, checks ownership of every referenced id, writes with Prisma (`$transaction` for multi-row).
3. It calls `revalidatePath()` for affected routes and returns `ActionResult`.
4. The client shows a Sonner toast and closes the dialog; `useOptimistic` for list deletes.

**Routes**

| Route | Page | Notes |
| --- | --- | --- |
| `/login` | Sign in | Public |
| `/` | Redirect to `/dashboard` | — |
| `/dashboard` | Dashboard | Default after login |
| `/transactions` | History | Search params: `q`, `kind`, `category`, `method`, `from`, `to`, `page`, `per` |
| `/budgets?month=YYYY-MM` | Budgets | — |
| `/savings` | Savings goals | — |
| `/debts?tab=all\|lent\|borrowed\|loan\|settled` | Lent, borrowed & loans | — |
| `/analytics?month=YYYY-MM` or `?period=3\|6\|12` | Analytics | — |
| `/assistant` | AI chat | — |
| `/settings` | Settings | — |

## Data model

The schema is `prisma/schema.prisma` (validated). Key points:

- Every user-owned table has `userId`, indexed, cascading on user delete.
- Money is `Decimal(14,2)`; dates are `DATE`; timestamps `timestamptz`.
- Option lists (`Category`, `PaymentMethod`, `Person`) are tables referenced by id; renames are one-row updates.
- `Expense.categoryId`, every `methodId` and `Debt.personId` are `onDelete: Restrict`; delete flows reassign first (spec 09).
- `GoalEntry.amount` is signed (+ deposit, − withdrawal); `isOpening` marks money saved before tracking.
- `Debt.countsInTotals = false` marks debts from before tracking.
- `LedgerEntry` is a SQL view (`docs/sql/ledger_entry_view.sql`) that unions expenses, debt openings, debt payments and goal entries into one history. It powers history, filters, pagination, CSV and AI search.

**Entry kinds (LedgerEntry.kind)**

| Kind | Source | Flow | Counts as spending |
| --- | --- | --- | --- |
| expense | Expense | out | Yes, in its category |
| lent | Debt LENT | out | No |
| lent_back | payment on LENT | in | No |
| borrowed | Debt BORROWED | in | No |
| repaid | payment on BORROWED | out | No |
| loan_in | Debt LOAN | in | No |
| emi | payment on LOAN | out | Interest part only, as "Loan interest" |
| saved | GoalEntry amount ≥ 0 | out | No |
| withdrawn | GoalEntry amount < 0 | in | No |

## API surface

| Feature | Server Actions (`features/*/actions.ts`) | Route Handlers |
| --- | --- | --- |
| Auth | — | `POST /api/auth/session`, `DELETE /api/auth/session` |
| Expenses | `createExpense`, `updateExpense`, `deleteExpense` | `GET /api/export/csv` |
| Budgets | `upsertBudget`, `deleteBudget`, `applyBudgetSuggestions` | — |
| Savings | `createGoal`, `updateGoal`, `deleteGoal`, `addGoalEntry`, `updateGoalEntry`, `deleteGoalEntry` | — |
| Debts | `createDebt`, `updateDebt`, `deleteDebt`, `addPayment`, `updatePayment`, `deletePayment` | — |
| Settings | `updateSettings`, `createCategory`, `renameCategory`, `recolorCategory`, `deleteCategory`, `createMethod`, `renameMethod`, `deleteMethod`, `createPerson`, `renamePerson`, `deletePerson`, `loadExampleData`, `removeExampleData`, `deleteAllData` | `GET /api/export/backup`, `POST /api/import/backup` |
| AI | `applyQuickAddEntries` | `POST /api/ai/quick-add`, `/api/ai/insights` (stream), `/api/ai/budget-suggestions`, `/api/ai/chat` (stream) |

```ts
export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string[]> };
```

## Conventions

| Topic | Rule |
| --- | --- |
| IDs | `cuid()`; never trust client ids without an ownership check |
| Dates | `DATE` columns; client sends `YYYY-MM-DD`; "today" in Asia/Dhaka (`date-fns-tz`) on the server |
| Money in DB | `Decimal(14,2)`; sums in SQL |
| Money on screen | `formatMoney(n, settings)`: symbol + `Intl.NumberFormat('en-IN' \| 'en-US')`, no decimals at ≥ 100, minus sign − |
| Compact money | Chart axes: k, L, Cr (lakh) or k, M (international) |
| Validation | One Zod schema per form in `features/*/schema.ts` |
| Errors | Actions return `ActionResult`; unexpected errors logged with a request id |
| Naming | Components `PascalCase.tsx`; actions verb-first |
| Styling | Tailwind + shadcn CSS variables. Green fintech palette, no red: `--primary` forest green #0B6B45 (dark #3DD08F), `--primary-deep` #05392A, `--lime` #B8F27C for highlight pills and active icons, hero cards use a green gradient (#05392A → #0B6B45 → #3FA56C). "Money out" and over-budget use charcoal #1C2B23 (dark mode light grey-green); warnings amber #B97A10; positive #0B8A52. Rounded 18 px cards, 12 px buttons. Logo: green-gradient rounded square with a white ৳. Mobile (< 768 px): sticky top bar (logo + settings), dark pill bottom navigation with icon tabs and a lime active state, 3 quick-action buttons on the dashboard, 2-column stat tiles with a full-width hero card. Dark mode via `class` + `next-themes` |
| Fonts | `next/font`: Unbounded (display headings and amounts), Figtree (body); `tabular-nums` on amounts |
| Copy | English UI; AI accepts English, Bangla and Banglish |
| Commits | Conventional commits citing spec ids |

## Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-1 | Privacy | Every query scoped by the session's `userId`; no endpoint accepts a user id from the client |
| NFR-2 | Secrets | `DATABASE_URL`, Firebase Admin creds, `ANTHROPIC_API_KEY` only in server env; only `NEXT_PUBLIC_FIREBASE_*` reach the browser |
| NFR-3 | Auth security | httpOnly, Secure, SameSite=Lax cookie, 5-day expiry, revocation checked; CSRF covered by Server Actions origin check + SameSite; Route Handlers that change state refuse a cross-site `Origin` (`lib/auth/same-origin.ts`), and `POST /api/auth/session` also requires a JSON body (login CSRF) |
| NFR-4 | Performance | Dashboard TTFB < 500 ms p95 at 10,000 expenses; history uses indexed `LIMIT/OFFSET`. Measured with `pnpm test:perf` (server-side data work per page, 50 sequential runs after warm-up, local PC → Neon `test` branch, 2026-12-13): dashboard p50 181 / p95 333 ms; transactions page 1 p95 232 ms, last page p95 221 ms; analytics p95 170 ms |
| NFR-5 | Integrity | Multi-row writes in `$transaction`; FK Restrict where deletes need reassignment |
| NFR-6 | AI cost | 50 AI requests per user per day (configurable), logged in `AiRequest` |
| NFR-7 | Accessibility | WCAG 2.1 AA; keyboard-operable dialogs; `prefers-reduced-motion` |
| NFR-8 | Responsive | Sidebar → sheet below `md`; forms single-column below `sm`; usable from 360 px |
| NFR-9 | Observability | Structured server logs, Vercel analytics, Sentry with hashed user id |
| NFR-10 | Backups | Provider daily backups + 7-day PITR; user JSON export any time |

## Architecture decisions

| # | Decision | Reason | Trade-off |
| --- | --- | --- | --- |
| ADR-1 | Next.js App Router, RSC, Server Actions | One codebase; data loads on the server | Actions need careful auth checks |
| ADR-2 | Firebase Auth + session cookies | Ready-made Google/email sign-in; RSC know the user | Identity (Firebase) and data (Postgres) linked by `firebaseUid` |
| ADR-3 | PostgreSQL + Prisma | Relational data, SQL sums, migrations, typed client | Decimal handling in TS |
| ADR-4 | `LedgerEntry` view | One source of truth per record | View updated when kinds change |
| ADR-5 | Option lists as FK tables | Renames touch one row | Deletes need reassignment |
| ADR-6 | Claude API server-only | Key secret; rate limits; logging | Usage cost |
| ADR-7 | shadcn/ui + Tailwind | Accessible primitives we own | We maintain copied components |
| ADR-8 | Spending only | Product decision | No balance metrics |
| ADR-9 | "Not counted" flags | Track pre-existing debts/savings | Two concepts to explain |
| ADR-10 | Filters in URL | Shareable, server-rendered | More plumbing |
| ADR-11 | AI behind a provider interface (Claude API, local Ollama, or Google Gemini) | Run AI locally for privacy and zero cost in development; swap without touching features | Local models are slower and weaker at Banglish; needs an evaluation set and the confirm step |

## Feature specs (build order)

| # | Spec | Depends on |
| --- | --- | --- |
| 01 | `specs/01-auth.md` | Project setup |
| 02 | `specs/02-expenses.md` | 01 |
| 03 | `specs/03-budgets.md` | 02 |
| 04 | `specs/04-savings.md` | 01 |
| 05 | `specs/05-debts.md` | 01 |
| 06 | `specs/06-dashboard.md` | 02–05 |
| 07 | `specs/07-analytics.md` | 02, 05 |
| 08 | `specs/08-ai.md` | 02–05 |
| 09 | `specs/09-settings.md` | 02–05 |
| 10 | `specs/10-persistence.md` | 01 |
| 11 | `specs/11-local-ai-ollama.md` | 08 |
