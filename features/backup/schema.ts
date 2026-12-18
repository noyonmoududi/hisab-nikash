import { z } from "zod";

import {
  AI_LANGS,
  ALERT_PCTS,
  NUMBER_FORMATS,
  categoryName,
  colorInput,
  currencyInput,
  methodName,
  personName,
} from "@/features/settings/schema";
import { DEFAULT_INTEREST_METHOD, INTEREST_METHODS } from "@/lib/domain/debt";

// Spec 10 › Backup, import & delete (FR-10.1, FR-10.2, FR-10.5; BR-10.2, BR-10.3).
// `backupV1` is the file `GET /api/export/backup` writes and `POST /api/import/backup` reads.
// Ids in a file are file-local labels only: they link rows inside the file and are never written
// to the database (BR-10.2). Money is a decimal string ("120.00"); numbers are accepted too.

export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024; // FR-10.2
const MAX_ROWS = 200_000;

/** A real calendar day in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isIsoDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const day = z.string().refine(isIsoDay, "Use a YYYY-MM-DD date.");
const fileId = z.string().min(1, "Missing id.").max(64, "Id is too long.");
const refId = fileId.nullable();

type Sign = "positive" | "nonzero" | "nonnegative";
const SIGN_MESSAGE: Record<Sign, string> = {
  positive: "Enter an amount above zero.",
  nonzero: "Enter an amount other than zero.",
  nonnegative: "Enter an amount of zero or more.",
};

/** Decimal(14,2): up to 12 whole digits and 2 decimals → the same value as a string. */
const money = (sign: Sign) =>
  z
    .union([z.number().finite(), z.string().trim()], {
      errorMap: () => ({ message: "Enter an amount." }),
    })
    .transform((v, ctx) => {
      const s = typeof v === "number" ? String(v) : v;
      if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(s)) {
        const message = /^-?\d+(\.\d+)?$/.test(s)
          ? /^-?\d{13,}/.test(s)
            ? "That amount is too large."
            : "Use at most 2 decimals."
          : "Enter an amount.";
        ctx.addIssue({ code: z.ZodIssueCode.custom, message });
        return z.NEVER;
      }
      const n = Number(s);
      const fits = sign === "positive" ? n > 0 : sign === "nonzero" ? n !== 0 : n >= 0;
      if (!fits) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: SIGN_MESSAGE[sign] });
        return z.NEVER;
      }
      return s;
    });

const note = z
  .string()
  .trim()
  .max(120, "Keep the note under 120 characters.")
  .nullish()
  .transform((s) => s || null);

const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).max(MAX_ROWS).default([]);

export const backupSettings = z.object({
  currency: currencyInput,
  numberFormat: z.enum(NUMBER_FORMATS),
  defaultMethodId: refId.default(null),
  alertPct: z
    .number()
    .refine((n) => (ALERT_PCTS as readonly number[]).includes(n), "Choose a listed percentage."),
  aiLang: z.enum(AI_LANGS),
});

// Categories, methods and people are matched to the user's own by name on restore (FR-10.2), so
// colour and order are optional: a matched category keeps its own when the file has none.
const sortOrder = z.number().int().min(0).max(100_000).optional();
const category = z.object({
  id: fileId,
  name: categoryName,
  color: colorInput.optional(),
  sortOrder,
});
const method = z.object({
  id: fileId,
  name: methodName,
  sortOrder,
});
const person = z.object({ id: fileId, name: personName });

const expense = z.object({
  id: fileId,
  amount: money("positive"),
  date: day,
  categoryId: fileId,
  methodId: refId.default(null),
  note,
  isDemo: z.boolean().default(false),
});

const budget = z.object({
  id: fileId,
  scope: z.enum(["CATEGORY", "ALL"]),
  categoryId: refId.default(null),
  limit: money("positive"),
  isDemo: z.boolean().default(false),
});

const budgetOverride = z.object({
  id: fileId,
  budgetId: fileId,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a YYYY-MM month."),
  limit: money("positive"),
});

