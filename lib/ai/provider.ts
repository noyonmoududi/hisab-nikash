import "server-only";

// Spec 11 Architecture: the one interface every AI provider implements. Feature code and route
// handlers get a provider from `getProvider()` (lib/ai/index.ts) and never import an AI SDK.
// Quota, logging and Zod validation stay provider-neutral in lib/ai/run.ts.
//
// Two additions to the spec's sketch, both to keep spec 08's behaviour:
// - `system` is `{ cached, dynamic }`, so the Claude adapter keeps prompt caching on the static
//   rules (other providers just join the two parts).
// - A tool result carries `isError`, so a bad tool input reaches the model as an error (FR-8.16).

/** `fast` = quick add; `main` = insights, budget suggestions, chat. */
export type AiTier = "fast" | "main";

/** A hint for how much the model should think; providers without the idea ignore it. */
export type AiEffort = "low" | "medium" | "high";

/** Token usage of one call (or a whole chat turn). `inputTokens` is the full prompt. */
export type AiUsage = { inputTokens: number; outputTokens: number; model: string };

/** System prompt: `cached` never changes between requests; `dynamic` holds per-request facts. */
export type SystemPrompt = { cached: string; dynamic?: string };

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type JsonSchema = Record<string, unknown>;

export type ToolResult = { content: string; isError: boolean };

/** A read-only tool, already bound to the session user (BR-8.2). */
export type ToolDef = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  run: (input: unknown) => Promise<ToolResult>;
};

/** Text chunks; `usage()` resolves once the stream has ended (finished, failed or stopped). */
export type AiTextStream = AsyncIterable<string> & { usage(): Promise<AiUsage> };

type CallOptions = {
  maxTokens?: number;
  effort?: AiEffort;
  signal?: AbortSignal;
};

export type JsonRequest = CallOptions & {
  tier: AiTier;
  system: SystemPrompt;
  user: string;
  /** JSON Schema of the answer; the caller still validates with Zod (BR-8.1). */
  schema: JsonSchema;
  name: string;
  /**
   * The caller's own validation of parsed JSON: a problem message, or `undefined` when usable.
   * Providers that retry bad output (Ollama, spec 11 FR-11.3) append the message to the retry.
   */
  check?: (data: unknown) => string | undefined;
};

export type StreamRequest = CallOptions & {
  tier: AiTier;
  system: SystemPrompt;
  messages: ChatMessage[];
};

export type ToolChatRequest = CallOptions & {
  system: SystemPrompt;
  messages: ChatMessage[];
  tools: ToolDef[];
  maxRounds: number;
};

export interface AiProvider {
  name: "anthropic" | "ollama" | "gemini" | "fake";
  /**
   * Structured output. `data` is parsed JSON, not yet validated. Throws `AiOutputError` (with
   * the usage) when the model answered with something that isn't JSON.
   */
  json(opts: JsonRequest): Promise<{ data: unknown; usage: AiUsage }>;
  /** Plain text, streamed. */
  stream(opts: StreamRequest): AiTextStream;
  /** Tool loop (up to `maxRounds` tool rounds), main model, text of every round streamed. */
  chatWithTools(opts: ToolChatRequest): AiTextStream;
}

/** Joins two usages (a chat turn with tool rounds is one logged request). Keeps `a.model`. */
export function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    model: a.model,
  };
}

/** The system prompt as one string, for providers without prompt caching. */
export function systemText(system: SystemPrompt): string {
  return system.dynamic ? `${system.cached}\n\n${system.dynamic}` : system.cached;
}
