import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { applyQuickAddEntries } from "@/features/ai/actions";
import type { QuickAddResponse } from "@/features/ai/quick-add";
import { POST } from "@/app/api/ai/quick-add/route";
import { setAiClientForTests } from "@/lib/ai/client";
import { todayInDhaka } from "@/lib/domain/dates";

import { fakeAiClient, type FakeReply } from "../../helpers/fake-ai";
import { testDb } from "../../helpers/db";
import { seedDebt } from "../../helpers/seed";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 08 Quick add FR-8.1–FR-8.7; task T7.2. AT-8.1, AT-8.2, AT-8.3 with the fake client.

const raw = (over: Record<string, unknown>) => ({
  kind: "expense",
  amount: 0,
  category: null,
  date: todayInDhaka(),
  note: null,
  method: null,
  person: null,
  goal: null,
  ...over,
});

function installFake(...replies: FakeReply[]) {
  const fake = fakeAiClient(replies);
  setAiClientForTests(fake.client);
  return fake;
}

async function quickAdd(
  text: unknown,
): Promise<{ status: number; body: QuickAddResponse & { message?: string } }> {
  const res = await POST(
    new Request("http://localhost/api/ai/quick-add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  );
  return { status: res.status, body: await res.json() };
}

async function counts(userId: string) {
  const [expenses, debts, payments, goals, entries] = await Promise.all([
    testDb.expense.count({ where: { userId } }),
    testDb.debt.count({ where: { userId } }),
    testDb.debtPayment.count({ where: { userId } }),
    testDb.goal.count({ where: { userId } }),
    testDb.goalEntry.count({ where: { userId } }),
  ]);
  return { expenses, debts, payments, goals, entries };
}

let user: SeededUser;

beforeEach(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  user = await seedUser("qa");
  actAs(user);
});

afterEach(() => {
  setAiClientForTests(null);
  delete process.env.ANTHROPIC_API_KEY;
});

describe("POST /api/ai/quick-add + applyQuickAddEntries", () => {
  test("AT-8.1 mock returns two expenses: preview 2; applying creates 2, the second with bKash", async () => {
    const fake = installFake({
      json: {
        entries: [
          raw({ amount: 250, category: "Food", note: "Lunch" }),
          raw({ amount: 60, category: "Transport", method: "bKash", note: "Rickshaw" }),
        ],
      },
    });

    const { status, body } = await quickAdd("lunch 250, rickshaw 60 bkash");

    expect(status).toBe(200);
    expect(body.skippedIncome).toBe(false);
    expect(body.entries).toHaveLength(2);
    expect(body.entries[1]).toMatchObject({ amount: 60, methodName: "bKash" });
    expect(await counts(user.id)).toMatchObject({ expenses: 0 }); // nothing written yet (BR-8.2)

    // The call: fast model, structured output, the note as the user message, no identity (BR-8.3).
    const params = fake.calls[0]!.params;
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.output_config?.format?.type).toBe("json_schema");
    expect(params.messages).toEqual([{ role: "user", content: "lunch 250, rickshaw 60 bkash" }]);
    const prompt = JSON.stringify(params.system);
    expect(prompt).toContain("Food");
    expect(prompt).toContain("dhar dilam");
    expect(prompt).not.toContain(user.id);
    expect(prompt).not.toContain(user.email!);
    expect(await testDb.aiRequest.count({ where: { userId: user.id, feature: "quick-add" } })).toBe(
      1,
    );

    const applied = await applyQuickAddEntries(body.entries);

    expect(applied).toEqual({
      ok: true,
      data: {
        added: 2,
        messages: ["Expense of ৳250 added", "Expense of ৳60 added"],
        skipped: [],
      },
    });
    const rows = await testDb.expense.findMany({
      where: { userId: user.id },
      orderBy: { amount: "desc" },
      select: { amount: true, categoryId: true, methodId: true, note: true },
    });
    expect(rows.map((r) => ({ ...r, amount: r.amount.toString() }))).toEqual([
      {
        amount: "250",
        categoryId: user.categories.Food,
        methodId: user.methods.Cash,
        note: "Lunch",
      },
      {
        amount: "60",
        categoryId: user.categories.Transport,
        methodId: user.methods.bKash,
        note: "Rickshaw",
      },
    ]);
  });

  test("AT-8.2 mock returns only income: the income toast, nothing written", async () => {
    installFake({ json: { entries: [raw({ kind: "income", amount: 50000, note: "Salary" })] } });

    const { status, body } = await quickAdd("salary 50000");

    expect(status).toBe(200);
    expect(body).toMatchObject({ entries: [], skippedIncome: true });
    expect(await counts(user.id)).toEqual({
      expenses: 0,
      debts: 0,
      payments: 0,
      goals: 0,
      entries: 0,
    });
  });

  test("AT-8.3 open lent debt for Rakib: a repayment adds a DebtPayment to that debt", async () => {
    const settled = await seedDebt(user.id, {
      person: "Rakib",
      amount: "500.00",
      date: "2026-10-01",
    });
    await testDb.debtPayment.create({
      data: { debtId: settled.id, userId: user.id, amount: "500.00", date: new Date("2026-10-05") },
    });
    const open = await seedDebt(user.id, {
      person: "Rakib",
      amount: "2000.00",
      date: "2026-11-01",
    });
    const fake = installFake({
      json: {
        entries: [raw({ kind: "repayment", amount: 1000, person: "rakib", note: "Paid back" })],
      },
    });

    const { body } = await quickAdd("rakib 1000 ferot dilo");
    expect(JSON.stringify(fake.calls[0]!.params.system)).toContain("Rakib (lent)");
    const applied = await applyQuickAddEntries(body.entries);

    expect(applied).toMatchObject({
      ok: true,
      data: { added: 1, messages: ["Repayment of ৳1,000 recorded for Rakib"] },
    });
    const payments = await testDb.debtPayment.findMany({
      where: { userId: user.id, debtId: open.id },
      select: { amount: true, note: true },
    });
    expect(payments.map((p) => [p.amount.toString(), p.note])).toEqual([["1000", "Paid back"]]);
    expect(await testDb.debtPayment.count({ where: { debtId: settled.id } })).toBe(1); // untouched
  });
});

