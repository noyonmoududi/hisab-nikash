import { ApiError, type Content } from "@google/genai/web";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as chatPOST } from "@/app/api/ai/chat/route";
import { POST as insightsPOST } from "@/app/api/ai/insights/route";
import { POST as quickAddPOST } from "@/app/api/ai/quick-add/route";
import { aiEnabled, aiModelLabel, getProvider, startAi } from "@/lib/ai";
import {
  AI_MESSAGES,
  AiBusyError,
  AiDisabledError,
  AiExhaustedError,
  AiOutputError,
  AiUnreachableError,
} from "@/lib/ai/errors";
import { fakeProvider } from "@/lib/ai/fake";
import { geminiProvider, setGeminiClientForTests, setGeminiRetryForTests } from "@/lib/ai/gemini";
import { quotaTracker } from "@/lib/ai/gemini-quota";
import { systemPrompt } from "@/lib/ai/prompts";
import type { AiTextStream, ToolDef } from "@/lib/ai/provider";
import { MAX_TOOL_ROUNDS, TOO_MANY_ROUNDS } from "@/lib/ai/tool-loop";

import { testDb } from "../../helpers/db";
import {
  apiError,
  FAKE_GEMINI_TOKENS,
  fakeGeminiClient,
  quotaError,
  type FakeGeminiReply,
} from "../../helpers/fake-gemini";
import { actAs, seedUser } from "../helpers";

// Spec 12: the Gemini adapter (lib/ai/gemini.ts). These tests pin what it sends to the SDK
// (responseJsonSchema, systemInstruction, functionDeclarations, functionResponse turns), how
// it maps errors and usage, and, through the routes with `AI_PROVIDER=gemini`, that features
// work unchanged on it.

const FAST = "gemini-test-fast";
const MAIN = "gemini-test-main";

function installSdk(...replies: FakeGeminiReply[]) {
  const fake = fakeGeminiClient(replies);
  setGeminiClientForTests(fake.client);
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

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "gemini");
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_MODEL_FAST", FAST);
  vi.stubEnv("GEMINI_MODEL_MAIN", MAIN);
  quotaTracker().reset();
  setGeminiRetryForTests({ retries: 2, baseMs: 1, maxMs: 2 });
});

