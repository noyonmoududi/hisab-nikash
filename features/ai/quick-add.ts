import { z } from "zod";

// Spec 08 Quick add, FR-8.1–FR-8.5. Pure: shared by the Route Handler, the apply action and the
// client dialog. The model's output (`record_entries`) is untrusted (BR-8.1): it is Zod-checked
// leniently, then `normaliseEntries` maps it onto the user's own lists.

export const QUICK_ADD_TEXT_MAX = 500;
export const NOTE_MAX = 80;
export const NAME_MAX = 60;
export const AMOUNT_MAX = 1e10;

/** FR-8.1: what the quick-add bar posts. */
export const quickAddRequest = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Type what you spent.")
    .max(QUICK_ADD_TEXT_MAX, `Keep it under ${QUICK_ADD_TEXT_MAX} characters.`),
});

/** FR-8.3 kinds the model may return. `income` is always dropped (FR-8.4). */
export const MODEL_KINDS = [
  "expense",
  "income",
  "lent",
  "borrowed",
  "loan",
  "saving",
  "withdraw",
  "repayment",
] as const;

export const ENTRY_KINDS = [
  "expense",
  "lent",
  "borrowed",
  "loan",
  "saving",
  "withdraw",
  "repayment",
] as const;
export type QuickAddKind = (typeof ENTRY_KINDS)[number];

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };

/** FR-8.3 `record_entries`, sent as `output_config.format` (structured outputs). */
export const RECORD_ENTRIES_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...MODEL_KINDS] },
          amount: { type: "number" },
          category: nullableString,
          date: { type: "string", description: "YYYY-MM-DD" },
          note: nullableString,
          method: nullableString,
          person: nullableString,
          goal: nullableString,
        },
        required: ["kind", "amount", "category", "date", "note", "method", "person", "goal"],
        additionalProperties: false,
      },
    },
  },
  required: ["entries"],
  additionalProperties: false,
};

const looseString = z.string().nullish().catch(null);

/**
 * The model's reply. Lenient on purpose: an odd field is fixed by `normaliseEntries` (unknown
 * kind → expense, bad date → today), so only a reply without an `entries` array fails.
 */
export const recordEntries = z.object({
  entries: z.array(
    z.object({
      kind: z.string().catch("expense"),
      amount: z.coerce.number().catch(0),
      category: looseString,
      date: looseString,
      note: looseString,
      method: looseString,
      person: looseString,
      goal: looseString,
    }),
  ),
});
export type RecordEntries = z.infer<typeof recordEntries>;

/** A real calendar day in `YYYY-MM-DD` form. */
export function isIsoDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** FR-8.5: one row of the "Check before adding" dialog, and what `applyQuickAddEntries` takes. */
export const normalisedEntry = z.object({
  kind: z.enum(ENTRY_KINDS),
  amount: z
    .number()
    .positive()
    .max(AMOUNT_MAX)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use at most 2 decimals."),
  date: z.string().refine(isIsoDay, "Pick a date."),
  note: z.string().max(NOTE_MAX).nullable(),
  /** Expenses only; the user's own category. */
  categoryId: z.string().cuid().nullable(),
  categoryName: z.string().max(NAME_MAX).nullable(),
  methodId: z.string().cuid().nullable(),
  methodName: z.string().max(NAME_MAX).nullable(),
  person: z.string().max(NAME_MAX).nullable(),
  goal: z.string().max(NAME_MAX).nullable(),
});
export type NormalisedEntry = z.infer<typeof normalisedEntry>;

export const applyQuickAddInput = z.array(normalisedEntry).min(1).max(50);

export type QuickAddResult = { entries: NormalisedEntry[]; skippedIncome: boolean };

/** FR-8.5 body of `POST /api/ai/quick-add`, plus what the dialog needs to show it. */
export type QuickAddResponse = QuickAddResult & {
  today: string;
  money: { currency: string; numberFormat: "LAKH" | "INTL" };
};

type Option = { id: string; name: string };

