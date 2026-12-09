import "server-only";

import { anthropicConfigured, anthropicProvider } from "./anthropic";
import { AiDisabledError } from "./errors";
import { fakeProvider } from "./fake";
import type { AiProvider } from "./provider";

// Spec 11 Architecture: `getProvider()` picks the AI provider from `AI_PROVIDER`
// (anthropic by default). Feature code and route handlers use this, never an SDK.
// The Ollama adapter comes in T7.6; until then `AI_PROVIDER=ollama` leaves AI off.

export type AiProviderName = AiProvider["name"];

const NAMES: readonly AiProviderName[] = ["anthropic", "ollama", "fake"];

/** `AI_PROVIDER`, default `anthropic`. Anything else is a configuration error. */
export function aiProviderName(): AiProviderName {
  const value = (process.env.AI_PROVIDER?.trim() || "anthropic").toLowerCase();
  if (!NAMES.includes(value as AiProviderName)) {
    throw new Error(`AI_PROVIDER must be one of ${NAMES.join(", ")} (got "${value}")`);
  }
  if (value === "fake" && process.env.NODE_ENV === "production") {
    throw new Error("AI_PROVIDER=fake is for tests only");
  }
  return value as AiProviderName;
}

/** BR-8.5: AI features exist only when the configured provider can be used. */
export function aiEnabled(): boolean {
  switch (aiProviderName()) {
    case "anthropic":
      return anthropicConfigured();
    case "fake":
      return true;
    case "ollama":
      return false; // T7.6
  }
}

/** The configured provider. Throws `AiDisabledError` when it can't be used (BR-8.5). */
export function getProvider(): AiProvider {
  switch (aiProviderName()) {
    case "anthropic":
      if (!anthropicConfigured()) throw new AiDisabledError();
      return anthropicProvider;
    case "fake":
      return fakeProvider;
    case "ollama":
      throw new AiDisabledError("The Ollama provider is not available yet");
  }
}

export type * from "./provider";
