// AT-10.5 — Fresh DB → `prisma migrate deploy` → tables, view and indexes exist.
// Run with `pnpm db:test:verify`. It wipes the `public` schema of the Neon `test` branch,
// applies all migrations, then checks the catalog. Exits 1 on any missing object.

import { execSync } from "node:child_process";

import { PrismaClient } from "@prisma/client";

if (process.env.HN_TEST_DB !== "1") {
  console.error("✖ Run via `pnpm db:test:verify` (targets the test branch only).");
  process.exit(1);
}

const TABLES = [
  "User",
  "UserSettings",
  "Category",
  "PaymentMethod",
  "Person",
  "Expense",
  "Budget",
  "Goal",
  "GoalEntry",
  "Debt",
  "DebtPayment",
  "AiRequest",
];

const INDEXES = [
  // raw-SQL migration (docs/sql/ledger_entry_view.sql)
  "budget_one_all_per_user",
  "category_name_ci",
  "method_name_ci",
  "person_name_ci",
  // from schema.prisma
  "User_firebaseUid_key",
  "Category_userId_name_key",
  "PaymentMethod_userId_name_key",
  "Person_userId_name_key",
  "Budget_categoryId_key",
  "Expense_userId_date_idx",
  "Expense_userId_categoryId_date_idx",
  "GoalEntry_userId_date_idx",
  "Debt_userId_kind_idx",
  "DebtPayment_userId_date_idx",
  "AiRequest_userId_createdAt_idx",
];

const VIEW_COLUMNS = [
  "key",
  "userId",
  "source",
  "sourceId",
  "parentId",
  "kind",
  "flow",
  "amount",
  "date",
  "title",
  "categoryId",
  "methodId",
  "note",
  "countsInTotals",
];

async function main() {
  const prisma = new PrismaClient();
  const failures: string[] = [];
  try {
    console.log("Given a fresh DB: resetting the test branch's public schema…");
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS public CASCADE`);
    await prisma.$executeRawUnsafe(`CREATE SCHEMA public`);

    console.log("When `prisma migrate deploy` runs…");
    execSync("pnpm exec prisma migrate deploy", { stdio: "inherit" });

    console.log("Then tables, view and indexes exist:");
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const tableSet = new Set(tables.map((t) => t.table_name));
    for (const t of TABLES) if (!tableSet.has(t)) failures.push(`missing table "${t}"`);

    const viewCols = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT c.column_name FROM information_schema.columns c
      JOIN information_schema.views v ON v.table_schema = c.table_schema AND v.table_name = c.table_name
      WHERE c.table_schema = 'public' AND c.table_name = 'LedgerEntry'`;
    if (viewCols.length === 0) failures.push(`missing view "LedgerEntry"`);
    const colSet = new Set(viewCols.map((c) => c.column_name));
    for (const c of VIEW_COLUMNS)
      if (viewCols.length && !colSet.has(c)) failures.push(`view column "${c}" missing`);

    // The view must be queryable, not just defined.
    if (viewCols.length) await prisma.$queryRaw`SELECT * FROM "LedgerEntry" LIMIT 1`;

    const indexes = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`;
    const idx = new Map(indexes.map((i) => [i.indexname, i.indexdef]));
    for (const name of INDEXES) if (!idx.has(name)) failures.push(`missing index "${name}"`);

    const allIdx = idx.get("budget_one_all_per_user") ?? "";
    if (allIdx && !/UNIQUE/.test(allIdx)) failures.push("budget_one_all_per_user is not UNIQUE");
    if (allIdx && !/WHERE/.test(allIdx)) failures.push("budget_one_all_per_user is not partial");
    for (const name of ["category_name_ci", "method_name_ci", "person_name_ci"]) {
      const def = idx.get(name) ?? "";
      if (def && !/UNIQUE/.test(def)) failures.push(`${name} is not UNIQUE`);
      if (def && !/lower\(/.test(def)) failures.push(`${name} is not on lower(name)`);
    }
  } finally {
    await prisma.$disconnect();
  }

  if (failures.length) {
    console.error(`✖ AT-10.5 failed:\n  - ${failures.join("\n  - ")}`);
    process.exit(1);
  }
  console.log(
    `✔ AT-10.5 passed: ${TABLES.length} tables, LedgerEntry view, ${INDEXES.length} indexes.`,
  );
}

main().catch((err) => {
  console.error("✖ AT-10.5 errored:", err);
  process.exit(1);
});
