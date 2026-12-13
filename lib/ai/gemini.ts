import "server-only";

import {
  ApiError,
  FinishReason,
  GoogleGenAI,
  type Content,
  type GenerateContentConfig,
  type GenerateContentResponse,
  type Part,
} from "@google/genai/web";

import {
  AiBusyError,
  AiDisabledError,
  AiExhaustedError,
  AiOutputError,
  AiUnreachableError,
} from "./errors";
import { configuredLimits, parseModelList, quotaTracker, readQuotaError } from "./gemini-quota";
import { AiConfigError } from "./ollama-config";
import {
  systemText,
  type AiProvider,
  type AiTier,
  type AiUsage,
  type ChatMessage,
  type JsonRequest,
  type StreamRequest,
  type ToolChatRequest,
} from "./provider";
import { runToolLoop, textStream, type ToolCall } from "./tool-loop";

// Spec 12: the Google Gemini adapter, and the only file that imports `@google/genai`.
// - json: `responseMimeType: application/json` + `responseJsonSchema`, temperature 0 (FR-12.3)
// - stream / chatWithTools: `generateContentStream`, with the shared tool loop (FR-12.4, 12.5)
// - model fallback (FR-12.11–12.16): each call tries the tier's model, then
//   `GEMINI_FALLBACK_MODELS` in order, skipping models the quota tracker (gemini-quota.ts) says
//   are full. A 429 benches the model and moves on; 5xx and network errors back off and retry
//   the same model; anything else fails at once. No model left → `AiExhaustedError`, which the
//   optional provider fallback takes over (FR-11.9).
// Imports the SDK's `web` entry (plain fetch): its node entry pulls in node:fs, ws and
// google-auth-library, which break the edge compile of instrumentation.ts (same as ollama).
// Tests swap the SDK client with `setGeminiClientForTests`.

export const JSON_TIMEOUT_MS = 30_000;
export const STREAM_TIMEOUT_MS = 60_000;

/** FR-12.13: backoff for temporary errors (5xx, network), per model. */
export type RetryPolicy = { retries: number; baseMs: number; maxMs: number };
export const DEFAULT_RETRY: RetryPolicy = { retries: 2, baseMs: 500, maxMs: 4_000 };

/** The part of the SDK client the adapter uses; the test fake implements the same surface. */
export type GeminiClient = {
  models: Pick<GoogleGenAI["models"], "generateContent" | "generateContentStream">;
};

/** BR-8.5: the Gemini provider is usable only when the API key is set (FR-12.2). */
export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** `GEMINI_MODEL_MAIN` is required; `GEMINI_MODEL_FAST` falls back to it. */
export function geminiModels(): Record<AiTier, string> {
  const main = process.env.GEMINI_MODEL_MAIN?.trim();
  if (!main) throw new AiConfigError("GEMINI_MODEL_MAIN must name a Gemini model id");
  return { fast: process.env.GEMINI_MODEL_FAST?.trim() || main, main };
}

/** FR-12.11: the tier's model first, then `GEMINI_FALLBACK_MODELS` in order, no repeats. */
export function geminiModelChain(tier: AiTier): string[] {
  const chain = [geminiModels()[tier], ...parseModelList(process.env.GEMINI_FALLBACK_MODELS)];
  return [...new Set(chain)];
}

/** Every Gemini setting; throws `AiConfigError` for a bad one (checked at server start). */
export function checkGeminiConfig(): void {
  geminiModels();
  configuredLimits();
}

let realClient: GoogleGenAI | undefined;
let testClient: GeminiClient | null = null;
let retryPolicy = DEFAULT_RETRY;

function client(): GeminiClient {
  if (testClient) return testClient;
  if (!geminiConfigured()) throw new AiDisabledError();
  // No SDK retries: a 429 must switch model, and 5xx backoff is ours (FR-12.13).
  realClient ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return realClient;
}

/** Tests only: use `fake` instead of the real SDK client (`null` restores it). */
export function setGeminiClientForTests(fake: GeminiClient | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setGeminiClientForTests in production");
  }
  testClient = fake;
}

