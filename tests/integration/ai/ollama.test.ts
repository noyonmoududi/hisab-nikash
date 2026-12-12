import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as chatPOST } from "@/app/api/ai/chat/route";
import { POST as insightsPOST } from "@/app/api/ai/insights/route";
import { POST as quickAddPOST } from "@/app/api/ai/quick-add/route";
import { RECORD_ENTRIES_SCHEMA } from "@/features/ai/quick-add";
import { aiEnabled, aiModelLabel, getProvider, startAi } from "@/lib/ai";
import { AI_MESSAGES, AiDisabledError } from "@/lib/ai/errors";
import { fakeProvider } from "@/lib/ai/fake";
import {
  checkOllamaHealth,
  JSON_RULE,
  LOCAL_CHAT_MESSAGES,
  LOCAL_SEARCH_ROWS,
  resetOllamaHealth,
} from "@/lib/ai/ollama";
import { AiConfigError, checkOllamaUrl, ollamaConfig } from "@/lib/ai/ollama-config";

import { testDb } from "../../helpers/db";
import {
  chatReply,
  closedPortUrl,
  startFakeOllama,
  streamReply,
  type FakeOllama,
} from "../../helpers/fake-ollama";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 11 Ollama adapter; task T7.6. AT-11.2–AT-11.8 against a stand-in Ollama HTTP server
// (tests/helpers/fake-ollama.ts): the real `ollama` client, NDJSON streaming, tool loop, route
// handlers and database. Never a real model.

const FAST = "small-model:3b";
const MAIN = "big-model:14b";
const TODAY = "2026-12-05";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

let ollama: FakeOllama;
let user: SeededUser;

const entry = (over: Record<string, unknown>) => ({
  kind: "expense",
  amount: 0,
  category: null,
  date: TODAY,
  note: null,
  method: null,
  person: null,
  goal: null,
  ...over,
});

const TWO_ENTRIES = JSON.stringify({
  entries: [
    entry({ amount: 250, category: "Food", note: "Lunch" }),
    entry({ amount: 60, category: "Transport", method: "bKash", note: "Rickshaw" }),
  ],
});

