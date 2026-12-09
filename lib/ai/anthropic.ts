import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { AiBusyError, AiDisabledError, AiOutputError } from "./errors";
import type {
  AiProvider,
  AiTier,
  AiUsage,
  ChatMessage,
  JsonRequest,
  StreamRequest,
  SystemPrompt,
  ToolChatRequest,
} from "./provider";
import { runToolLoop, textStream, type ToolCall } from "./tool-loop";

// Spec 11 Architecture: the Claude API adapter, and the only file that imports
// `@anthropic-ai/sdk`. It is spec 08's implementation moved behind `AiProvider`:
// - json: structured outputs (`output_config.format` json_schema), not a forced tool call,
//   because current Sonnet models reject `tool_choice: { type: 'tool' }`
// - stream / chatWithTools: `messages.stream()`, with the server-side tool loop in tool-loop.ts
// - prompt caching: the static system prompt gets `cache_control: ephemeral`
// - SDK 429 / overload → `AiBusyError` (BR-8.4)
// Tests swap the SDK client with `setAnthropicClientForTests`.

/** The part of the SDK client the adapter uses; the test fake implements the same surface. */
export type AnthropicClient = Pick<Anthropic, "messages">;

export const JSON_TIMEOUT_MS = 30_000;
export const STREAM_TIMEOUT_MS = 60_000;

export const DEFAULT_MODEL_FAST = "claude-haiku-5-5";
export const DEFAULT_MODEL_MAIN = "claude-sonnet-5-5";

/** BR-8.5: the Claude provider is usable only when the API key is set. */
export function anthropicConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** `fast` = quick add; `main` = insights, budget suggestions, chat. */
export function anthropicModels(): Record<AiTier, string> {
  return {
    fast: process.env.ANTHROPIC_MODEL_FAST?.trim() || DEFAULT_MODEL_FAST,
    main: process.env.ANTHROPIC_MODEL_MAIN?.trim() || DEFAULT_MODEL_MAIN,
  };
}

let realClient: Anthropic | undefined;
let testClient: AnthropicClient | null = null;

function client(): AnthropicClient {
  if (testClient) return testClient;
  if (!anthropicConfigured()) throw new AiDisabledError();
  realClient ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return realClient;
}

/** Tests only: use `fake` instead of the real SDK client (`null` restores it). */
export function setAnthropicClientForTests(fake: AnthropicClient | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setAnthropicClientForTests in production");
  }
  testClient = fake;
}

/** Static part cached (spec 08 Prompt caching), dynamic part after it. */
function systemBlocks(system: SystemPrompt): Anthropic.TextBlockParam[] {
  const blocks: Anthropic.TextBlockParam[] = [
    { type: "text", text: system.cached, cache_control: { type: "ephemeral" } },
  ];
  if (system.dynamic) blocks.push({ type: "text", text: system.dynamic });
  return blocks;
}

function messageParams(messages: ChatMessage[]): Anthropic.MessageParam[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

function effortConfig(effort: JsonRequest["effort"]) {
  return effort ? { effort } : {};
}

/** `inputTokens` includes cache writes and reads, so it is the full prompt. */
function usageOf(usage: Anthropic.Usage, model: string): AiUsage {
  return {
    inputTokens:
      usage.input_tokens +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0),
    outputTokens: usage.output_tokens,
    model,
  };
}

function mapError(error: unknown): unknown {
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return new AiBusyError({ cause: error });
  }
  return error;
}

/** Text of the response's text blocks, joined. */
export function messageText(message: Pick<Anthropic.Message, "content">): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

type SdkStream = ReturnType<AnthropicClient["messages"]["stream"]>;

/** Opens a stream that also stops when `signal` aborts. */
function openStream(
  params: Anthropic.MessageStreamParams,
  signal: AbortSignal | undefined,
): SdkStream {
  const stream = client().messages.stream(params, { timeout: STREAM_TIMEOUT_MS, signal });
  signal?.addEventListener("abort", () => stream.abort(), { once: true });
  return stream;
}

/** Text deltas of a stream; aborts the stream if the reader stops early. */
async function* textOf(stream: SdkStream): AsyncGenerator<string> {
  let finished = false;
  try {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield event.delta.text;
      }
    }
    finished = true;
  } catch (error) {
    throw mapError(error);
  } finally {
    if (!finished) stream.abort();
  }
}

async function finalOf(stream: SdkStream): Promise<Anthropic.Message> {
  try {
    return await stream.finalMessage();
  } catch (error) {
    throw mapError(error);
  }
}

export const anthropicProvider: AiProvider = {
  name: "anthropic",

  async json(opts: JsonRequest) {
    const model = anthropicModels()[opts.tier];
    let message: Anthropic.Message;
    try {
      message = await client().messages.create(
        {
          model,
          max_tokens: opts.maxTokens ?? 4096,
          system: systemBlocks(opts.system),
          messages: [{ role: "user", content: opts.user }],
          output_config: {
            format: { type: "json_schema", schema: opts.schema },
            ...effortConfig(opts.effort),
          },
        },
        { timeout: JSON_TIMEOUT_MS, signal: opts.signal },
      );
    } catch (error) {
      throw mapError(error);
    }
    const usage = usageOf(message.usage, model);

    if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") {
      throw new AiOutputError(`stop_reason ${message.stop_reason}`, usage);
    }
    try {
      return { data: JSON.parse(messageText(message)) as unknown, usage };
    } catch {
      throw new AiOutputError("response is not JSON", usage);
    }
  },

  stream(opts: StreamRequest) {
    const model = anthropicModels()[opts.tier];
    return textStream(model, async function* (track) {
      const stream = openStream(
        {
          model,
          max_tokens: opts.maxTokens ?? 8000,
          system: systemBlocks(opts.system),
          messages: messageParams(opts.messages),
          ...(opts.effort ? { output_config: effortConfig(opts.effort) } : {}),
        },
        opts.signal,
      );
      yield* textOf(stream);
      track(usageOf((await finalOf(stream)).usage, model));
    });
  },

  chatWithTools(opts: ToolChatRequest) {
    const model = anthropicModels().main;
    const system = systemBlocks(opts.system);
    const tools: Anthropic.Tool[] = opts.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
    }));
    const messages = messageParams(opts.messages);
    let last: Anthropic.Message | undefined;

    return runToolLoop({
      model,
      tools: opts.tools,
      maxRounds: opts.maxRounds,
      signal: opts.signal,
      driver: {
        next() {
          const stream = openStream(
            {
              model,
              max_tokens: opts.maxTokens ?? 4096,
              system,
              messages: [...messages],
              tools,
              ...(opts.effort ? { output_config: effortConfig(opts.effort) } : {}),
            },
            opts.signal,
          );
          return {
            text: textOf(stream),
            async finish() {
              last = await finalOf(stream);
              const toolCalls: ToolCall[] =
                last.stop_reason === "tool_use"
                  ? last.content
                      .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
                      .map((b) => ({ id: b.id, name: b.name, input: b.input }))
                  : [];
              return { usage: usageOf(last.usage, model), toolCalls };
            },
          };
        },
        addResults(calls, results) {
          messages.push({
            role: "assistant",
            content: last!.content as Anthropic.ContentBlockParam[],
          });
          messages.push({
            role: "user",
            content: calls.map((call, i) => ({
              type: "tool_result" as const,
              tool_use_id: call.id,
              content: results[i]!.content,
              ...(results[i]!.isError ? { is_error: true } : {}),
            })),
          });
        },
      },
    });
  },
};
