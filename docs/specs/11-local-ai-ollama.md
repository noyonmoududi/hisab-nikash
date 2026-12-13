# 11 Local AI with Ollama

HisabNikash can run its AI features on a local model served by Ollama instead of the Claude API. Spec 08 stays the source of truth for **what** each AI feature does (quick add, insights, budget suggestions, chat, quota, confirmation rules). This spec adds **how** to run those same features on a second provider, chosen by configuration, without changing feature code.

## Goals and non-goals

- Goal: switch AI between Claude API and a local Ollama model with one env var, no code change.
- Goal: keep every rule of spec 08 (server-only calls, Zod-validated output, read-only tools scoped to the session user, user confirmation before writes, quota and logging).
- Goal: keep financial data on your own machine when Ollama is used.
- Non-goal: running Ollama inside the browser or inside the claude.ai prototype artifact (the artifact can only use Claude).
- Non-goal: model fine-tuning.

## Where Ollama can run

| Setup | Works? | Notes |
| --- | --- | --- |
| `pnpm dev` on your computer + Ollama on the same computer | Yes | Default: `OLLAMA_BASE_URL=http://localhost:11434` |
| `pnpm dev` on your computer + Ollama on **another PC on the same Wi-Fi/LAN** | Yes (development only) | `OLLAMA_BASE_URL=http://<that PC's IP>:11434` and `OLLAMA_ALLOW_LAN=true`; see "Ollama on another PC in your network" |
| App on Vercel + Ollama on your computer or LAN | No | Vercel servers cannot reach `localhost` or your home/office network |
| App on Vercel + Ollama on your own server or GPU box | Yes, with care | Put Ollama behind HTTPS and an auth proxy; set `OLLAMA_BASE_URL` and `OLLAMA_API_KEY`; never expose port 11434 openly |
| Tests and CI | Fake provider | Never call a real model in tests |

## Ollama on another PC in your network

Use this when a stronger PC (for example one with a GPU) on the same Wi-Fi runs Ollama and your development PC runs `pnpm dev`. The Next.js server on your PC calls Ollama over the LAN; the browser never talks to Ollama.

**On the Ollama PC**

1. Give it a fixed IP: a DHCP reservation in the router (e.g. `192.168.1.50`), so the URL doesn't change.
2. Make Ollama listen on the network, not only on localhost, by setting `OLLAMA_HOST=0.0.0.0:11434`, then restart Ollama:
   - Windows: System Properties → Environment Variables → new user variable `OLLAMA_HOST` = `0.0.0.0:11434`; quit Ollama from the tray and start it again.
   - macOS (app): `launchctl setenv OLLAMA_HOST "0.0.0.0:11434"`, then restart the Ollama app.
   - Linux (systemd): `sudo systemctl edit ollama`, add `[Service]` and `Environment="OLLAMA_HOST=0.0.0.0:11434"`, then `sudo systemctl daemon-reload && sudo systemctl restart ollama`.
3. Allow inbound TCP 11434 in the firewall **only from your development PC's IP** (Windows Defender Firewall inbound rule with a remote-address scope; `ufw allow from 192.168.1.20 to any port 11434` on Linux).
4. Pull the models there: `ollama pull <model>`.

**On your development PC**

1. Check the connection: `curl http://192.168.1.50:11434/api/tags` should list the pulled models.
2. In `.env`: `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://192.168.1.50:11434`, `OLLAMA_ALLOW_LAN=true`, and the model tags.
3. Start `pnpm dev`; the health check (FR-11.8) confirms the models.

**Security:** Ollama has no login of its own. With `OLLAMA_HOST=0.0.0.0` anyone who can reach port 11434 can use the models and see the prompts you send. Only do this on a trusted network (home/office, not public Wi-Fi), keep the firewall rule limited to your PC, and turn it off (`OLLAMA_HOST` back to default) when not developing. For a shared office network, put Ollama behind a small reverse proxy (e.g. Caddy or nginx) that checks a bearer token and set `OLLAMA_API_KEY`.

So: Ollama is the development (and optional self-hosted) provider; Claude API remains the default for production unless you host Ollama yourself.

## Configuration

