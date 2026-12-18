import { BACKUP_VERSION, type BackupInput } from "./schema";

// Spec 10 FR-10.6. Pure: the import template `GET /api/export/template` downloads. A version 1
// backup without settings and without the default categories or methods: one example row per
// section with only the required fields, and a short format guide. "Food" and "Cash" match the
// user's own by name instead of adding new ones (FR-10.2). `_readme` is not part of the backup
// format and is dropped when parsed.

export const IMPORT_TEMPLATE_FILENAME = "hisabnikash-import-template.json";

export type ImportTemplate = { _readme: string[] } & BackupInput;

export function buildImportTemplate(): ImportTemplate {
  return {
    _readme: [
      "Replace the example rows with your data, then Settings > Backup & data > Restore backup > Choose file.",
      "Your categories, payment methods, people and settings are kept. Your expenses, budgets, goals and debts are replaced.",
      "id: any text, unique in its list. It only links rows in this file (categoryId, budgetId, goalId, personId, debtId).",
      'date: YYYY-MM-DD. month: YYYY-MM. amount: text with up to 2 decimals, e.g. "250.00".',
      "budgets.scope: CATEGORY (with categoryId) or ALL (categoryId null). debts.kind: LENT, BORROWED or LOAN. goalEntries.amount: negative for a withdrawal.",
    ],
    version: BACKUP_VERSION,
    categories: [{ id: "category-1", name: "Food" }],
    methods: [{ id: "method-1", name: "Cash" }],
    people: [{ id: "person-1", name: "Rakib" }],
    expenses: [{ id: "expense-1", amount: "250.00", date: "2026-11-27", categoryId: "category-1" }],
    budgets: [{ id: "budget-1", scope: "CATEGORY", categoryId: "category-1", limit: "7000.00" }],
    budgetOverrides: [
      { id: "override-1", budgetId: "budget-1", month: "2026-12", limit: "9000.00" },
    ],
    goals: [{ id: "goal-1", name: "Emergency fund", target: "150000.00" }],
    goalEntries: [{ id: "goal-entry-1", goalId: "goal-1", amount: "25000.00", date: "2026-11-01" }],
    debts: [
      { id: "debt-1", kind: "LENT", personId: "person-1", amount: "5000.00", date: "2026-10-01" },
    ],
    payments: [{ id: "payment-1", debtId: "debt-1", amount: "2000.00", date: "2026-11-10" }],
  };
}