export type NormaliseContext = {
  today: string;
  categories: Option[];
  methods: Option[];
  defaultMethodId: string | null;
};

export const FALLBACK_CATEGORY = "Other";

function byName<T extends Option>(items: T[], name: string | null | undefined): T | undefined {
  const key = name?.trim().toLocaleLowerCase();
  if (!key) return undefined;
  return items.find((i) => i.name.toLocaleLowerCase() === key);
}

function clip(s: string | null | undefined, max: number): string | null {
  const t = s?.trim().replace(/\s+/g, " ");
  return t ? Array.from(t).slice(0, max).join("") : null;
}

/** Amounts to 2 decimals; anything not a positive finite number in range → null (dropped). */
function cleanAmount(n: number): number | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  const rounded = Math.round(n * 100) / 100;
  return rounded > 0 && rounded <= AMOUNT_MAX ? rounded : null;
}

/**
 * FR-8.4: unknown kind → expense; invalid date → today; category/method names → the user's
 * ids (expense category falls back to Other, then the last category; method falls back to the
 * default method); note ≤ 80, names ≤ 60 chars; income dropped. Entries without a usable
 * amount are dropped too. FR-8.5: `skippedIncome` says income was found and dropped.
 */
export function normaliseEntries(raw: RecordEntries, ctx: NormaliseContext): QuickAddResult {
  const entries: NormalisedEntry[] = [];
  let skippedIncome = false;

  const fallbackCategory =
    byName(ctx.categories, FALLBACK_CATEGORY) ?? ctx.categories[ctx.categories.length - 1];
  const defaultMethod = ctx.methods.find((m) => m.id === ctx.defaultMethodId) ?? null;

  for (const e of raw.entries) {
    const amount = cleanAmount(e.amount);
    if (amount === null) continue;
    const kindKey = e.kind.trim().toLowerCase();
    if (kindKey === "income") {
      skippedIncome = true;
      continue;
    }
    const kind: QuickAddKind = (ENTRY_KINDS as readonly string[]).includes(kindKey)
      ? (kindKey as QuickAddKind)
      : "expense";

    const category =
      kind === "expense" ? (byName(ctx.categories, e.category) ?? fallbackCategory) : undefined;
    if (kind === "expense" && !category) continue; // a user with no categories can't add expenses
    const method = byName(ctx.methods, e.method) ?? defaultMethod;

    entries.push({
      kind,
      amount,
      date: e.date && isIsoDay(e.date.trim()) ? e.date.trim() : ctx.today,
      note: clip(e.note, NOTE_MAX),
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
      methodId: method?.id ?? null,
      methodName: method?.name ?? null,
      person: clip(e.person, NAME_MAX),
      goal: clip(e.goal, NAME_MAX),
    });
  }

  return { entries, skippedIncome };
}

/** FR-8.5 copy. */
export const QUICK_ADD_MESSAGES = {
  onlyIncome: "Income isn't tracked in this app, so nothing was added.",
  nothingFound: "Couldn't find an amount in that. Try “tea 30” or “rickshaw 60 bkash”.",
} as const;

/** Labels for the review dialog, from the design prototype. */
export const QUICK_ADD_KIND_LABELS: Record<QuickAddKind, string> = {
  expense: "Expense (money out, counts as spending)",
  lent: "Lent (money out)",
  borrowed: "Borrowed (money in)",
  loan: "Loan received (money in)",
  saving: "Saved to goal (money out)",
  withdraw: "Withdrawn from goal (money in)",
  repayment: "Repayment",
};

/** Case-insensitive: exact name first, else the first where one name contains the other. */
export function matchByName<T>(
  items: T[],
  name: string,
  nameOf: (item: T) => string,
): T | undefined {
  const key = name.trim().toLocaleLowerCase();
  if (!key) return undefined;
  const lower = (i: T) => nameOf(i).toLocaleLowerCase();
  return (
    items.find((i) => lower(i) === key) ??
    items.find((i) => lower(i).includes(key) || key.includes(lower(i)))
  );
}
