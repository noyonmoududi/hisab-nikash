import {
  debtInfo,
  toDebtTerms,
  type DebtInfo,
  type DebtKind,
  type InterestMethod,
} from "@/lib/domain/debt";
import { round2 } from "@/lib/domain/money";
import { parseSearchQuery, textMatches } from "@/lib/search-params";

// Spec 05 FR-5.7 (tabs and sort) and FR-5.8 (tiles). Pure: no React, no Prisma.

export const DEBT_TABS = ["all", "lent", "borrowed", "loan", "settled"] as const;
export type DebtTab = (typeof DEBT_TABS)[number];

export const TAB_LABELS: Record<DebtTab, string> = {
  all: "All",
  lent: "Lent",
  borrowed: "Borrowed",
  loan: "Loans",
  settled: "Settled",
};

/** `?tab=` → a known tab; anything else is "all". */
export function parseDebtTab(raw: string | string[] | undefined): DebtTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (DEBT_TABS as readonly string[]).includes(v ?? "") ? (v as DebtTab) : "all";
}

/** FR-5.1: the type "+ Add record" starts with. */
export function kindForTab(tab: DebtTab): DebtKind {
  if (tab === "borrowed") return "BORROWED";
  if (tab === "loan") return "LOAN";
  return "LENT";
}

/** A stored record as `debtInfo` needs it (Decimal strings or numbers). */
export type DebtFacts = {
  kind: DebtKind;
  amount: string | number;
  ratePct: string | number | null;
  tenureMonths: number | null;
  /** Missing = the default (Flat). */
  interestMethod?: InterestMethod;
  dueDate: string | null;
  /** Sum of the payments. */
  paid: string | number;
};

/** What the tabs, sort and tiles read. */
export type Classified = { kind: DebtKind; dueDate: string | null; info: DebtInfo };

export type WithInfo<T> = T & { info: DebtInfo };

/** Adds `debtInfo` (totals, remaining, status) to each record. */
export function withInfo<T extends DebtFacts>(debts: T[], today: string): WithInfo<T>[] {
  return debts.map((d) => ({
    ...d,
    info: debtInfo(toDebtTerms(d), Number(d.paid), today),
  }));
}

const TAB_KIND: Partial<Record<DebtTab, DebtKind>> = {
  lent: "LENT",
  borrowed: "BORROWED",
  loan: "LOAN",
};

/**
 * FR-5.7: Settled lists settled records; every other tab lists open ones (of its kind).
 * Sort: overdue first, then by due date, records without a due date last. Stable otherwise.
 */
export function debtsForTab<T extends Classified>(debts: T[], tab: DebtTab): T[] {
  const kind = TAB_KIND[tab];
  const picked = debts.filter((d) =>
    tab === "settled" ? d.info.settled : !d.info.settled && (!kind || d.kind === kind),
  );
  return picked
    .map((d, i) => ({ d, i }))
    .sort(
      (a, b) =>
        Number(b.d.info.overdue) - Number(a.d.info.overdue) ||
        (a.d.dueDate ?? "9999-99-99").localeCompare(b.d.dueDate ?? "9999-99-99") ||
        a.i - b.i,
    )
    .map(({ d }) => d);
}

export type DebtTiles = {
  owedToYou: number;
  lentOpen: number;
  youOwe: number;
  borrowedOpen: number;
  loansOutstanding: number;
  loansOpen: number;
  /** Sum of the EMIs of open loans with a tenure. */
  emiPerMonth: number;
  overdue: number;
};

/** FR-5.8: Others owe you, You borrowed, Loans outstanding (EMI/month), Overdue count. */
export function debtTiles(debts: Classified[]): DebtTiles {
  const open = debts.filter((d) => !d.info.settled);
  const ofKind = (k: DebtKind) => open.filter((d) => d.kind === k);
  const remaining = (list: Classified[]) => round2(list.reduce((s, d) => s + d.info.remaining, 0));
  const lent = ofKind("LENT");
  const borrowed = ofKind("BORROWED");
  const loans = ofKind("LOAN");
  return {
    owedToYou: remaining(lent),
    lentOpen: lent.length,
    youOwe: remaining(borrowed),
    borrowedOpen: borrowed.length,
    loansOutstanding: remaining(loans),
    loansOpen: loans.length,
    emiPerMonth: round2(loans.reduce((s, d) => s + (d.info.emi ?? 0), 0)),
    overdue: open.filter((d) => d.info.overdue).length,
  };
}