describe("applyQuickAddEntries (FR-8.7)", () => {
  async function normalised(entries: unknown[]) {
    installFake({ json: { entries } });
    return (await quickAdd("note")).body.entries;
  }

  test("lent / borrowed / loan become debts; person found case-insensitively or created", async () => {
    await testDb.person.create({ data: { userId: user.id, name: "Rakib" } });
    const entries = await normalised([
      raw({ kind: "lent", amount: 2000, person: "rakib" }),
      raw({ kind: "borrowed", amount: 500, person: "Sumi" }),
      raw({ kind: "loan", amount: 100000, person: "BRAC Bank" }),
    ]);

    const result = await applyQuickAddEntries(entries);

    expect(result.ok && result.data.added).toBe(3);
    const debts = await testDb.debt.findMany({
      where: { userId: user.id },
      orderBy: { amount: "asc" },
      select: {
        kind: true,
        countsInTotals: true,
        ratePct: true,
        tenureMonths: true,
        person: { select: { name: true } },
      },
    });
    expect(
      debts.map((d) => [
        d.kind,
        d.person.name,
        d.countsInTotals,
        d.ratePct?.toString() ?? null,
        d.tenureMonths,
      ]),
    ).toEqual([
      ["BORROWED", "Sumi", true, null, null],
      ["LENT", "Rakib", true, null, null],
      ["LOAN", "BRAC Bank", true, "0", 0],
    ]);
    expect(await testDb.person.count({ where: { userId: user.id } })).toBe(3);
  });

  test("saving goes to the matching goal, or a new goal with target = amount", async () => {
    const laptop = await testDb.goal.create({
      data: { userId: user.id, name: "Laptop", target: "80000" },
    });
    const entries = await normalised([
      raw({ kind: "saving", amount: 5000, goal: "laptop" }),
      raw({ kind: "saving", amount: 3000, goal: "Eid trip" }),
    ]);

    const result = await applyQuickAddEntries(entries);

    expect(result).toMatchObject({
      ok: true,
      data: { added: 2, messages: ["৳5,000 saved to Laptop", "৳3,000 saved to Eid trip"] },
    });
    expect(await testDb.goalEntry.count({ where: { goalId: laptop.id } })).toBe(1);
    const trip = await testDb.goal.findFirstOrThrow({
      where: { userId: user.id, name: "Eid trip" },
    });
    expect(trip.target.toString()).toBe("3000");
  });

  test("withdraw is capped at what's saved; no matching goal or repayment person → skipped", async () => {
    const laptop = await testDb.goal.create({
      data: { userId: user.id, name: "Laptop", target: "80000" },
    });
    await testDb.goalEntry.create({
      data: { goalId: laptop.id, userId: user.id, amount: "1500", date: new Date("2026-11-01") },
    });
    const entries = await normalised([
      raw({ kind: "withdraw", amount: 4000, goal: "Laptop" }),
      raw({ kind: "withdraw", amount: 100, goal: "Car" }),
      raw({ kind: "repayment", amount: 100, person: "Tanvir" }),
      raw({ amount: 30, category: "Food", note: "Tea" }),
    ]);

    const result = await applyQuickAddEntries(entries);

    expect(result).toEqual({
      ok: true,
      data: {
        added: 2,
        messages: [
          "৳1,500 withdrawn from Laptop",
          "No savings goal found for Car, so nothing was withdrawn",
          "No open lent or borrowed record found for Tanvir, so nothing was added",
          "Expense of ৳30 added",
        ],
        skipped: [
          "No savings goal found for Car, so nothing was withdrawn",
          "No open lent or borrowed record found for Tanvir, so nothing was added",
        ],
      },
    });
    const { _sum } = await testDb.goalEntry.aggregate({
      where: { goalId: laptop.id },
      _sum: { amount: true },
    });
    expect(_sum.amount?.toString()).toBe("0");
  });

  test("hard rule 3: another user's category or method → Not found, nothing written", async () => {
    const other = await seedUser("other");
    const entries = await normalised([raw({ amount: 100, category: "Food" })]);
    const forged = [{ ...entries[0]!, categoryId: other.categories.Food! }];

    expect(await applyQuickAddEntries(forged)).toEqual({ ok: false, message: "Not found" });
    expect(await applyQuickAddEntries([{ ...entries[0]!, methodId: other.methods.Cash! }])).toEqual(
      {
        ok: false,
        message: "Not found",
      },
    );
    expect(await testDb.expense.count()).toBe(0);
  });

  test("hard rule 5: re-validates the entries", async () => {
    expect(await applyQuickAddEntries([])).toMatchObject({ ok: false });
    expect(await applyQuickAddEntries([{ kind: "income", amount: 5 }])).toMatchObject({
      ok: false,
    });
  });
});

describe("POST /api/ai/quick-add errors", () => {
  test("empty or too long text → 400, the model is not called", async () => {
    const fake = installFake();
    expect((await quickAdd("  ")).status).toBe(400);
    expect((await quickAdd("x".repeat(501))).status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  test("BR-8.5 no API key → 404", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect((await quickAdd("tea 30")).status).toBe(404);
  });

  test("a reply that isn't JSON → 502 with the BR-8.4 message", async () => {
    installFake({ text: "Sorry, no." });
    expect(await quickAdd("tea 30")).toEqual({
      status: 502,
      body: { message: "The AI request didn't go through." },
    });
  });
});
