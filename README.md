# HisabNikash

A private spending tracker for Bangladesh (BDT ৳). Track expenses, budgets, savings goals, and money lent, borrowed and owed on loans, with AI-powered quick add and insights.

Project rules: [`CLAUDE.md`](CLAUDE.md). Architecture and specs: [`docs/`](docs). Build plan: [`docs/plan.md`](docs/plan.md).

## Requirements

- Node.js 20+ (developed on 22)
- pnpm 10 (`npm i -g pnpm`)

## Getting started

```bash
pnpm install
cp .env.example .env   # fill in Neon, Firebase and Anthropic values
pnpm db:migrate        # apply migrations to the Neon dev branch
pnpm db:seed           # seed user with default categories and methods
pnpm db:test:migrate   # apply migrations to the Neon test branch
pnpm dev               # http://localhost:3000
```

Use a single `.env` file: the Prisma CLI does not read `.env.local`.

## Scripts

| Command                | What it does                                                             |
| ---------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`             | Start the Next.js dev server                                             |
| `pnpm build`           | Production build                                                         |
| `pnpm lint`            | ESLint + `tsc --noEmit`                                                  |
| `pnpm format`          | Format with Prettier                                                     |
| `pnpm format:check`    | Check formatting                                                         |
| `pnpm db:migrate`      | `prisma migrate dev` on the Neon `dev` branch (via `DIRECT_URL`)         |
| `pnpm db:seed`         | Run `prisma/seed.ts` on `dev`                                            |
| `pnpm db:studio`       | Prisma Studio on `dev`                                                   |
| `pnpm db:test:migrate` | `prisma migrate deploy` on the Neon `test` branch (`TEST_DATABASE_URL`)  |
| `pnpm db:test:verify`  | AT-10.5: wipe the `test` schema, migrate, check tables, view and indexes |

The `db:test:*` scripts refuse to run if `TEST_DATABASE_URL` uses the same Neon endpoint as the dev URLs.
Never run migrations, resets or deletes against the `main` branch without review.

### Database notes

- `LedgerEntry` is a SQL view. Its migration is a verbatim copy of `docs/sql/ledger_entry_view.sql`; change both together.
- The partial unique index for `ALL` budgets and the case-insensitive `lower(name)` indexes live only in that raw-SQL migration (Prisma 6 cannot express them in the schema).

Unit and e2e test scripts are added in T0.3.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript strict · Tailwind CSS 4 · shadcn/ui (Radix) · PostgreSQL on Neon + Prisma · Firebase Auth · Claude API.