const goal = z.object({
  id: fileId,
  name: z.string().trim().min(1, "Enter a name.").max(60, "Use at most 60 characters."),
  target: money("positive"),
  deadline: day.nullable().default(null),
  isDemo: z.boolean().default(false),
});

const goalEntry = z.object({
  id: fileId,
  goalId: fileId,
  amount: money("nonzero"), // + deposit, − withdrawal
  date: day,
  methodId: refId.default(null),
  isOpening: z.boolean().default(false),
});

const debt = z.object({
  id: fileId,
  kind: z.enum(["LENT", "BORROWED", "LOAN"]),
  personId: fileId,
  amount: money("positive"),
  date: day,
  dueDate: day.nullable().default(null),
  note,
  methodId: refId.default(null),
  countsInTotals: z.boolean().default(true),
  ratePct: z
    .union([z.number(), z.string()])
    .nullable()
    .default(null)
    .transform((v, ctx) => {
      if (v === null) return null;
      // Checked as text: `0.07 * 100` is 7.000000000000001 in floating point (AT-10.8).
      const s = String(v).trim();
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || Number(s) > 100) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Use a rate from 0 to 100." });
        return z.NEVER;
      }
      return s;
    }),
  tenureMonths: z.number().int().min(0).max(600).nullable().default(null),
  /** Spec 05 Formulas. Older backups have none: Flat, like the migration did to existing loans. */
  interestMethod: z.enum(INTEREST_METHODS).default(DEFAULT_INTEREST_METHOD),
  isDemo: z.boolean().default(false),
});

const payment = z.object({
  id: fileId,
  debtId: fileId,
  amount: money("positive"),
  date: day,
  methodId: refId.default(null),
  note,
});

export const backupV1 = z
  .object({
    version: z.literal(BACKUP_VERSION),
    exportedAt: z.string().optional(),
    /** Absent (e.g. the import template, FR-10.6): the user's settings stay as they are. */
    settings: backupSettings.optional(),
    categories: list(category),
    methods: list(method),
    people: list(person),
    expenses: list(expense),
    budgets: list(budget),
    budgetOverrides: list(budgetOverride),
    goals: list(goal),
    goalEntries: list(goalEntry),
    debts: list(debt),
    payments: list(payment),
  })
  .superRefine((b, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

    /** File ids of `rows`; reports duplicate ids (and duplicate names when `byName`). */
    const index = (key: string, rows: { id: string; name?: string }[], byName = false) => {
      const ids = new Set<string>();
      const names = new Set<string>();
      rows.forEach((r, i) => {
        if (ids.has(r.id)) issue([key, i, "id"], "This id is used twice.");
        ids.add(r.id);
        if (byName && r.name !== undefined) {
          const lower = r.name.toLowerCase();
          if (names.has(lower)) issue([key, i, "name"], `“${r.name}” is listed twice.`);
          names.add(lower);
        }
      });
      return ids;
    };
    const categories = index("categories", b.categories, true);
    const methods = index("methods", b.methods, true);
    const people = index("people", b.people, true);
    const budgets = index("budgets", b.budgets);
    const goals = index("goals", b.goals);
    const debts = index("debts", b.debts);
    index("expenses", b.expenses);
    index("budgetOverrides", b.budgetOverrides);
    index("goalEntries", b.goalEntries);
    index("payments", b.payments);

    const ref = (ids: Set<string>, id: string | null, path: (string | number)[], noun: string) => {
      if (id !== null && !ids.has(id)) issue(path, `No ${noun} with this id in the backup.`);
    };

    if (b.settings) {
      ref(methods, b.settings.defaultMethodId, ["settings", "defaultMethodId"], "payment method");
    }
    b.expenses.forEach((e, i) => {
      ref(categories, e.categoryId, ["expenses", i, "categoryId"], "category");
      ref(methods, e.methodId, ["expenses", i, "methodId"], "payment method");
    });

    let hasAll = false;
    const budgeted = new Set<string>();
    b.budgets.forEach((x, i) => {
      if (x.scope === "ALL") {
        if (x.categoryId !== null)
          issue(["budgets", i, "categoryId"], "An All spending budget has no category.");
        if (hasAll) issue(["budgets", i, "scope"], "Only one All spending budget is allowed.");
        hasAll = true;
        return;
      }
      if (x.categoryId === null) return issue(["budgets", i, "categoryId"], "Choose a category.");
      ref(categories, x.categoryId, ["budgets", i, "categoryId"], "category");
      if (budgeted.has(x.categoryId))
        issue(["budgets", i, "categoryId"], "This category has two budgets.");
      budgeted.add(x.categoryId);
    });

    const months = new Set<string>();
    b.budgetOverrides.forEach((o, i) => {
      ref(budgets, o.budgetId, ["budgetOverrides", i, "budgetId"], "budget");
      const key = `${o.budgetId} ${o.month}`;
      if (months.has(key)) issue(["budgetOverrides", i, "month"], "This month is listed twice.");
      months.add(key);
    });

    b.goalEntries.forEach((e, i) => {
      ref(goals, e.goalId, ["goalEntries", i, "goalId"], "goal");
      ref(methods, e.methodId, ["goalEntries", i, "methodId"], "payment method");
    });
    b.debts.forEach((d, i) => {
      ref(people, d.personId, ["debts", i, "personId"], "person");
      ref(methods, d.methodId, ["debts", i, "methodId"], "payment method");
    });
    b.payments.forEach((p, i) => {
      ref(debts, p.debtId, ["payments", i, "debtId"], "debt");
      ref(methods, p.methodId, ["payments", i, "methodId"], "payment method");
    });
  });

