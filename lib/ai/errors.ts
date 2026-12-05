import "server-only";

import Anthropic from "@anthropic-ai/sdk";

// Spec 08 BR-8.4: the three error messages the AI routes return, and how each failure maps to
// them. No automatic loops: the SDK's own `maxRetries: 2` is the only retry.

export const AI_MESSAGES = {
  quota: "You've used today's AI requests. Try again tomorrow.",
  busy: "Too many AI requests just now. Wait a minute and try again.",
  failed: "The AI request didn't go through.",
} as const;

/** The user's own rolling 24 h limit is used up (spec 08 Rate limit). */
export class AiQuotaError extends Error {
  constructor() {
    super(AI_MESSAGES.quota);
    this.name = "AiQuotaError";
  }
}

/** No `ANTHROPIC_API_KEY` (BR-8.5). Routes should not be reachable then, but guard anyway. */
export class AiDisabledError extends Error {
  constructor() {
    super("AI is not configured");
    this.name = "AiDisabledError";
  }
}

/** The model answered, but not with something we can use (refusal, cut off, invalid JSON). */
export class AiOutputError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "AiOutputError";
  }
}

export type AiFailure = { status: number; message: string };

/** Maps any error from an AI call to the HTTP status and BR-8.4 message for the client. */
export function aiFailure(error: unknown): AiFailure {
  if (error instanceof AiQuotaError) return { status: 429, message: AI_MESSAGES.quota };
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return { status: 503, message: AI_MESSAGES.busy };
  }
  return { status: 502, message: AI_MESSAGES.failed };
}

/** JSON error response for an AI Route Handler. Logs everything except the user's own quota. */
export function aiErrorResponse(error: unknown): Response {
  const failure = aiFailure(error);
  if (failure.status !== 429) console.error("AI request failed", error);
  return Response.json(
    { message: failure.message },
    { status: failure.status, headers: { "Cache-Control": "no-store" } },
  );
}
