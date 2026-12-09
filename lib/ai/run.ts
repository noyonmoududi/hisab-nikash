import "server-only";

import type { z } from "zod";

import { AiOutputError } from "./errors";
import type {
  AiEffort,
  AiProvider,
  AiTextStream,
  AiTier,
  AiUsage,
  ChatMessage,
  JsonSchema,
  SystemPrompt,
  ToolDef,
} from "./provider";
import { assertAiQuota, logAiRequest, type AiFeature } from "./quota";
import { MAX_TOOL_ROUNDS } from "./tool-loop";

// Spec 08 Shared setup, for any provider (spec 11 BR-11.1): every AI call checks the quota
// first, logs one AiRequest row with the usage, and validates JSON with Zod (BR-8.1). Route
// handlers pass `getProvider()` in, so the provider is chosen in one place.

type CallBase = {
  userId: string;
  feature: AiFeature;
  /** Build with `systemPrompt()` from prompts.ts: static part cached, dynamic part after it. */
  system: SystemPrompt;
  maxTokens?: number;
  effort?: AiEffort;
};

export type AskJsonInput<T> = CallBase & {
  tier: AiTier;
  user: string;
  /** Name of the output (e.g. `record_entries`), for providers that use one. */
  name: string;
  schema: JsonSchema;
  /** Validates what came back; the schema alone is not trusted (BR-8.1). */
  parse: z.ZodType<T, z.ZodTypeDef, unknown>;
};

/**
 * One structured-output call: quota → `ai.json` → log usage → Zod. Throws `AiQuotaError`,
 * `AiBusyError`, `AiOutputError` or the provider's own error. Output the model gave but we
 * can't use still counts against the quota.
 */
export async function askJson<T>(ai: AiProvider, input: AskJsonInput<T>): Promise<T> {
  await assertAiQuota(input.userId);

  let result: Awaited<ReturnType<AiProvider["json"]>>;
  try {
    result = await ai.json({
      tier: input.tier,
      system: input.system,
      user: input.user,
      name: input.name,
      schema: input.schema,
      maxTokens: input.maxTokens,
      effort: input.effort,
      check: (data) => {
        const result = input.parse.safeParse(data);
        return result.success ? undefined : result.error.message;
      },
    });
  } catch (error) {
    if (error instanceof AiOutputError && error.usage) {
      await logAiRequest(input.userId, input.feature, error.usage);
    }
    throw error;
  }
  await logAiRequest(input.userId, input.feature, result.usage);

  const parsed = input.parse.safeParse(result.data);
  if (!parsed.success) throw new AiOutputError(`invalid output: ${parsed.error.message}`);
  return parsed.data;
}

export type StreamTextInput = CallBase & {
  tier: AiTier;
  messages: ChatMessage[];
  /** Client disconnect (`request.signal`) stops the model call too. */
  signal?: AbortSignal;
};

/**
 * One streamed text call. The quota is checked before the stream starts, so a 429 can still be
 * a normal JSON response. Returns UTF-8 text chunks; usage is logged when the stream ends.
 */
export async function streamText(
  ai: AiProvider,
  input: StreamTextInput,
): Promise<ReadableStream<Uint8Array>> {
  await assertAiQuota(input.userId);
  return toByteStream(
    (signal) =>
      ai.stream({
        tier: input.tier,
        system: input.system,
        messages: input.messages,
        maxTokens: input.maxTokens,
        effort: input.effort,
        signal,
      }),
    {
      signal: input.signal,
      log: (usage) => logAiRequest(input.userId, input.feature, usage),
      logStopped: false,
    },
  );
}

export type StreamChatInput = Omit<CallBase, "feature"> & {
  messages: ChatMessage[];
  /** Bound to the session user: `aiTools(user.id, today)`. */
  tools: ToolDef[];
  maxRounds?: number;
  /** Client disconnect or "Stop" (FR-8.17) stops the model call too. */
  signal?: AbortSignal;
};

/**
 * One chat turn with tools (FR-8.16). Quota checked first; the turn is one AiRequest row with
 * the summed usage, written before the stream closes, also for stopped or failed turns.
 */
export async function streamChat(
  ai: AiProvider,
  input: StreamChatInput,
): Promise<ReadableStream<Uint8Array>> {
  await assertAiQuota(input.userId);
  return toByteStream(
    (signal) =>
      ai.chatWithTools({
        system: input.system,
        messages: input.messages,
        tools: input.tools,
        maxRounds: input.maxRounds ?? MAX_TOOL_ROUNDS,
        maxTokens: input.maxTokens,
        effort: input.effort,
        signal,
      }),
    {
      signal: input.signal,
      log: (usage) => logAiRequest(input.userId, "chat", usage),
      logStopped: true,
    },
  );
}

/**
 * Pipes an `AiTextStream` into a byte stream for a Response. Cancelling the response (client
 * gone, "Stop") aborts the model call. `logStopped`: also log usage when the stream failed or
 * was stopped.
 */
function toByteStream(
  open: (signal: AbortSignal) => AiTextStream,
  opts: { signal?: AbortSignal; log: (usage: AiUsage) => Promise<void>; logStopped: boolean },
): ReadableStream<Uint8Array> {
  const abort = new AbortController();
  if (opts.signal?.aborted) abort.abort();
  else opts.signal?.addEventListener("abort", () => abort.abort(), { once: true });

  const source = open(abort.signal);
  const encoder = new TextEncoder();
  let cancelled = false;

  const log = async () => {
    try {
      await opts.log(await source.usage());
    } catch (error) {
      console.error("AI usage log failed", error);
    }
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of source) {
          if (cancelled) break;
          controller.enqueue(encoder.encode(chunk));
        }
      } catch (error) {
        if (opts.logStopped) await log();
        if (!cancelled) {
          console.error("AI stream failed", error);
          controller.error(error);
        }
        return;
      }
      if (cancelled) {
        if (opts.logStopped) await log();
        return;
      }
      await log();
      controller.close();
    },
    cancel() {
      cancelled = true;
      abort.abort();
    },
  });
}
