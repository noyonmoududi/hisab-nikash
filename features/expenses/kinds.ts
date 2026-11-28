// Entry kinds of the LedgerEntry view (architecture.md › Entry kinds). Labels, colours,
// glyphs and help text from the design prototype. Pure, safe for client and server.

export const LEDGER_KINDS = [
  "expense",
  "lent",
  "lent_back",
  "borrowed",
  "repaid",
  "loan_in",
  "emi",
  "saved",
  "withdrawn",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const KIND_GROUPS = {
  Lending: ["lent", "lent_back"],
  Borrowing: ["borrowed", "repaid"],
  Loans: ["loan_in", "emi"],
  Savings: ["saved", "withdrawn"],
} as const satisfies Record<string, readonly LedgerKind[]>;
export type KindGroup = keyof typeof KIND_GROUPS;

export const KIND_LABELS: Record<LedgerKind, string> = {
  expense: "Expense",
  lent: "Lent",
  lent_back: "Received back",
  borrowed: "Borrowed",
  repaid: "Repaid",
  loan_in: "Loan received",
  emi: "Loan payment",
  saved: "Saved",
  withdrawn: "Withdrawn from savings",
};

/** Type `Select` options: `SelectGroup` per kind group (spec 02 UI table). */
export const KIND_FILTER_GROUPS: { label: KindGroup; all: string; kinds: readonly LedgerKind[] }[] =
  [
    { label: "Lending", all: "All lending", kinds: KIND_GROUPS.Lending },
    { label: "Borrowing", all: "All borrowing", kinds: KIND_GROUPS.Borrowing },
    { label: "Loans", all: "All loans", kinds: KIND_GROUPS.Loans },
    { label: "Savings", all: "All savings", kinds: KIND_GROUPS.Savings },
  ];

/** Row icon colour and glyph. Expenses use their category colour and initial instead. */
export const KIND_STYLE: Record<LedgerKind, { color: string; glyph: string; flow: 1 | -1 }> = {
  expense: { color: "#7a7f8c", glyph: "", flow: -1 },
  lent: { color: "#0b8a52", glyph: "↗", flow: -1 },
  lent_back: { color: "#0b8a52", glyph: "↙", flow: 1 },
  borrowed: { color: "#b97a10", glyph: "↙", flow: 1 },
  repaid: { color: "#b97a10", glyph: "↗", flow: -1 },
  loan_in: { color: "#3b5249", glyph: "↙", flow: 1 },
  emi: { color: "#3b5249", glyph: "↗", flow: -1 },
  saved: { color: "#0b6b45", glyph: "↓", flow: -1 },
  withdrawn: { color: "#0b6b45", glyph: "↑", flow: 1 },
};

/** Kinds help table (spec 02 UI › Kinds help): created when you…, your money, counts as spending. */
export const KIND_HELP: Record<LedgerKind, [string, string, string]> = {
  expense: ["add an expense", "Goes down", "Yes, in its category"],
  lent: ["add “I lent”", "Goes down", "No (you get it back)"],
  lent_back: ["record money received on a lent record", "Goes up", "No"],
  borrowed: ["add “I borrowed”", "Goes up", "No"],
  repaid: ["record a payment on a borrowed record", "Goes down", "No"],
  loan_in: ["add a loan", "Goes up", "No"],
  emi: [
    "record a loan payment or press “Pay 1 EMI”",
    "Goes down",
    "Only the interest part, as “Loan interest”",
  ],
  saved: ["press “Add money” on a savings goal", "Goes down (moved to the goal)", "No"],
  withdrawn: ["press “Withdraw” on a savings goal", "Goes up", "No"],
};
