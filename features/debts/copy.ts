import { debtTotal, emi, type DebtKind, type InterestMethod } from "@/lib/domain/debt";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";

// Kind-dependent copy for the debt dialog and cards: spec 05 (Entry kinds, FR-5.2, FR-5.3,
// checkbox copy) and the design prototype's debtForm() / renderDebts(). Pure.

export const KIND_TOGGLE_LABEL: Record<DebtKind, string> = {
  LENT: "I lent",
  BORROWED: "I borrowed",
  LOAN: "Loan",
};

export const KIND_HELP: Record<DebtKind, string> = {
  LENT: "You gave money to someone and they will pay it back.",
  BORROWED: "Someone gave you money and you will pay it back.",
  LOAN: "A loan with interest and monthly installments (EMI), usually from a bank or NGO.",
};

export const PERSON_LABEL: Record<DebtKind, string> = {
  LENT: "Who did you lend to?",
  BORROWED: "Who did you borrow from?",
  LOAN: "Lender (bank, NGO or person)",
};

export const KIND_BADGE: Record<DebtKind, string> = {
  LENT: "You lent",
  BORROWED: "You borrowed",
  LOAN: "Loan",
};

export function amountLabel(kind: DebtKind, symbol: string): string {
  return `${kind === "LOAN" ? "Loan amount (principal)" : "Amount"} (${symbol})`;
}

export function dueLabel(kind: DebtKind): string {
  return kind === "LOAN" ? "Final due date (optional)" : "Due date (optional)";
}

export function methodLabel(kind: DebtKind): string {
  return kind === "LENT" ? "Paid from" : "Received in";
}

export function countsLabel(kind: DebtKind): string {
  return kind === "LENT"
    ? "Count this in my 'Money out' total"
    : "Count this in my 'Money back in' total";
}

export function countsHelp(kind: DebtKind): string {
  if (kind === "LENT") {
    return "Keep ticked if you lent this after you started using HisabNikash. Untick if you lent it earlier: it is still tracked as owed to you, but it won't be counted as money going out now.";
  }
  const what = kind === "LOAN" ? "got this loan" : "borrowed this";
  return `Keep ticked if you ${what} after you started using HisabNikash. Untick if it happened earlier: it is still tracked as money you owe, but it won't be counted as money coming in now.`;
}

/** Spec 05 FR-5.3: the loan's interest method toggle. */
export const INTEREST_METHOD_LABEL: Record<InterestMethod, string> = {
  FLAT: "Flat",
  REDUCING: "Reducing balance",
};

export const INTEREST_METHOD_HELP: Record<InterestMethod, string> = {
  FLAT: "Interest on the full amount for the whole tenure, split into equal monthly installments.",
  REDUCING: "Bank-style EMI: interest only on what is still owed, so it shrinks every month.",
};

export const EMI_HINT_EMPTY = "Enter the rate and months to see the monthly installment (EMI).";

/** Lenient number parse for live form text ("10,000" → 10000). NaN when not a number. */
function parseLoose(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return Number.NaN;
  const cleaned = v.replace(/,/g, "").trim();
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

/**
 * FR-5.3 live EMI hint for the chosen interest method, e.g. flat ৳10,000, 10%, 12 months →
 * "EMI ৳917 / month · total payable ৳11,000" (AT-5.1). Returns the placeholder copy until
 * amount and tenure are valid.
 */
export function emiHint(
  amount: unknown,
  ratePct: unknown,
  tenureMonths: unknown,
  method: InterestMethod,
  money?: MoneySettings,
): string {
  const p = parseLoose(amount);
  const r = parseLoose(ratePct);
  const n = parseLoose(tenureMonths);
  const rate = Number.isFinite(r) ? r : 0;
  if (!(p > 0) || !Number.isInteger(n) || n <= 0 || rate < 0 || rate > 100) return EMI_HINT_EMPTY;
  const monthly = Math.round(emi(p, rate, n, method));
  const total = Math.round(
    debtTotal({ kind: "LOAN", amount: p, ratePct: rate, tenureMonths: n, interestMethod: method }),
  );
  return `EMI ${formatMoney(monthly, money)} / month · total payable ${formatMoney(total, money)}`;
}

// ---------- Payments (FR-5.4, FR-5.6; prototype payForm() / debtHistory()) ----------

/** The card's payment button (spec 05 Entry kinds). */
export function paymentButtonLabel(kind: DebtKind): string {
  return kind === "LENT" ? "Record money received" : "Record payment";
}

export function paymentTitle(kind: DebtKind, personName: string): string {
  return kind === "LENT" ? `Money received from ${personName}` : `Payment to ${personName}`;
}

export function paymentMethodLabel(kind: DebtKind): string {
  return kind === "LENT" ? "Received in" : "Paid from";
}

/** The line under the dialog title after "Remaining: ৳X.". */
export function paymentHelp(kind: DebtKind, interestShare: number): string {
  const flow =
    kind === "LENT" ? "This is counted as money back in." : "This is counted as money out.";
  if (interestShare <= 0) return flow;
  const pct = Math.round(interestShare * 100);
  return `${flow} About ${pct}% of each installment is interest, which is counted as spending under “Loan interest”.`;
}

/** History row titles: payments, then the opening row. */
export const PAYMENT_WORD: Record<DebtKind, string> = {
  LENT: "Received",
  BORROWED: "Repaid",
  LOAN: "Installment paid",
};

export const OPENING_WORD: Record<DebtKind, string> = {
  LENT: "Lent",
  BORROWED: "Borrowed",
  LOAN: "Loan received",
};
