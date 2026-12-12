import "server-only";

import {
  Ollama,
  type AbortableAsyncIterator,
  type ChatResponse,
  type Message,
  type Tool,
} from "ollama/browser";

import { AiBusyError, AiOutputError, AiUnreachableError } from "./errors";
import { ollamaConfig, type OllamaConfig } from "./ollama-config";
import {
  addUsage,
  systemText,
  type AiProvider,
  type AiUsage,
  type ChatMessage,
  type JsonRequest,
  type StreamRequest,
  type ToolChatRequest,
  type ToolDef,
} from "./provider";
import { runToolLoop, textStream, type ToolCall } from "./tool-loop";

// Spec 11 Ollama adapter (FR-11.2–FR-11.8), using the official `ollama` client against
// `${OLLAMA_BASE_URL}/api/chat`, from the server only:
// - json: the JSON Schema goes in `format`, `stream: false`, temperature 0; unusable JSON
//   (not JSON, or the caller's Zod check fails) is retried once with the problem appended (FR-11.3)
// - stream / chatWithTools: NDJSON streaming; the tool loop is the shared `runToolLoop`
// - local-model limits: the last 10 chat messages, at most 30 search rows
// - connection refused / timeout → `AiUnreachableError` (the fallback's trigger, FR-11.9)
// - `checkOllamaHealth()`: `/api/tags` at dev start; missing models turn AI off (FR-11.8)

export const JSON_TIMEOUT_MS = 60_000;
export const STREAM_TIMEOUT_MS = 120_000;
export const HEALTH_TIMEOUT_MS = 5_000;

/** Spec 11 Prompt adjustments: smaller context than spec 08's 20 messages / 60 rows. */
export const LOCAL_CHAT_MESSAGES = 10;
export const LOCAL_SEARCH_ROWS = 30;

export const JSON_RULE = "Reply only with JSON that matches the schema.";

/** `ollama:<tag>`, the `AiRequest.model` value (FR-11.6). */
export const ollamaModel = (tag: string) => `ollama:${tag}`;

// ---------------------------------------------------------------------------------------------
// HTTP: one client per call, so each call gets its own timeout and AbortSignal (FR-11.7).

type Call = { client: Ollama; timedOut: () => boolean; signal?: AbortSignal; timeoutMs: number };

function openCall(cfg: OllamaConfig, timeoutMs: number, signal?: AbortSignal): Call {
  const timeout = AbortSignal.timeout(timeoutMs);
  const callSignal = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const client = new Ollama({
    host: cfg.baseUrl,
    headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : undefined,
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        signal: init?.signal ? AbortSignal.any([init.signal, callSignal]) : callSignal,
      }),
  });
  return { client, timedOut: () => timeout.aborted && !signal?.aborted, signal, timeoutMs };
}

/** `fetch failed` (refused, unknown host, unreachable network) from Node's fetch. */
function isConnectionError(error: unknown): boolean {
  return error instanceof TypeError && error.message === "fetch failed";
}

function mapError(error: unknown, call: Call, cfg: OllamaConfig): unknown {
  if (call.signal?.aborted) return error; // the user stopped it: not a provider failure
  if (call.timedOut()) {
    return new AiUnreachableError(
      `Ollama at ${cfg.baseUrl} did not answer within ${call.timeoutMs / 1000} s`,
      { cause: error },
    );
  }
  if (isConnectionError(error)) {
    return new AiUnreachableError(`Ollama at ${cfg.baseUrl} is not reachable`, { cause: error });
  }
  const status = (error as { status_code?: unknown } | null)?.status_code;
  if (status === 429 || status === 503) return new AiBusyError({ cause: error });
  return error;
}

function usageOf(r: Partial<ChatResponse> | undefined, tag: string): AiUsage {
  return {
    inputTokens: r?.prompt_eval_count ?? 0,
    outputTokens: r?.eval_count ?? 0,
    model: ollamaModel(tag),
  };
}

const emptyUsage = (tag: string): AiUsage => usageOf(undefined, tag);

/**
 * Thinking is always off on every `/api/chat` call (each call sets `think: THINK` itself):
 * thinking models (qwen3, qwen3.5…) otherwise reason at length before answering, which on a
 * CPU took over 2 minutes for one quick add instead of ~5 s.
 */
const THINK = false;

/**
 * Settings sent with every call:
 * - `num_ctx`: Ollama's default context is 4096 tokens and it silently cuts longer prompts
 */
