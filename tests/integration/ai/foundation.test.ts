import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";

import { askJson, setAiClientForTests, streamText } from "@/lib/ai/client";
import {
  AI_MESSAGES,
  AiOutputError,
  AiQuotaError,
  aiErrorResponse,
  aiFailure,
} from "@/lib/ai/errors";
import { systemBlocks } from "@/lib/ai/prompts";
import { DEFAULT_AI_DAILY_LIMIT, QUOTA_WINDOW_MS, assertAiQuota } from "@/lib/ai/quota";

import { FAKE_USAGE, fakeAiClient } from "../../helpers/fake-ai";
import { testDb } from "../../helpers/db";
import { seedUser } from "../helpers";

// Spec 08 Shared setup + BR-8.4; task T7.1. AT-8.4: the 51st request in 24 h gets a 429.

const json = {
  userId: "",
  feature: "quick-add" as const,
  model: "claude-haiku-5-5",
  system: systemBlocks("Test rules."),
  messages: [{ role: "user" as const, content: "lunch 250" }],
  schema: {
    type: "object",
    properties: { ok: { type: "boolean" } },
    required: ["ok"],
    additionalProperties: false,
  },
  parse: z.object({ ok: z.boolean() }),
};

async function logRequests(userId: string, n: number, createdAt = new Date()) {
  await testDb.aiRequest.createMany({
    data: Array.from({ length: n }, () => ({
      userId,
      feature: "chat",
      model: "claude-sonnet-5-5",
      inputTokens: 10,
      outputTokens: 5,
      createdAt,
    })),
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

afterEach(() => {
  setAiClientForTests(null);
  delete process.env.AI_DAILY_LIMIT;
});

describe("AI quota (spec 08 Rate limit, NFR-6)", () => {
  test("AT-8.4 50 AI requests today, the 51st gets 429 + the quota message", async () => {
    const user = await seedUser();
    await logRequests(user.id, 50);
    const fake = fakeAiClient([{ json: { ok: true } }]);
    setAiClientForTests(fake.client);

    const error = await askJson({ ...json, userId: user.id }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiQuotaError);
    const response = aiErrorResponse(error);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      message: "You've used today's AI requests. Try again tomorrow.",
    });
    expect(fake.calls).toHaveLength(0); // the model is never called
    expect(await testDb.aiRequest.count({ where: { userId: user.id } })).toBe(50);
  });

  test("AT-8.4 streamed features get the 429 before the stream starts", async () => {
    const user = await seedUser();
    await logRequests(user.id, 50);
    const fake = fakeAiClient([{ text: "hi" }]);
    setAiClientForTests(fake.client);

    await expect(
      streamText({ ...json, feature: "insights", userId: user.id }),
    ).rejects.toBeInstanceOf(AiQuotaError);
    expect(fake.calls).toHaveLength(0);
  });

  test("the window is a rolling 24 h, per user", async () => {
    const user = await seedUser("me");
    const other = await seedUser("other");
    const now = new Date();
    await logRequests(user.id, 49);
    await logRequests(user.id, 10, new Date(now.getTime() - QUOTA_WINDOW_MS - 60_000)); // too old
    await logRequests(other.id, 50);

    await expect(assertAiQuota(user.id, now)).resolves.toBeUndefined();

    setAiClientForTests(fakeAiClient([{ json: { ok: true } }]).client);
    await expect(askJson({ ...json, userId: user.id })).resolves.toEqual({ ok: true });
    // That was request 50: the next one is refused.
    await expect(assertAiQuota(user.id)).rejects.toBeInstanceOf(AiQuotaError);
    await expect(assertAiQuota(other.id)).rejects.toBeInstanceOf(AiQuotaError);
  });

  test("AI_DAILY_LIMIT changes the limit; junk falls back to 50", async () => {
    const user = await seedUser();
    await logRequests(user.id, 3);
    process.env.AI_DAILY_LIMIT = "3";
    await expect(assertAiQuota(user.id)).rejects.toBeInstanceOf(AiQuotaError);
    process.env.AI_DAILY_LIMIT = "lots";
    await expect(assertAiQuota(user.id)).resolves.toBeUndefined();
    expect(DEFAULT_AI_DAILY_LIMIT).toBe(50);
  });
});

describe("askJson / streamText (spec 08 Structured output, Streaming, Logging)", () => {
  test("sends a JSON-schema output format and the cached system prompt, logs usage", async () => {
    const user = await seedUser();
    const fake = fakeAiClient([{ json: { ok: true } }]);
    setAiClientForTests(fake.client);

    await expect(askJson({ ...json, userId: user.id })).resolves.toEqual({ ok: true });

    const params = fake.calls[0]!.params;
    expect(params.output_config?.format).toEqual({ type: "json_schema", schema: json.schema });
    expect(params.tool_choice).toBeUndefined(); // no forced tool call
    expect(params.system).toEqual([
      { type: "text", text: "Test rules.", cache_control: { type: "ephemeral" } },
    ]);
    const rows = await testDb.aiRequest.findMany({ where: { userId: user.id } });
    expect(rows).toMatchObject([
      {
        feature: "quick-add",
        model: "claude-haiku-5-5",
        inputTokens: FAKE_USAGE.input_tokens,
        outputTokens: FAKE_USAGE.output_tokens,
      },
    ]);
  });

  test("BR-8.1 output that fails the Zod schema is rejected, and still counted", async () => {
    const user = await seedUser();
    setAiClientForTests(
      fakeAiClient([
        { json: { ok: "yes" } },
        { text: "not json" },
        { text: "{", stopReason: "max_tokens" },
      ]).client,
    );

    for (let i = 0; i < 3; i++) {
      await expect(askJson({ ...json, userId: user.id })).rejects.toBeInstanceOf(AiOutputError);
    }
    expect(await testDb.aiRequest.count({ where: { userId: user.id } })).toBe(3);
  });

  test("streams the text and logs one request when it ends", async () => {
    const user = await seedUser();
    setAiClientForTests(fakeAiClient([{ text: "**Food** is up 20% — ৳1,250 so far." }]).client);

    const stream = await streamText({ ...json, feature: "insights", userId: user.id });

    expect(await readAll(stream)).toBe("**Food** is up 20% — ৳1,250 so far.");
    expect(await testDb.aiRequest.count({ where: { userId: user.id, feature: "insights" } })).toBe(
      1,
    );
  });
});

describe("BR-8.4 error messages", () => {
  const headers = new Headers();
  test("Anthropic 429 and overload → wait a minute; anything else → didn't go through", () => {
    const rateLimited = new Anthropic.RateLimitError(429, undefined, "rate limited", headers);
    const overloaded = new Anthropic.OverloadedError(529, undefined, "overloaded", headers);
    expect(aiFailure(rateLimited)).toEqual({ status: 503, message: AI_MESSAGES.busy });
    expect(aiFailure(overloaded)).toEqual({ status: 503, message: AI_MESSAGES.busy });
    expect(aiFailure(new AiOutputError("bad"))).toEqual({
      status: 502,
      message: AI_MESSAGES.failed,
    });
    expect(aiFailure(new Error("boom"))).toEqual({ status: 502, message: AI_MESSAGES.failed });
    expect(AI_MESSAGES.busy).toBe("Too many AI requests just now. Wait a minute and try again.");
    expect(AI_MESSAGES.failed).toBe("The AI request didn't go through.");
  });
});
