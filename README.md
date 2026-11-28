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
pnpm dev               # http://localhost:3000
```

## Scripts

| Command             | What it does                 |
| ------------------- | ---------------------------- |
| `pnpm dev`          | Start the Next.js dev server |
| `pnpm build`        | Production build             |
| `pnpm lint`         | ESLint + `tsc --noEmit`      |
| `pnpm format`       | Format with Prettier         |
| `pnpm format:check` | Check formatting             |

Database, test and e2e scripts are added in later plan tasks (T0.2, T0.3).

## Stack

Next.js 15 (App Router) · React 19 · TypeScript strict · Tailwind CSS 4 · shadcn/ui (Radix) · PostgreSQL on Neon + Prisma · Firebase Auth · Claude API.
