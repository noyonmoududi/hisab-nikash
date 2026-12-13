import "server-only";

import type { AiUsage } from "./provider";

// Spec 08 BR-8.4: the three error messages the AI routes return, and how each failure maps to
// them. No automatic loops: the provider's own retry (the Claude SDK's `maxRetries: 2`) is the
// only retry. Adapters turn their SDK's errors into the classes below (spec 11).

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

/** The configured provider isn't usable (BR-8.5). Routes should not be reachable then. */
export class AiDisabledError extends Error {
  constructor(reason = "AI is not configured") {
    super(reason);
    this.name = "AiDisabledError";
  }
}

/** The provider is rate limited or overloaded (Claude API 429 / 529). */
export class AiBusyError extends Error {
  constructor(options?: { cause?: unknown }) {
    super("AI provider is busy", options);
    this.name = "AiBusyError";
  }
}

/**
 * The provider could not be reached: connection refused, unknown host, or no answer in time
 * (spec 11 FR-11.7). The only error the optional fallback provider retries (FR-11.9).
 */
export class AiUnreachableError extends Error {
  constructor(reason: string, options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "AiUnreachableError";
  }
}

/**
 * Every model of the provider is rate limited or out of quota right now (spec 12 FR-12.15).
 * Like `AiUnreachableError`, it lets the optional fallback provider take over (FR-11.9).
 */
export class AiExhaustedError extends Error {
  constructor(
    reason: string,
    /** When the first model is expected to be free again (ms since epoch), if known. */
    readonly retryAt?: number,
  ) {
    super(reason);
    this.name = "AiExhaustedError";
  }
}

/**
 * The model answered, but not with something we can use (refusal, cut off, invalid JSON).
 * `usage` is set when the call itself went through, so it still counts against the quota.
 */
export class AiOutputError extends Error {
  constructor(
    reason: string,
    readonly usage?: AiUsage,
  ) {
    super(reason);
    this.name = "AiOutputError";
  }
}

export type AiFailure = { status: number; message: string };

/** Maps any error from an AI call to the HTTP status and BR-8.4 message for the client. */
export function aiFailure(error: unknown): AiFailure {
  if (error instanceof AiQuotaError) return { status: 429, message: AI_MESSAGES.quota };
  if (error instanceof AiBusyError || error instanceof AiExhaustedError) {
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