afterEach(() => {
  setGeminiClientForTests(null);
  setGeminiRetryForTests(null);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("configuration (FR-12.1, FR-12.2, FR-12.10)", () => {
  test("AT-12.1 AI_PROVIDER=gemini → the Gemini adapter; off without a key; key without model → config error", async () => {
    expect(aiEnabled()).toBe(true);
    expect(getProvider()).toBe(geminiProvider);
    expect(aiModelLabel()).toBe("Gemini (cloud)");

    vi.stubEnv("GEMINI_API_KEY", "");
    expect(aiEnabled()).toBe(false);
    expect(() => getProvider()).toThrow(AiDisabledError);
    expect(aiModelLabel()).toBeNull();

    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL_MAIN", "");
    expect(() => aiEnabled()).toThrow(/GEMINI_MODEL_MAIN/);
    await expect(startAi()).rejects.toThrow(/GEMINI_MODEL_MAIN/);
  });

  test("GEMINI_MODEL_FAST falls back to GEMINI_MODEL_MAIN", async () => {
    vi.stubEnv("GEMINI_MODEL_FAST", "");
    const sdk = installSdk({ json: { ok: true } });
    await geminiProvider.json(jsonRequest);
    expect(sdk.calls[0]!.params.model).toBe(MAIN);
  });

  test("AT-12.6 AI_FALLBACK_PROVIDER=gemini behind Ollama", () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://localhost:11434");
    vi.stubEnv("OLLAMA_MODEL_MAIN", "some-model:8b");
    vi.stubEnv("AI_FALLBACK_PROVIDER", "gemini");

    expect(aiModelLabel()).toBe("some-model:8b (local, Ollama); Gemini (cloud) if Ollama is down");
    expect(getProvider().name).toBe("ollama");

    vi.stubEnv("GEMINI_API_KEY", "");
    expect(() => getProvider()).toThrow(/AI_FALLBACK_PROVIDER=gemini needs GEMINI_API_KEY/);
  });
});

describe("geminiProvider.json (FR-12.3)", () => {
  test("responseJsonSchema, temperature 0, systemInstruction, fast model", async () => {
    const sdk = installSdk({ json: { ok: true } });

    const result = await geminiProvider.json({ ...jsonRequest, maxTokens: 2048, effort: "low" });

    expect(result).toEqual({
      data: { ok: true },
      usage: {
        inputTokens: FAKE_GEMINI_TOKENS.input,
        outputTokens: FAKE_GEMINI_TOKENS.output,
        model: FAST,
      },
    });
    const { method, params } = sdk.calls[0]!;
    expect(method).toBe("generate");
    expect(params.model).toBe(FAST);
    expect(params.contents).toEqual([{ role: "user", parts: [{ text: "lunch 250" }] }]);
    expect(params.config).toMatchObject({
      systemInstruction: "Rules.\n\nToday is 2026-12-05.",
      responseMimeType: "application/json",
      responseJsonSchema: schema,
      temperature: 0,
      maxOutputTokens: 2048,
    });
    expect(params.config?.abortSignal).toBeInstanceOf(AbortSignal);
  });

  test("AT-12.3 non-JSON, cut-off or blocked → AiOutputError that carries the usage", async () => {
    installSdk(
      { text: "not json" },
      { text: '{"ok":', finishReason: "MAX_TOKENS" },
      { blocked: "SAFETY" },
    );
    for (let i = 0; i < 3; i++) {
      const error = await geminiProvider.json(jsonRequest).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiOutputError);
      expect((error as AiOutputError).usage?.model).toBe(FAST);
    }
  });

  test("AT-12.5 429 on the only model → AiExhaustedError; 503 after retries → AiBusyError; fetch failed after retries → AiUnreachableError; others pass through", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const boom = new ApiError({ message: "bad request", status: 400 });
    const sdk = installSdk(
      { error: quotaError({ model: FAST, window: "Minute" }) },
      { error: apiError(503) },
      { error: apiError(503) },
      { error: apiError(503) },
      { error: new TypeError("fetch failed") },
      { error: new TypeError("fetch failed") },
      { error: new TypeError("fetch failed") },
      { error: boom },
    );
    await expect(geminiProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiExhaustedError);
    quotaTracker().reset();
    await expect(geminiProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiBusyError);
    await expect(geminiProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiUnreachableError);
    await expect(geminiProvider.json(jsonRequest)).rejects.toBe(boom);
    expect(sdk.calls).toHaveLength(8);
  });

  test("a request the user stopped is not reported as a provider failure", async () => {
    const stopped = new DOMException("aborted", "AbortError");
    installSdk({ error: stopped });
    const controller = new AbortController();
    controller.abort();
    await expect(geminiProvider.json({ ...jsonRequest, signal: controller.signal })).rejects.toBe(
      stopped,
    );
  });
});

describe("geminiProvider.stream (FR-12.4)", () => {
  test("streams the answer text (not the thoughts), then resolves the usage", async () => {
    const sdk = installSdk({
      text: "**Food** is up 20% — ৳1,250 so far.",
      thought: "Let me compare months.",
    });

    const stream = geminiProvider.stream({
      tier: "main",
      system: systemPrompt("Rules."),
      messages: [
        { role: "user", content: "Analyse my month." },
        { role: "assistant", content: "Sure." },
        { role: "user", content: "Go." },
      ],
    });

    expect(await drain(stream)).toBe("**Food** is up 20% — ৳1,250 so far.");
    expect(await stream.usage()).toEqual({
      inputTokens: FAKE_GEMINI_TOKENS.input,
      outputTokens: FAKE_GEMINI_TOKENS.output,
      model: MAIN,
    });
    const { method, params } = sdk.calls[0]!;
    expect(method).toBe("stream");
    expect(params.model).toBe(MAIN);
    expect(params.config?.systemInstruction).toBe("Rules.");
    expect(params.contents).toEqual([
      { role: "user", parts: [{ text: "Analyse my month." }] },
      { role: "model", parts: [{ text: "Sure." }] },
      { role: "user", parts: [{ text: "Go." }] },
    ]);
  });

  test("a reader that stops early aborts the request", async () => {
    const sdk = installSdk({ text: "x".repeat(80) });
    const stream = geminiProvider.stream({
      tier: "main",
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "hi" }],
    });
    for await (const chunk of stream) {
      expect(chunk).toBe("x".repeat(8));
      break;
    }
    expect(sdk.calls[0]!.params.config?.abortSignal?.aborted).toBe(true);
  });
});

