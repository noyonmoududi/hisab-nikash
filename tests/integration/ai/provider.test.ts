import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { afterEach, describe, expect, test, vi } from "vitest";

import { aiEnabled, aiProviderName, getProvider } from "@/lib/ai";
import { anthropicProvider } from "@/lib/ai/anthropic";
import { AiDisabledError } from "@/lib/ai/errors";
import { fakeProvider } from "@/lib/ai/fake";
import { ollamaProvider } from "@/lib/ai/ollama";

// Spec 11 AT-11.1 and the T7.5 "done when": `getProvider()` picks the provider from
// `AI_PROVIDER`; the spec 08 AI tests run on the fake provider (tests/integration/setup.ts);
// and no app file outside lib/ai/anthropic.ts imports the Anthropic SDK (nor outside
// lib/ai/gemini.ts the Gemini SDK, spec 12 AT-12.7).

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  vi.unstubAllEnvs();
});

describe("getProvider() (spec 11 FR-11.1)", () => {
  test("AT-11.1 AI_PROVIDER=fake → the fake provider, AI on", () => {
    process.env.AI_PROVIDER = "fake";
    expect(getProvider()).toBe(fakeProvider);
    expect(aiEnabled()).toBe(true);
  });

  test("default is anthropic; AI is on only with an API key (BR-8.5)", () => {
    delete process.env.AI_PROVIDER;
    expect(aiProviderName()).toBe("anthropic");
    expect(aiEnabled()).toBe(false);
    expect(() => getProvider()).toThrow(AiDisabledError);

    process.env.ANTHROPIC_API_KEY = "test-key";
    expect(aiEnabled()).toBe(true);
    expect(getProvider()).toBe(anthropicProvider);
  });

  test("FR-11.1 AI_PROVIDER=ollama → the Ollama adapter; with a fallback, wrapped", () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://localhost:11434");
    vi.stubEnv("OLLAMA_MODEL_MAIN", "some-model:8b");
    expect(aiEnabled()).toBe(true);
    expect(getProvider()).toBe(ollamaProvider);

    vi.stubEnv("AI_FALLBACK_PROVIDER", "fake");
    const wrapped = getProvider();
    expect(wrapped).not.toBe(ollamaProvider);
    expect(wrapped.name).toBe("ollama");
  });

  test("ollama without OLLAMA_MODEL_MAIN is a configuration error", () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_MODEL_MAIN", "");
    expect(() => aiEnabled()).toThrow(/OLLAMA_MODEL_MAIN/);
  });

  test("an unknown AI_PROVIDER, or fake in production, is a configuration error", () => {
    process.env.AI_PROVIDER = "gpt";
    expect(() => aiEnabled()).toThrow(/AI_PROVIDER must be one of/);
    process.env.AI_PROVIDER = "fake";
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getProvider()).toThrow(/tests only/);
  });
});

describe("AT-11.1 no SDK in features", () => {
  const root = process.cwd();
  const SOURCE_DIRS = ["app", "features", "lib", "components"];

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sourceFiles(path);
      return /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  }

  function importersOf(pkg: string): string[] {
    const pattern = new RegExp(`from\\s+["']${pkg}|import\\(["']${pkg}`);
    return SOURCE_DIRS.flatMap((d) => sourceFiles(join(root, d)))
      .filter((file) => pattern.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file).split(sep).join("/"));
  }

  test("only lib/ai/anthropic.ts imports @anthropic-ai/sdk", () => {
    expect(importersOf("@anthropic-ai/sdk")).toEqual(["lib/ai/anthropic.ts"]);
  });

  test("AT-12.7 only lib/ai/gemini.ts imports @google/genai", () => {
    expect(importersOf("@google/genai")).toEqual(["lib/ai/gemini.ts"]);
  });
});
