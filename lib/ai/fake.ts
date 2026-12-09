import "server-only";

import { AiOutputError } from "./errors";
import type {
  AiProvider,
  AiTier,
  AiUsage,
  JsonRequest,
  StreamRequest,
  ToolChatRequest,
  ToolResult,
} from "./provider";
import { runToolLoop, textStream, type ToolCall } from "./tool-loop";

// Spec 11: the deterministic provider for tests (`AI_PROVIDER=fake`; never in production).
// Script it with `fakeProvider.script(...replies)`: every `json` / `stream` call and every model
// round inside `chatWithTools` takes the next reply. Calls and tool rounds are recorded so tests
// can check what was sent. Tools really run (bound to the session user), like with a real model.

export type FakeReply =
  | { json: unknown } // structured output
  | { text: string } // plain text (for `json`: a reply that isn't JSON)
  | { toolCalls: { name: string; input: unknown }[] } // chat: ask for tools
  | { error: unknown }; // thrown by the call

export const FAKE_USAGE = { inputTokens: 120, outputTokens: 30 } as const;

export const fakeModel = (tier: AiTier) => `fake-${tier}`;

export type FakeCall =
  | { method: "json"; opts: JsonRequest }
  | { method: "stream"; opts: StreamRequest }
  | { method: "chatWithTools"; opts: ToolChatRequest };

export type FakeToolRound = { calls: ToolCall[]; results: ToolResult[] };

const queue: FakeReply[] = [];
const calls: FakeCall[] = [];
const toolRounds: FakeToolRound[] = [];
let repliesUsed = 0;

function nextReply(): Exclude<FakeReply, { error: unknown }> {
  const reply = queue.shift();
  repliesUsed++;
  if (!reply) throw new Error(`Fake AI: no scripted reply left for model call ${repliesUsed}`);
  if ("error" in reply) throw reply.error;
  return reply;
}

const usage = (tier: AiTier): AiUsage => ({ ...FAKE_USAGE, model: fakeModel(tier) });

/** Text in a few chunks, like a real stream; whole code points, so Bangla and ৳ stay intact. */
async function* chunks(text: string, signal?: AbortSignal): AsyncGenerator<string> {
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += 8) {
    if (signal?.aborted) return;
    yield chars.slice(i, i + 8).join("");
  }
}

export const fakeProvider: AiProvider & {
  /** Replaces the script and clears the records. */
  script(...replies: FakeReply[]): void;
  /** Every interface call, in order. */
  readonly calls: readonly FakeCall[];
  /** Tool rounds of `chatWithTools`: what the model asked for and what the tools returned. */
  readonly toolRounds: readonly FakeToolRound[];
  /** Model calls made (each takes one reply). */
  readonly repliesUsed: number;
} = {
  name: "fake",

  script(...replies) {
    queue.splice(0, queue.length, ...replies);
    calls.length = 0;
    toolRounds.length = 0;
    repliesUsed = 0;
  },
  get calls() {
    return calls;
  },
  get toolRounds() {
    return toolRounds;
  },
  get repliesUsed() {
    return repliesUsed;
  },

  async json(opts) {
    calls.push({ method: "json", opts });
    const reply = nextReply();
    if ("json" in reply) return { data: reply.json, usage: usage(opts.tier) };
    if ("text" in reply) {
      try {
        return { data: JSON.parse(reply.text) as unknown, usage: usage(opts.tier) };
      } catch {
        throw new AiOutputError("response is not JSON", usage(opts.tier));
      }
    }
    throw new Error("Fake AI: json() got a tool-call reply");
  },

  stream(opts) {
    calls.push({ method: "stream", opts });
    return textStream(fakeModel(opts.tier), async function* (track) {
      const reply = nextReply();
      if (!("text" in reply)) throw new Error("Fake AI: stream() needs a text reply");
      yield* chunks(reply.text, opts.signal);
      track(usage(opts.tier));
    });
  },

  chatWithTools(opts) {
    calls.push({ method: "chatWithTools", opts });
    let pending: ToolCall[] = [];
    return runToolLoop({
      model: fakeModel("main"),
      tools: opts.tools,
      maxRounds: opts.maxRounds,
      signal: opts.signal,
      driver: {
        next() {
          const reply = nextReply();
          pending =
            "toolCalls" in reply
              ? reply.toolCalls.map((c, i) => ({ id: `fake_call_${i}`, ...c }))
              : [];
          const text = "text" in reply ? reply.text : "";
          return {
            text: chunks(text, opts.signal),
            finish: async () => ({ usage: usage("main"), toolCalls: pending }),
          };
        },
        addResults(callsMade, results) {
          toolRounds.push({ calls: callsMade, results });
        },
      },
    });
  },
};
