import "server-only";

import type { SystemPrompt } from "./provider";

// Spec 08 Shared setup: Prompt caching and Language. Each feature's prompt (T7.2–T7.4) is
// `systemPrompt(<static rules>, <per-request facts>)`: the static part never changes between
// requests, so the Claude adapter sends it with `cache_control`; dates and the user's data come
// after it.
// BR-8.3: nothing here or in the facts may carry the user's id, email or display name.

export type AiLang = "EN" | "BN";

/** Rules every feature shares. */
export const BASE_RULES = `You are the assistant inside HisabNikash, a private spending tracker for one person in Bangladesh.
The app tracks spending only: expenses, money lent and borrowed, loans and their payments, and savings goals. It never tracks income or salary, so never comment on income.
Money is Bangladeshi taka. Write amounts with the ৳ sign and South Asian lakh grouping, for example ৳1,25,000.
Use only the numbers you are given or that a tool returns. Never invent or estimate figures you weren't given.`;

/** Spec 08 Language: Bangla when the user chose it, else English or the user's own language. */
export function languageRule(aiLang: AiLang): string {
  return aiLang === "BN"
    ? "Reply in Bangla (বাংলা script)."
    : "Reply in English. If the user writes in Bangla or Banglish, reply in the same language and script.";
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Weekday of a `YYYY-MM-DD` date. */
export function weekdayOf(isoDate: string): string {
  return WEEKDAYS[new Date(`${isoDate}T00:00:00Z`).getUTCDay()]!;
}

/** "Today is 2026-12-05, a Saturday (Asia/Dhaka)." */
export function todayLine(today: string): string {
  return `Today is ${today}, a ${weekdayOf(today)} (Asia/Dhaka).`;
}

/**
 * System prompt for any provider: `cached` is the static rules (cached by the Claude adapter,
 * spec 08 Prompt caching); `dynamic`, if given, follows it uncached.
 */
export function systemPrompt(cached: string, dynamic?: string): SystemPrompt {
  return dynamic ? { cached, dynamic } : { cached };
}
