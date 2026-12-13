# HisabNikash: project rules for Claude Code

HisabNikash is a private spending tracker for users in Bangladesh (BDT ৳). Spending only, no income.
Specs live in `docs/`. Read the relevant spec before every task. The spec wins over your assumptions;
if the spec is unclear or wrong, stop and ask instead of guessing.

## Stack (do not add or swap libraries without asking)

- Next.js 15 App Router, React 19, TypeScript `strict`
- Tailwind CSS 4 + shadcn/ui (Radix), lucide-react, Sonner toasts, next-themes
- Recharts via shadcn `Chart` components
- react-hook-form + Zod (one schema shared by form and server)
- PostgreSQL 16 on Neon + Prisma 6 (schema: `prisma/schema.prisma`). Neon branches: `dev` for development, `test` for tests, `main` for production. Never run migrations, resets or deletes against `main` without asking.
- Firebase Auth (client SDK) + firebase-admin session cookies
- AI through a provider interface (`lib/ai/provider.ts`): Claude API via `@anthropic-ai/sdk` (default), a local Ollama model via the `ollama` npm client, or Google Gemini via `@google/genai`, chosen by `AI_PROVIDER`. Server-side only
- Vitest (unit), Playwright (e2e), Firebase Auth Emulator, Neon `test` branch
- pnpm, ESLint, Prettier

## Commands

```bash
pnpm db:studio           # prisma studio
pnpm dev                 # start Next.js
pnpm lint                # ESLint + tsc --noEmit
pnpm test                # Vitest unit tests
pnpm test:e2e            # Playwright (uses TEST_DATABASE_URL = Neon test branch, and the Auth emulator)
pnpm db:migrate          # prisma migrate dev (against the Neon dev branch via DIRECT_URL)
pnpm db:seed             # prisma/seed.ts
pnpm db:test:migrate     # prisma migrate deploy against the test branch
```

## Where things go

- `app/(app)/<feature>/page.tsx`: Server Component page
- `features/<feature>/{schema.ts, queries.ts, actions.ts, components/}`
- `lib/domain/*`: pure maths (EMI, debt status, pace, money format). No React, no Prisma. Always unit-tested.
- `lib/auth/*`, `lib/db.ts`, `lib/ai/*`: server-only modules (`import 'server-only'`)
- `components/ui/*`: shadcn generated, edit only to restyle

## Hard rules (never break these)

1. Every page, Server Action and Route Handler calls `requireUser()` first.
2. Never accept a user id from the client. Every Prisma query on user data has `where: { userId }`.
3. Before writing, verify every referenced id (category, method, person, goal, debt) belongs to the user. Not owned → `{ ok: false, message: 'Not found' }`.
4. Server Actions return `ActionResult<T>`; they never throw to the client.
5. Validate all input with the feature's Zod schema on the server, even if the form already did.
6. Multi-row writes use `prisma.$transaction`.
7. Money is `Decimal(14,2)` in the DB. Sum in SQL. Never store float maths results.
8. Dates are `YYYY-MM-DD` strings at the edges; "today" is computed in `Asia/Dhaka` on the server.
9. Secrets (`DATABASE_URL`, `FIREBASE_*` private, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) never reach client code. Only `NEXT_PUBLIC_*` may.
10. Feature code calls `getProvider()` from `lib/ai`, never an AI SDK directly. AI output is untrusted: Zod-validate JSON; render text as markdown with HTML disabled. AI never writes without user confirmation. AI tools are read-only and scoped by the session user.
11. No user data in localStorage/IndexedDB.
12. No income features. No `alert/confirm/prompt`; use shadcn `AlertDialog`.

## How to work

1. Read `docs/plan.md`, pick the next unchecked task, read the specs it names.
2. Plan first: list files you will create or change. Wait for approval on anything outside the task.
3. Write or update the tests for the task's AT-ids first, then implement until they pass.
4. Run `pnpm lint && pnpm test` (and the task's e2e tests). Fix everything before saying "done".
5. Do not touch files of other features unless the task says so.
6. Commit message: conventional commit citing spec ids, e.g. `feat(expenses): FR-2.1–2.4 add expense`.
7. Tick the task in `docs/plan.md`.

## Spec map

| Spec | File |
| --- | --- |
| Architecture, data model, API surface | `docs/architecture.md` |
| 01 Authentication & data isolation | `docs/specs/01-auth.md` |
| 02 Expenses & transaction history | `docs/specs/02-expenses.md` |
| 03 Budgets | `docs/specs/03-budgets.md` |
| 04 Savings goals | `docs/specs/04-savings.md` |
| 05 Lent, borrowed & loans | `docs/specs/05-debts.md` |
| 06 Dashboard | `docs/specs/06-dashboard.md` |
| 07 Analytics | `docs/specs/07-analytics.md` |
| 08 AI features | `docs/specs/08-ai.md` |
| 11 Local AI with Ollama | `docs/specs/11-local-ai-ollama.md` |
| 12 Google Gemini provider | `docs/specs/12-gemini.md` |
| 09 Settings & options | `docs/specs/09-settings.md` |
| 10 Persistence, backup & errors | `docs/specs/10-persistence.md` |
| LedgerEntry SQL view | `docs/sql/ledger_entry_view.sql` |
| Prompts for each step | `docs/prompts.md` |

IDs: FR = functional requirement, BR = business rule, AT = acceptance test. Name tests after AT ids,
e.g. `test('AT-2.2 paginates 196 entries', …)`.
