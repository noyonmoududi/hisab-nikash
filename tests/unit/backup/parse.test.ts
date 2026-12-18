import { describe, expect, test } from "vitest";

import { NOT_A_BACKUP, formatPath, parseBackupFile } from "@/features/backup/parse";

// Spec 10 FR-10.2, FR-10.5; AT-10.2, AT-10.3 (pure part: checking and converting the file).

const valid = () => ({
  version: 1,
  exportedAt: "2026-12-13T10:00:00.000Z",
  settings: {
    currency: "৳",
    numberFormat: "LAKH",
    defaultMethodId: "m1",
    alertPct: 80,
    aiLang: "EN",
  },
  categories: [{ id: "c1", name: "Food", color: "#2F7FB5", sortOrder: 0 }],
  methods: [{ id: "m1", name: "Cash", sortOrder: 0 }],
  people: [{ id: "p1", name: "Rakib" }],
  expenses: [
    {
      id: "e1",
      amount: "120.50",
      date: "2026-11-29",
      categoryId: "c1",
      methodId: "m1",
      note: " Lunch ",
      isDemo: false,
    },
  ],
  budgets: [{ id: "b1", scope: "CATEGORY", categoryId: "c1", limit: "7000.00", isDemo: false }],
  budgetOverrides: [{ id: "o1", budgetId: "b1", month: "2026-12", limit: "9000.00" }],
  goals: [{ id: "g1", name: "Laptop", target: "110000.00", deadline: null, isDemo: false }],
  goalEntries: [
    {
      id: "ge1",
      goalId: "g1",
      amount: "-500.00",
      date: "2026-11-01",
      methodId: null,
      isOpening: false,
    },
  ],
  debts: [
    {
      id: "d1",
      kind: "LENT",
      personId: "p1",
      amount: "5000.00",
      date: "2026-10-01",
      dueDate: null,
      note: null,
      methodId: null,
      countsInTotals: true,
      ratePct: null,
      tenureMonths: null,
      isDemo: false,
    },
  ],
  payments: [
    { id: "dp1", debtId: "d1", amount: "2000.00", date: "2026-11-10", methodId: "m1", note: null },
  ],
});

function problem(file: unknown) {
  const result = parseBackupFile(file);
  if (result.ok) throw new Error("expected a problem");
  return result;
}

describe("formatPath", () => {
  test("indexes in brackets, keys with dots", () => {
    expect(formatPath(["expenses", 3, "amount"])).toBe("expenses[3].amount");
    expect(formatPath(["settings", "defaultMethodId"])).toBe("settings.defaultMethodId");
    expect(formatPath([])).toBe("");
  });
});

describe("parseBackupFile version 1", () => {
  test("accepts a valid file and normalises values", () => {
    const result = parseBackupFile(valid());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(1);
    expect(result.backup.categories[0]!.color).toBe("#2f7fb5");
    expect(result.backup.expenses[0]!.note).toBe("Lunch");
  });

  test("a debt's interest method: kept when given, Flat for older backups, else a problem", () => {
    const older = parseBackupFile(valid());
    expect(older.ok && older.backup.debts[0]!.interestMethod).toBe("FLAT");

    const file = valid();
    (file.debts[0] as { interestMethod?: unknown }).interestMethod = "REDUCING";
    const kept = parseBackupFile(file);
    expect(kept.ok && kept.backup.debts[0]!.interestMethod).toBe("REDUCING");

    (file.debts[0] as { interestMethod?: unknown }).interestMethod = "COMPOUND";
    expect(problem(file).path).toBe("debts[0].interestMethod");
  });

  test("AT-10.8 a loan rate is checked as text: 0.07 and 13.29 pass, 3 decimals or over 100 fail", () => {
    const rate = (ratePct: unknown) => {
      const file = valid();
      (file.debts[0] as { ratePct: unknown }).ratePct = ratePct;
      return parseBackupFile(file);
    };
    for (const ok of [0.07, "0.07", 13.29, "13.29", 0, 100, "11.00"]) {
      const result = rate(ok);
      expect(result.ok && result.backup.debts[0]!.ratePct).toBe(String(ok));
    }
    for (const bad of [0.071, "100.01", -1, "abc", 1e21]) {
      const result = rate(bad);
      expect(!result.ok && result.path).toBe("debts[0].ratePct");
    }
  });

  test("FR-10.2 settings, category colour and sort order are optional", () => {
    const file: Record<string, unknown> & ReturnType<typeof valid> = valid();
    delete (file as { settings?: unknown }).settings;
    file.categories = [{ id: "c1", name: "Food" } as (typeof file.categories)[number]];
    file.methods = [{ id: "m1", name: "Cash" } as (typeof file.methods)[number]];
    const result = parseBackupFile(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.settings).toBeUndefined();
    expect(result.backup.categories[0]).toEqual({ id: "c1", name: "Food" });
  });

  test("accepts numbers for money", () => {
    const file = valid();
    (file.expenses[0] as { amount: unknown }).amount = 99.5;
    const result = parseBackupFile(file);
    expect(result.ok && result.backup.expenses[0]!.amount).toBe("99.5");
  });

  test("AT-10.2 an invalid expense gives its path", () => {
    const file = valid();
    file.expenses[0]!.amount = "0";
    expect(problem(file)).toEqual({
      ok: false,
      path: "expenses[0].amount",
      message: "This backup has a problem at expenses[0].amount: Enter an amount above zero.",
    });
  });

  test.each([
    [
      "three decimals",
      (f: ReturnType<typeof valid>) => (f.expenses[0]!.amount = "1.234"),
      "expenses[0].amount",
    ],
    [
      "impossible day",
      (f: ReturnType<typeof valid>) => (f.expenses[0]!.date = "2026-02-30"),
      "expenses[0].date",
    ],
    [
      "unknown category",
      (f: ReturnType<typeof valid>) => (f.expenses[0]!.categoryId = "c9"),
      "expenses[0].categoryId",
    ],
    [
      "unknown default method",
      (f: ReturnType<typeof valid>) => (f.settings.defaultMethodId = "m9"),
      "settings.defaultMethodId",
    ],
    [
      "zero goal entry",
      (f: ReturnType<typeof valid>) => (f.goalEntries[0]!.amount = "0"),
      "goalEntries[0].amount",
    ],
    [
      "payment of unknown debt",
      (f: ReturnType<typeof valid>) => (f.payments[0]!.debtId = "d9"),
      "payments[0].debtId",
    ],
    [
      "bad month",
      (f: ReturnType<typeof valid>) => (f.budgetOverrides[0]!.month = "2026-13"),
      "budgetOverrides[0].month",
    ],
    [
      "duplicate category name",
      (f: ReturnType<typeof valid>) =>
        f.categories.push({ id: "c2", name: "food", color: "#000000", sortOrder: 1 }),
      "categories[1].name",
    ],
    [
      "two All spending budgets",
      (f: ReturnType<typeof valid>) =>
        f.budgets.push(
          {
            id: "b2",
            scope: "ALL",
            categoryId: null as unknown as string,
            limit: "1",
            isDemo: false,
          },
          {
            id: "b3",
            scope: "ALL",
            categoryId: null as unknown as string,
            limit: "1",
            isDemo: false,
          },
        ),
      "budgets[2].scope",
    ],
  ])("rejects %s", (_name, mutate, path) => {
    const file = valid();
    mutate(file);
    expect(problem(file).path).toBe(path);
  });

  test("rejects other shapes and versions", () => {
    expect(problem([]).message).toBe(NOT_A_BACKUP);
    expect(problem(null).message).toBe(NOT_A_BACKUP);
    expect(problem({ version: 2 }).message).toBe(NOT_A_BACKUP);
    expect(problem({ hello: 1 }).message).toBe(NOT_A_BACKUP);
  });
});

