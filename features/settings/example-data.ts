// Spec 06 › Example data: 4 months of Dhaka-style rows from a seeded generator (seed 7), so
// tests are repeatable. Pure: returns plain rows; `loadExampleData()` (actions.ts) links them
// to the user's categories, methods and people and inserts them with `isDemo = true`.
// Ported from the design prototype's `demoState()`.

import { addMonths } from "@/lib/domain/budget";
import { addDays } from "@/lib/domain/dates";
import { DEFAULT_INTEREST_METHOD, emi, type InterestMethod } from "@/lib/domain/debt";

export type ExampleExpense = {
  date: string; // YYYY-MM-DD
  amount: string; // whole taka, as a Decimal string
  category: string;
  note: string;
  method: string;
};

export type ExampleBudget = { category: string | null; limit: string }; // null = All spending

export type ExampleGoalEntry = { date: string; amount: string; isOpening: boolean };

export type ExampleGoal = {
  name: string;
  target: string;
  deadline: string;
  entries: ExampleGoalEntry[];
};

export type ExamplePayment = { date: string; amount: string; method: string | null };

export type ExampleDebt = {
  kind: "LENT" | "BORROWED" | "LOAN";
  person: string;
  amount: string;
  date: string;
  dueDate: string | null;
  note: string | null;
  method: string | null;
  countsInTotals: boolean;
  ratePct: string | null;
  tenureMonths: number | null;
  interestMethod: InterestMethod;
  payments: ExamplePayment[];
};

export type ExampleData = {
  expenses: ExampleExpense[];
  budgets: ExampleBudget[];
  goals: ExampleGoal[];
  debts: ExampleDebt[];
};

export const EXAMPLE_SEED = 7;

export const EXAMPLE_ALREADY_LOADED = "Example data is already loaded.";

