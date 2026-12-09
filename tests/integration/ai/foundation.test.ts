import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";

import {
  AI_MESSAGES,
  AiBusyError,
  AiOutputError,
  AiQuotaError,
  aiErrorResponse,
  aiFailure,
} from "@/lib/ai/errors";
import { FAKE_USAGE, fakeProvider as fake } from "@/lib/ai/fake";
import { systemPrompt } from "@/lib/ai/prompts";
import { DEFAULT_AI_DAILY_LIMIT, QUOTA_WINDOW_MS, assertAiQuota } from "@/lib/ai/quota";
import { askJson, streamText } from "@/lib/ai/run";
import { testDb } from "../../helpers/db";
import { seedUser } from "../helpers";

// Spec 08 Shared setup + BR-8.4; task T7.1, moved behind the provider interface in T7.5
// (lib/ai/run.ts with the fake provider). AT-8.4: the 51st request in 24 h gets a 429.

const json = {
  userId: "",
  feature: "quick-add" as const,
  tier: "fast" as const,
  system: systemPrompt("Test rules."),
  user: "lunch 250",
  name: "test_output",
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

const stream = {
  ...json,
  feature: "insights" as const,
  messages: [{ role: "user" as const, content: "hi" }],
};

afterEach(() => {
  delete process.env.AI_DAILY_LIMIT;
});

describe("AI quota (spec 08 Rate limit, NFR-6)", () => {
  test("AT-8.4 50 AI requests today, the 51st gets 429 + the quota message", async () => {
    const user = await seedUser();
    await logRequests(user.id, 50);
    fake.script({ json: { ok: true } });

    const error = await askJson(fake, { ...json, userId: user.id }).catch((e: unknown) => e);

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
    fake.script({ text: "hi" });

    await expect(streamText(fake, { ...stream, userId: user.id })).rejects.toBeInstanceOf(
      AiQuotaError,
    );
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

    fake.script({ json: { ok: true } });
    await expect(askJson(fake, { ...json, userId: user.id })).resolves.toEqual({ ok: true });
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
  test("passes the request to the provider and logs its usage", async () => {
    const user = await seedUser();
    fake.script({ json: { ok: true } });

    await expect(askJson(fake, { ...json, userId: user.id })).resolves.toEqual({ ok: true });

    expect(fake.calls).toEqual([
      {
        method: "json",
        opts: {
          tier: "fast",
          system: { cached: "Test rules." },
          user: "lunch 250",
          name: "test_output",
          schema: json.schema,
          maxTokens: undefined,
          effort: undefined,
          check: expect.any(Function),
        },
      },
    ]);
    // `check` is the Zod schema, for providers that retry bad output (spec 11 FR-11.3).
    const call = fake.calls[0]!;
    const check = call.method === "json" ? call.opts.check! : () => "not json";
    expect(check({ ok: true })).toBeUndefined();
    expect(check({ ok: "yes" })).toMatch(/ok/);
    const rows = await testDb.aiRequest.findMany({ where: { userId: user.id } });
    expect(rows).toMatchObject([
      {
        feature: "quick-add",
        model: "fake-fast",
        inputTokens: FAKE_USAGE.inputTokens,
        outputTokens: FAKE_USAGE.outputTokens,
      },
    ]);
  });

  test("BR-8.1 output that fails the Zod schema or isn't JSON is rejected, and still counted", async () => {
    const user = await seedUser();
    fake.script({ json: { ok: "yes" } }, { text: "not json" });

    for (let i = 0; i < 2; i++) {
      await expect(askJson(fake, { ...json, userId: user.id })).rejects.toBeInstanceOf(
        AiOutputError,
      );
    }
    expect(await testDb.aiRequest.count({ where: { userId: user.id } })).toBe(2);
  });

  test("a failed call (no answer) is not counted", async () => {
    const user = await seedUser();
    fake.script({ error: new AiBusyError() });

    await expect(askJson(fake, { ...json, userId: user.id })).rejects.toBeInstanceOf(AiBusyError);
    expect(await testDb.aiRequest.count({ where: { userId: user.id } })).toBe(0);
  });

  test("streams the text and logs one request when it ends", async () => {
    const user = await seedUser();
    fake.script({ text: "**Food** is up 20% — ৳1,250 so far." });

    const body = await streamText(fake, { ...stream, userId: user.id });

    expect(await readAll(body)).toBe("**Food** is up 20% — ৳1,250 so far.");
    expect(fake.calls[0]).toMatchObject({ method: "stream", opts: { tier: "fast" } });
    expect(await testDb.aiRequest.count({ where: { userId: user.id, feature: "insights" } })).toBe(
      1,
    );
  });
});

describe("BR-8.4 error messages", () => {
  test("provider busy → wait a minute; anything else → didn't go through", () => {
    expect(aiFailure(new AiBusyError())).toEqual({ status: 503, message: AI_MESSAGES.busy });
    expect(aiFailure(new AiOutputError("bad"))).toEqual({
      status: 502,
      message: AI_MESSAGES.failed,
    });
    expect(aiFailure(new Error("boom"))).toEqual({ status: 502, message: AI_MESSAGES.failed });
    expect(AI_MESSAGES.busy).toBe("Too many AI requests just now. Wait a minute and try again.");
    expect(AI_MESSAGES.failed).toBe("The AI request didn't go through.");
  });
});