/** Tests only: a faster backoff (`null` restores the default). */
export function setGeminiRetryForTests(policy: RetryPolicy | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setGeminiRetryForTests in production");
  }
  retryPolicy = policy ?? DEFAULT_RETRY;
}

// ---------------------------------------------------------------------------------------------
// One call: its own timeout, the caller's AbortSignal, and a way to stop it early (FR-12.8).

type Call = {
  signal: AbortSignal;
  stop: () => void;
  timedOut: () => boolean;
  userSignal?: AbortSignal;
  timeoutMs: number;
};

function openCall(timeoutMs: number, userSignal?: AbortSignal): Call {
  const timeout = AbortSignal.timeout(timeoutMs);
  const stopper = new AbortController();
  const signals = [timeout, stopper.signal, ...(userSignal ? [userSignal] : [])];
  return {
    signal: AbortSignal.any(signals),
    stop: () => stopper.abort(),
    timedOut: () => timeout.aborted && !userSignal?.aborted,
    userSignal,
    timeoutMs,
  };
}

/** `fetch failed` (refused, unknown host, unreachable network) from Node's fetch. */
function isConnectionError(error: unknown): boolean {
  return error instanceof TypeError && error.message === "fetch failed";
}

function mapError(error: unknown, call: Call): unknown {
  if (call.userSignal?.aborted) return error; // the user stopped it: not a provider failure
  if (call.timedOut()) {
    return new AiUnreachableError(`Gemini did not answer within ${call.timeoutMs / 1000} s`, {
      cause: error,
    });
  }
  if (isConnectionError(error)) {
    return new AiUnreachableError("Gemini is not reachable", { cause: error });
  }
  if (error instanceof ApiError && (error.status === 429 || error.status === 503)) {
    return new AiBusyError({ cause: error });
  }
  return error;
}

// ---------------------------------------------------------------------------------------------
// Model fallback (FR-12.11–FR-12.16).

/** What to do after a failed call. */
type Outcome = "stop" | "switch" | "missing" | "retry" | "fail";

function outcomeOf(error: unknown, call: Call): Outcome {
  if (call.userSignal?.aborted) return "stop";
  if (call.timedOut()) return "fail"; // already waited the full timeout: unreachable
  if (isConnectionError(error)) return "retry";
  if (!(error instanceof ApiError)) return "fail";
  if (error.status === 429) return "switch";
  if (error.status === 404) return "missing"; // the model id doesn't exist (any more)
  if ([500, 502, 503, 504].includes(error.status)) return "retry";
  return "fail"; // 400 malformed, 401/403 bad key, …: another model won't help (FR-12.14)
}