export type Backup = z.output<typeof backupV1>;
/** What a valid file may look like before defaults and normalising (the converter's output). */
export type BackupInput = z.input<typeof backupV1>;

// ---------- Version 0: the claude.ai prototype's backup (FR-10.5) ----------
// Lenient on purpose: only the shape is checked here; the converted result goes through
// `backupV1`, which checks every value.

const v0Amount = z.union([z.number(), z.string()]);
const v0Text = z.string().nullish();

export const backupV0 = z.object({
  version: z.literal(0).optional(),
  tx: z.array(
    z.object({
      type: z.string().optional(),
      amount: v0Amount,
      category: v0Text,
      date: z.string(),
      method: v0Text,
      note: v0Text,
      demo: z.boolean().optional(),
    }),
  ),
  budgets: z
    .array(z.object({ category: z.string(), limit: v0Amount, demo: z.boolean().optional() }))
    .default([]),
  goals: z
    .array(
      z.object({
        name: z.string(),
        target: v0Amount,
        deadline: v0Text,
        demo: z.boolean().optional(),
        history: z
          .array(
            z.object({
              date: z.string(),
              amount: v0Amount,
              opening: z.boolean().optional(),
              method: v0Text,
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  debts: z
    .array(
      z.object({
        kind: z.string(),
        person: z.string(),
        amount: v0Amount,
        rate: v0Amount.nullish(),
        tenure: v0Amount.nullish(),
        date: z.string(),
        due: v0Text,
        note: v0Text,
        method: v0Text,
        affectsBalance: z.boolean().optional(),
        demo: z.boolean().optional(),
        payments: z
          .array(z.object({ date: z.string(), amount: v0Amount, method: v0Text, note: v0Text }))
          .default([]),
      }),
    )
    .default([]),
  settings: z
    .object({
      currency: v0Text,
      numberFormat: v0Text,
      defaultMethod: v0Text,
      alertPct: z.number().nullish(),
      aiLang: v0Text,
      categories: z.array(z.object({ name: z.string(), color: v0Text })).default([]),
      methods: z.array(z.string()).default([]),
      people: z.array(z.string()).default([]),
    })
    .default({}),
});

export type BackupV0 = z.output<typeof backupV0>;
