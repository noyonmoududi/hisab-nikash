import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as suggestPOST } from "@/app/api/ai/budget-suggestions/route";
import { POST as insightsPOST } from "@/app/api/ai/insights/route";
import type { BudgetSuggestionsResponse } from "@/features/ai/budget-suggestions";
import { applyBudgetSuggestions } from "@/features/budgets/actions";
import { fakeProvider, type FakeReply } from "@/lib/ai/fake";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 08 Insights FR-8.8–FR-8.10 and Budget suggestions FR-8.11–FR-8.14; task T7.3.
// "Today" is 2026-12-05 in Dhaka, so the last 3 full months are Sep, Oct and Nov 2026.

const NOT_FOUND = { ok: false, message: "Not found" };
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function installFake(...replies: FakeReply[]) {
  fakeProvider.script(...replies);
  return fakeProvider;
}

async function expense(u: SeededUser, amount: string, date: string, category = "Food") {
  await testDb.expense.create({
    data: { userId: u.id, amount, date: day(date), categoryId: u.categories[category]! },
  });
}

async function logRequests(userId: string, n: number) {
  await testDb.aiRequest.createMany({
    data: Array.from({ length: n }, () => ({
      userId,
      feature: "chat",
      model: "claude-sonnet-5-5",
      inputTokens: 10,
      outputTokens: 5,
    })),
  });
}

const insights = () =>
  insightsPOST(new Request("http://localhost/api/ai/insights", { method: "POST" }));

async function suggest(): Promise<{
  status: number;
  body: BudgetSuggestionsResponse & { message?: string };
}> {
  const res = await suggestPOST(
    new Request("http://localhost/api/ai/budget-suggestions", { method: "POST" }),
  );
  return { status: res.status, body: await res.json() };
}

let user: SeededUser;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); // only Date: Prisma still needs real timers
  vi.setSystemTime(new Date("2026-12-05T06:00:00Z"));
  user = await seedUser("ins");
  actAs(user);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/ai/insights", () => {
  test("FR-8.8–8.10 sends the month's snapshot to the main model and streams the text back", async () => {
    await expense(user, "1200", "2026-12-02", "Food");
    await expense(user, "900", "2026-11-14", "Transport");
    const text = "- Food is **৳1,200** so far.\n\n**This week:** cook at home twice.";
    const fake = installFake({ text });

    const res = await insights();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect(await res.text()).toBe(text);

    const call = fake.calls[0]!;
    expect(call).toMatchObject({ method: "stream", opts: { tier: "main" } });
    const sent = JSON.stringify(call.opts);
    expect(sent).toContain("**This week:**");
    expect(sent).toContain("2026-12-05");
    expect(sent).toContain('\\"category\\":\\"Food\\",\\"spent\\":1200');
    expect(sent).toContain('\\"category\\":\\"Transport\\",\\"spent\\":900');
    expect(sent).not.toContain(user.id); // BR-8.3
    expect(sent).not.toContain(user.email!);
    expect(await testDb.aiRequest.count({ where: { userId: user.id, feature: "insights" } })).toBe(
      1,
    );
  });

  test("Language: aiLang BN asks for Bangla", async () => {
    await testDb.userSettings.update({ where: { userId: user.id }, data: { aiLang: "BN" } });
    const fake = installFake({ text: "- ঠিক আছে" });

    await (await insights()).text();

    expect(JSON.stringify(fake.calls[0]!.opts.system)).toContain("Reply in Bangla");
  });

  test("BR-8.4 quota used up → 429 JSON with the quota message, no model call", async () => {
    await logRequests(user.id, 50);
    const fake = installFake({ text: "unused" });

    const res = await insights();

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      message: "You've used today's AI requests. Try again tomorrow.",
    });
    expect(fake.calls).toHaveLength(0);
  });

  test("BR-8.5 no API key → 404", async () => {
    process.env.AI_PROVIDER = "anthropic";
    delete process.env.ANTHROPIC_API_KEY;
    expect((await insights()).status).toBe(404);
  });

  test("T8.2 a cross-site request → 403, no model call, no quota used", async () => {
    const fake = installFake({ text: "unused" });
    const res = await insightsPOST(
      new Request("http://localhost/api/ai/insights", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost" },
      }),
    );
    expect(res.status).toBe(403);
    expect(fake.calls).toHaveLength(0);
  });
});