function options(cfg: OllamaConfig, maxTokens: number | undefined, temperature?: number) {
  return {
    keep_alive: cfg.keepAlive,
    options: {
      num_ctx: cfg.numCtx,
      ...(maxTokens ? { num_predict: maxTokens } : {}),
      ...(temperature === undefined ? {} : { temperature }),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Local-model limits (spec 11 Prompt adjustments).

/** The last 10 messages, starting with the user's. */
export function localWindow(messages: ChatMessage[]): ChatMessage[] {
  const window = messages.slice(-LOCAL_CHAT_MESSAGES);
  while (window.length && window[0]!.role !== "user") window.shift();
  return window;
}

/** `search_transactions` returns at most 30 rows: the schema says so and the input is capped. */
export function localTools(tools: ToolDef[]): ToolDef[] {
  return tools.map((tool) => {
    if (tool.name !== "search_transactions") return tool;
    const schema = structuredClone(tool.inputSchema) as {
      properties?: Record<string, Record<string, unknown>>;
    };
    if (schema.properties?.limit) schema.properties.limit.maximum = LOCAL_SEARCH_ROWS;
    return {
      ...tool,
      inputSchema: schema,
      run: (input: unknown) => {
        if (input && typeof input === "object" && !Array.isArray(input)) {
          const limit = (input as { limit?: unknown }).limit;
          if (typeof limit === "number" && limit > LOCAL_SEARCH_ROWS) {
            return tool.run({ ...input, limit: LOCAL_SEARCH_ROWS });
          }
        }
        return tool.run(input);
      },
    };
  });
}

function chatMessages(system: string, messages: ChatMessage[]): Message[] {
  return [{ role: "system", content: system }, ...localWindow(messages)];
}

/** Tool arguments arrive as an object; some models send a JSON string instead. */
function toolInput(args: unknown): unknown {
  if (typeof args !== "string") return args ?? {};
  try {
    return JSON.parse(args) as unknown;
  } catch {
    return args;
  }
}

// ---------------------------------------------------------------------------------------------
// Streaming: one `/api/chat` call with `stream: true`, read as NDJSON (FR-11.4).

type StreamedReply = { message: Message; usage: AiUsage };

/**
 * Yields the reply's text; `done` gets the whole message (text + tool calls) and usage.
 * Aborts the request if the reader stops early.
 */
async function* streamChat(
  cfg: OllamaConfig,
  tag: string,
  body: { messages: Message[]; tools?: Tool[]; maxTokens?: number },
  signal: AbortSignal | undefined,
  done: (reply: StreamedReply) => void,
): AsyncGenerator<string> {
  const call = openCall(cfg, STREAM_TIMEOUT_MS, signal);
  const message: Message = { role: "assistant", content: "" };
  let usage = emptyUsage(tag);
  let finished = false;
  let parts: AbortableAsyncIterator<ChatResponse>;
  try {
    parts = await call.client.chat({
      model: tag,
      stream: true,
      think: THINK,
      messages: body.messages,
      ...(body.tools?.length ? { tools: body.tools } : {}),
      ...options(cfg, body.maxTokens),
    });
  } catch (error) {
    throw mapError(error, call, cfg);
  }
  try {
    for await (const part of parts) {
      const text = part.message?.content ?? "";
      if (part.message?.tool_calls?.length) {
        message.tool_calls = [...(message.tool_calls ?? []), ...part.message.tool_calls];
      }
      if (text) {
        message.content += text;
        yield text;
      }
      if (part.done) {
        usage = usageOf(part, tag);
        break;
      }
    }
    finished = true;
  } catch (error) {
    throw mapError(error, call, cfg);
  } finally {
    if (!finished) parts.abort();
    done({ message, usage });
  }
}

// ---------------------------------------------------------------------------------------------

export const ollamaProvider: AiProvider = {
  name: "ollama",

  async json(opts: JsonRequest) {
    const cfg = ollamaConfig();
    const tag = cfg.models[opts.tier];
    const messages: Message[] = [
      { role: "system", content: `${systemText(opts.system)}\n\n${JSON_RULE}` },
      { role: "user", content: opts.user },
    ];
    let usage = emptyUsage(tag);

    for (let attempt = 0; ; attempt++) {
      const call = openCall(cfg, JSON_TIMEOUT_MS, opts.signal);
      let reply: ChatResponse;
      try {
        reply = await call.client.chat({
          model: tag,
          stream: false,
          think: THINK,
          format: opts.schema,
          messages,
          ...options(cfg, opts.maxTokens, 0),
        });
      } catch (error) {
        throw mapError(error, call, cfg);
      }
      usage = addUsage(usage, usageOf(reply, tag));

      const content = reply.message?.content ?? "";
      let data: unknown;
      let problem: string | undefined;
      try {
        data = JSON.parse(content) as unknown;
        problem = opts.check?.(data);
      } catch {
        problem = "the reply is not valid JSON";
      }
      if (!problem) return { data, usage };
      if (attempt >= 1) throw new AiOutputError(`invalid output after a retry: ${problem}`, usage);

      console.warn(`Ollama ${tag}: unusable ${opts.name} output, retrying once (${problem})`);
      messages.push(
        { role: "assistant", content },
        {
          role: "user",
          content: `That reply can't be used: ${problem.slice(0, 1000)}\n${JSON_RULE}`,
        },
      );
    }
  },

  stream(opts: StreamRequest) {
    const cfg = ollamaConfig();
    const tag = cfg.models[opts.tier];
    return textStream(ollamaModel(tag), async function* (track) {
      yield* streamChat(
        cfg,
        tag,
        {
          messages: chatMessages(systemText(opts.system), opts.messages),
          maxTokens: opts.maxTokens,
        },
        opts.signal,
        (reply) => track(reply.usage),
      );
    });
  },

  chatWithTools(opts: ToolChatRequest) {
    const cfg = ollamaConfig();
    const tag = cfg.models.main;
    const toolDefs = localTools(opts.tools);
    const tools: Tool[] = toolDefs.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema as Tool["function"]["parameters"],
      },
    }));
    const messages = chatMessages(systemText(opts.system), opts.messages);
    let round = 0;
    let last: StreamedReply | undefined;

    return runToolLoop({
      model: ollamaModel(tag),
      tools: toolDefs,
      maxRounds: opts.maxRounds,
      signal: opts.signal,
      driver: {
        next() {
          round++;
          last = undefined;
          return {
            text: streamChat(
              cfg,
              tag,
              { messages: [...messages], tools, maxTokens: opts.maxTokens },
              opts.signal,
              (reply) => (last = reply),
            ),
            async finish() {
              const reply = last ?? {
                message: { role: "assistant", content: "" },
                usage: emptyUsage(tag),
              };
              const toolCalls: ToolCall[] = (reply.message.tool_calls ?? []).map((c, i) => ({
                id: `ollama_${round}_${i}`,
                name: c.function.name,
                input: toolInput(c.function.arguments),
              }));
              return { usage: reply.usage, toolCalls };
            },
          };
        },
        addResults(calls, results) {
          if (last) messages.push(last.message);
          calls.forEach((call, i) => {
            const result = results[i]!;
            messages.push({
              role: "tool",
              tool_name: call.name,
              content: result.isError ? `Error: ${result.content}` : result.content,
            });
          });
        },
      },
    });
  },
};