/** Park–Miller minimal standard generator, as in the prototype. Returns values in (0, 1). */
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Category names the example rows use (matched to the user's list by name). */
export const EXAMPLE_CATEGORIES = [
  "Rent",
  "Utilities",
  "Mobile & Internet",
  "Groceries",
  "Family",
  "Shopping",
  "Health",
  "Entertainment",
  "Education",
  "Food",
  "Transport",
] as const;

export const EXAMPLE_METHODS = ["Cash", "bKash", "Nagad", "Bank", "Card"] as const;

export const EXAMPLE_PEOPLE = ["Rakib", "Sumon bhai", "Tania", "BRAC Bank"] as const;

const FOOD_NOTES = ["Lunch", "Tea & snacks", "Biryani", "Office lunch", "Fuchka"];
const TRANSPORT_NOTES = ["Rickshaw", "CNG", "Pathao ride", "Bus fare", "Uber"];

const taka = (n: number) => String(Math.round(n));

/**
 * The example rows for a user whose "today" (Asia/Dhaka) is `today`: the current month and
 * the 3 before it, never dated after today. Same `today` → same rows.
 */
export function exampleData(today: string): ExampleData {
  const rnd = seededRandom(EXAMPLE_SEED);
  const expenses: ExampleExpense[] = [];
  const push = (date: string, amount: number, category: string, note: string, method: string) => {
    if (date <= today) expenses.push({ date, amount: taka(amount), category, note, method });
  };

  const current = today.slice(0, 7);
  for (let back = 3; back >= 0; back--) {
    const month = addMonths(current, -back);
    const D = (day: number) => `${month}-${String(day).padStart(2, "0")}`;
    push(D(2), 18000, "Rent", "House rent", "Bank");
    push(D(6), 2400 + rnd() * 800, "Utilities", "DESCO electricity bill", "bKash");
    push(D(7), 650, "Utilities", "Gas bill", "bKash");
    push(D(5), 1200, "Mobile & Internet", "Home WiFi", "bKash");
    push(D(9), 499, "Mobile & Internet", "Mobile recharge", "Nagad");
    push(D(4), 5200 + rnd() * 1500, "Groceries", "Monthly bazar", "Cash");
    push(D(18), 2200 + rnd() * 900, "Groceries", "Fish & vegetables", "Cash");
    push(D(10), 3000, "Family", "Sent to Ammu", "bKash");
    push(D(20), 1500 + rnd() * 2500, "Shopping", "Clothes from Aarong", "Card");
    push(D(12), 800 + rnd() * 700, "Health", "Pharmacy", "Cash");
    push(D(22), 900 + rnd() * 900, "Entertainment", "Movie & dinner out", "Card");
    push(D(25), 1500, "Education", "Online course", "Card");
    for (let d = 1; d <= 28; d++) {
      if (rnd() < 0.72) {
        const amount = 120 + rnd() * 260;
        const note = FOOD_NOTES[Math.floor(rnd() * 5)]!;
        push(D(d), amount, "Food", note, rnd() < 0.6 ? "Cash" : "bKash");
      }
      if (rnd() < 0.6) {
        const amount = 60 + rnd() * 200;
        const note = TRANSPORT_NOTES[Math.floor(rnd() * 5)]!;
        push(D(d), amount, "Transport", note, rnd() < 0.5 ? "Cash" : "bKash");
      }
    }
  }

  const budgets: ExampleBudget[] = [
    { category: "Food", limit: "7000" },
    { category: "Groceries", limit: "8000" },
    { category: "Transport", limit: "3500" },
    { category: "Shopping", limit: "3000" },
    { category: "Entertainment", limit: "2000" },
    { category: null, limit: "45000" },
  ];

  const ago = (n: number) => addDays(today, -n);
  const ahead = (n: number) => addDays(today, n);
  const entry = (n: number, amount: number, isOpening = false): ExampleGoalEntry => ({
    date: ago(n),
    amount: taka(amount),
    isOpening,
  });

  const goals: ExampleGoal[] = [
    {
      name: "Emergency fund",
      target: "150000",
      deadline: ahead(240),
      entries: [entry(90, 25000, true), entry(60, 10000), entry(30, 10000), entry(2, 8000)],
    },
    {
      name: "New laptop",
      target: "110000",
      deadline: ahead(120),
      entries: [entry(70, 15000, true), entry(20, 12000)],
    },
    {
      name: "Eid trip to Cox's Bazar",
      target: "30000",
      deadline: ahead(150),
      entries: [entry(15, 6000)],
    },
  ];

  const loanEmi = emi(200000, 11, 24, "FLAT").toFixed(2);
  const debts: ExampleDebt[] = [
    {
      kind: "LENT",
      person: "Rakib",
      amount: "5000",
      date: ago(40),
      dueDate: ago(5),
      note: "For his exam fees",
      method: "bKash",
      countsInTotals: true,
      ratePct: null,
      tenureMonths: null,
      interestMethod: DEFAULT_INTEREST_METHOD,
      payments: [{ date: ago(12), amount: "2000", method: "bKash" }],
    },
    {
      kind: "LENT",
      person: "Sumon bhai",
      amount: "1500",
      date: ago(9),
      dueDate: ahead(20),
      note: null,
      method: null,
      countsInTotals: true,
      ratePct: null,
      tenureMonths: null,
      interestMethod: DEFAULT_INTEREST_METHOD,
      payments: [],
    },
    {
      kind: "BORROWED",
      person: "Tania",
      amount: "3000",
      date: ago(18),
      dueDate: ahead(10),
      note: "Short of cash at month end",
      method: null,
      countsInTotals: true,
      ratePct: null,
      tenureMonths: null,
      interestMethod: DEFAULT_INTEREST_METHOD,
      payments: [],
    },
    {
      kind: "LOAN",
      person: "BRAC Bank",
      amount: "200000",
      date: ago(100),
      dueDate: null,
      note: "Personal loan, taken before I started tracking",
      method: "Bank",
      countsInTotals: false,
      ratePct: "11",
      tenureMonths: 24,
      interestMethod: "FLAT",
      payments: [70, 40, 10].map((n) => ({ date: ago(n), amount: loanEmi, method: "Bank" })),
    },
  ];

  return { expenses, budgets, goals, debts };
}