describe("POST /api/ai/budget-suggestions", () => {
  test("FR-8.11–8.12 sends the last 3 full months, keeps the user's categories, rounds to 500", async () => {
    await expense(user, "7400", "2026-09-10", "Food");
    await expense(user, "6800", "2026-10-10", "Food");
    await expense(user, "2600", "2026-11-10", "Transport");
    await expense(user, "99999", "2026-08-31", "Shopping"); // before the window
    await expense(user, "55555", "2026-12-01", "Shopping"); // this month: not a full month
    await testDb.budget.create({
      data: {
        userId: user.id,
        scope: "CATEGORY",
        categoryId: user.categories.Food!,
        limit: "7000",
      },
    });
    const fake = installFake({
      json: {
        budgets: [
          { category: "Food", limit: 6620, reason: "Food ran about ৳7,100 a month." },
          { category: "Pets", limit: 1000, reason: "Not a category." },
          { category: "All spending", limit: 15_200, reason: "A bit under your average." },
          { category: "Transport", limit: 2400, reason: "Keep rides in check." },
        ],
      },
    });

    const { status, body } = await suggest();

    expect(status).toBe(200);
    expect(body.money).toEqual({ currency: "৳", numberFormat: "LAKH" });
    expect(body.suggestions).toEqual([
      {
        scope: "ALL",
        categoryId: null,
        name: "All spending",
        limit: 15_000,
        reason: "A bit under your average.",
        currentLimit: null,
      },
      {
        scope: "CATEGORY",
        categoryId: user.categories.Food,
        name: "Food",
        limit: 6500,
        reason: "Food ran about ৳7,100 a month.",
        currentLimit: "7000.00",
      },
      {
        scope: "CATEGORY",
        categoryId: user.categories.Transport,
        name: "Transport",
        limit: 2500,
        reason: "Keep rides in check.",
        currentLimit: null,
      },
    ]);

    const call = fake.calls[0]!;
    expect(call).toMatchObject({ method: "json", opts: { tier: "main", name: "suggest_budgets" } });
    if (call.method !== "json") throw new Error("expected a json call");
    const sent = JSON.stringify(call.opts.user);
    expect(sent).toContain("2026-09");
    expect(sent).toContain("2026-11");
    expect(sent).toContain("7400");
    expect(sent).not.toContain("99999");
    expect(sent).not.toContain("55555");
    expect(sent).not.toContain(user.id);
    expect(JSON.stringify(call.opts.schema)).toContain('"enum":["All spending","Food"');
    expect(
      await testDb.aiRequest.count({ where: { userId: user.id, feature: "budget-suggestions" } }),
    ).toBe(1);
  });

  test("FR-8.14 no expenses in the last 3 months → 422 and no model call", async () => {
    await expense(user, "500", "2026-12-02"); // this month only
    const fake = installFake({ json: { budgets: [] } });

    const { status, body } = await suggest();

    expect(status).toBe(422);
    expect(body.message).toBe("Add a month or so of expenses first, then AI can suggest budgets.");
    expect(fake.calls).toHaveLength(0);
  });

  test("BR-8.1 a reply that doesn't match the schema → 502 'didn't go through'", async () => {
    await expense(user, "500", "2026-11-02");
    installFake({ json: { nope: true } });

    const { status, body } = await suggest();

    expect(status).toBe(502);
    expect(body.message).toBe("The AI request didn't go through.");
  });

  test("only another user's expenses count as none for this user", async () => {
    const other = await seedUser("other");
    await expense(other, "5000", "2026-11-02");
    installFake({ json: { budgets: [] } });

    expect((await suggest()).status).toBe(422);
  });
});

describe("applyBudgetSuggestions", () => {
  test("FR-8.13 creates new budgets and updates existing ones in one go; overrides stay", async () => {
    const food = await testDb.budget.create({
      data: {
        userId: user.id,
        scope: "CATEGORY",
        categoryId: user.categories.Food!,
        limit: "7000",
      },
    });
    await testDb.budgetOverride.create({
      data: { userId: user.id, budgetId: food.id, month: "2026-12", limit: "9000" },
    });

    const result = await applyBudgetSuggestions([
      { scope: "ALL", limit: 42_000 },
      { scope: "CATEGORY", categoryId: user.categories.Food, limit: 6500 },
      { scope: "CATEGORY", categoryId: user.categories.Transport, limit: 3000 },
    ]);

    expect(result).toEqual({ ok: true, data: { applied: 3 } });
    const rows = await testDb.budget.findMany({
      where: { userId: user.id },
      select: { scope: true, categoryId: true, limit: true },
      orderBy: { limit: "desc" },
    });
    expect(rows.map((r) => [r.scope, r.categoryId, r.limit.toString()])).toEqual([
      ["ALL", null, "42000"],
      ["CATEGORY", user.categories.Food, "6500"],
      ["CATEGORY", user.categories.Transport, "3000"],
    ]);
    const override = await testDb.budgetOverride.findFirstOrThrow({ where: { budgetId: food.id } });
    expect(override.limit.toString()).toBe("9000"); // BR-3.8
    expect(revalidatePath).toHaveBeenCalledWith("/budgets");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  test("hard rule 3: another user's category → Not found, nothing written", async () => {
    const other = await seedUser("other");

    const result = await applyBudgetSuggestions([
      { scope: "ALL", limit: 42_000 },
      { scope: "CATEGORY", categoryId: other.categories.Food, limit: 6500 },
    ]);

    expect(result).toEqual(NOT_FOUND);
    expect(await testDb.budget.count({ where: { userId: user.id } })).toBe(0);
    expect(await testDb.budget.count({ where: { userId: other.id } })).toBe(0);
  });

  test("hard rule 5: invalid input is rejected without writing", async () => {
    expect(await applyBudgetSuggestions([])).toEqual({
      ok: false,
      message: "Pick at least one budget.",
    });
    expect(await applyBudgetSuggestions([{ scope: "ALL", limit: -5 }])).toEqual({
      ok: false,
      message: "Enter a limit above zero.",
    });
    expect(await applyBudgetSuggestions("nope")).toMatchObject({ ok: false });
    expect(await testDb.budget.count({ where: { userId: user.id } })).toBe(0);
  });
});
