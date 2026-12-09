import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as chatPOST } from "@/app/api/ai/chat/route";
import { POST as quickAddPOST } from "@/app/api/ai/quick-add/route";
import { anthropicProvider, setAnthropicClientForTests } from "@/lib/ai/anthropic";
import { AiBusyError, AiOutputError } from "@/lib/ai/errors";
import { systemPrompt } from "@/lib/ai/prompts";
import type { AiTextStream, ToolDef } from "@/lib/ai/provider";
import { MAX_TOOL_ROUNDS, TOO_MANY_ROUNDS } from "@/lib/ai/tool-loop";

import {
  FAKE_SDK_USAGE,
  fakeAnthropicClient,
  type FakeSdkReply,
} from "../../helpers/fake-anthropic";
import { testDb } from "../../helpers/db";
import { actAs, seedUser } from "../helpers";

// Spec 11 Architecture, task T7.5: the Claude adapter (lib/ai/anthropic.ts) is spec 08's
// implementation behind `AiProvider`. These tests pin what it sends to the SDK (structured
// outputs, prompt caching, the tool loop's tool_result messages) and, through the routes with
// `AI_PROVIDER=anthropic`, that the app behaves as before the refactor.

function installSdk(...replies: FakeSdkReply[]) {
  const fake = fakeAnthropicClient(replies);
  setAnthropicClientForTests(fake.client);
  return fake;
}

async function drain(stream: AiTextStream): Promise<string> {
  let text = "";
  for await (const chunk of stream) text += chunk;
  return text;
}

const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };
const jsonRequest = {
  tier: "fast" as const,
  system: systemPrompt("Rules.", "Today is 2026-12-05."),
  user: "lunch 250",
  name: "test_output",
  schema,
};
const headers = new Headers();

beforeEach(() => {
  process.env.AI_PROVIDER = "anthropic";
  process.env.ANTHROPIC_API_KEY = "test-key";
});

afterEach(() => {
  setAnthropicClientForTests(null);
  delete process.env.ANTHROPIC_API_KEY;
  vi.useRealTimers();
});

describe("anthropicProvider.json (spec 08 Structured output)", () => {
  test("structured outputs, no forced tool, cached static system prompt, fast model", async () => {
    const sdk = installSdk({ json: { ok: true } });

    const result = await anthropicProvider.json({ ...jsonRequest, effort: "low" });

    expect(result).toEqual({
      data: { ok: true },
      usage: {
        inputTokens: FAKE_SDK_USAGE.input_tokens,
        outputTokens: FAKE_SDK_USAGE.output_tokens,
        model: "claude-haiku-5-5",
      },
    });
    const { method, params } = sdk.calls[0]!;
    expect(method).toBe("create");
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.output_config).toEqual({
      format: { type: "json_schema", schema },
      effort: "low",
    });
    expect(params.tool_choice).toBeUndefined();
    expect(params.system).toEqual([
      { type: "text", text: "Rules.", cache_control: { type: "ephemeral" } },
      { type: "text", text: "Today is 2026-12-05." },
    ]);
    expect(params.messages).toEqual([{ role: "user", content: "lunch 250" }]);
  });

  test("main tier uses ANTHROPIC_MODEL_MAIN", async () => {
    process.env.ANTHROPIC_MODEL_MAIN = "claude-test-main";
    const sdk = installSdk({ json: { ok: true } });
    await anthropicProvider.json({ ...jsonRequest, tier: "main" });
    expect(sdk.calls[0]!.params.model).toBe("claude-test-main");
    delete process.env.ANTHROPIC_MODEL_MAIN;
  });

  test("BR-8.1 refusal, cut-off or non-JSON text → AiOutputError that carries the usage", async () => {
    installSdk(
      { text: "not json" },
      { text: "{", stopReason: "max_tokens" },
      { text: "no", stopReason: "refusal" },
    );
    for (let i = 0; i < 3; i++) {
      const error = await anthropicProvider.json(jsonRequest).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiOutputError);
      expect((error as AiOutputError).usage?.model).toBe("claude-haiku-5-5");
    }
  });

  test("BR-8.4 SDK 429 and overload → AiBusyError; other errors pass through", async () => {
    const boom = new Error("boom");
    installSdk(
      { error: new Anthropic.RateLimitError(429, undefined, "rate limited", headers) },
      { error: new Anthropic.OverloadedError(529, undefined, "overloaded", headers) },
      { error: boom },
    );
    await expect(anthropicProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiBusyError);
    await expect(anthropicProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiBusyError);
    await expect(anthropicProvider.json(jsonRequest)).rejects.toBe(boom);
  });
});

describe("anthropicProvider.stream (spec 08 Streaming)", () => {
  test("streams the text deltas, then resolves the usage", async () => {
    const sdk = installSdk({ text: "**Food** is up 20% — ৳1,250 so far." });

    const stream = anthropicProvider.stream({
      tier: "main",
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "Analyse my month." }],
      maxTokens: 2048,
      effort: "low",
    });

    expect(await drain(stream)).toBe("**Food** is up 20% — ৳1,250 so far.");
    expect(await stream.usage()).toEqual({
      inputTokens: FAKE_SDK_USAGE.input_tokens,
      outputTokens: FAKE_SDK_USAGE.output_tokens,
      model: "claude-sonnet-5-5",
    });
    const { method, params } = sdk.calls[0]!;
    expect(method).toBe("stream");
    expect(params).toMatchObject({
      model: "claude-sonnet-5-5",
      max_tokens: 2048,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "Analyse my month." }],
    });
  });
});

