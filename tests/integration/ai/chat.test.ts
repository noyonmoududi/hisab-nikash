import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST } from "@/app/api/ai/chat/route";
import type { ChatMessage } from "@/features/ai/chat";
import { setAiClientForTests } from "@/lib/ai/client";
import { MAX_TOOL_ROUNDS, TOO_MANY_ROUNDS } from "@/lib/ai/tool-loop";

import { FAKE_USAGE, fakeAiClient, type FakeReply } from "../../helpers/fake-ai";
import { testDb } from "../../helpers/db";
import { seedDebt } from "../../helpers/seed";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 08 Chat assistant FR-8.15–FR-8.17, AT-8.5, AT-8.6; task T7.4. The model is the fake
// client from tests/helpers/fake-ai.ts; the tools and the database are real.

const TODAY = "2026-12-05";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function installFake(...replies: FakeReply[]) {
  const fake = fakeAiClient(replies);
  setAiClientForTests(fake.client);
  return fake;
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

type ToolResult = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

/** The tool results the server sent back in call `n` (0-based). */
function toolResultsOf(fake: ReturnType<typeof fakeAiClient>, n: number): ToolResult[] {
  const last = fake.calls[n]!.params.messages.at(-1)!;
  expect(last.role).toBe("user");
  return last.content as ToolResult[];
}

let user: SeededUser;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); // only Date: Prisma still needs real timers
  vi.setSystemTime(new Date(`${TODAY}T06:00:00Z`));
  process.env.ANTHROPIC_API_KEY = "test-key";
  user = await seedUser("chat");
  actAs(user);
});

afterEach(() => {
  setAiClientForTests(null);
  delete process.env.ANTHROPIC_API_KEY;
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
        toolUse: [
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

    // Two streamed calls to the main model, both with the read-only tools.
    expect(fake.calls.map((c) => c.method)).toEqual(["stream", "stream"]);
    for (const { params } of fake.calls) {
      expect(params.model).toBe("claude-sonnet-5-5");
      expect(params.tools?.map((t) => (t as Anthropic.Tool).name)).toEqual([
        "get_overview",
        "search_transactions",
        "monthly_totals",
        "list_debts",
      ]);
    }
    expect(JSON.stringify(fake.calls[0]!.params.system)).toContain("Today is 2026-12-05");

    // The second call carries the model's tool_use and the session user's rows as tool_result.
    const second = fake.calls[1]!.params.messages;
    expect(second).toHaveLength(3);
    expect(second[1]!.role).toBe("assistant");
    const [result] = toolResultsOf(fake, 1);
    expect(result!.tool_use_id).toBe("toolu_fake_0");
    expect(result!.is_error).toBeUndefined();
    const data = JSON.parse(result!.content);
    expect(data).toMatchObject({ count: 2, spending: 370 });
    expect(data.rows.map((r: { note: string }) => r.note)).toEqual(["Tea & snacks", "Biryani"]);

    // One AiRequest row for the whole turn, with the summed usage (spec 08 Rate limit).
    const logged = await testDb.aiRequest.findMany({ where: { userId: user.id } });
    expect(logged).toMatchObject([
      {
        feature: "chat",
        model: "claude-sonnet-5-5",
        inputTokens: FAKE_USAGE.input_tokens * 2,
        outputTokens: FAKE_USAGE.output_tokens * 2,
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
        toolUse: [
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

    const results = toolResultsOf(fake, 1);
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
    const sent = JSON.stringify(fake.calls.map((c) => [c.params.system, c.params.messages]));
    expect(sent).not.toContain(b.id);
    expect(sent).not.toContain(b.email!);
  });

  test("FR-8.16 a bad tool input goes back to the model as an error result", async () => {
    const fake = installFake(
      { toolUse: [{ name: "search_transactions", input: { category: "Pets" } }] },
      { text: "You have no Pets category." },
    );

    await (await ask("pets?")).text();

    const [result] = toolResultsOf(fake, 1);
    expect(result!.is_error).toBe(true);
    expect(result!.content).toContain('Unknown category "Pets"');
  });

  test(`FR-8.16 stops after ${MAX_TOOL_ROUNDS} tool rounds`, async () => {
    const round: FakeReply = { toolUse: [{ name: "get_overview", input: {} }] };
    const fake = installFake(...Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => round));

    const res = await ask("loop forever");

    expect(await res.text()).toBe(TOO_MANY_ROUNDS);
    expect(fake.calls).toHaveLength(MAX_TOOL_ROUNDS + 1);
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

    const sent = fake.calls[0]!.params.messages;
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
    delete process.env.ANTHROPIC_API_KEY;
    expect((await ask("hi")).status).toBe(404);
  });
});