function useOllama(env: Record<string, string> = {}) {
  vi.stubEnv("AI_PROVIDER", "ollama");
  vi.stubEnv("OLLAMA_BASE_URL", ollama.url);
  vi.stubEnv("OLLAMA_MODEL_FAST", FAST);
  vi.stubEnv("OLLAMA_MODEL_MAIN", MAIN);
  vi.stubEnv("OLLAMA_API_KEY", "");
  vi.stubEnv("OLLAMA_ALLOW_LAN", "");
  vi.stubEnv("AI_FALLBACK_PROVIDER", "");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

async function quickAdd(text: string) {
  const res = await quickAddPOST(
    new Request("http://localhost/api/ai/quick-add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const chat = (messages: { role: "user" | "assistant"; content: string }[]) =>
  chatPOST(
    new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    }),
  );

const insights = () =>
  insightsPOST(new Request("http://localhost/api/ai/insights", { method: "POST" }));

const aiRows = (feature: string) =>
  testDb.aiRequest.findMany({ where: { userId: user.id, feature } });

type SentMessage = { role: string; content: string; tool_name?: string };
const sentMessages = (n: number) => ollama.chats[n]!.body.messages as SentMessage[];

beforeAll(async () => {
  ollama = await startFakeOllama();
});

afterAll(async () => {
  await ollama.close();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); // only Date: Prisma and fetch still need real timers
  vi.setSystemTime(new Date(`${TODAY}T06:00:00Z`));
  ollama.script();
  ollama.pulled = [];
  resetOllamaHealth();
  useOllama();
  user = await seedUser("ollama");
  actAs(user);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetOllamaHealth();
});

describe("json() through quick add (FR-11.2, FR-11.3, FR-11.6)", () => {
  test("AT-11.2 mocked /api/chat returns format JSON: preview has 2 entries, AiRequest.model is ollama:<tag>", async () => {
    ollama.script(chatReply(TWO_ENTRIES, { prompt: 210, output: 45 }));

    const { status, body } = await quickAdd("lunch 250, rickshaw 60 bkash");

    expect(status).toBe(200);
    expect(body.entries).toHaveLength(2);
    expect((body.entries as unknown[])[1]).toMatchObject({ amount: 60, methodName: "bKash" });
    expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0); // preview only

    expect(ollama.chats).toHaveLength(1);
    const sent = ollama.chats[0]!.body;
    expect(sent).toMatchObject({
      model: FAST,
      stream: false,
      format: RECORD_ENTRIES_SCHEMA,
      keep_alive: "10m",
      think: false, // thinking models are far too slow on a CPU
      options: { temperature: 0, num_ctx: 16_384 },
    });
    const [system, userMsg] = sentMessages(0);
    expect(system).toMatchObject({ role: "system" });
    expect(system!.content).toContain("dhar dilam"); // same prompt + Banglish glossary as spec 08
    expect(system!.content.endsWith(JSON_RULE)).toBe(true);
    expect(userMsg).toEqual({ role: "user", content: "lunch 250, rickshaw 60 bkash" });
    expect(JSON.stringify(sent)).not.toContain(user.email!); // BR-11.1 / BR-8.3
    expect(ollama.chats[0]!.headers.authorization).toBeUndefined();

    const rows = await aiRows("quick-add");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: `ollama:${FAST}`, inputTokens: 210, outputTokens: 45 });
  });

  test("AT-11.3 invalid JSON twice: error message, nothing written, one retry", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    ollama.script(chatReply("Sure! Lunch was 250"), chatReply("{ not json"));

    const { status, body } = await quickAdd("lunch 250, rickshaw 60 bkash");

    expect(status).toBe(502);
    expect(body.message).toBe(AI_MESSAGES.failed);
    expect(ollama.chats).toHaveLength(2); // first try + exactly one retry
    const retry = sentMessages(1);
    expect(retry.slice(-2)).toEqual([
      { role: "assistant", content: "Sure! Lunch was 250" },
      { role: "user", content: expect.stringContaining("not valid JSON") },
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/retrying once/);
    expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0);
    // Both calls ran on the model, so they count: one row with the summed usage.
    const rows = await aiRows("quick-add");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ inputTokens: 400, outputTokens: 80 });
  });

  test("FR-11.3 JSON that fails the Zod schema is retried with the validation error, then works", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    ollama.script(chatReply(JSON.stringify({ items: [] })), chatReply(TWO_ENTRIES));

    const { status, body } = await quickAdd("lunch 250, rickshaw 60 bkash");

    expect(status).toBe(200);
    expect(body.entries).toHaveLength(2);
    expect(sentMessages(1).at(-1)!.content).toMatch(/entries/); // Zod's message names the field
  });

  test("FR-11.2 sends Authorization: Bearer OLLAMA_API_KEY when set", async () => {
    useOllama({ OLLAMA_API_KEY: "proxy-token" });
    ollama.script(chatReply(TWO_ENTRIES));

    await quickAdd("lunch 250");

    expect(ollama.chats[0]!.headers.authorization).toBe("Bearer proxy-token");
  });

  test("Ollama answering 503 (queue full) is 'busy', not 'didn't go through'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ollama.script({ status: 503, error: "server busy, please try again" });

    const { status, body } = await quickAdd("lunch 250");

    expect(status).toBe(503);
    expect(body.message).toBe(AI_MESSAGES.busy);
  });
});

describe("stream() and chatWithTools() (FR-11.4, FR-11.5)", () => {
  test("FR-11.4 insights stream the NDJSON chunks from the main model", async () => {
    ollama.script(
      streamReply(["- Food is ", "**৳1,200**", " so far."], { prompt: 300, output: 25 }),
    );

    const res = await insights();

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("- Food is **৳1,200** so far.");
    expect(ollama.chats[0]!.body).toMatchObject({ model: MAIN, stream: true, think: false });
    expect((await aiRows("insights"))[0]).toMatchObject({
      model: `ollama:${MAIN}`,
      inputTokens: 300,
      outputTokens: 25,
    });
  });

  test("AT-11.4 tool_calls for search_transactions: the tool runs for the session user, then the answer streams", async () => {
    const other = await seedUser("other");
    await testDb.expense.createMany({
      data: [
        {
          userId: user.id,
          amount: "250.00",
          date: day("2026-12-03"),
          categoryId: user.categories.Food!,
          note: "Biryani",
        },
        {
          userId: other.id,
          amount: "999.00",
          date: day("2026-12-03"),
          categoryId: other.categories.Food!,
          note: "Not yours",
        },
      ],
    });
    ollama.script(
      streamReply([], {
        toolCalls: [{ name: "search_transactions", arguments: { category: "Food", limit: 60 } }],
        prompt: 500,
        output: 30,
      }),
      streamReply(["You spent ", "**৳250** on food."], { prompt: 700, output: 15 }),
    );

    const res = await chat([{ role: "user", content: "How much did I spend on food?" }]);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("You spent **৳250** on food.");
    expect(ollama.chats).toHaveLength(2);
    // Thinking stays off on every round of the tool loop, not just the first.
    for (const sent of ollama.chats) expect(sent.body.think).toBe(false);

    // Tools go in Ollama's format, with the local 30-row cap.
    const tools = ollama.chats[0]!.body.tools as {
      type: string;
      function: { name: string; parameters: { properties: { limit?: { maximum: number } } } };
    }[];
    expect(tools.every((t) => t.type === "function")).toBe(true);
    const search = tools.find((t) => t.function.name === "search_transactions")!;
    expect(search.function.parameters.properties.limit!.maximum).toBe(LOCAL_SEARCH_ROWS);

    // Round 2 carries the assistant's tool call and the tool result: the session user's rows only.
    const round2 = sentMessages(1);
    const assistant = round2.at(-2) as SentMessage & { tool_calls?: unknown[] };
    expect(assistant.role).toBe("assistant");
    expect(assistant.tool_calls).toHaveLength(1);
    const toolMsg = round2.at(-1)!;
    expect(toolMsg).toMatchObject({ role: "tool", tool_name: "search_transactions" });
    expect(toolMsg.content).toContain("Biryani");
    expect(toolMsg.content).not.toContain("Not yours");

    const rows = await aiRows("chat");
    expect(rows).toHaveLength(1); // the whole turn is one request
    expect(rows[0]).toMatchObject({ model: `ollama:${MAIN}`, inputTokens: 1200, outputTokens: 45 });
  });

  test("local limit: only the last 10 chat messages go to the model", async () => {
    ollama.script(streamReply(["ok"]));
    const history = Array.from({ length: 15 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `message ${i}`,
    }));

    await (await chat(history)).text();

    const sent = sentMessages(0);
    expect(sent[0]!.role).toBe("system");
    expect(sent.slice(1)).toHaveLength(LOCAL_CHAT_MESSAGES - 1); // 10, minus a leading assistant
    expect(sent[1]).toEqual({ role: "user", content: "message 6" });
    expect(sent.at(-1)).toEqual({ role: "user", content: "message 14" });
  });
});

