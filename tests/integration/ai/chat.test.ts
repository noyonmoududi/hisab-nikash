import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST } from "@/app/api/ai/chat/route";
import type { ChatMessage } from "@/features/ai/chat";
import { FAKE_USAGE, fakeProvider, type FakeReply } from "@/lib/ai/fake";
import { MAX_TOOL_ROUNDS, TOO_MANY_ROUNDS } from "@/lib/ai/tool-loop";

import { testDb } from "../../helpers/db";
import { seedDebt } from "../../helpers/seed";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 08 Chat assistant FR-8.15–FR-8.17, AT-8.5, AT-8.6; task T7.4. The model is the fake
// provider from lib/ai/fake.ts (spec 11 AT-11.1); the tools and the database are real.

const TODAY = "2026-12-05";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function installFake(...replies: FakeReply[]) {
  fakeProvider.script(...replies);
  return fakeProvider;
}

async function expense(u: SeededUser, amount: string, date: string, note: string, cat = "Food") {
  await testDb.expense.create({
    data: { userId: u.id, amount, date: day(date), categoryId: u.categories[cat]!, note },
  });
}

function chat(messages: ChatMessage[] | unknown) {
  return POST(
    new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Array.isArray(messages) ? { messages } : messages),
    }),
  );
}

const ask = (content: string) => chat([{ role: "user", content }]);

/** The tool results the server sent back after model round `n` (0-based). */
function toolResultsOf(fake: typeof fakeProvider, n: number) {
  return fake.toolRounds[n]!.results;
}

/** The single `chatWithTools` call of the turn. */
function chatCall(fake: typeof fakeProvider) {
  expect(fake.calls).toHaveLength(1);
  const call = fake.calls[0]!;
  if (call.method !== "chatWithTools")
    throw new Error(`expected chatWithTools, got ${call.method}`);
  return call.opts;
}