| Env var | Example | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `anthropic` \| `ollama` | Which provider the app uses (default `anthropic`) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server |
| `OLLAMA_MODEL_FAST` | a small tool-capable model | Quick add (JSON output) |
| `OLLAMA_MODEL_MAIN` | a larger tool-capable model | Insights, budget suggestions, chat with tools |
| `OLLAMA_ALLOW_LAN` | `true` \| (empty) | Development only: allow a plain-HTTP private LAN address (192.168.x.x, 10.x.x.x, 172.16–31.x.x) |
| `OLLAMA_API_KEY` | (empty locally) | Bearer token when Ollama sits behind an auth proxy |
| `OLLAMA_KEEP_ALIVE` | `10m` | How long Ollama keeps the model loaded |
| `OLLAMA_NUM_CTX` | `16384` | Context window sent as `options.num_ctx` (Ollama's own default of 4096 silently cuts long prompts) |
| `AI_FALLBACK_PROVIDER` | (empty), `anthropic` or `gemini` | Optional: retry once on this provider if the primary is down (with Gemini as primary: `anthropic` or `ollama`, spec 12) |

Model choice: pick models from the Ollama library that support **tools** and **structured outputs** and handle Bangla/Banglish reasonably. Record the exact model tags you tested in `.env.example` and in `docs/ai-eval.md` (see Quality evaluation). Pull them first: `ollama pull <model>`.

## Architecture: provider interface

Feature code (quick add, insights, suggestions, chat) never imports an SDK. It calls one interface; adapters implement it.

```ts
// lib/ai/provider.ts
export type AiUsage = { inputTokens: number; outputTokens: number; model: string };
export type ChatMessage =
  | { role: 'user' | 'assistant'; content: string }
  | { role: 'tool'; toolName: string; content: string };
export type ToolDef = { name: string; description: string; inputSchema: JSONSchema; run: (input: unknown) => Promise<unknown> };

export interface AiProvider {
  name: 'anthropic' | 'ollama' | 'fake';
  /** Structured output: returns data matching `schema` (validated with Zod by the caller). */
  json<T>(opts: { tier: 'fast' | 'main'; system: string; user: string; schema: JSONSchema; name: string; signal?: AbortSignal }): Promise<{ data: unknown; usage: AiUsage }>;
  /** Plain text, streamed. */
  stream(opts: { tier: 'fast' | 'main'; system: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncIterable<string> & { usage(): Promise<AiUsage> };
  /** Tool loop (max rounds), then streamed final text. */
  chatWithTools(opts: { system: string; messages: ChatMessage[]; tools: ToolDef[]; maxRounds: number; signal?: AbortSignal }): AsyncIterable<string> & { usage(): Promise<AiUsage> };
}

// lib/ai/index.ts
export function getProvider(): AiProvider; // reads AI_PROVIDER; returns anthropicProvider | ollamaProvider | fakeProvider (tests)
```

| File | Role |
| --- | --- |
| `lib/ai/provider.ts` | Interface and shared types |
| `lib/ai/anthropic.ts` | Adapter for spec 08's Claude implementation (tool use, `tool_choice`, streaming, prompt caching) |
| `lib/ai/ollama.ts` | Adapter using the official `ollama` npm client (or plain `fetch` to `/api/chat`) |
| `lib/ai/fake.ts` | Deterministic provider for unit and e2e tests |
| `lib/ai/index.ts` | `getProvider()` + optional fallback wrapper |
| `lib/ai/prompts.ts`, `tools.ts`, `snapshot.ts`, `quota.ts` | Unchanged from spec 08; shared by both providers |

## Ollama adapter requirements

| ID | Requirement |
| --- | --- |
| FR-11.1 | `getProvider()` returns the Ollama adapter when `AI_PROVIDER=ollama`; feature code and route handlers do not change |
| FR-11.2 | Calls go to `${OLLAMA_BASE_URL}/api/chat` from the server only, with `Authorization: Bearer ${OLLAMA_API_KEY}` when set |
| FR-11.3 | `json()`: send the JSON Schema in Ollama's `format` field, `stream: false`, `temperature: 0`; parse `message.content` as JSON; the caller validates with the same Zod schema as spec 08; on invalid JSON retry once with the validation error appended, then fail with "The AI request didn't go through." |
| FR-11.4 | `stream()`: `stream: true`; read the NDJSON lines and yield `message.content` chunks; stop on `done: true` |
| FR-11.5 | `chatWithTools()`: pass tools in Ollama's `tools` format (`{ type: 'function', function: { name, description, parameters } }`); when the reply has `message.tool_calls`, run each tool with the session user, append `{ role: 'tool', content }` messages, repeat up to 5 rounds, then stream the final answer |
| FR-11.6 | Usage: map `prompt_eval_count` → `inputTokens`, `eval_count` → `outputTokens`; log to `AiRequest` with `model = 'ollama:<tag>'` |
| FR-11.7 | Timeouts: 60 s for JSON, 120 s for streams (local models are slower), honour `AbortSignal` |
| FR-11.8 | Health check: `GET ${OLLAMA_BASE_URL}/api/tags` at startup in development; if the configured models are missing, log "Run: ollama pull <model>" and set `aiEnabled=false` (spec 08 BR-8.5) |
| FR-11.9 | If `AI_FALLBACK_PROVIDER` is set and Ollama is unreachable (connection refused, timeout), retry the same request once on the fallback and log the switch; never fall back on validation failures. The same wrapper serves Gemini as primary, where every model being out of quota also triggers it (spec 12 FR-12.15) |
| FR-11.10 | Settings shows a read-only line "AI model: Claude (cloud)" or "AI model: <tag> (local, Ollama)" so the user knows where data goes |

## Prompt adjustments for local models

- Same system prompts as spec 08, plus: "Reply only with JSON that matches the schema" for `json()` calls (Ollama's `format` enforces shape; the sentence improves content).
- Keep the Banglish glossary; smaller models need it more.
- Lower context: send at most the last 10 chat turns (spec 08 uses 20) and trim `search_transactions` results to 30 rows.
- No prompt caching (Anthropic-only); `OLLAMA_KEEP_ALIVE` keeps the model warm instead.

## Migrating an existing Phase 7 implementation

Phase 7 (spec 08) is already built on the Claude API. Adding Ollama is two steps: first a refactor with **no behaviour change** (T7.5), then the Ollama adapter (T7.6) and the evaluation (T7.7).

### File changes

| Type | Files |
| --- | --- |
| New | `lib/ai/provider.ts`, `lib/ai/index.ts`, `lib/ai/anthropic.ts` (existing Claude code moves here), `lib/ai/ollama.ts`, `lib/ai/fake.ts`, `tests/ai-eval/quick-add.cases.json`, `scripts/ai-eval.ts`, `docs/ai-eval.md` |
| Changed | `app/api/ai/quick-add/route.ts`, `app/api/ai/insights/route.ts`, `app/api/ai/budget-suggestions/route.ts`, `app/api/ai/chat/route.ts` (call `getProvider()`); AI tests (use `fake.ts`); Settings page (FR-11.10 line); `package.json` (`ollama`, `zod-to-json-schema` if needed, `ai:eval` script); `.env` |
| Unchanged | `lib/ai/prompts.ts`, `tools.ts`, `snapshot.ts`, `quota.ts`, Zod output schemas, `AiRequest` logging, confirm dialogs, `applyQuickAddEntries`, `applyBudgetSuggestions`, database schema |

### Step 1: refactor behind the interface (T7.5)

Move every Anthropic SDK call into `lib/ai/anthropic.ts`, implementing `json`, `stream` and `chatWithTools` with the code that already exists (forced `tool_choice` for JSON, `messages.stream()`, the server-side tool loop, prompt caching). Route handlers change like this:

```ts
// BEFORE: app/api/ai/quick-add/route.ts
const res = await anthropic.messages.create({ model: env.ANTHROPIC_MODEL_FAST, tools: [recordEntriesTool],
  tool_choice: { type: 'tool', name: 'record_entries' }, system, messages: [{ role: 'user', content: text }] });
const raw = res.content.find(b => b.type === 'tool_use')?.input;

// AFTER
const ai = getProvider();
const { data: raw, usage } = await ai.json({ tier: 'fast', system, user: text,
  name: 'record_entries', schema: recordEntriesJsonSchema });
const parsed = quickAddOutput.parse(raw);        // same Zod schema as before
await logAiRequest(user.id, 'quick-add', usage); // same logging
```

Insights → `ai.stream({ tier: 'main', … })`; budget suggestions → `ai.json({ tier: 'main', name: 'suggest_budgets', … })`; chat → `ai.chatWithTools({ tools, maxRounds: 5, … })`. If the Zod schemas have no JSON Schema twin yet, derive it with `zod-to-json-schema`.

Done when: every Phase 7 test passes with `AI_PROVIDER=fake`, the app behaves the same with `AI_PROVIDER=anthropic`, and `grep -r "@anthropic-ai/sdk" app features` finds nothing (only `lib/ai/anthropic.ts` imports it).

### Step 2: Ollama adapter (T7.6)

`pnpm add ollama`, then implement `lib/ai/ollama.ts`:

```ts
import { Ollama } from 'ollama';
const client = new Ollama({ host: env.OLLAMA_BASE_URL,
  headers: env.OLLAMA_API_KEY ? { Authorization: `Bearer ${env.OLLAMA_API_KEY}` } : undefined });
const model = (t: 'fast' | 'main') => (t === 'fast' ? env.OLLAMA_MODEL_FAST : env.OLLAMA_MODEL_MAIN);

// json(): `format` constrains the reply to the JSON Schema
const r = await client.chat({ model: model(o.tier), stream: false, format: o.schema,
  options: { temperature: 0 }, keep_alive: env.OLLAMA_KEEP_ALIVE,
  messages: [{ role: 'system', content: o.system + '\nReply only with JSON that matches the schema.' },
             { role: 'user', content: o.user }] });
const data = JSON.parse(r.message.content); // invalid → retry once with the error appended, then fail (FR-11.3)
const usage = { inputTokens: r.prompt_eval_count ?? 0, outputTokens: r.eval_count ?? 0, model: `ollama:${model(o.tier)}` };

// stream()
for await (const part of await client.chat({ model: model(o.tier), messages, stream: true })) yield part.message.content;

// chatWithTools(): tool loop, max 5 rounds, every tool runs with the session user
const tools = defs.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
let r = await client.chat({ model: model('main'), messages, tools, stream: false });
while (r.message.tool_calls?.length && rounds++ < 5) {
  messages.push(r.message);
  for (const c of r.message.tool_calls) {
    const out = await defs.find(d => d.name === c.function.name)!.run(c.function.arguments);
    messages.push({ role: 'tool', content: JSON.stringify(out) });
  }
  r = await client.chat({ model: model('main'), messages, tools, stream: false });
}
// then stream the final answer
```

`lib/ai/index.ts`: `getProvider()` reads `AI_PROVIDER`; validates `OLLAMA_BASE_URL` at startup (BR-11.2); calls `/api/tags` and hides AI if models are missing (FR-11.8); wraps the provider with the optional fallback (FR-11.9). Apply the local-model limits: last 10 chat turns, 30 search rows.

Example `.env` for Ollama on another PC on the same Wi-Fi:

```
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_ALLOW_LAN=true
OLLAMA_MODEL_FAST=<model tag>
OLLAMA_MODEL_MAIN=<model tag>
OLLAMA_KEEP_ALIVE=10m
AI_FALLBACK_PROVIDER=anthropic   # optional
```

### Step 3: evaluate (T7.7)

See "Quality evaluation" above. Only switch daily use to Ollama when the targets are met.

### Rollback and smoke test

- Rollback: `AI_PROVIDER=anthropic` and restart. No code or data change.
- Smoke test with Ollama: quick add "lunch 250, rickshaw 60 bkash" → preview shows 2 entries → newest `AiRequest.model` starts with `ollama:` → chat answers with real numbers → Settings shows "AI model: <tag> (local, Ollama)".

## Business rules

| ID | Rule |
| --- | --- |
| BR-11.1 | Every rule in spec 08 applies to both providers (server-only, Zod validation, read-only tools, user confirmation, quota, no user id/email/name in prompts) |
| BR-11.2 | `OLLAMA_BASE_URL` may be `http://localhost`, or plain HTTP to a private LAN address only when `OLLAMA_ALLOW_LAN=true` and `NODE_ENV` is not `production`; anything else must be HTTPS with `OLLAMA_API_KEY`. The server refuses every other URL at startup with a clear config error |
| BR-11.3 | The quota (`AI_DAILY_LIMIT`) still applies with Ollama; it may be raised for local use but not removed |
| BR-11.4 | Switching provider never changes stored data or features; only answer quality and speed may differ |

## Quality evaluation (before using Ollama day to day)

Create `tests/ai-eval/quick-add.cases.json` with at least 30 real phrases (English, Bangla, Banglish, multi-entry, dates like "kal", repayments) and expected entries. A script `pnpm ai:eval` runs them against the configured provider and reports accuracy per field (kind, amount, category, date, person). Record results for each model tag in `docs/ai-eval.md`.

Accept a local model for daily use when kind and amount accuracy ≥ 95% and category ≥ 85%. The preview-and-confirm step (spec 08 FR-8.6) catches the rest.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-11.1 | `AI_PROVIDER=fake` | Run the spec 08 AI tests | All pass through the provider interface (no SDK imported in features) |
| AT-11.2 | `AI_PROVIDER=ollama`, mocked `/api/chat` returning `format` JSON | Quick add "lunch 250, rickshaw 60 bkash" | Preview shows 2 entries; `AiRequest.model` starts with `ollama:` |
| AT-11.3 | Mocked Ollama returns invalid JSON twice | Quick add | Error message; nothing written; one retry recorded |
| AT-11.4 | Mocked Ollama returns `tool_calls` for `search_transactions` | Chat about food | Tool runs with the session user; final text streams |
| AT-11.5 | `OLLAMA_BASE_URL` unreachable, `AI_FALLBACK_PROVIDER=anthropic` (fake) | Insights | Answer comes from the fallback; switch logged |
| AT-11.6 | `OLLAMA_BASE_URL=http://192.168.1.50:11434` | Server start (a) without `OLLAMA_ALLOW_LAN`, (b) with it in development, (c) with it in production | (a) refuses, (b) starts, (c) refuses (BR-11.2) |
| AT-11.8 | `OLLAMA_BASE_URL=http://8.8.8.8:11434`, `OLLAMA_ALLOW_LAN=true` | Server start | Refuses: public IP over plain HTTP |
| AT-11.7 | Configured model not pulled | Dev start | AI UI hidden; log says which model to pull |
