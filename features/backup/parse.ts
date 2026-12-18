import type { z } from "zod";

import { ALERT_PCTS } from "@/features/settings/schema";

import {
  BACKUP_VERSION,
  backupV0,
  backupV1,
  type Backup,
  type BackupInput,
  type BackupV0,
} from "./schema";

// Spec 10 FR-10.2 and FR-10.5. Pure: turns an uploaded JSON value into a checked `Backup`, or an
// error with the path of the first bad value (AT-10.2). Version 0 files from the claude.ai
// prototype are converted to version 1 first (AT-10.3).

export const NOT_A_BACKUP = "That doesn't look like a HisabNikash backup.";
const OTHER_CATEGORY = "Other";
const ALL_SPENDING = "all spending";

export type ParsedBackup =
  { ok: true; backup: Backup; version: 0 | 1 } | { ok: false; message: string; path: string };

/** `["expenses", 0, "amount"]` → `expenses[0].amount`. */
export function formatPath(path: (string | number)[]): string {
  return path.reduce<string>(
    (out, part) => (typeof part === "number" ? `${out}[${part}]` : out ? `${out}.${part}` : part),
    "",
  );
}

function firstIssue(error: z.ZodError): { message: string; path: string } {
  const issue = error.issues[0]!;
  const path = formatPath(issue.path);
  return {
    path,
    message: path
      ? `This backup has a problem at ${path}: ${issue.message}`
      : `This backup has a problem: ${issue.message}`,
  };
}

export function parseBackupFile(raw: unknown): ParsedBackup {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, message: NOT_A_BACKUP, path: "" };
  }
  const version = (raw as { version?: unknown }).version;

  let input: unknown = raw;
  let from: 0 | 1 = 1;
  if (version === 0 || (version === undefined && Array.isArray((raw as { tx?: unknown }).tx))) {
    const v0 = backupV0.safeParse(raw);
    if (!v0.success) return { ok: false, ...firstIssue(v0.error) };
    input = convertV0(v0.data);
    from = 0;
  } else if (version !== BACKUP_VERSION) {
    return { ok: false, message: NOT_A_BACKUP, path: "" };
  }

  const v1 = backupV1.safeParse(input);
  if (!v1.success) return { ok: false, ...firstIssue(v1.error) };
  return { ok: true, backup: v1.data, version: from };
}

// ---------- Version 0 → 1 (FR-10.5 Mapping) ----------

const clean = (s: string) => s.trim().replace(/\s+/g, " ");
const blankToNull = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

/** Case-insensitive name list that hands out file ids; the first spelling wins. */
class Names {
  private ids = new Map<string, string>();
  readonly rows: { id: string; name: string }[] = [];
  constructor(private prefix: string) {}

  id(name: string): string {
    const n = clean(name);
    const key = n.toLowerCase();
    let id = this.ids.get(key);
    if (!id) {
      id = `${this.prefix}${this.rows.length}`;
      this.ids.set(key, id);
      this.rows.push({ id, name: n });
    }
    return id;
  }

  /** null for a blank name. */
  optional(name: string | null | undefined): string | null {
    const n = blankToNull(name);
    return n === null ? null : this.id(n);
  }
}

function nearestAlertPct(n: number | null | undefined): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return 80;
  return ALERT_PCTS.reduce((best, p) => (Math.abs(p - n) < Math.abs(best - n) ? p : best));
}

export function convertV0(v0: BackupV0): BackupInput {
  const s = v0.settings;
  const categories = new Names("c");
  const colors = new Map<string, string>();
  const methods = new Names("m");
  const people = new Names("p");

  // The prototype's own lists first, so their order is kept.
  for (const c of s.categories) {
    const id = categories.id(c.name);
    if (!colors.has(id) && c.color) colors.set(id, c.color);
  }
  s.methods.forEach((m) => methods.id(m));
  s.people.forEach((p) => people.id(p));

  const expenses = v0.tx
    .filter((t) => (t.type ?? "expense") === "expense") // income is ignored (no income features)
    .map((t, i) => ({
      id: `e${i}`,
      amount: t.amount,
      date: t.date,
      categoryId: categories.id(blankToNull(t.category) ?? OTHER_CATEGORY),
      methodId: methods.optional(t.method),
      note: blankToNull(t.note),
      isDemo: t.demo ?? false,
    }));

  const budgets = v0.budgets.map((b, i) => {
    const all = clean(b.category).toLowerCase() === ALL_SPENDING;
    return {
      id: `b${i}`,
      scope: all ? ("ALL" as const) : ("CATEGORY" as const),
      categoryId: all ? null : categories.id(b.category),
      limit: b.limit,
      isDemo: b.demo ?? false,
    };
  });

  const goalEntries: NonNullable<BackupInput["goalEntries"]> = [];
  const goals = v0.goals.map((g, i) => {
    const id = `g${i}`;
    for (const h of g.history) {
      goalEntries.push({
        id: `ge${goalEntries.length}`,
        goalId: id,
        amount: h.amount,
        date: h.date,
        methodId: methods.optional(h.method),
        isOpening: h.opening ?? false,
      });
    }
    return {
      id,
      name: g.name,
      target: g.target,
      deadline: blankToNull(g.deadline),
      isDemo: g.demo ?? false,
    };
  });

  const payments: NonNullable<BackupInput["payments"]> = [];
  const debts = v0.debts.map((d, i) => {
    const id = `d${i}`;
    const kind = d.kind.trim().toUpperCase() as "LENT" | "BORROWED" | "LOAN";
    for (const p of d.payments) {
      payments.push({
        id: `dp${payments.length}`,
        debtId: id,
        amount: p.amount,
        date: p.date,
        methodId: methods.optional(p.method),
        note: blankToNull(p.note),
      });
    }
    const loan = kind === "LOAN";
    return {
      id,
      kind,
      personId: people.id(d.person),
      amount: d.amount,
      date: d.date,
      dueDate: blankToNull(d.due),
      note: blankToNull(d.note),
      methodId: methods.optional(d.method),
      countsInTotals: d.affectsBalance ?? true,
      ratePct: loan ? (d.rate ?? 0) : null,
      tenureMonths: loan ? Number(d.tenure ?? 0) : null,
      isDemo: d.demo ?? false,
    };
  });

  const format = (s.numberFormat ?? "").toLowerCase();
  return {
    version: BACKUP_VERSION,
    settings: {
      currency: s.currency ?? "",
      numberFormat: format === "intl" || format === "international" ? "INTL" : "LAKH",
      defaultMethodId: methods.optional(s.defaultMethod),
      alertPct: nearestAlertPct(s.alertPct),
      aiLang: (s.aiLang ?? "").toLowerCase() === "bn" ? "BN" : "EN",
    },
    // No colour in the prototype: a matched category keeps its own, a new one gets the fallback.
    categories: categories.rows.map((c, i) => ({ ...c, color: colors.get(c.id), sortOrder: i })),
    methods: methods.rows.map((m, i) => ({ ...m, sortOrder: i })),
    people: people.rows,
    expenses,
    budgets,
    budgetOverrides: [],
    goals,
    goalEntries,
    debts,
    payments,
  };
}