describe("geminiProvider.chatWithTools (FR-12.5)", () => {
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
    geminiProvider.chatWithTools({
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "food?" }],
      tools,
      maxRounds: MAX_TOOL_ROUNDS,
    });

  test("runs the tools, sends the model turn and functionResponse parts back, streams the answer", async () => {
    ran.length = 0;
    const sdk = installSdk(
      {
        functionCalls: [
          { name: "search_transactions", args: { category: "Food" }, id: "fc_1" },
          { name: "get_overview", args: {} },
          { name: "drop_tables", args: {} },
        ],
      },
      { text: "You spent ৳370." },
    );

    const stream = chat();

    expect(await drain(stream)).toBe("You spent ৳370.");
    expect(ran).toEqual([{ category: "Food" }]);
    expect(sdk.calls.map((c) => c.method)).toEqual(["stream", "stream"]);
    expect(sdk.calls[0]!.params.model).toBe(MAIN);
    expect(sdk.calls[0]!.params.config?.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: "search_transactions",
            description: "Search.",
            parametersJsonSchema: { type: "object", properties: {} },
          },
          {
            name: "get_overview",
            description: "Overview.",
            parametersJsonSchema: { type: "object", properties: {} },
          },
        ],
      },
    ]);
    expect(sdk.calls[0]!.params.contents).toHaveLength(1);

    const second = sdk.calls[1]!.params.contents as Content[];
    expect(second).toHaveLength(3);
    // The model's own parts go back unchanged, thought signatures included.
    expect(second[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: { name: "search_transactions", args: { category: "Food" }, id: "fc_1" },
          thoughtSignature: "sig",
        },
        { functionCall: { name: "get_overview", args: {} }, thoughtSignature: "sig" },
        { functionCall: { name: "drop_tables", args: {} }, thoughtSignature: "sig" },
      ],
    });
    expect(second[2]).toEqual({
      role: "user",
      parts: [
        {
          functionResponse: {
            id: "fc_1",
            name: "search_transactions",
            response: { output: '{"count":2}' },
          },
        },
        { functionResponse: { name: "get_overview", response: { error: "Unknown category" } } },
        {
          functionResponse: {
            name: "drop_tables",
            response: { error: 'Unknown tool "drop_tables"' },
          },
        },
      ],
    });
    expect(await stream.usage()).toEqual({
      inputTokens: FAKE_GEMINI_TOKENS.input * 2,
      outputTokens: FAKE_GEMINI_TOKENS.output * 2,
      model: MAIN,
    });
  });

  test(`stops after ${MAX_TOOL_ROUNDS} tool rounds`, async () => {
    const round: FakeGeminiReply = { functionCalls: [{ name: "get_overview", args: {} }] };
    const sdk = installSdk(...Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => round));

    expect(await drain(chat())).toBe(TOO_MANY_ROUNDS);
    expect(sdk.calls).toHaveLength(MAX_TOOL_ROUNDS + 1);
  });
});

describe("routes with AI_PROVIDER=gemini (BR-12.1)", () => {
  test("AT-12.2 quick add goes through the Gemini adapter and logs the Gemini model", async () => {
    const user = await seedUser("gem-qa");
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
    expect(sdk.calls[0]!.params.config?.responseJsonSchema).toBeDefined();
    expect(await testDb.aiRequest.findMany({ where: { userId: user.id } })).toMatchObject([
      { feature: "quick-add", model: FAST, inputTokens: 120, outputTokens: 30 },
    ]);
  });

  test("insights stream through the Gemini adapter", async () => {
    const user = await seedUser("gem-ins");
    actAs(user);
    installSdk({ text: "Food is your biggest category." });

    const res = await insightsPOST(
      new Request("http://localhost/api/ai/insights", { method: "POST" }),
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("Food is your biggest category.");
    expect(await testDb.aiRequest.findMany({ where: { userId: user.id } })).toMatchObject([
      { feature: "insights", model: MAIN },
    ]);
  });

  test("AT-12.4 chat runs search_transactions for the session user through the Gemini adapter", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T06:00:00Z"));
    const user = await seedUser("gem-chat");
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
      { functionCalls: [{ name: "search_transactions", args: { category: "Food" } }] },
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
    const turn = (sdk.calls[1]!.params.contents as Content[]).at(-1)!;
    const output = turn.parts![0]!.functionResponse!.response!.output as string;
    expect(JSON.parse(output)).toMatchObject({ count: 1, spending: 250 });
    expect(await testDb.aiRequest.findMany({ where: { userId: user.id } })).toMatchObject([
      { feature: "chat", model: MAIN, inputTokens: 240, outputTokens: 60 },
    ]);
  });
});

