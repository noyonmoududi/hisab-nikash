import "server-only";

import { prisma } from "@/lib/db";

import { AiQuotaError } from "./errors";
import type { AiUsage } from "./provider";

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

/** One `AiRequest` row. `usage.inputTokens` is the full prompt (cache reads and writes included). */
export async function logAiRequest(
  userId: string,
  feature: AiFeature,
  usage: AiUsage,
): Promise<void> {
  await prisma.aiRequest.create({
    data: {
      userId,
      feature,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    },
  });
}