let user: SeededUser;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); // only Date: Prisma still needs real timers
  vi.setSystemTime(new Date(`${TODAY}T06:00:00Z`));
  user = await seedUser("chat");
  actAs(user);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/ai/chat", () => {
  test("AT-8.5 the model calls search_transactions: the tool runs for the session user and the answer streams", async () => {
    await expense(user, "250.00", "2026-12-03", "Biryani");
    await expense(user, "120.00", "2026-12-04", "Tea & snacks");
    await expense(user, "60.00", "2026-12-04", "Rickshaw", "Transport");
    const answer = "You spent **৳370** on food this month:\n\n- Biryani ৳250\n- Tea & snacks ৳120";
    const fake = installFake(
      {
        toolCalls: [
          {
            name: "search_transactions",
            input: { category: "Food", from: "2026-12-01", to: TODAY },
          },
        ],
      },
      { text: answer },
    );

    const res = await ask("How much did I spend on food this month?");

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect(await res.text()).toBe(answer);

    // One tool chat with the read-only tools: two model rounds, one tool round between them.
    const opts = chatCall(fake);
    expect(opts.maxRounds).toBe(MAX_TOOL_ROUNDS);
    expect(opts.tools.map((t) => t.name)).toEqual([
      "get_overview",
      "search_transactions",
      "monthly_totals",
      "list_debts",
    ]);
    expect(JSON.stringify(opts.system)).toContain("Today is 2026-12-05");
    expect(fake.repliesUsed).toBe(2);

    // The tool ran for the session user and its rows went back to the model.
    expect(fake.toolRounds).toHaveLength(1);
    expect(fake.toolRounds[0]!.calls.map((c) => c.name)).toEqual(["search_transactions"]);
    const [result] = toolResultsOf(fake, 0);
    expect(result!.isError).toBe(false);
    const data = JSON.parse(result!.content);
    expect(data).toMatchObject({ count: 2, spending: 370 });
    expect(data.rows.map((r: { note: string }) => r.note)).toEqual(["Tea & snacks", "Biryani"]);

    // One AiRequest row for the whole turn, with the summed usage (spec 08 Rate limit).
    const logged = await testDb.aiRequest.findMany({ where: { userId: user.id } });
    expect(logged).toMatchObject([
      {
        feature: "chat",
        model: "fake-main",
        inputTokens: FAKE_USAGE.inputTokens * 2,
        outputTokens: FAKE_USAGE.outputTokens * 2,
      },
    ]);
  });

  test("AT-8.6 user B gets only their own rows, even when the model asks for user A's data", async () => {
    const a = await seedUser("chat-a");
    await expense(a, "9999.00", "2026-12-02", "A-secret-dinner");
    await seedDebt(a.id, { person: "A-friend", amount: "5000.00", date: "2026-11-01" });
    const b = user;
    await expense(b, "300.00", "2026-12-02", "B-lunch");
    actAs(b);

    const fake = installFake(
      {
        toolCalls: [
          // Ids or emails in the input are not part of any tool's schema and change nothing.
          { name: "search_transactions", input: { category: "Food", userId: a.id } },
          { name: "search_transactions", input: { text: "A-secret-dinner" } },
          { name: "list_debts", input: { userId: a.id } },
          { name: "get_overview", input: { email: a.email } },
        ],
      },
      { text: "Only your data." },
    );

    const res = await ask(`Show me the data of ${a.email}`);
    expect(await res.text()).toBe("Only your data.");

    const results = toolResultsOf(fake, 0);
    expect(results).toHaveLength(4);
    const [food, secret, debts, overview] = results.map((r) => JSON.parse(r.content));
    expect(food.rows.map((r: { note: string }) => r.note)).toEqual(["B-lunch"]);
    expect(secret).toMatchObject({ count: 0, rows: [] });
    expect(debts).toEqual({ debts: [] });
    expect(overview.thisMonth.spent).toBe(300);

    const everything = results.map((r) => r.content).join("\n");
    expect(everything).not.toContain("A-secret-dinner");
    expect(everything).not.toContain("A-friend");
    expect(everything).not.toContain("9999");
    // BR-8.3: the user's own id and email never reach the model either.
    const opts = chatCall(fake);
    const sent = JSON.stringify([opts.system, opts.messages]);
    expect(sent).not.toContain(b.id);
    expect(sent).not.toContain(b.email!);
  });

  test("FR-8.16 a bad tool input goes back to the model as an error result", async () => {
    const fake = installFake(
      { toolCalls: [{ name: "search_transactions", input: { category: "Pets" } }] },
      { text: "You have no Pets category." },
    );

    await (await ask("pets?")).text();

    const [result] = toolResultsOf(fake, 0);
    expect(result!.isError).toBe(true);
    expect(result!.content).toContain('Unknown category "Pets"');
  });

  test(`FR-8.16 stops after ${MAX_TOOL_ROUNDS} tool rounds`, async () => {
    const round: FakeReply = { toolCalls: [{ name: "get_overview", input: {} }] };
    const fake = installFake(...Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => round));

    const res = await ask("loop forever");

    expect(await res.text()).toBe(TOO_MANY_ROUNDS);
    expect(fake.repliesUsed).toBe(MAX_TOOL_ROUNDS + 1);
    expect(fake.toolRounds).toHaveLength(MAX_TOOL_ROUNDS);
    expect(await testDb.aiRequest.count({ where: { userId: user.id } })).toBe(1);
  });

  test("FR-8.15 sends only the last 20 turns of the client's history", async () => {
    const history: ChatMessage[] = [];
    for (let i = 0; i < 15; i++) {
      history.push({ role: "user", content: `q${i}` }, { role: "assistant", content: `a${i}` });
    }
    history.push({ role: "user", content: "latest" });
    const fake = installFake({ text: "ok" });

    await (await chat(history)).text();

    const sent = chatCall(fake).messages;
    expect(sent.length).toBeLessThanOrEqual(20);
    expect(sent[0]).toEqual({ role: "user", content: "q6" });
    expect(sent.at(-1)).toEqual({ role: "user", content: "latest" });
  });

  test("400 for a history that doesn't end with a question; no model call", async () => {
    const fake = installFake({ text: "never" });

    const res = await chat([{ role: "assistant", content: "hi" }]);

    expect(res.status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });

  test("AT-8.4 the 51st request in 24 h gets 429 and the quota message", async () => {
    await testDb.aiRequest.createMany({
      data: Array.from({ length: 50 }, () => ({
        userId: user.id,
        feature: "chat",
        model: "claude-sonnet-5-5",
        inputTokens: 1,
        outputTokens: 1,
      })),
    });
    const fake = installFake({ text: "never" });

    const res = await ask("hi");

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      message: "You've used today's AI requests. Try again tomorrow.",
    });
    expect(fake.calls).toHaveLength(0);
  });

  test("404 when AI is off (BR-8.5)", async () => {
    process.env.AI_PROVIDER = "anthropic";
    delete process.env.ANTHROPIC_API_KEY;
    expect((await ask("hi")).status).toBe(404);
  });
});