describe("parseBackupFile version 0 (FR-10.5)", () => {
  const prototype = () => ({
    tx: [
      {
        id: "1",
        type: "expense",
        amount: 250,
        category: "Food",
        date: "2026-11-27",
        method: "bKash",
        note: "Lunch",
      },
      {
        id: "2",
        type: "income",
        amount: 9000,
        category: "Salary",
        date: "2026-11-01",
        method: "Bank",
      },
      {
        id: "3",
        type: "expense",
        amount: 80,
        category: "",
        date: "2026-11-28",
        method: "",
        note: "",
      },
    ],
    budgets: [{ id: "b", category: "All spending", limit: 45000 }],
    goals: [
      {
        id: "g",
        name: "Emergency fund",
        target: 150000,
        deadline: "",
        history: [{ id: "h", date: "2026-08-29", amount: 25000, opening: true }],
      },
    ],
    debts: [
      {
        id: "d",
        kind: "Loan",
        person: " BRAC  Bank ",
        amount: 200000,
        rate: 11,
        tenure: 24,
        date: "2026-08-19",
        due: "",
        note: "",
        method: "Bank",
        affectsBalance: false,
        payments: [],
      },
    ],
    settings: {
      currency: "৳",
      numberFormat: "intl",
      defaultMethod: "Cash",
      alertPct: 77,
      aiLang: "bn",
      categories: [{ name: "Food", color: "#2f7fb5" }],
      methods: ["Cash"],
      people: [],
    },
  });

  test("AT-10.3 converts the mapping in spec 10", () => {
    const result = parseBackupFile(prototype());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const b = result.backup;
    expect(result.version).toBe(0);
    expect(b.expenses).toHaveLength(2); // income ignored
    expect(b.categories.map((c) => c.name)).toEqual(["Food", "Other"]); // blank category → Other
    expect(b.methods.map((m) => m.name)).toEqual(["Cash", "bKash", "Bank"]);
    expect(b.expenses[1]).toMatchObject({ methodId: null, note: null });
    expect(b.budgets[0]).toMatchObject({ scope: "ALL", categoryId: null, limit: "45000" });
    expect(b.goals[0]).toMatchObject({ deadline: null });
    expect(b.goalEntries[0]).toMatchObject({ isOpening: true, amount: "25000" });
    expect(b.people).toEqual([{ id: "p0", name: "BRAC Bank" }]);
    expect(b.debts[0]).toMatchObject({
      kind: "LOAN",
      ratePct: "11",
      tenureMonths: 24,
      countsInTotals: false,
      dueDate: null,
    });
    expect(b.settings).toEqual({
      currency: "৳",
      numberFormat: "INTL",
      defaultMethodId: "m0",
      alertPct: 75,
      aiLang: "BN",
    });
  });

  test("an explicit version 0 is accepted; a bad value is reported", () => {
    const file = { ...prototype(), version: 0 };
    file.tx[0]!.amount = -1;
    expect(problem(file).path).toBe("expenses[0].amount");
  });
});
