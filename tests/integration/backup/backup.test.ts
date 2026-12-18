import { revalidatePath } from "next/cache";
import { describe, expect, test, vi } from "vitest";

import { GET } from "@/app/api/export/[kind]/route";
import { POST } from "@/app/api/import/backup/route";
import { deleteAllData } from "@/features/settings/actions";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 10 › Backup, import & delete: FR-10.1–10.6, BR-10.2, BR-10.3; AT-10.1–10.3, AT-10.6, AT-10.7.
// Calls the Route Handlers and the Server Action directly against the Neon test branch.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

async function download() {
  const res = await GET(new Request("http://localhost/api/export/backup"), {
    params: Promise.resolve({ kind: "backup" }),
  });
  return { res, text: await res.text() };
}

async function restore(body: string, headers: Record<string, string> = {}) {
  const res = await POST(
    new Request("http://localhost/api/import/backup", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", ...headers },
    }),
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

/** A user with one of everything, so a round trip touches every table. */
async function richData(user: SeededUser) {
  const userId = user.id;
  await testDb.userSettings.update({
    where: { userId },
    data: {
      currency: "Tk",
      numberFormat: "INTL",
      alertPct: 90,
      aiLang: "BN",
      defaultMethodId: user.methods.bKash,
    },
  });
  await testDb.expense.createMany({
    data: [
      {
        userId,
        amount: "120.50",
        date: day("2026-11-29"),
        categoryId: user.categories.Food!,
        methodId: user.methods.Cash!,
        note: "Lunch",
      },
      {
        userId,
        amount: "18000",
        date: day("2026-11-01"),
        categoryId: user.categories.Rent!,
        methodId: null,
      },
      {
        userId,
        amount: "75",
        date: day("2026-11-20"),
        categoryId: user.categories.Transport!,
        isDemo: true,
      },
    ],
  });
  const food = await testDb.budget.create({
    data: { userId, scope: "CATEGORY", categoryId: user.categories.Food!, limit: "7000" },
  });
  await testDb.budget.create({ data: { userId, scope: "ALL", limit: "45000", isDemo: true } });
  await testDb.budgetOverride.create({
    data: { userId, budgetId: food.id, month: "2026-12", limit: "9000" },
  });
  await testDb.goal.create({
    data: {
      userId,
      name: "Emergency fund",
      target: "150000",
      deadline: day("2027-06-30"),
      entries: {
        create: [
          { userId, amount: "25000", date: day("2026-08-29"), isOpening: true },
          { userId, amount: "-1500.25", date: day("2026-10-02"), methodId: user.methods.bKash! },
        ],
      },
    },
  });
  await testDb.goal.create({ data: { userId, name: "Laptop", target: "110000" } });
  const rakib = await testDb.person.create({ data: { userId, name: "Rakib" } });
  const bank = await testDb.person.create({ data: { userId, name: "BRAC Bank" } });
  await testDb.person.create({ data: { userId, name: "Unused person" } });
  await testDb.debt.create({
    data: {
      userId,
      kind: "LENT",
      personId: rakib.id,
      amount: "5000",
      date: day("2026-10-10"),
      dueDate: day("2026-12-31"),
      note: "For rent",
      methodId: user.methods.bKash!,
      payments: {
        create: [{ userId, amount: "2000", date: day("2026-11-10"), note: "First part" }],
      },
    },
  });
  await testDb.debt.create({
    data: {
      userId,
      kind: "LOAN",
      personId: bank.id,
      amount: "200000",
      date: day("2026-08-19"),
      countsInTotals: false,
      ratePct: "11",
      tenureMonths: 24,
      interestMethod: "REDUCING",
      methodId: user.methods.Bank ?? null,
      payments: {
        create: [{ userId, amount: "9322", date: day("2026-09-18"), methodId: user.methods.Cash! }],
      },
    },
  });
}

/** Every value the user owns, with references as names and without ids, in a stable order. */
async function snapshot(userId: string) {
  const where = { userId };
  const name = (x: { name: string } | null) => x?.name ?? null;
  const sort = <T>(rows: T[]) => rows.map((r) => JSON.stringify(r)).sort();
  const [settings, categories, methods, people, expenses, budgets, goals, debts] =
    await Promise.all([
      testDb.userSettings.findUnique({ where, include: { user: false } }),
      testDb.category.findMany({ where }),
      testDb.paymentMethod.findMany({ where }),
      testDb.person.findMany({ where }),
      testDb.expense.findMany({ where, include: { category: true, method: true } }),
      testDb.budget.findMany({ where, include: { category: true, overrides: true } }),
      testDb.goal.findMany({ where, include: { entries: { include: { method: true } } } }),
      testDb.debt.findMany({
        where,
        include: { person: true, method: true, payments: { include: { method: true } } },
      }),
    ]);
  const methodName = (id: string | null) => methods.find((m) => m.id === id)?.name ?? null;
  return {
    settings: settings && {
      currency: settings.currency,
      numberFormat: settings.numberFormat,
      alertPct: settings.alertPct,
      aiLang: settings.aiLang,
      defaultMethod: methodName(settings.defaultMethodId),
    },
    categories: sort(categories.map((c) => [c.name, c.color, c.sortOrder])),
    methods: sort(methods.map((m) => [m.name, m.sortOrder])),
    people: sort(people.map((p) => p.name)),
    expenses: sort(
      expenses.map((e) => [
        e.amount.toFixed(2),
        iso(e.date),
        e.category.name,
        name(e.method),
        e.note,
        e.isDemo,
      ]),
    ),
    budgets: sort(
      budgets.map((b) => [
        b.scope,
        name(b.category),
        b.limit.toFixed(2),
        b.isDemo,
        sort(b.overrides.map((o) => [o.month, o.limit.toFixed(2)])),
      ]),
    ),
    goals: sort(
      goals.map((g) => [
        g.name,
        g.target.toFixed(2),
        iso(g.deadline),
        g.isDemo,
        sort(g.entries.map((e) => [e.amount.toFixed(2), iso(e.date), name(e.method), e.isOpening])),
      ]),
    ),
    debts: sort(
      debts.map((d) => [
        d.kind,
        d.person.name,
        d.amount.toFixed(2),
        iso(d.date),
        iso(d.dueDate),
        d.note,
        name(d.method),
        d.countsInTotals,
        d.ratePct?.toFixed(2) ?? null,
        d.tenureMonths,
        d.interestMethod,
        d.isDemo,
        sort(d.payments.map((p) => [p.amount.toFixed(2), iso(p.date), name(p.method), p.note])),
      ]),
    ),
  };
}

const total = async (userId: string) =>
  (await testDb.expense.count({ where: { userId } })) +
  (await testDb.budget.count({ where: { userId } })) +
  (await testDb.goal.count({ where: { userId } })) +
  (await testDb.debt.count({ where: { userId } })) +
  (await testDb.person.count({ where: { userId } }));

describe("GET /api/export/backup (FR-10.1)", () => {
  test("downloads every collection as a dated JSON file", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);

    const { res, text } = await download();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename=hisabnikash-backup-${todayInDhaka()}.json`,
    );
    const file = JSON.parse(text);
    expect(Object.keys(file)).toEqual([
      "version",
      "exportedAt",
      "settings",
      "categories",
      "methods",
      "people",
      "expenses",
      "budgets",
      "budgetOverrides",
      "goals",
      "goalEntries",
      "debts",
      "payments",
    ]);
    expect(file.version).toBe(1);
    expect(file.expenses).toHaveLength(3);
    expect(file.expenses[0]).toMatchObject({
      amount: "18000.00",
      date: "2026-11-01",
      methodId: null,
    });
    expect(file.budgetOverrides).toEqual([
      expect.objectContaining({ month: "2026-12", limit: "9000.00" }),
    ]);
    expect(file.goalEntries.map((e: { amount: string }) => e.amount)).toEqual([
      "25000.00",
      "-1500.25",
    ]);
    expect(file.payments).toHaveLength(2);
  });

  test("contains only the signed-in user's rows", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await richData(b);
    actAs(a);

    const file = JSON.parse((await download()).text);

    expect(file.expenses).toEqual([]);
    expect(file.debts).toEqual([]);
    expect(file.people).toEqual([]);
    const bIds = new Set(Object.values(b.categories));
    expect(file.categories.some((c: { id: string }) => bIds.has(c.id))).toBe(false);
  });
});

describe("POST /api/import/backup (FR-10.2)", () => {
  test("AT-10.1 download backup, delete all, restore: every record returns with the same values", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await richData(a);
    await richData(b);
    const before = await snapshot(a.id);
    const bBefore = await snapshot(b.id);
    const oldExpenseIds = (await testDb.expense.findMany({ where: { userId: a.id } })).map(
      (e) => e.id,
    );
    actAs(a);

    const { text } = await download();
    const deleted = await deleteAllData("DELETE");
    expect(deleted.ok).toBe(true);
    expect(await total(a.id)).toBe(0);

    const { res, body } = await restore(text);

    expect(res.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      data: expect.objectContaining({ expenses: 3, budgets: 2, goals: 2, debts: 2, people: 3 }),
    });
    expect(await snapshot(a.id)).toEqual(before);
    expect(await snapshot(b.id)).toEqual(bBefore);
    // Fresh ids (BR-10.2).
    const newIds = (await testDb.expense.findMany({ where: { userId: a.id } })).map((e) => e.id);
    expect(newIds.some((id) => oldExpenseIds.includes(id))).toBe(false);
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/", "layout");
  });

  test("restore replaces expenses instead of adding to them; categories not in the file stay", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const { text } = await download();
    const before = await snapshot(a.id);
    await testDb.expense.create({
      data: { userId: a.id, amount: "1", date: day("2026-12-01"), categoryId: a.categories.Food! },
    });
    await testDb.category.create({
      data: { userId: a.id, name: "Pets", color: "#123456", sortOrder: 99 },
    });

    const { res } = await restore(text);

    expect(res.status).toBe(200);
    expect(await snapshot(a.id)).toEqual({
      ...before,
      categories: [...before.categories, JSON.stringify(["Pets", "#123456", 99])].sort(),
    });
  });

  test("BR-10.2 ids in the file are never trusted: another user's backup touches only the signed-in user", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await richData(a);
    actAs(a);
    const { text } = await download(); // a's ids
    const aBefore = await snapshot(a.id);
    const aExpenseIds = (await testDb.expense.findMany({ where: { userId: a.id } })).map(
      (e) => e.id,
    );

    actAs(b);
    const { res } = await restore(text);

    expect(res.status).toBe(200);
    expect(await snapshot(a.id)).toEqual(aBefore);
    expect(await testDb.expense.count({ where: { id: { in: aExpenseIds }, userId: a.id } })).toBe(
      3,
    );
    expect(await snapshot(b.id)).toEqual(aBefore); // b now has a copy with b's own ids
  });

  test("AT-10.2 file with one invalid expense: 400 with the error path; data unchanged", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const file = JSON.parse((await download()).text);
    file.expenses[1].amount = "-5";
    const before = await snapshot(a.id);

    const { res, body } = await restore(JSON.stringify(file));

    expect(res.status).toBe(400);
    expect(body).toEqual({
      ok: false,
      path: "expenses[1].amount",
      message: "This backup has a problem at expenses[1].amount: Enter an amount above zero.",
    });
    expect(await snapshot(a.id)).toEqual(before);
  });

  test("AT-10.2 a reference to a missing category is reported by path", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const file = JSON.parse((await download()).text);
    file.expenses[2].categoryId = "no-such-category";
    const before = await snapshot(a.id);

    const { res, body } = await restore(JSON.stringify(file));

    expect(res.status).toBe(400);
    expect(body.path).toBe("expenses[2].categoryId");
    expect(await snapshot(a.id)).toEqual(before);
  });

  test("not JSON, not a backup, too large or cross-site: refused, nothing changed", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const before = await snapshot(a.id);

    expect((await restore("{not json")).res.status).toBe(400);
    const other = await restore(JSON.stringify({ hello: "world" }));
    expect(other.res.status).toBe(400);
    expect(other.body.message).toBe("That doesn't look like a HisabNikash backup.");
    const big = await restore(" ".repeat(5 * 1024 * 1024 + 1));
    expect(big.res.status).toBe(413);
    const { text } = await download();
    const cross = await restore(text, { origin: "https://evil.example", host: "localhost" });
    expect(cross.res.status).toBe(403);

    expect(await snapshot(a.id)).toEqual(before);
  });

  test("AT-10.3 prototype backup (version 0): converted; categories and methods created by name", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const prototype = {
      tx: [
        {
          id: "t1",
          type: "expense",
          amount: 250,
          category: "Food",
          date: "2026-11-27",
          method: "bKash",
          note: "Lunch",
        },
        {
          id: "t2",
          type: "income",
          amount: 50000,
          category: "Salary",
          date: "2026-11-01",
          method: "Bank",
          note: "",
        },
        {
          id: "t3",
          type: "expense",
          amount: 1200.5,
          category: "Pets",
          date: "2026-11-28",
          method: "Upay",
          note: "",
        },
      ],
      budgets: [
        { id: "b1", category: "Food", limit: 7000 },
        { id: "b2", category: "All spending", limit: 45000 },
      ],
      goals: [
        {
          id: "g1",
          name: "Emergency fund",
          target: 150000,
          deadline: "2027-06-30",
          history: [
            { id: "h1", date: "2026-08-29", amount: 25000, opening: true },
            { id: "h2", date: "2026-09-29", amount: -2000 },
          ],
        },
      ],
      debts: [
        {
          id: "d1",
          kind: "loan",
          person: "BRAC Bank",
          amount: 200000,
          rate: 11,
          tenure: 24,
          date: "2026-08-19",
          due: "",
          note: "",
          method: "Bank",
          affectsBalance: false,
          payments: [{ id: "p1", date: "2026-09-18", amount: 9322, method: "Bank" }],
        },
        {
          id: "d2",
          kind: "lent",
          person: "Rakib",
          amount: 5000,
          date: "2026-10-01",
          due: "2026-12-01",
          note: "Bike repair",
          method: "Cash",
          affectsBalance: true,
          payments: [],
        },
      ],
      settings: {
        currency: "৳",
        numberFormat: "lakh",
        defaultMethod: "Cash",
        alertPct: 80,
        aiLang: "en",
        categories: [
          { name: "Food", color: "#2f7fb5" },
          { name: "Transport", color: "#3aa676" },
        ],
        methods: ["Cash", "bKash"],
        people: ["Rakib"],
      },
    };

    const before = await snapshot(a.id);
    const where = { userId: a.id };
    const max = { _max: { sortOrder: true } } as const;
    const nextCategory =
      ((await testDb.category.aggregate({ where, ...max }))._max.sortOrder ?? -1) + 1;
    const nextMethod =
      ((await testDb.paymentMethod.aggregate({ where, ...max }))._max.sortOrder ?? -1) + 1;

    const { res, body } = await restore(JSON.stringify(prototype));

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    const s = await snapshot(a.id);
    // FR-10.2: the user's own are kept and matched by name; names only in the file are added
    // after them ("Food", "Transport", "bKash", "Bank" already exist).
    expect(s.categories).toEqual(
      [...before.categories, JSON.stringify(["Pets", "#7a7f8c", nextCategory])].sort(),
    );
    expect(s.methods).toEqual([...before.methods, JSON.stringify(["Upay", nextMethod])].sort());
    expect(s.people).toEqual(before.people); // BRAC Bank, Rakib, Unused person
    expect(s.settings).toEqual({
      currency: "৳",
      numberFormat: "LAKH",
      alertPct: 80,
      aiLang: "EN",
      defaultMethod: "Cash",
    });
    // Income is ignored.
    expect(s.expenses).toEqual(
      [
        ["250.00", "2026-11-27", "Food", "bKash", "Lunch", false],
        ["1200.50", "2026-11-28", "Pets", "Upay", null, false],
      ]
        .map((r) => JSON.stringify(r))
        .sort(),
    );
    expect(s.budgets).toEqual(
      [
        ["CATEGORY", "Food", "7000.00", false, []],
        ["ALL", null, "45000.00", false, []],
      ]
        .map((r) => JSON.stringify(r))
        .sort(),
    );
    expect(s.goals).toEqual([
      JSON.stringify([
        "Emergency fund",
        "150000.00",
        "2027-06-30",
        false,
        [
          ["25000.00", "2026-08-29", null, true],
          ["-2000.00", "2026-09-29", null, false],
        ]
          .map((r) => JSON.stringify(r))
          .sort(),
      ]),
    ]);
    expect(s.debts).toEqual(
      [
        [
          "LOAN",
          "BRAC Bank",
          "200000.00",
          "2026-08-19",
          null,
          null,
          "Bank",
          false,
          "11.00",
          24,
          "FLAT", // v0 backups have no method: Flat
          false,
          [JSON.stringify(["9322.00", "2026-09-18", "Bank", null])],
        ],
        [
          "LENT",
          "Rakib",
          "5000.00",
          "2026-10-01",
          "2026-12-01",
          "Bike repair",
          "Cash",
          true,
          null,
          null,
          "FLAT",
          false,
          [],
        ],
      ]
        .map((r) => JSON.stringify(r))
        .sort(),
    );
  });
});

describe("Import template (FR-10.6)", () => {
  async function downloadTemplate() {
    const res = await GET(new Request("http://localhost/api/export/template"), {
      params: Promise.resolve({ kind: "template" }),
    });
    return { res, text: await res.text() };
  }

  test("AT-10.6 download the template and restore it unchanged: example rows in, own options kept", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const before = await snapshot(a.id);

    const { res: got, text } = await downloadTemplate();
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toBe(
      "attachment; filename=hisabnikash-import-template.json",
    );
    expect(JSON.parse(text)).not.toHaveProperty("settings");

    const { res, body } = await restore(text);

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    const s = await snapshot(a.id);
    expect(s.settings).toEqual(before.settings);
    expect(s.categories).toEqual(before.categories); // "Food" matched, not duplicated
    expect(s.methods).toEqual(before.methods); // "Cash" matched
    expect(s.people).toEqual(before.people); // "Rakib" matched
    expect(s.expenses).toEqual([
      JSON.stringify(["250.00", "2026-11-27", "Food", null, null, false]),
    ]);
    expect(s.budgets).toHaveLength(1);
    expect(s.goals).toHaveLength(1);
    expect(s.debts).toHaveLength(1);
  });

  test("AT-10.7 a file without settings: settings unchanged, nothing deleted, names matched, new ones added last", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);
    const before = await snapshot(a.id);
    const maxOrder =
      (await testDb.category.aggregate({ where: { userId: a.id }, _max: { sortOrder: true } }))._max
        .sortOrder ?? -1;
    const file = {
      version: 1,
      categories: [
        { id: "x", name: "Pets" },
        { id: "y", name: "food", color: "#112233" },
      ],
      methods: [{ id: "m", name: "upay" }],
      people: [{ id: "p", name: "rakib" }],
      expenses: [{ id: "e", amount: "10", date: "2026-12-01", categoryId: "y", methodId: "m" }],
      debts: [{ id: "d", kind: "BORROWED", personId: "p", amount: "300", date: "2026-12-02" }],
    };

    const { res } = await restore(JSON.stringify(file));

    expect(res.status).toBe(200);
    const s = await snapshot(a.id);
    expect(s.settings).toEqual(before.settings);
    const food = before.categories.find((c) => JSON.parse(c)[0] === "Food")!;
    const [, , foodOrder] = JSON.parse(food) as [string, string, number];
    expect(s.categories).toEqual(
      [
        ...before.categories.filter((c) => c !== food),
        JSON.stringify(["Food", "#112233", foodOrder]), // file colour, own place
        JSON.stringify(["Pets", "#7a7f8c", maxOrder + 1]),
      ].sort(),
    );
    expect(s.methods.map((m) => JSON.parse(m)[0])).toContain("upay");
    expect(s.methods).toHaveLength(before.methods.length + 1);
    expect(s.people).toEqual(before.people);
    expect(s.expenses).toEqual([
      JSON.stringify(["10.00", "2026-12-01", "Food", "upay", null, false]),
    ]);
    expect(s.debts.map((d) => JSON.parse(d).slice(0, 3))).toEqual([
      ["BORROWED", "Rakib", "300.00"],
    ]);
  });
});

describe("deleteAllData (FR-10.4)", () => {
  test("deletes expenses, budgets, goals, debts and people; settings, categories and methods stay", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    await richData(a);
    await richData(b);
    const before = await snapshot(a.id);
    const bBefore = await snapshot(b.id);
    actAs(a);

    const result = await deleteAllData("DELETE");

    expect(result).toEqual({
      ok: true,
      data: { expenses: 3, budgets: 2, goals: 2, debts: 2, people: 3 },
    });
    const after = await snapshot(a.id);
    expect(after).toMatchObject({
      settings: before.settings,
      categories: before.categories,
      methods: before.methods,
      people: [],
      expenses: [],
      budgets: [],
      goals: [],
      debts: [],
    });
    expect(await testDb.budgetOverride.count({ where: { userId: a.id } })).toBe(0);
    expect(await testDb.goalEntry.count({ where: { userId: a.id } })).toBe(0);
    expect(await testDb.debtPayment.count({ where: { userId: a.id } })).toBe(0);
    expect(await snapshot(b.id)).toEqual(bBefore);
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/", "layout");
  });

  test("refused without the typed word", async () => {
    const a = await seedUser("a");
    await richData(a);
    actAs(a);

    expect(await deleteAllData("delete")).toEqual({
      ok: false,
      message: "Type DELETE to confirm.",
    });
    expect(await total(a.id)).toBeGreaterThan(0);
  });
});