describe("fallback (FR-11.9)", () => {
  test("AT-11.5 Ollama unreachable, AI_FALLBACK_PROVIDER=fake: insights come from the fallback; switch logged", async () => {
    useOllama({ OLLAMA_BASE_URL: await closedPortUrl(), AI_FALLBACK_PROVIDER: "fake" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeProvider.script({ text: "- From the fallback." });

    const res = await insights();

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("- From the fallback.");
    expect(fakeProvider.calls).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/ollama unreachable.*using fake/));
    expect((await aiRows("insights"))[0]).toMatchObject({ model: "fake-main" });
  });

  test("quick add (json) falls back too", async () => {
    useOllama({ OLLAMA_BASE_URL: await closedPortUrl(), AI_FALLBACK_PROVIDER: "fake" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeProvider.script({ text: TWO_ENTRIES });

    const { status, body } = await quickAdd("lunch 250, rickshaw 60 bkash");

    expect(status).toBe(200);
    expect(body.entries).toHaveLength(2);
  });

  test("never falls back on invalid output", async () => {
    useOllama({ AI_FALLBACK_PROVIDER: "fake" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    ollama.script(chatReply("nope"), chatReply("still nope"));

    const { status } = await quickAdd("lunch 250");

    expect(status).toBe(502);
    expect(fakeProvider.repliesUsed).toBe(0);
  });

  test("without a fallback, unreachable Ollama is 'didn't go through'", async () => {
    useOllama({ OLLAMA_BASE_URL: await closedPortUrl() });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { status, body } = await quickAdd("lunch 250");

    expect(status).toBe(502);
    expect(body.message).toBe(AI_MESSAGES.failed);
  });
});

describe("OLLAMA_BASE_URL rules (BR-11.2)", () => {
  const LAN = "http://192.168.1.50:11434";
  const env = (over: Record<string, string>) => ({ NODE_ENV: "development", ...over });

  test("AT-11.6 LAN address: (a) refused without OLLAMA_ALLOW_LAN, (b) allowed with it in development, (c) refused in production", () => {
    expect(() => checkOllamaUrl(env({ OLLAMA_BASE_URL: LAN }))).toThrow(/OLLAMA_ALLOW_LAN=true/);
    expect(checkOllamaUrl(env({ OLLAMA_BASE_URL: LAN, OLLAMA_ALLOW_LAN: "true" }))).toBe(LAN);
    expect(() =>
      checkOllamaUrl({ NODE_ENV: "production", OLLAMA_BASE_URL: LAN, OLLAMA_ALLOW_LAN: "true" }),
    ).toThrow(/development only/);
  });

  test("AT-11.6 at server start: startAi() refuses (a) and (c), starts (b)", async () => {
    useOllama({ OLLAMA_BASE_URL: LAN });
    await expect(startAi()).rejects.toThrow(AiConfigError);

    useOllama({ OLLAMA_BASE_URL: LAN, OLLAMA_ALLOW_LAN: "true" });
    await expect(startAi()).resolves.toBeUndefined(); // NODE_ENV=test: no health check

    vi.stubEnv("NODE_ENV", "production");
    await expect(startAi()).rejects.toThrow(/development only/);
  });

  test("OLLAMA_NUM_CTX: default 16384, must be a sensible whole number", () => {
    const base = { OLLAMA_MODEL_MAIN: "m" };
    expect(ollamaConfig(base).numCtx).toBe(16_384);
    expect(ollamaConfig({ ...base, OLLAMA_NUM_CTX: "8192" }).numCtx).toBe(8192);
    expect(() => ollamaConfig({ ...base, OLLAMA_NUM_CTX: "lots" })).toThrow(/OLLAMA_NUM_CTX/);
  });

  test("AT-11.8 public IP over plain HTTP is refused, even with OLLAMA_ALLOW_LAN", () => {
    expect(() =>
      checkOllamaUrl(env({ OLLAMA_BASE_URL: "http://8.8.8.8:11434", OLLAMA_ALLOW_LAN: "true" })),
    ).toThrow(/public or unknown host/);
  });

  test("localhost is always fine; other hosts need HTTPS + OLLAMA_API_KEY", () => {
    expect(checkOllamaUrl({ NODE_ENV: "production" })).toBe("http://localhost:11434");
    expect(checkOllamaUrl({ OLLAMA_BASE_URL: "http://127.0.0.1:11434/" })).toBe(
      "http://127.0.0.1:11434",
    );
    expect(() => checkOllamaUrl({ OLLAMA_BASE_URL: "https://ollama.example.com" })).toThrow(
      /OLLAMA_API_KEY/,
    );
    expect(
      checkOllamaUrl({ OLLAMA_BASE_URL: "https://ollama.example.com", OLLAMA_API_KEY: "k" }),
    ).toBe("https://ollama.example.com");
    // 172.32.x is outside the private 172.16/12 range.
    expect(() =>
      checkOllamaUrl(env({ OLLAMA_BASE_URL: "http://172.32.0.1:11434", OLLAMA_ALLOW_LAN: "true" })),
    ).toThrow(/public or unknown host/);
    expect(() => checkOllamaUrl({ OLLAMA_BASE_URL: "ftp://localhost" })).toThrow(/http/);
  });

  test("a refused URL makes every AI entry point fail loudly, not silently", () => {
    useOllama({ OLLAMA_BASE_URL: "http://8.8.8.8:11434" });
    expect(() => aiEnabled()).toThrow(AiConfigError);
    expect(() => getProvider()).toThrow(AiConfigError);
  });
});

describe("health check (FR-11.8) and Settings line (FR-11.10)", () => {
  test("AT-11.7 configured model not pulled: AI hidden, log says which model to pull", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    ollama.pulled = ["small-model:3b", "other:7b"];

    const health = await checkOllamaHealth();

    expect(health).toEqual({ state: "missing", models: [MAIN] });
    expect(error.mock.calls[0]![0]).toContain(`Run: ollama pull ${MAIN}`);
    expect(error.mock.calls[0]![0]).not.toContain(`pull ${FAST}`);
    expect(aiEnabled()).toBe(false);
    expect(aiModelLabel()).toBeNull();
    expect(() => getProvider()).toThrow(AiDisabledError);
    expect((await quickAdd("lunch 250")).status).toBe(404);
  });

  test("all models pulled ('qwen3' matches 'qwen3:latest'): AI on", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    useOllama({ OLLAMA_MODEL_FAST: "qwen3", OLLAMA_MODEL_MAIN: MAIN });
    ollama.pulled = ["qwen3:latest", MAIN];

    expect(await checkOllamaHealth()).toEqual({ state: "ok" });
    expect(aiEnabled()).toBe(true);
  });

  test("Ollama down at start: AI off, unless a fallback can take over", async () => {
    useOllama({ OLLAMA_BASE_URL: await closedPortUrl() });
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await checkOllamaHealth()).state).toBe("unreachable");
    expect(aiEnabled()).toBe(false);

    vi.stubEnv("AI_FALLBACK_PROVIDER", "fake");
    expect(aiEnabled()).toBe(true);
  });

  test("FR-11.10 the Settings line names where AI requests go", () => {
    expect(aiModelLabel()).toBe(`${MAIN} (local, Ollama)`);

    vi.stubEnv("AI_FALLBACK_PROVIDER", "fake");
    expect(aiModelLabel()).toBe(`${MAIN} (local, Ollama); test model if Ollama is down`);

    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    expect(aiModelLabel()).toBe("Claude (cloud)");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(aiModelLabel()).toBeNull();
  });
});
