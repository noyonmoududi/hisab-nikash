import {
  debtInfo,
  toDebtTerms,
  type DebtInfo,
  type DebtKind,
  type InterestMethod,
} from "@/lib/domain/debt";
import { round2 } from "@/lib/domain/money";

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

/** id of the records list on /debts, controlled by the debt tabs (T8.2 a11y). */
export const DEBT_LIST_ID = "debt-records";
/** Refresh scope of a tab switch: only the records list reloads, the tiles stay. */
export const DEBT_LIST_SCOPE = "debt-list";