describe("anthropicProvider.chatWithTools (spec 08 FR-8.16)", () => {
  const ran: unknown[] = [];
  const tools: ToolDef[] = [
    {
      name: "search_transactions",
      description: "Search.",
      inputSchema: { type: "object", properties: {} },
      run: async (input) => {
        ran.push(input);
        return { content: JSON.stringify({ count: 2 }), isError: false };
      },
    },
    {
      name: "get_overview",
      description: "Overview.",
      inputSchema: { type: "object", properties: {} },
      run: async () => ({ content: "Unknown category", isError: true }),
    },
  ];
  const chat = () =>
    anthropicProvider.chatWithTools({
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "food?" }],
      tools,
      maxRounds: MAX_TOOL_ROUNDS,
    });

  test("runs the tools, sends tool_result blocks back, streams every round's text", async () => {
    ran.length = 0;
    const sdk = installSdk(
      {
        toolUse: [
          { name: "search_transactions", input: { category: "Food" } },
          { name: "get_overview", input: {} },
          { name: "drop_tables", input: {} },
        ],
      },
      { text: "You spent ৳370." },
    );

    const stream = chat();

    expect(await drain(stream)).toBe("You spent ৳370.");
    expect(ran).toEqual([{ category: "Food" }]);
    expect(sdk.calls.map((c) => c.method)).toEqual(["stream", "stream"]);
    expect(sdk.calls[0]!.params.tools).toEqual([
      {
        name: "search_transactions",
        description: "Search.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "get_overview",
        description: "Overview.",
        input_schema: { type: "object", properties: {} },
      },
    ]);
    expect(sdk.calls[0]!.params.model).toBe("claude-sonnet-5-5");
    expect(sdk.calls[0]!.params.messages).toHaveLength(1);

    const second = sdk.calls[1]!.params.messages;
    expect(second).toHaveLength(3);
    expect(second[1]!.role).toBe("assistant");
    expect(second[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "toolu_fake_0", content: '{"count":2}' },
        {
          type: "tool_result",
          tool_use_id: "toolu_fake_1",
          content: "Unknown category",
          is_error: true,
        },
        {
          type: "tool_result",
          tool_use_id: "toolu_fake_2",
          content: 'Unknown tool "drop_tables"',
          is_error: true,
        },
      ],
    });
    expect(await stream.usage()).toEqual({
      inputTokens: FAKE_SDK_USAGE.input_tokens * 2,
      outputTokens: FAKE_SDK_USAGE.output_tokens * 2,
      model: "claude-sonnet-5-5",
    });
  });

  test(`stops after ${MAX_TOOL_ROUNDS} tool rounds`, async () => {
    const round: FakeSdkReply = { toolUse: [{ name: "get_overview", input: {} }] };
    const sdk = installSdk(...Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => round));

    expect(await drain(chat())).toBe(TOO_MANY_ROUNDS);
    expect(sdk.calls).toHaveLength(MAX_TOOL_ROUNDS + 1);
  });
});

describe("routes with AI_PROVIDER=anthropic behave as before (T7.5)", () => {
  test("AT-8.1 quick add goes through the Claude adapter and logs the Claude model", async () => {
    const user = await seedUser("anth-qa");
    actAs(user);
    const entry = (amount: number, category: string, note: string) => ({
      kind: "expense",
      amount,
      category,
      date: "2026-12-05",
      note,
      method: null,
      person: null,
      goal: null,
    });
    const sdk = installSdk({
      json: { entries: [entry(250, "Food", "Lunch"), entry(60, "Transport", "Rickshaw")] },
    });

    const res = await quickAddPOST(
      new Request("http://localhost/api/ai/quick-add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "lunch 250, rickshaw 60" }),
      }),
    );

    expect(res.status).toBe(200);
    expect((await res.json()).entries).toHaveLength(2);
    expect(sdk.calls[0]!.params.output_config?.format?.type).toBe("json_schema");
    expect(await testDb.aiRequest.findMany({ where: { userId: user.id } })).toMatchObject([
      { feature: "quick-add", model: "claude-haiku-5-5", inputTokens: 120, outputTokens: 30 },
    ]);
  });

  test("AT-8.5 chat runs search_transactions for the session user through the Claude adapter", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T06:00:00Z"));
    const user = await seedUser("anth-chat");
    actAs(user);
    await testDb.expense.create({
      data: {
        userId: user.id,
        amount: "250.00",
        date: new Date("2026-12-03T00:00:00Z"),
        categoryId: user.categories.Food!,
        note: "Biryani",
      },
    });
    const sdk = installSdk(
      { toolUse: [{ name: "search_transactions", input: { category: "Food" } }] },
      { text: "You spent **৳250** on food." },
    );

    const res = await chatPOST(
      new Request("http://localhost/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "user", content: "food?" }] }),
      }),
    );

    expect(await res.text()).toBe("You spent **৳250** on food.");
    const toolResult = (sdk.calls[1]!.params.messages.at(-1)!.content as { content: string }[])[0]!;
    expect(JSON.parse(toolResult.content)).toMatchObject({ count: 1, spending: 250 });
    expect(await testDb.aiRequest.findMany({ where: { userId: user.id } })).toMatchObject([
      { feature: "chat", model: "claude-sonnet-5-5", inputTokens: 240, outputTokens: 60 },
    ]);
  });
});
