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

import { AiBusyError, AiDisabledError, AiOutputError, AiUnreachableError } from "./errors";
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
// - 429 / 503 → `AiBusyError`; refused / timed out → `AiUnreachableError` (FR-12.7)
// Imports the SDK's `web` entry (plain fetch): its node entry pulls in node:fs, ws and
// google-auth-library, which break the edge compile of instrumentation.ts (same as ollama).
// Tests swap the SDK client with `setGeminiClientForTests`.

export const JSON_TIMEOUT_MS = 30_000;
export const STREAM_TIMEOUT_MS = 60_000;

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

let realClient: GoogleGenAI | undefined;
let testClient: GeminiClient | null = null;

function client(): GeminiClient {
  if (testClient) return testClient;
  if (!geminiConfigured()) throw new AiDisabledError();
  realClient ??= new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    // FR-12.7: at most two retries on 429 / 5xx, like the Claude SDK's `maxRetries: 2`.
    httpOptions: { retryOptions: { attempts: 3, maxDelay: 8 } },
  });
  return realClient;
}

/** Tests only: use `fake` instead of the real SDK client (`null` restores it). */
export function setGeminiClientForTests(fake: GeminiClient | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setGeminiClientForTests in production");
  }
  testClient = fake;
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

/** Why a reply can't be used (blocked or cut off), or `undefined` when it is fine. */
function unusable(response: GenerateContentResponse): string | undefined {
  const blocked = response.promptFeedback?.blockReason;
  if (blocked) return `prompt blocked (${blocked})`;
  const reason = response.candidates?.[0]?.finishReason;
  if (!reason || reason === FinishReason.STOP) return undefined;
  return `finishReason ${reason}`;
}

/** One streamed model call: text as it arrives, then every part and the final usage. */
function openStream(
  model: string,
  contents: Content[],
  cfg: (call: Call) => GenerateContentConfig,
  userSignal: AbortSignal | undefined,
) {
  const call = openCall(STREAM_TIMEOUT_MS, userSignal);
  const parts: Part[] = [];
  let last: GenerateContentResponse | undefined;

  async function* text(): AsyncGenerator<string> {
    let finished = false;
    try {
      const stream = await client().models.generateContentStream({
        model,
        contents,
        config: cfg(call),
      });
      for await (const chunk of stream) {
        last = chunk;
        const chunkParts = partsOf(chunk);
        parts.push(...chunkParts);
        const t = textOf(chunkParts);
        if (t) yield t;
      }
      finished = true;
    } catch (error) {
      throw mapError(error, call);
    } finally {
      if (!finished) call.stop(); // the reader stopped early: end the HTTP request too
    }
  }

  return {
    text: text(),
    /** After `text` is drained. Usage metadata is cumulative, so the last chunk has the total. */
    finish: () => ({ parts, usage: usageOf(last, model) }),
  };
}

export const geminiProvider: AiProvider = {
  name: "gemini",

  async json(opts: JsonRequest) {
    const model = geminiModels()[opts.tier];
    const call = openCall(JSON_TIMEOUT_MS, opts.signal);
    let response: GenerateContentResponse;
    try {
      response = await client().models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: opts.user }] }],
        config: {
          ...config(opts, call),
          temperature: 0,
          responseMimeType: "application/json",
          responseJsonSchema: opts.schema,
        },
      });
    } catch (error) {
      throw mapError(error, call);
    }
    const usage = usageOf(response, model);

    const problem = unusable(response);
    if (problem) throw new AiOutputError(problem, usage);
    try {
      return { data: JSON.parse(textOf(partsOf(response))) as unknown, usage };
    } catch {
      throw new AiOutputError("response is not JSON", usage);
    }
  },

  stream(opts: StreamRequest) {
    const model = geminiModels()[opts.tier];
    return textStream(model, async function* (track) {
      const round = openStream(
        model,
        contentsOf(opts.messages),
        (call) => config(opts, call),
        opts.signal,
      );
      yield* round.text;
      track(round.finish().usage);
    });
  },

  chatWithTools(opts: ToolChatRequest) {
    const model = geminiModels().main;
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

    return runToolLoop({
      model,
      tools: opts.tools,
      maxRounds: opts.maxRounds,
      signal: opts.signal,
      driver: {
        next() {
          const round = openStream(
            model,
            [...contents],
            (call) => ({ ...config(opts, call), tools }),
            opts.signal,
          );
          return {
            text: round.text,
            async finish() {
              const { parts, usage } = round.finish();
              lastParts = parts;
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
