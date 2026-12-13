# 12 Google Gemini provider

HisabNikash can run its AI features on Google's Gemini API as a third provider, next to the Claude API (spec 08) and a local Ollama model (spec 11). Spec 08 stays the source of truth for **what** each AI feature does; spec 11's provider interface (`lib/ai/provider.ts`) is **how** a provider plugs in. This spec only adds the Gemini adapter and its configuration.

## Goals and non-goals

- Goal: switch AI to Gemini with one env var (`AI_PROVIDER=gemini`), no feature or route change.
- Goal: keep every rule of spec 08 and BR-11.1 (server-only calls, Zod-validated output, read-only tools scoped to the session user, user confirmation before writes, quota and logging).
- Goal: Gemini can also be the optional fallback when Ollama is unreachable (FR-11.9).
- Goal: on a free-tier key, spread requests over several Gemini models: when one is rate limited or out of daily quota, use the next (FR-12.11–FR-12.16); when all are, hand over to the provider fallback.
- Goal: Claude stays the default; Ollama and Claude keep working unchanged.
- Non-goal: Vertex AI, Gemini Live / realtime, image or file inputs, explicit context caching.

## Configuration

| Env var | Example | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `anthropic` \| `ollama` \| `gemini` | Which provider the app uses (default `anthropic`) |
| `GEMINI_API_KEY` | (secret) | Gemini API key from Google AI Studio. Server-only; never `NEXT_PUBLIC_*` |
| `GEMINI_MODEL_MAIN` | a current Gemini model id | Insights, budget suggestions, chat with tools. Required when Gemini is used |
| `GEMINI_MODEL_FAST` | a current Gemini model id | Quick add (JSON output). Optional; falls back to `GEMINI_MODEL_MAIN` |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.5-flash-lite,gemini-3.1-flash-lite` | Optional: ordered model ids to try after the tier's model (FR-12.11). Empty = only the tier's model |
| `GEMINI_MODEL_LIMITS` | `gemini-3.8-flash=5/250000/20,…` | Optional: per-model `rpm/tpm/rpd` hints (`-` = unchecked), e.g. copied from the AI Studio dashboard (FR-12.12) |
| `AI_FALLBACK_PROVIDER` | (empty), `anthropic`, `gemini` or `ollama` | Optional provider fallback (FR-11.9, FR-12.15): for Ollama `anthropic`/`gemini`; for Gemini `anthropic`/`ollama` |

There are no hard-coded default model ids: Gemini ids change often, so record the ids you tested in `.env.example`. Check them against the API (`GET /v1beta/models`), not only the dashboard: a dashboard name is not always the API id (e.g. there is no `gemini-3-flash`, only `gemini-3-flash-preview`).

The dashboard limits are hints, not guarantees: Google can change them, and a key's quota can be shared across models (a project-wide limit). Google's 429 is always the source of truth.

## Gemini adapter requirements

| ID | Requirement |
| --- | --- |
| FR-12.1 | `getProvider()` returns the Gemini adapter (`lib/ai/gemini.ts`) when `AI_PROVIDER=gemini`; feature code and route handlers do not change. Only `lib/ai/gemini.ts` imports `@google/genai` |
| FR-12.2 | AI is on only when `GEMINI_API_KEY` is set (BR-8.5). With the key set but no `GEMINI_MODEL_MAIN`, the server refuses to start with a clear config error |
| FR-12.3 | `json()`: `generateContent` with `responseMimeType: application/json`, the JSON Schema in `responseJsonSchema`, temperature 0; the system prompt goes in `systemInstruction`. A blocked, cut-off (`MAX_TOKENS`) or non-JSON reply throws `AiOutputError` carrying the usage; the caller validates with spec 08's Zod schema. No retry on bad output (same as Claude) |
| FR-12.4 | `stream()`: `generateContentStream`; yield the text parts of each chunk (thought parts are skipped); stop the HTTP request when the reader stops early |
| FR-12.5 | `chatWithTools()`: tools as `functionDeclarations` with `parametersJsonSchema`; when the reply has `functionCall` parts, run each tool with the session user, send the model's content back unchanged (it may carry thought signatures) followed by one user turn of `functionResponse` parts (`{ output }`, or `{ error }` for a failed tool), up to 5 rounds, then the final answer streams. Uses the shared `runToolLoop` |
| FR-12.6 | Usage: `promptTokenCount` → `inputTokens`; `candidatesTokenCount + thoughtsTokenCount` → `outputTokens`; `AiRequest.model` is the Gemini model id (e.g. `gemini-…`) |
| FR-12.7 | Errors: 503 (after FR-12.13's retries) → `AiBusyError` (BR-8.4); connection refused (after retries) or no answer within the timeout → `AiUnreachableError`; a 429 is handled by FR-12.12. The SDK's own retry is off |
| FR-12.8 | Timeouts: 30 s for JSON, 60 s for streams; honour `AbortSignal` |
| FR-12.9 | `AI_FALLBACK_PROVIDER=gemini` is accepted when the primary is Ollama; it needs `GEMINI_API_KEY` and `GEMINI_MODEL_MAIN` |
| FR-12.10 | Settings shows "AI model: Gemini (cloud)"; with Ollama and a Gemini fallback, "…; Gemini (cloud) if Ollama is down" (FR-11.10); with Gemini and a fallback, "Gemini (cloud); <fallback> if Gemini is out of quota" |

## Model fallback

| ID | Requirement |
| --- | --- |
| FR-12.11 | Each call tries a chain of models: the tier's model (`GEMINI_MODEL_FAST` or `_MAIN`), then `GEMINI_FALLBACK_MODELS` in order, without repeats. Models are tried one after another, never in parallel. A chat turn's later tool rounds try the model that answered the previous round first |
| FR-12.12 | Quota tracking per model, independently, in server memory (`lib/ai/gemini-quota.ts`): requests in the last minute (RPM), tokens in the last minute (TPM, input + output), requests in the current quota day (RPD; the day resets at midnight `America/Los_Angeles`). A model at a configured limit is skipped until it frees up. A 429 benches the model: for RetryInfo's `retryDelay` (default 60 s) on a per-minute limit, until the daily reset on a per-day limit or a limit of 0 (no access). A 404 (unknown model id) benches it until the daily reset. Benched models are tried again once the time passes |
| FR-12.13 | Temporary errors (HTTP 500/502/503/504, connection refused) retry the same model with exponential backoff and full jitter (500 ms, then 1 s; max 2 retries, 4 s cap); they never switch model. A timeout is not retried |
| FR-12.14 | Any other error (400 malformed request, 401/403 bad key, invalid output, …) fails at once: no model switch, no provider fallback |
| FR-12.15 | A 429 for a project-wide limit (no model in the quota id) benches every Gemini model. When no model in the chain is free, the call throws `AiExhaustedError` (with the earliest time a model frees up); the provider fallback (`AI_FALLBACK_PROVIDER`) takes over as for an unreachable provider (FR-11.9), otherwise the user sees BR-8.4's "busy" message |
| FR-12.16 | Streaming: a model switch only happens before the first chunk (a 429 arrives when the request opens). `AiRequest.model` is the model that answered (the last one, for a chat turn) |

Counts live in memory: a restart (or another server instance) starts from zero, so the first call to a full model costs one 429 before it is benched.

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
| AT-12.8 | Fallback models set; primary returns a per-minute 429 | Two calls | Both answered by the next model; the primary is not called again while benched |
| AT-12.9 | Primary benched by a 429 (30 s), later by a daily 429 | Time passes the delay / midnight Pacific | Primary is used again |
| AT-12.10 | `GEMINI_MODEL_LIMITS` with RPM, TPM, RPD | Calls beyond each limit | The model is skipped before calling Google; other models' counts are separate |
| AT-12.11 | 503, then 500, then success | `json()` | Same model three times, with growing delays |
| AT-12.12 | 400 / 401 / 403 / unknown error | `json()` | Fails after one call; no switch; model not benched |
| AT-12.13 | Project-wide 429 | `json()` | `AiExhaustedError` after one call; every model benched |
| AT-12.14 | Every model returns 429 | Quick add | 503 with "Too many AI requests just now…"; benched models aren't called again |
| AT-12.15 | Every model exhausted, `AI_FALLBACK_PROVIDER` set | `json()` and `stream()` | Answer comes from the fallback provider; switch logged; non-quota errors never fall back |
| AT-12.16 | Main model returns 429 | Insights stream | Text from the next model; `AiRequest.model` is that model |

## Rollback and smoke test

- Rollback: `AI_PROVIDER=anthropic` (or `ollama`) and restart. No code or data change.
- Smoke test: quick add "lunch 250, rickshaw 60 bkash" → preview shows 2 entries → newest `AiRequest.model` is the Gemini fast model → insights stream → chat answers with real numbers → Settings shows "AI model: Gemini (cloud)". Optionally `pnpm ai:eval` against Gemini.
