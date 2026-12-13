import "server-only";

import { anthropicConfigured, anthropicProvider } from "./anthropic";
import { AiDisabledError } from "./errors";
import { fakeProvider } from "./fake";
import { withFallback } from "./fallback";
import { checkGeminiConfig, geminiConfigured, geminiProvider } from "./gemini";
import { checkOllamaHealth, ollamaHealth, ollamaProvider } from "./ollama";
import { AiConfigError, ollamaConfig } from "./ollama-config";
import type { AiProvider } from "./provider";

// Spec 11 Architecture: `getProvider()` picks the AI provider from `AI_PROVIDER` (anthropic by
// default; gemini is spec 12). Feature code and route handlers use this, never an SDK. For Ollama
// it also checks the settings (BR-11.2) and honours the dev-start health check (FR-11.8). For
// Ollama and Gemini it wraps the optional fallback provider (FR-11.9, FR-12.15). A bad setting throws `AiConfigError`; `startAi()` (instrumentation.ts)
// surfaces it when the server starts.

export type AiProviderName = AiProvider["name"];

const NAMES: readonly AiProviderName[] = ["anthropic", "ollama", "gemini", "fake"];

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

/** Primaries that may have a fallback, and the fallbacks each accepts (besides `fake`). */
const FALLBACKS: Partial<Record<AiProviderName, readonly AiProviderName[]>> = {
  ollama: ["anthropic", "gemini"],
  gemini: ["anthropic", "ollama"],
};

/**
 * `AI_FALLBACK_PROVIDER` (FR-11.9, FR-12.9, FR-12.15): with Ollama as primary `anthropic` or
 * `gemini`; with Gemini as primary `anthropic` or `ollama`; `fake` in tests. Ignored for other
 * primaries. Throws when the fallback itself isn't usable.
 */
function fallbackProvider(): AiProvider | null {
  const value = process.env.AI_FALLBACK_PROVIDER?.trim().toLowerCase();
  const primary = aiProviderName();
  const allowed = FALLBACKS[primary];
  if (!value || !allowed) return null;
  if (value !== "fake" && !allowed.includes(value as AiProviderName)) {
    throw new AiConfigError(
      `AI_FALLBACK_PROVIDER for ${primary} must be empty or one of ${allowed.join(", ")} (got "${value}")`,
    );
  }
  switch (value) {
    case "anthropic":
      if (!anthropicConfigured()) {
        throw new AiConfigError("AI_FALLBACK_PROVIDER=anthropic needs ANTHROPIC_API_KEY");
      }
      return anthropicProvider;
    case "gemini":
      if (!geminiConfigured()) {
        throw new AiConfigError("AI_FALLBACK_PROVIDER=gemini needs GEMINI_API_KEY");
      }
      checkGeminiConfig(); // FR-12.9: throws without GEMINI_MODEL_MAIN
      return geminiProvider;
    case "ollama":
      ollamaConfig(); // BR-11.2
      return ollamaProvider;
    case "fake":
      if (process.env.NODE_ENV === "production") {
        throw new AiConfigError("AI_FALLBACK_PROVIDER=fake is for tests only");
      }
      return fakeProvider;
    default:
      return null; // unreachable: checked against FALLBACKS above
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

/** FR-12.2: on with an API key; a key with a bad Gemini setting is a configuration error. */
function geminiUsable(): boolean {
  if (!geminiConfigured()) return false;
  checkGeminiConfig();
  return true;
}

function withOptionalFallback(primary: AiProvider): AiProvider {
  const fallback = fallbackProvider();
  return fallback ? withFallback(primary, fallback) : primary;
}

/** BR-8.5: AI features exist only when the configured provider can be used. */
export function aiEnabled(): boolean {
  switch (aiProviderName()) {
    case "anthropic":
      return anthropicConfigured();
    case "gemini":
      return geminiUsable();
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
    case "gemini":
      if (!geminiUsable()) throw new AiDisabledError();
      return withOptionalFallback(geminiProvider);
    case "fake":
      return fakeProvider;
    case "ollama": {
      if (!ollamaUsable()) throw new AiDisabledError("The Ollama models are not available");
      return withOptionalFallback(ollamaProvider);
    }
  }
}

/** Where a fallback sends requests, for the Settings line. */
function fallbackLabel(): string | null {
  const fallback = fallbackProvider();
  if (!fallback) return null;
  switch (fallback.name) {
    case "anthropic":
      return "Claude (cloud)";
    case "gemini":
      return "Gemini (cloud)";
    case "ollama":
      return `${ollamaConfig().models.main} (local, Ollama)`;
    case "fake":
      return "test model";
  }
}

/**
 * FR-11.10, FR-12.10: where AI requests go, for the read-only line in Settings. `null` when AI is off.
 * Example: "Claude (cloud)", "qwen3:8b (local, Ollama)".
 */
export function aiModelLabel(): string | null {
  if (!aiEnabled()) return null;
  switch (aiProviderName()) {
    case "anthropic":
      return "Claude (cloud)";
    case "gemini": {
      const where = fallbackLabel();
      return where ? `Gemini (cloud); ${where} if Gemini is out of quota` : "Gemini (cloud)";
    }
    case "fake":
      return "Test model (fake)";
    case "ollama": {
      const label = `${ollamaConfig().models.main} (local, Ollama)`;
      const where = fallbackLabel();
      return where ? `${label}; ${where} if Ollama is down` : label;
    }
  }
}

/**
 * Server start (instrumentation.ts): throws `AiConfigError` for a refused setting (BR-11.2,
 * FR-12.2), and in development checks that Ollama has the configured models (FR-11.8).
 */
export async function startAi(): Promise<void> {
  const name = aiProviderName();
  if (name === "gemini") {
    geminiUsable();
    const fallback = fallbackProvider();
    if (fallback?.name === "ollama" && process.env.NODE_ENV === "development") {
      await checkOllamaHealth();
    }
    return;
  }
  if (name !== "ollama") return;
  ollamaConfig();
  fallbackProvider();
  if (process.env.NODE_ENV === "development") await checkOllamaHealth();
}

export type * from "./provider";
