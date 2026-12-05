import "server-only";

import { prisma } from "@/lib/db";

import { AiQuotaError } from "./errors";

// Spec 08 Shared setup: Rate limit and Logging. Every AI call checks the quota first and logs
// one `AiRequest` row with the token usage afterwards (NFR-6).

export const AI_FEATURES = ["quick-add", "insights", "budget-suggestions", "chat"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const DEFAULT_AI_DAILY_LIMIT = 50;
export const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;

/** `AI_DAILY_LIMIT` when it is a positive integer, else 50. */
export function aiDailyLimit(): number {
  const n = Number(process.env.AI_DAILY_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_AI_DAILY_LIMIT;
}

/** AI requests the user made in the rolling 24 h before `now`. */
export async function aiRequestsInWindow(userId: string, now: Date = new Date()): Promise<number> {
  return prisma.aiRequest.count({
    where: { userId, createdAt: { gt: new Date(now.getTime() - QUOTA_WINDOW_MS) } },
  });
}

/**
 * Throws `AiQuotaError` (→ 429) when the user already made `AI_DAILY_LIMIT` requests in the
 * rolling 24 h. Requests still in flight aren't logged yet, so parallel calls can pass by a few.
 */
export async function assertAiQuota(userId: string, now: Date = new Date()): Promise<void> {
  if ((await aiRequestsInWindow(userId, now)) >= aiDailyLimit()) throw new AiQuotaError();
}

/** The parts of Anthropic's `usage` we log. */
export type AiUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

/** Sums the usage of several calls (the chat tool loop logs one row per user request). */
export function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    cache_creation_input_tokens:
      (a.cache_creation_input_tokens ?? 0) + (b.cache_creation_input_tokens ?? 0),
    cache_read_input_tokens: (a.cache_read_input_tokens ?? 0) + (b.cache_read_input_tokens ?? 0),
  };
}

/** One `AiRequest` row. `inputTokens` includes cache writes and reads, so it is the full prompt. */
export async function logAiRequest(
  userId: string,
  feature: AiFeature,
  model: string,
  usage: AiUsage,
): Promise<void> {
  await prisma.aiRequest.create({
    data: {
      userId,
      feature,
      model,
      inputTokens:
        usage.input_tokens +
        (usage.cache_creation_input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    },
  });
}