describe("model fallback (FR-12.11 – FR-12.16)", () => {
  const FB1 = "gemini-test-fb1";
  const FB2 = "gemini-test-fb2";
  const ok: FakeGeminiReply = { json: { ok: true } };
  const models = (sdk: ReturnType<typeof installSdk>) => sdk.calls.map((c) => c.params.model);
  const T = Date.parse("2026-12-13T10:00:00Z"); // 02:00 Pacific
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv("GEMINI_FALLBACK_MODELS", `${FB1}, ${FB2}`);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T);
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  test("without GEMINI_FALLBACK_MODELS only the tier's model is used (backward compatible)", async () => {
    vi.stubEnv("GEMINI_FALLBACK_MODELS", "");
    const sdk = installSdk({ error: quotaError({ model: FAST, window: "Minute" }) });
    await expect(geminiProvider.json(jsonRequest)).rejects.toBeInstanceOf(AiExhaustedError);
    expect(models(sdk)).toEqual([FAST]);
  });

  test("AT-12.8 a 429 on the primary switches to the next model; the benched one is skipped next time", async () => {
    const sdk = installSdk(
      { error: quotaError({ model: FAST, window: "Minute", retryDelay: "30s" }) },
      ok,
      ok,
    );

    const first = await geminiProvider.json(jsonRequest);
    const second = await geminiProvider.json(jsonRequest);

    expect(first.usage.model).toBe(FB1);
    expect(second.usage.model).toBe(FB1);
    expect(models(sdk)).toEqual([FAST, FB1, FB1]); // FAST not called again while benched
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`${FAST} skipped`)));
  });

  test("AT-12.9 a benched model is used again once its quota resets", async () => {
    const sdk = installSdk(
      { error: quotaError({ model: FAST, window: "Minute", retryDelay: "30s" }) },
      ok,
      ok,
      { error: quotaError({ model: FAST, window: "Day" }) },
      ok,
      ok,
      ok,
    );
    await geminiProvider.json(jsonRequest); // FAST 429 → FB1

    vi.setSystemTime(T + 30_000);
    expect((await geminiProvider.json(jsonRequest)).usage.model).toBe(FAST); // recovered

    // A daily 429 benches FAST until midnight Pacific (08:00 UTC in December).
    await geminiProvider.json(jsonRequest); // FAST 429 → FB1
    vi.setSystemTime(Date.parse("2026-12-14T07:59:00Z"));
    expect((await geminiProvider.json(jsonRequest)).usage.model).toBe(FB1);
    vi.setSystemTime(Date.parse("2026-12-14T08:00:00Z"));
    expect((await geminiProvider.json(jsonRequest)).usage.model).toBe(FAST);
    expect(models(sdk)).toEqual([FAST, FB1, FAST, FAST, FB1, FB1, FAST]);
  });

  test("AT-12.10 local RPM, TPM and RPD limits skip a model before Google refuses it", async () => {
    // RPM: 1 request/minute on FAST.
    vi.stubEnv("GEMINI_MODEL_LIMITS", `${FAST}=1/-/-`);
    let sdk = installSdk(ok, ok, ok);
    await geminiProvider.json(jsonRequest);
    await geminiProvider.json(jsonRequest);
    vi.setSystemTime(T + 60_000);
    await geminiProvider.json(jsonRequest);
    expect(models(sdk)).toEqual([FAST, FB1, FAST]);

    // TPM: one fake call uses 150 tokens.
    quotaTracker().reset();
    vi.stubEnv("GEMINI_MODEL_LIMITS", `${FAST}=-/100/-`);
    sdk = installSdk(ok, ok);
    await geminiProvider.json(jsonRequest);
    await geminiProvider.json(jsonRequest);
    expect(models(sdk)).toEqual([FAST, FB1]);

    // RPD: 2 requests/day on FAST, tracked separately from FB1's.
    quotaTracker().reset();
    vi.stubEnv("GEMINI_MODEL_LIMITS", `${FAST}=-/-/2,${FB1}=-/-/1`);
    sdk = installSdk(ok, ok, ok, ok);
    for (let i = 0; i < 4; i++) await geminiProvider.json(jsonRequest);
    expect(models(sdk)).toEqual([FAST, FAST, FB1, FB2]);
  });

  test("AT-12.11 temporary errors back off exponentially on the same model, then succeed", async () => {
    setGeminiRetryForTests({ retries: 2, baseMs: 20, maxMs: 1_000 });
    const sdk = installSdk({ error: apiError(503) }, { error: apiError(500) }, ok);

    const started = performance.now();
    const result = await geminiProvider.json(jsonRequest);

    expect(result.usage.model).toBe(FAST);
    expect(models(sdk)).toEqual([FAST, FAST, FAST]); // never switched
    // Delays with full jitter: 10–20 ms, then 20–40 ms.
    expect(performance.now() - started).toBeGreaterThanOrEqual(29);
  });

  test("AT-12.12 a bad key, a malformed request or any other error never switches model", async () => {
    for (const status of [400, 401, 403, 500]) {
      quotaTracker().reset();
      const replies: FakeGeminiReply[] =
        status === 500 ? [{ error: new Error("unexpected") }] : [{ error: apiError(status) }];
      const sdk = installSdk(...replies);
      const error = await geminiProvider.json(jsonRequest).catch((e: unknown) => e);
      expect(error).not.toBeInstanceOf(AiExhaustedError);
      expect(models(sdk)).toEqual([FAST]);
    }
    // …and does not bench the model.
    const sdk = installSdk(ok);
    await geminiProvider.json(jsonRequest);
    expect(models(sdk)).toEqual([FAST]);
  });

  test("a model id Google doesn't know (404) is skipped for the day", async () => {
    const sdk = installSdk({ error: apiError(404) }, ok, ok);
    await geminiProvider.json(jsonRequest);
    await geminiProvider.json(jsonRequest);
    expect(models(sdk)).toEqual([FAST, FB1, FB1]);
  });

  test("AT-12.13 a project-wide 429 stops at once: other models share that quota", async () => {
    const sdk = installSdk({
      error: quotaError({ window: "Minute", perModel: false, retryDelay: "40s" }),
    });

    const error = await geminiProvider.json(jsonRequest).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiExhaustedError);
    expect((error as AiExhaustedError).retryAt).toBe(T + 40_000);
    expect(models(sdk)).toEqual([FAST]);
    // Every model stays benched until then, without calling Google.
    await expect(geminiProvider.json({ ...jsonRequest, tier: "main" })).rejects.toBeInstanceOf(
      AiExhaustedError,
    );
    expect(sdk.calls).toHaveLength(1);
  });

  test("AT-12.14 every model exhausted → AiExhaustedError with the earliest reset; routes say 'busy'", async () => {
    const user = await seedUser("gem-exhausted");
    actAs(user);
    const sdk = installSdk(
      { error: quotaError({ model: FAST, window: "Minute", retryDelay: "50s" }) },
      { error: quotaError({ model: FB1, window: "Minute", retryDelay: "20s" }) },
      { error: quotaError({ model: FB2, window: "Day" }) },
    );

    const error = await geminiProvider.json(jsonRequest).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiExhaustedError);
    expect((error as AiExhaustedError).retryAt).toBe(T + 20_000);
    expect(models(sdk)).toEqual([FAST, FB1, FB2]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await quickAddPOST(
      new Request("http://localhost/api/ai/quick-add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "lunch 250" }),
      }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ message: AI_MESSAGES.busy });
    expect(sdk.calls).toHaveLength(3); // all still benched: no new calls
  });

  test("AT-12.15 every model exhausted → the provider fallback takes over; logged", async () => {
    vi.stubEnv("AI_FALLBACK_PROVIDER", "fake");
    installSdk(
      { error: quotaError({ model: FAST, window: "Day" }) },
      { error: quotaError({ model: FB1, window: "Day" }) },
      { error: quotaError({ model: FB2, window: "Day" }) },
    );
    fakeProvider.script({ json: { ok: true } }, { text: "From the fallback." });

    const provider = getProvider();
    expect(provider.name).toBe("gemini");
    expect(await provider.json(jsonRequest)).toMatchObject({
      data: { ok: true },
      usage: { model: "fake-fast" },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/gemini out of quota.*using fake/));

    // Streams fall back too (MAIN was never tried, but FB1/FB2 are benched; MAIN 429s now).
    setGeminiClientForTests(
      fakeGeminiClient([{ error: quotaError({ model: MAIN, window: "Day" }) }]).client,
    );
    const stream = provider.stream({
      tier: "main",
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "hi" }],
    });
    expect(await drain(stream)).toBe("From the fallback.");
    expect((await stream.usage()).model).toBe("fake-main");
  });

  test("never falls back to another provider on a non-quota error", async () => {
    vi.stubEnv("AI_FALLBACK_PROVIDER", "fake");
    installSdk({ error: apiError(400) });
    await expect(getProvider().json(jsonRequest)).rejects.toBeInstanceOf(ApiError);
    expect(fakeProvider.calls).toHaveLength(0);
  });

  test("AT-12.16 streaming switches model before the first chunk and logs the model that answered", async () => {
    const sdk = installSdk(
      { error: quotaError({ model: MAIN, window: "Minute" }) },
      { text: "From the fallback model." },
    );
    const stream = geminiProvider.stream({
      tier: "main",
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "hi" }],
    });

    expect(await drain(stream)).toBe("From the fallback model.");
    expect(models(sdk)).toEqual([MAIN, FB1]);
    expect(await stream.usage()).toEqual({
      inputTokens: FAKE_GEMINI_TOKENS.input,
      outputTokens: FAKE_GEMINI_TOKENS.output,
      model: FB1,
    });
  });

  test("chat: a 429 in a later tool round switches model; the history goes along", async () => {
    const tools: ToolDef[] = [
      {
        name: "get_overview",
        description: "Overview.",
        inputSchema: { type: "object", properties: {} },
        run: async () => ({ content: '{"spent":370}', isError: false }),
      },
    ];
    const sdk = installSdk(
      { functionCalls: [{ name: "get_overview", args: {} }] },
      { error: quotaError({ model: MAIN, window: "Minute" }) },
      { functionCalls: [{ name: "get_overview", args: {} }] },
      { text: "You spent ৳370." },
    );

    const stream = geminiProvider.chatWithTools({
      system: systemPrompt("Rules."),
      messages: [{ role: "user", content: "food?" }],
      tools,
      maxRounds: MAX_TOOL_ROUNDS,
    });

    expect(await drain(stream)).toBe("You spent ৳370.");
    // Round 2 moves to FB1; round 3 stays on FB1 (the model that answered last).
    expect(models(sdk)).toEqual([MAIN, MAIN, FB1, FB1]);
    expect((sdk.calls[2]!.params.contents as Content[]).map((c) => c.role)).toEqual([
      "user",
      "model",
      "user",
    ]);
    expect((await stream.usage()).model).toBe(FB1);
  });

  test("Settings names the provider fallback; bad settings are configuration errors", () => {
    vi.stubEnv("AI_FALLBACK_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    expect(aiModelLabel()).toBe("Gemini (cloud); Claude (cloud) if Gemini is out of quota");

    vi.stubEnv("AI_FALLBACK_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://localhost:11434");
    vi.stubEnv("OLLAMA_MODEL_MAIN", "qwen3.5:4b");
    expect(aiModelLabel()).toBe(
      "Gemini (cloud); qwen3.5:4b (local, Ollama) if Gemini is out of quota",
    );

    vi.stubEnv("AI_FALLBACK_PROVIDER", "gemini");
    expect(() => getProvider()).toThrow(/AI_FALLBACK_PROVIDER for gemini must be/);

    vi.stubEnv("AI_FALLBACK_PROVIDER", "");
    vi.stubEnv("GEMINI_MODEL_LIMITS", "gemini-3.8-flash=5/250000");
    expect(() => aiEnabled()).toThrow(/GEMINI_MODEL_LIMITS/);
  });
});