/** Exponential backoff with full jitter. */
function backoffMs(attempt: number): number {
  const cap = Math.min(retryPolicy.maxMs, retryPolicy.baseMs * 2 ** attempt);
  return Math.round(cap / 2 + (Math.random() * cap) / 2);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** A 404 for a model id: skip it for the rest of the quota day. */
const missingModel = {
  scope: "model",
  window: "day",
  noAccess: true,
  detail: "model not found",
} as const;

function logSkip(model: string, why: string) {
  console.warn(`AI: Gemini ${model} skipped (${why})`);
}

type Answered<T> = { model: string; call: Call; value: T };
/** A model that couldn't take the call: free again at `until`; `project` = all models are out. */
type Benched = { until: number; project?: string };

/**
 * One model: `send`, backing off and retrying on temporary errors (FR-12.13). Benches the model
 * on a 429 or 404 (FR-12.12); throws any other failure (FR-12.14).
 */
async function tryModel<T>(
  model: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  send: (model: string, call: Call) => Promise<T>,
): Promise<Answered<T> | Benched> {
  const tracker = quotaTracker();
  for (let attempt = 0; ; attempt++) {
    const call = openCall(timeoutMs, signal);
    try {
      const value = await send(model, call);
      tracker.recordRequest(model);
      return { model, call, value };
    } catch (error) {
      const outcome = outcomeOf(error, call);
      if (outcome === "switch") {
        const hit = readQuotaError(error as ApiError)!;
        const until = tracker.benchFromError(model, hit);
        const project = hit.scope === "project" ? hit.detail : undefined;
        logSkip(model, project ? `project limit: ${project}` : hit.detail);
        return { until, project };
      }
      if (outcome === "missing") {
        logSkip(model, "model not found");
        return { until: tracker.benchFromError(model, missingModel) };
      }
      if (outcome !== "retry" || attempt >= retryPolicy.retries) throw mapError(error, call);
      if (!(error instanceof TypeError)) tracker.recordRequest(model); // it reached Google
      await sleep(backoffMs(attempt), signal);
    }
  }
}

/**
 * Runs `send` on the first model of `chain` that is free, moving on when a model is out of
 * quota (FR-12.11). Returns the model that answered and the call (for the stream that
 * follows). No model left → `AiExhaustedError` (FR-12.15).
 */
async function withModels<T>(
  chain: string[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
  send: (model: string, call: Call) => Promise<T>,
): Promise<Answered<T>> {
  const tracker = quotaTracker();
  let retryAt: number | undefined;
  const earliest = (until: number) => (retryAt = Math.min(retryAt ?? until, until));

  for (const model of chain) {
    const free = tracker.check(model);
    if (!free.ok) {
      earliest(free.until);
      continue;
    }
    // Models are tried one after another, never in parallel: each try spends quota.
    const result = await tryModel(model, timeoutMs, signal, send);
    if ("value" in result) return result;
    earliest(result.until);
    if (result.project) {
      throw new AiExhaustedError(`Gemini project quota used up (${result.project})`, retryAt);
    }
  }
  throw new AiExhaustedError(`All Gemini models are rate limited (${chain.join(", ")})`, retryAt);
}

// ---------------------------------------------------------------------------------------------
// Request and response shapes.

function contentsOf(messages: ChatMessage[]): Content[] {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

function config(
  opts: { system: JsonRequest["system"]; maxTokens?: number },
  call: Call,
): GenerateContentConfig {
  return {
    systemInstruction: systemText(opts.system),
    ...(opts.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}),
    abortSignal: call.signal,
  };
}

function partsOf(response: GenerateContentResponse): Part[] {
  return response.candidates?.[0]?.content?.parts ?? [];
}

/** Answer text only: thought summaries are not part of the reply. */
function textOf(parts: Part[]): string {
  return parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("");
}

/** FR-12.6: thinking is billed as output, so it counts as output tokens. */
function usageOf(response: GenerateContentResponse | undefined, model: string): AiUsage {
  const u = response?.usageMetadata;
  return {
    inputTokens: u?.promptTokenCount ?? 0,
    outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    model,
  };
}

/** FR-12.12: a call's tokens count towards the model's tokens per minute. */
function recordTokens(usage: AiUsage) {
  quotaTracker().recordTokens(usage.model, usage.inputTokens + usage.outputTokens);
}

/** Why a reply can't be used (blocked or cut off), or `undefined` when it is fine. */
function unusable(response: GenerateContentResponse): string | undefined {
  const blocked = response.promptFeedback?.blockReason;
  if (blocked) return `prompt blocked (${blocked})`;
  const reason = response.candidates?.[0]?.finishReason;
  if (!reason || reason === FinishReason.STOP) return undefined;
  return `finishReason ${reason}`;
}

/**
 * One streamed model call on the first free model of `chain`: text as it arrives, then every
 * part, the usage and the model that answered. A model switch can only happen before the
 * first chunk (a 429 comes back when the request opens).
 */
function openStream(
  chain: string[],
  contents: Content[],
  cfg: (call: Call) => GenerateContentConfig,
  userSignal: AbortSignal | undefined,
) {
  const parts: Part[] = [];
  let model = chain[0]!;
  let last: GenerateContentResponse | undefined;

  async function* text(): AsyncGenerator<string> {
    const opened = await withModels(chain, STREAM_TIMEOUT_MS, userSignal, (m, call) =>
      client().models.generateContentStream({ model: m, contents, config: cfg(call) }),
    );
    model = opened.model;
    let finished = false;
    try {
      for await (const chunk of opened.value) {
        last = chunk;
        const chunkParts = partsOf(chunk);
        parts.push(...chunkParts);
        const t = textOf(chunkParts);
        if (t) yield t;
      }
      finished = true;
    } catch (error) {
      throw mapError(error, opened.call);
    } finally {
      if (!finished) opened.call.stop(); // the reader stopped early: end the HTTP request too
      if (last) recordTokens(usageOf(last, model));
    }
  }

  return {
    text: text(),
    /** After `text` is drained. Usage metadata is cumulative, so the last chunk has the total. */
    finish: () => ({ parts, usage: usageOf(last, model), model }),
  };
}

export const geminiProvider: AiProvider = {
  name: "gemini",

  async json(opts: JsonRequest) {
    const { model, value: response } = await withModels(
      geminiModelChain(opts.tier),
      JSON_TIMEOUT_MS,
      opts.signal,
      (m, call) =>
        client().models.generateContent({
          model: m,
          contents: [{ role: "user", parts: [{ text: opts.user }] }],
          config: {
            ...config(opts, call),
            temperature: 0,
            responseMimeType: "application/json",
            responseJsonSchema: opts.schema,
          },
        }),
    );
    const usage = usageOf(response, model);
    recordTokens(usage);

    const problem = unusable(response);
    if (problem) throw new AiOutputError(problem, usage);
    try {
      return { data: JSON.parse(textOf(partsOf(response))) as unknown, usage };
    } catch {
      throw new AiOutputError("response is not JSON", usage);
    }
  },

  stream(opts: StreamRequest) {
    const chain = geminiModelChain(opts.tier);
    return textStream(chain[0]!, async function* (track) {
      const round = openStream(
        chain,
        contentsOf(opts.messages),
        (call) => config(opts, call),
        opts.signal,
      );
      yield* round.text;
      track(round.finish().usage);
    });
  },

  chatWithTools(opts: ToolChatRequest) {
    const chain = geminiModelChain("main");
    const tools = [
      {
        functionDeclarations: opts.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parametersJsonSchema: t.inputSchema,
        })),
      },
    ];
    const contents = contentsOf(opts.messages);
    let lastParts: Part[] = [];
    /** The model's own call ids (optional in Gemini), by tool-call index. */
    let lastIds: (string | undefined)[] = [];
    /** Later rounds prefer the model that answered the last one (its thought signatures). */
    let lastModel: string | undefined;

    return runToolLoop({
      model: chain[0]!,
      tools: opts.tools,
      maxRounds: opts.maxRounds,
      signal: opts.signal,
      driver: {
        next() {
          const order = lastModel ? [lastModel, ...chain.filter((m) => m !== lastModel)] : chain;
          const round = openStream(
            order,
            [...contents],
            (call) => ({ ...config(opts, call), tools }),
            opts.signal,
          );
          return {
            text: round.text,
            async finish() {
              const { parts, usage, model } = round.finish();
              lastParts = parts;
              lastModel = model;
              const calls = parts.flatMap((p) => (p.functionCall?.name ? [p.functionCall] : []));
              lastIds = calls.map((c) => c.id);
              const toolCalls: ToolCall[] = calls.map((c, i) => ({
                id: c.id ?? `call_${i}`,
                name: c.name!,
                input: c.args ?? {},
              }));
              return { usage, toolCalls };
            },
          };
        },
        addResults(calls, results) {
          // The model's own parts go back unchanged: they may carry thought signatures.
          contents.push({ role: "model", parts: lastParts });
          contents.push({
            role: "user",
            parts: calls.map((c, i) => ({
              functionResponse: {
                ...(lastIds[i] ? { id: lastIds[i] } : {}),
                name: c.name,
                response: results[i]!.isError
                  ? { error: results[i]!.content }
                  : { output: results[i]!.content },
              },
            })),
          });
        },
      },
    });
  },
};
