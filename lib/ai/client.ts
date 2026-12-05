import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

import { AiDisabledError, AiOutputError } from "./errors";
import { assertAiQuota, logAiRequest, type AiFeature } from "./quota";

// Spec 08 Shared setup: the server-only Anthropic client, the two models, and the two call
// shapes every feature uses: `askJson` (structured output, Zod-validated, BR-8.1) and
// `streamText` (plain text streamed to the client). Both check the quota first and log usage.
// Tests swap the client with `setAiClientForTests` (spec 08 Acceptance tests).

/** The part of the SDK client the app uses; the test fake implements the same surface. */
export type AiClient = Pick<Anthropic, "messages">;

export const JSON_TIMEOUT_MS = 30_000;
export const STREAM_TIMEOUT_MS = 60_000;

export const DEFAULT_MODEL_FAST = "claude-haiku-5-5";
export const DEFAULT_MODEL_MAIN = "claude-sonnet-5-5";

/** BR-8.5: AI features exist only when the API key is set. */
export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** `fast` = quick add; `main` = insights, budget suggestions, chat. */
export function aiModels(): { fast: string; main: string } {
  return {
    fast: process.env.ANTHROPIC_MODEL_FAST?.trim() || DEFAULT_MODEL_FAST,
    main: process.env.ANTHROPIC_MODEL_MAIN?.trim() || DEFAULT_MODEL_MAIN,
  };
}

let realClient: Anthropic | undefined;
let testClient: AiClient | null = null;

export function getAiClient(): AiClient {
  if (testClient) return testClient;
  if (!aiEnabled()) throw new AiDisabledError();
  realClient ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return realClient;
}

/** Tests only: use `client` instead of the real SDK (`null` restores it). */
export function setAiClientForTests(client: AiClient | null): void {
  if (process.env.NODE_ENV === "production") throw new Error("setAiClientForTests in production");
  testClient = client;
}

type CallBase = {
  userId: string;
  feature: AiFeature;
  model: string;
  /** Build with `systemBlocks()` from prompts.ts: static part cached, dynamic part after it. */
  system: Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: Anthropic.OutputConfig["effort"];
};

export type AskJsonInput<T> = CallBase & {
  /** JSON Schema sent as `output_config.format` (structured outputs). */
  schema: Record<string, unknown>;
  /** Validates what came back; the schema alone is not trusted (BR-8.1). */
  parse: z.ZodType<T, z.ZodTypeDef, unknown>;
};

/** Text of the response's text blocks, joined. */
export function messageText(message: Pick<Anthropic.Message, "content">): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

/**
 * One structured-output call: quota check → `messages.create` with `output_config.format` →
 * log usage → JSON.parse → Zod. Throws `AiQuotaError`, an SDK error, or `AiOutputError`.
 */
export async function askJson<T>(input: AskJsonInput<T>): Promise<T> {
  await assertAiQuota(input.userId);

  const message = await getAiClient().messages.create(
    {
      model: input.model,
      max_tokens: input.maxTokens ?? 4096,
      system: input.system,
      messages: input.messages,
      output_config: {
        format: { type: "json_schema", schema: input.schema },
        ...(input.effort ? { effort: input.effort } : {}),
      },
    },
    { timeout: JSON_TIMEOUT_MS },
  );
  await logAiRequest(input.userId, input.feature, input.model, message.usage);

  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") {
    throw new AiOutputError(`stop_reason ${message.stop_reason}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(messageText(message));
  } catch {
    throw new AiOutputError("response is not JSON");
  }
  const parsed = input.parse.safeParse(json);
  if (!parsed.success) throw new AiOutputError(`invalid output: ${parsed.error.message}`);
  return parsed.data;
}

export type StreamTextInput = CallBase & {
  /** Client disconnect (`request.signal`) aborts the Anthropic stream too. */
  signal?: AbortSignal;
};

/**
 * One streamed text call. The quota is checked before the stream starts, so a 429 can still be
 * a normal JSON response. Returns UTF-8 text chunks; usage is logged when the stream ends.
 */
export async function streamText(input: StreamTextInput): Promise<ReadableStream<Uint8Array>> {
  await assertAiQuota(input.userId);

  const stream = getAiClient().messages.stream(
    {
      model: input.model,
      max_tokens: input.maxTokens ?? 8000,
      system: input.system,
      messages: input.messages,
      ...(input.effort ? { output_config: { effort: input.effort } } : {}),
    },
    { timeout: STREAM_TIMEOUT_MS, signal: input.signal },
  );
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        await logAiRequest(input.userId, input.feature, input.model, final.usage);
        controller.close();
      } catch (error) {
        console.error("AI stream failed", error);
        controller.error(error);
      }
    },
    cancel() {
      stream.abort();
    },
  });
}
