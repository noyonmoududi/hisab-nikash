# 12 Google Gemini provider

HisabNikash can run its AI features on Google's Gemini API as a third provider, next to the Claude API (spec 08) and a local Ollama model (spec 11). Spec 08 stays the source of truth for **what** each AI feature does; spec 11's provider interface (`lib/ai/provider.ts`) is **how** a provider plugs in. This spec only adds the Gemini adapter and its configuration.

## Goals and non-goals

- Goal: switch AI to Gemini with one env var (`AI_PROVIDER=gemini`), no feature or route change.
- Goal: keep every rule of spec 08 and BR-11.1 (server-only calls, Zod-validated output, read-only tools scoped to the session user, user confirmation before writes, quota and logging).
- Goal: Gemini can also be the optional fallback when Ollama is unreachable (FR-11.9).
- Goal: Claude stays the default; Ollama and Claude keep working unchanged.
- Non-goal: Vertex AI, Gemini Live / realtime, image or file inputs, explicit context caching.

## Configuration

| Env var | Example | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `anthropic` \| `ollama` \| `gemini` | Which provider the app uses (default `anthropic`) |
| `GEMINI_API_KEY` | (secret) | Gemini API key from Google AI Studio. Server-only; never `NEXT_PUBLIC_*` |
| `GEMINI_MODEL_MAIN` | a current Gemini model id | Insights, budget suggestions, chat with tools. Required when Gemini is used |
| `GEMINI_MODEL_FAST` | a current Gemini model id | Quick add (JSON output). Optional; falls back to `GEMINI_MODEL_MAIN` |
| `AI_FALLBACK_PROVIDER` | (empty), `anthropic` or `gemini` | Optional: retry once on this provider if Ollama is down (FR-11.9) |

There are no hard-coded default model ids: Gemini ids change often, so record the ids you tested in `.env.example`.

## Gemini adapter requirements

| ID | Requirement |
| --- | --- |
| FR-12.1 | `getProvider()` returns the Gemini adapter (`lib/ai/gemini.ts`) when `AI_PROVIDER=gemini`; feature code and route handlers do not change. Only `lib/ai/gemini.ts` imports `@google/genai` |
| FR-12.2 | AI is on only when `GEMINI_API_KEY` is set (BR-8.5). With the key set but no `GEMINI_MODEL_MAIN`, the server refuses to start with a clear config error |
| FR-12.3 | `json()`: `generateContent` with `responseMimeType: application/json`, the JSON Schema in `responseJsonSchema`, temperature 0; the system prompt goes in `systemInstruction`. A blocked, cut-off (`MAX_TOKENS`) or non-JSON reply throws `AiOutputError` carrying the usage; the caller validates with spec 08's Zod schema. No retry on bad output (same as Claude) |
| FR-12.4 | `stream()`: `generateContentStream`; yield the text parts of each chunk (thought parts are skipped); stop the HTTP request when the reader stops early |
| FR-12.5 | `chatWithTools()`: tools as `functionDeclarations` with `parametersJsonSchema`; when the reply has `functionCall` parts, run each tool with the session user, send the model's content back unchanged (it may carry thought signatures) followed by one user turn of `functionResponse` parts (`{ output }`, or `{ error }` for a failed tool), up to 5 rounds, then the final answer streams. Uses the shared `runToolLoop` |
| FR-12.6 | Usage: `promptTokenCount` → `inputTokens`; `candidatesTokenCount + thoughtsTokenCount` → `outputTokens`; `AiRequest.model` is the Gemini model id (e.g. `gemini-…`) |
| FR-12.7 | Errors: HTTP 429 and 503 → `AiBusyError` (BR-8.4); connection refused or no answer within the timeout → `AiUnreachableError`; the SDK retries 429/5xx at most twice (same as the Claude SDK's `maxRetries: 2`) |
| FR-12.8 | Timeouts: 30 s for JSON, 60 s for streams; honour `AbortSignal` |
| FR-12.9 | `AI_FALLBACK_PROVIDER=gemini` is accepted when the primary is Ollama; it needs `GEMINI_API_KEY` and `GEMINI_MODEL_MAIN` |
| FR-12.10 | Settings shows "AI model: Gemini (cloud)"; with Ollama and a Gemini fallback, "…; Gemini (cloud) if Ollama is down" (FR-11.10) |

Hints from the provider interface: `maxTokens` becomes `maxOutputTokens` (on thinking models, thinking counts towards it); `effort` is ignored (Gemini's thinking settings differ by model generation).

## Business rules

| ID | Rule |
| --- | --- |
| BR-12.1 | Every rule in spec 08 and BR-11.1 applies to Gemini |
| BR-12.2 | The quota (`AI_DAILY_LIMIT`) applies to Gemini unchanged |
| BR-12.3 | Switching to or from Gemini never changes stored data or features (BR-11.4) |

## Acceptance tests

Tests never call the real API: they swap the SDK client with `setGeminiClientForTests` (`tests/helpers/fake-gemini.ts`).

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-12.1 | `AI_PROVIDER=gemini`, key and main model set | `getProvider()` | The Gemini adapter; AI on. Without the key: AI off. Key without `GEMINI_MODEL_MAIN`: config error |
| AT-12.2 | Fake SDK returns JSON for 2 entries | Quick add "lunch 250, rickshaw 60" | Preview shows 2 entries; request used `responseJsonSchema`; `AiRequest.model` is the fast Gemini model |
| AT-12.3 | Fake SDK returns non-JSON, `MAX_TOKENS`, or a blocked prompt | `json()` | `AiOutputError` with usage |
| AT-12.4 | Fake SDK returns `functionCall` for `search_transactions` | Chat about food | Tool runs with the session user; `functionResponse` sent back; final text streams; one `AiRequest` row with summed usage |
| AT-12.5 | Fake SDK throws HTTP 429 / 503 / `fetch failed` | Any call | `AiBusyError` / `AiBusyError` / `AiUnreachableError` |
| AT-12.6 | `AI_PROVIDER=ollama`, Ollama down, `AI_FALLBACK_PROVIDER=gemini` | Settings | Line reads "…; Gemini (cloud) if Ollama is down"; `getProvider()` wraps Ollama with the fallback |
| AT-12.7 | — | Scan `app`, `features`, `lib`, `components` | Only `lib/ai/gemini.ts` imports `@google/genai` |

## Rollback and smoke test

- Rollback: `AI_PROVIDER=anthropic` (or `ollama`) and restart. No code or data change.
- Smoke test: quick add "lunch 250, rickshaw 60 bkash" → preview shows 2 entries → newest `AiRequest.model` is the Gemini fast model → insights stream → chat answers with real numbers → Settings shows "AI model: Gemini (cloud)". Optionally `pnpm ai:eval` against Gemini.