// ---------------------------------------------------------------------------------------------
// FR-11.8 health check. The state lives on `globalThis`, so instrumentation.ts and the app's
// route bundles (separate module instances in Next.js) read the same value.

export type OllamaHealth =
  | { state: "unchecked" }
  | { state: "ok" }
  | { state: "missing"; models: string[] }
  | { state: "unreachable"; reason: string };

const HEALTH = Symbol.for("hisabnikash.ollamaHealth");
type HealthHolder = { [HEALTH]?: OllamaHealth };

export function ollamaHealth(): OllamaHealth {
  return (globalThis as HealthHolder)[HEALTH] ?? { state: "unchecked" };
}

/** Tests only. */
export function resetOllamaHealth(): void {
  delete (globalThis as HealthHolder)[HEALTH];
}

/** `qwen3` and `qwen3:latest` are the same model. */
const fullTag = (tag: string) => (tag.includes(":") ? tag : `${tag}:latest`);

/**
 * `GET /api/tags`: are the configured models pulled? Logs what to do and records the result
 * (`aiEnabled()` reads it). Never throws.
 */
export async function checkOllamaHealth(): Promise<OllamaHealth> {
  const cfg = ollamaConfig();
  const call = openCall(cfg, HEALTH_TIMEOUT_MS);
  let health: OllamaHealth;
  try {
    const { models } = await call.client.list();
    const pulled = new Set(models.flatMap((m) => [fullTag(m.name), fullTag(m.model)]));
    const missing = [...new Set([cfg.models.fast, cfg.models.main])].filter(
      (tag) => !pulled.has(fullTag(tag)),
    );
    if (missing.length) {
      health = { state: "missing", models: missing };
      console.error(
        [
          `AI is off: Ollama at ${cfg.baseUrl} does not have ${missing.join(", ")}.`,
          ...missing.map((tag) => `  Run: ollama pull ${tag}`),
          "  (on the Ollama PC), then restart the dev server.",
        ].join("\n"),
      );
    } else {
      health = { state: "ok" };
      console.info(
        `AI: Ollama at ${cfg.baseUrl} has ${[...new Set(Object.values(cfg.models))].join(", ")}`,
      );
    }
  } catch (error) {
    const mapped = mapError(error, call, cfg);
    const reason = mapped instanceof Error ? mapped.message : String(mapped);
    health = { state: "unreachable", reason };
    console.error(`AI: Ollama health check failed: ${reason}`);
  }
  (globalThis as HealthHolder)[HEALTH] = health;
  return health;
}
