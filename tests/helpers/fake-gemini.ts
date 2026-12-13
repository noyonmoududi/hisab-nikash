import {
  ApiError,
  type FinishReason,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type Part,
} from "@google/genai/web";

import type { GeminiClient } from "@/lib/ai/gemini";

// A fake Gemini SDK client for the Gemini adapter's own tests (lib/ai/gemini.ts, spec 12).
// Feature tests use the fake provider (lib/ai/fake.ts) instead. Install with
// `setGeminiClientForTests(fake.client)`. Each call to `models.generateContent` or
// `models.generateContentStream` takes the next scripted reply and records its params.

export type FakeGeminiReply =
  | { json: unknown } // JSON text of the reply
  | { text: string; finishReason?: `${FinishReason}`; thought?: string }
  | { functionCalls: { name: string; args: unknown; id?: string }[] }
  | { blocked: string } // promptFeedback.blockReason
  | { error: unknown }; // thrown by the call (e.g. an SDK ApiError)

export const FAKE_GEMINI_USAGE = {
  promptTokenCount: 120,
  candidatesTokenCount: 25,
  thoughtsTokenCount: 5,
} as const;

/** inputTokens / outputTokens of one fake call. */
export const FAKE_GEMINI_TOKENS = { input: 120, output: 30 } as const;

export type FakeGemini = {
  client: GeminiClient;
  /** Params of every call, in order (contents copied at call time). */
  calls: { method: "generate" | "stream"; params: GenerateContentParameters }[];
};

type Reply = Exclude<FakeGeminiReply, { error: unknown }>;

function partsOf(reply: Reply): Part[] {
  if ("json" in reply) return [{ text: JSON.stringify(reply.json) }];
  if ("text" in reply) {
    return [
      ...(reply.thought ? [{ text: reply.thought, thought: true }] : []),
      { text: reply.text },
    ];
  }
  if ("functionCalls" in reply) {
    return reply.functionCalls.map((c) => ({
      functionCall: { name: c.name, args: c.args as Record<string, unknown>, id: c.id },
      thoughtSignature: "sig",
    }));
  }
  return [];
}

function response(reply: Reply, parts: Part[], last: boolean): GenerateContentResponse {
  if ("blocked" in reply) {
    return {
      promptFeedback: { blockReason: reply.blocked },
      usageMetadata: { promptTokenCount: FAKE_GEMINI_USAGE.promptTokenCount },
    } as unknown as GenerateContentResponse;
  }
  const finishReason = "text" in reply ? (reply.finishReason ?? "STOP") : "STOP";
  return {
    candidates: [{ content: { role: "model", parts }, ...(last ? { finishReason } : {}) }],
    // Cumulative, like the real API: only the last chunk has the final counts.
    usageMetadata: last
      ? { ...FAKE_GEMINI_USAGE }
      : { promptTokenCount: FAKE_GEMINI_USAGE.promptTokenCount },
  } as unknown as GenerateContentResponse;
}

/** Text arrives in a few chunks of whole code points, so Bangla and ৳ stay intact. */
function chunksOf(reply: Reply): GenerateContentResponse[] {
  const parts = partsOf(reply);
  const out: Part[][] = [];
  for (const part of parts) {
    if (typeof part.text !== "string" || part.thought) {
      out.push([part]);
      continue;
    }
    const chars = Array.from(part.text);
    for (let i = 0; i < chars.length; i += 8) out.push([{ text: chars.slice(i, i + 8).join("") }]);
  }
  if (!out.length) out.push([]);
  return out.map((p, i) => response(reply, p, i === out.length - 1));
}

export function fakeGeminiClient(script: FakeGeminiReply[]): FakeGemini {
  const queue = [...script];
  const calls: FakeGemini["calls"] = [];

  function next(method: "generate" | "stream", params: GenerateContentParameters): Reply {
    calls.push({ method, params: { ...params, contents: structuredClone(params.contents) } });
    const reply = queue.shift();
    if (!reply) throw new Error(`Fake Gemini: no scripted reply left for call ${calls.length}`);
    if ("error" in reply) throw reply.error;
    return reply;
  }

  const models = {
    generateContent: async (params: GenerateContentParameters) => {
      const reply = next("generate", params);
      return response(reply, partsOf(reply), true);
    },
    generateContentStream: async (params: GenerateContentParameters) => {
      const chunks = chunksOf(next("stream", params));
      const signal = params.config?.abortSignal;
      return (async function* () {
        for (const chunk of chunks) {
          if (signal?.aborted) return;
          yield chunk;
        }
      })();
    },
  };

  return { client: { models } as unknown as GeminiClient, calls };
}

/**
 * A 429 as the SDK throws it: `ApiError` whose message is Google's JSON error body, with a
 * QuotaFailure violation and, optionally, RetryInfo (spec 12 FR-12.12).
 * `perModel: false` makes it a project-wide limit (no model dimension in the quota id).
 */
export function quotaError(opts: {
  model?: string;
  window: "Minute" | "Day";
  retryDelay?: string;
  perModel?: boolean;
  quotaValue?: string;
}): ApiError {
  const perModel = opts.perModel ?? true;
  const quotaId = perModel
    ? `GenerateRequestsPer${opts.window}PerProjectPerModel-FreeTier`
    : `GenerateRequestsPer${opts.window}PerProject-FreeTier`;
  const details: unknown[] = [
    {
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [
        {
          quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
          quotaId,
          quotaDimensions: perModel
            ? { location: "global", model: opts.model ?? "some-model" }
            : { location: "global" },
          quotaValue: opts.quotaValue ?? "5",
        },
      ],
    },
  ];
  if (opts.retryDelay) {
    details.push({
      "@type": "type.googleapis.com/google.rpc.RetryInfo",
      retryDelay: opts.retryDelay,
    });
  }
  return new ApiError({
    status: 429,
    message: JSON.stringify({
      error: {
        code: 429,
        message: "You exceeded your current quota.",
        status: "RESOURCE_EXHAUSTED",
        details,
      },
    }),
  });
}

/** Any other HTTP error from the API. */
export const apiError = (status: number) =>
  new ApiError({ status, message: JSON.stringify({ error: { code: status, message: "error" } }) });
