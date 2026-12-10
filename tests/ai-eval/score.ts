// Spec 11 Quality evaluation (T7.7): pure scoring for `pnpm ai:eval`. Compares the model's raw
// `record_entries` output (after Zod) with the expected entries of one case, per field: kind,
// amount, category (expenses only), date and person (when the case names one). Model output is
// read the way `normaliseEntries` reads it: unknown kind → expense, bad date → today, unknown
// category → Other. Income is kept as a kind here, so "salary" cases can be scored.

import { isIsoDay } from "@/features/ai/quick-add";

export const FIELDS = ["kind", "amount", "category", "date", "person"] as const;
export type Field = (typeof FIELDS)[number];

/** Spec 11: accept a model when kind and amount ≥ 95% and category ≥ 85%. */
export const TARGETS: Partial<Record<Field, number>> = { kind: 0.95, amount: 0.95, category: 0.85 };

export type ExpectedEntry = {
  kind: string;
  amount: number;
  /** Expenses: the right category, or a list of acceptable ones. */
  category?: string | string[];
  /** Defaults to the eval's today. */
  date?: string;
  person?: string;
};

export type RawEntry = {
  kind: string;
  amount: number;
  category?: string | null;
  date?: string | null;
  person?: string | null;
};

export type EvalContext = { today: string; categories: string[] };

export type Tally = { correct: number; total: number };
export type Totals = Record<Field, Tally>;

export type CaseScore = {
  fields: Totals;
  /** Entries the model returned that no expected entry used. */
  extra: number;
  /** Every field right and nothing extra. */
  exact: boolean;
  problems: string[];
};

const KNOWN_KINDS = [
  "expense",
  "income",
  "lent",
  "borrowed",
  "loan",
  "saving",
  "withdraw",
  "repayment",
];

export function emptyTotals(): Totals {
  return {
    kind: { correct: 0, total: 0 },
    amount: { correct: 0, total: 0 },
    category: { correct: 0, total: 0 },
    date: { correct: 0, total: 0 },
    person: { correct: 0, total: 0 },
  };
}

export function addTotals(into: Totals, from: Totals): void {
  for (const f of FIELDS) {
    into[f].correct += from[f].correct;
    into[f].total += from[f].total;
  }
}

/** Share right, or `null` when the field was never scored. */
export function accuracy(t: Tally): number | null {
  return t.total ? t.correct / t.total : null;
}

export function meetsTargets(t: Totals): boolean {
  return Object.entries(TARGETS).every(([f, min]) => (accuracy(t[f as Field]) ?? 0) >= min!);
}

const lower = (s: string | null | undefined) => s?.trim().toLocaleLowerCase() ?? "";
const cents = (n: number) => Math.round(n * 100);

type Read = { kind: string; amount: number; category: string | null; date: string; person: string };

function read(e: RawEntry, ctx: EvalContext): Read {
  const k = lower(e.kind);
  const kind = KNOWN_KINDS.includes(k) ? k : "expense";
  const date = e.date && isIsoDay(e.date.trim()) ? e.date.trim() : ctx.today;
  let category: string | null = null;
  if (kind === "expense") {
    const key = lower(e.category);
    category =
      ctx.categories.find((c) => lower(c) === key) ??
      ctx.categories.find((c) => lower(c) === "other") ??
      null;
  }
  return { kind, amount: e.amount, category, date, person: lower(e.person) };
}

function samePerson(expected: string, actual: string): boolean {
  const e = lower(expected);
  return !!actual && (e === actual || e.includes(actual) || actual.includes(e));
}

function describe(e: ExpectedEntry): string {
  return `${e.kind} ${e.amount}`;
}

export function scoreCase(
  expected: ExpectedEntry[],
  actual: RawEntry[],
  ctx: EvalContext,
): CaseScore {
  const fields = emptyTotals();
  const problems: string[] = [];
  const got = actual.map((a) => read(a, ctx));
  const used = new Set<number>();

  for (const exp of expected) {
    // Pair with the unused entry that agrees most: same amount first, then same kind.
    let best = -1;
    let bestScore = -1;
    got.forEach((g, i) => {
      if (used.has(i)) return;
      const s = (cents(g.amount) === cents(exp.amount) ? 2 : 0) + (g.kind === exp.kind ? 1 : 0);
      if (s > bestScore) [best, bestScore] = [i, s];
    });
    const g = best >= 0 ? got[best] : undefined;
    if (g) used.add(best);

    const check = (field: Field, ok: boolean, detail: () => string) => {
      fields[field].total += 1;
      if (ok) fields[field].correct += 1;
      else if (g) problems.push(`${describe(exp)}: ${field} ${detail()}`);
    };

    if (!g) problems.push(`${describe(exp)}: missing`);
    check("kind", g?.kind === exp.kind, () => `got ${g!.kind}`);
    check("amount", !!g && cents(g.amount) === cents(exp.amount), () => `got ${g!.amount}`);
    if (exp.kind === "expense") {
      const ok = [exp.category ?? "Other"].flat().map(lower);
      check(
        "category",
        g?.kind === "expense" && ok.includes(lower(g.category)),
        () => `got ${g!.category ?? "none"}`,
      );
    }
    check("date", g?.date === (exp.date ?? ctx.today), () => `got ${g!.date}`);
    if (exp.person) {
      check("person", !!g && samePerson(exp.person, g.person), () => `got ${g!.person || "none"}`);
    }
  }

  const extra = got.length - used.size;
  if (extra > 0) problems.push(`${extra} extra entr${extra === 1 ? "y" : "ies"}`);
  const exact = extra === 0 && FIELDS.every((f) => fields[f].correct === fields[f].total);
  return { fields, extra, exact, problems };
}