/** FR-5.10: `?q=` → the search text, trimmed, at most 100 chars. */
export const parseDebtQuery = parseSearchQuery;

/** FR-5.10: person name or note contains the text, case-insensitive. Empty text matches all. */
export function matchesDebtQuery(
  d: { personName: string; note: string | null },
  q: string,
): boolean {
  return textMatches([d.personName, d.note], q);
}

/** FR-5.10: the /debts URL for a tab and search; "all" and an empty search stay out of it. */
export function debtsHref(pathname: string, tab: DebtTab, q: string): string {
  const params = new URLSearchParams();
  if (tab !== "all") params.set("tab", tab);
  if (q.trim()) params.set("q", q.trim());
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** What grouping needs on top of the tab/sort facts. */
export type Groupable = Classified & {
  personId: string;
  personName: string;
  /** Missing counts as 0. */
  paymentCount?: number;
};

/** FR-5.5: the records of one person and one kind, as one card. */
export type DebtGroup<T extends Groupable> = {
  /** `${personId}:${kind}`, stable across renders. */
  key: string;
  kind: DebtKind;
  personId: string;
  personName: string;
  /** In the tab's order (FR-5.7). */
  debts: T[];
  total: number;
  paid: number;
  remaining: number;
  /** Sum of the EMIs of its open loans. */
  emiPerMonth: number;
  /** Any record overdue. */
  overdue: boolean;
  /** Every record settled. */
  settled: boolean;
  /** Earliest due date among its open records, or null. */
  dueDate: string | null;
  /** FR-5.6 "View history (n)": payments plus one opening row per record. */
  historyCount: number;
};

/**
 * FR-5.5 / FR-5.7: groups already-sorted records by person and kind. A group takes the place
 * of its first record, so overdue groups still come first.
 */
export function groupDebts<T extends Groupable>(sorted: T[]): DebtGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const d of sorted) {
    const key = `${d.personId}:${d.kind}`;
    const list = byKey.get(key);
    if (list) list.push(d);
    else byKey.set(key, [d]);
  }
  return [...byKey].map(([key, debts]) => {
    const first = debts[0]!;
    const open = debts.filter((d) => !d.info.settled);
    const sum = (pick: (d: T) => number, list: T[] = debts) =>
      round2(list.reduce((s, d) => s + pick(d), 0));
    const dueDate =
      open
        .map((d) => d.dueDate)
        .filter((v): v is string => v !== null)
        .sort()[0] ?? null;
    return {
      key,
      kind: first.kind,
      personId: first.personId,
      personName: first.personName,
      debts,
      total: sum((d) => d.info.total),
      paid: sum((d) => d.info.paid),
      remaining: sum((d) => d.info.remaining),
      emiPerMonth: sum((d) => d.info.emi ?? 0, open),
      overdue: debts.some((d) => d.info.overdue),
      settled: open.length === 0,
      dueDate,
      historyCount: debts.reduce((s, d) => s + (d.paymentCount ?? 0) + 1, 0),
    };
  });
}

/**
 * FR-5.6: the history modal lists a group's records latest first: by date, then the later
 * created one (cuid ids sort in creation order, as in the payment query). Returns a copy.
 */
export function newestFirst<T extends { id: string; date: string }>(debts: T[]): T[] {
  return [...debts].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** id of the records list on /debts, controlled by the debt tabs (T8.2 a11y). */
export const DEBT_LIST_ID = "debt-records";
/** Refresh scope of a tab switch: only the records list reloads, the tiles stay. */
export const DEBT_LIST_SCOPE = "debt-list";
