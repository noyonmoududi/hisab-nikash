import "server-only";

import { anthropicConfigured, anthropicProvider } from "./anthropic";
import { AiDisabledError } from "./errors";
import { fakeProvider } from "./fake";
import { withFallback } from "./fallback";
import { checkOllamaHealth, ollamaHealth, ollamaProvider } from "./ollama";
import { AiConfigError, ollamaConfig } from "./ollama-config";
import type { AiProvider } from "./provider";

// Spec 11 Architecture: `getProvider()` picks the AI provider from `AI_PROVIDER` (anthropic by
// default). Feature code and route handlers use this, never an SDK. For Ollama it also checks
// the settings (BR-11.2), honours the dev-start health check (FR-11.8) and wraps the optional
// fallback (FR-11.9). A bad setting throws `AiConfigError`; `startAi()` (instrumentation.ts)
// surfaces it when the server starts.

export type AiProviderName = AiProvider["name"];

const NAMES: readonly AiProviderName[] = ["anthropic", "ollama", "fake"];

/** `AI_PROVIDER`, default `anthropic`. Anything else is a configuration error. */
export function aiProviderName(): AiProviderName {
  const value = (process.env.AI_PROVIDER?.trim() || "anthropic").toLowerCase();
  if (!NAMES.includes(value as AiProviderName)) {
    throw new AiConfigError(`AI_PROVIDER must be one of ${NAMES.join(", ")} (got "${value}")`);
  }
  if (value === "fake" && process.env.NODE_ENV === "production") {
    throw new AiConfigError("AI_PROVIDER=fake is for tests only");
  }
  return value as AiProviderName;
}

/**
 * `AI_FALLBACK_PROVIDER` (FR-11.9): empty, `anthropic`, or `fake` in tests. Only used when the
 * primary is Ollama, and only when that fallback itself is usable.
 */
function fallbackProvider(): AiProvider | null {
  const value = process.env.AI_FALLBACK_PROVIDER?.trim().toLowerCase();
  if (!value || aiProviderName() !== "ollama") return null;
  switch (value) {
    case "anthropic":
      if (!anthropicConfigured()) {
        throw new AiConfigError("AI_FALLBACK_PROVIDER=anthropic needs ANTHROPIC_API_KEY");
      }
      return anthropicProvider;
    case "fake":
      if (process.env.NODE_ENV === "production") {
        throw new AiConfigError("AI_FALLBACK_PROVIDER=fake is for tests only");
      }
      return fakeProvider;
    default:
      throw new AiConfigError(`AI_FALLBACK_PROVIDER must be empty or anthropic (got "${value}")`);
  }
}

/**
 * Ollama is usable unless the health check found missing models, or found Ollama down with no
 * fallback to take over. Not checked yet (production, tests) counts as usable.
 */
function ollamaUsable(): boolean {
  ollamaConfig(); // BR-11.2: throws on a refused URL
  const health = ollamaHealth();
  if (health.state === "missing") return false;
  if (health.state === "unreachable") return fallbackProvider() !== null;
  return true;
}

/** BR-8.5: AI features exist only when the configured provider can be used. */
export function aiEnabled(): boolean {
  switch (aiProviderName()) {
    case "anthropic":
      return anthropicConfigured();
    case "fake":
      return true;
    case "ollama":
      return ollamaUsable();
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
    case "ollama": {
      if (!ollamaUsable()) throw new AiDisabledError("The Ollama models are not available");
      const fallback = fallbackProvider();
      return fallback ? withFallback(ollamaProvider, fallback) : ollamaProvider;
    }
  }
}

/**
 * FR-11.10: where AI requests go, for the read-only line in Settings. `null` when AI is off.
 * Example: "Claude (cloud)", "qwen3:8b (local, Ollama)".
 */
export function aiModelLabel(): string | null {
  if (!aiEnabled()) return null;
  switch (aiProviderName()) {
    case "anthropic":
      return "Claude (cloud)";
    case "fake":
      return "Test model (fake)";
    case "ollama": {
      const label = `${ollamaConfig().models.main} (local, Ollama)`;
      const fallback = fallbackProvider();
      if (!fallback) return label;
      const where = fallback.name === "anthropic" ? "Claude (cloud)" : "test model";
      return `${label}; ${where} if Ollama is down`;
    }
  }
}

/**
 * Server start (instrumentation.ts): throws `AiConfigError` for a refused setting (BR-11.2),
 * and in development checks that Ollama has the configured models (FR-11.8).
 */
export async function startAi(): Promise<void> {
  if (aiProviderName() !== "ollama") return;
  ollamaConfig();
  fallbackProvider();
  if (process.env.NODE_ENV === "development") await checkOllamaHealth();
}

export type * from "./provider";
