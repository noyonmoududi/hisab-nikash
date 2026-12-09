import type Anthropic from "@anthropic-ai/sdk";

import type { AnthropicClient } from "@/lib/ai/anthropic";

// A fake Anthropic SDK client for the Claude adapter's own tests (lib/ai/anthropic.ts). Feature
// tests use the fake provider (lib/ai/fake.ts) instead (spec 11 AT-11.1). Install with
// `setAnthropicClientForTests(fake.client)`. Each call to `messages.create` or
// `messages.stream` takes the next scripted reply and records its params.

export type FakeSdkReply =
  | { json: unknown } // structured output: the JSON text of the reply
  | { text: string; stopReason?: Anthropic.StopReason }
  | { toolUse: { name: string; input: unknown }[] }
  | { error: unknown }; // thrown by the call (e.g. an SDK RateLimitError)

export const FAKE_SDK_USAGE = { input_tokens: 120, output_tokens: 30 } as const;

export type FakeAnthropic = {
  client: AnthropicClient;
  /** Params of every call, in order. */
  calls: { method: "create" | "stream"; params: Anthropic.MessageCreateParams }[];
};

function toMessage(
  reply: Exclude<FakeSdkReply, { error: unknown }>,
  model: string,
): Anthropic.Message {
  let content: Anthropic.ContentBlock[];
  let stopReason: Anthropic.StopReason;
  if ("json" in reply) {
    content = [{ type: "text", text: JSON.stringify(reply.json), citations: null }];
    stopReason = "end_turn";
  } else if ("text" in reply) {
    content = [{ type: "text", text: reply.text, citations: null }];
    stopReason = reply.stopReason ?? "end_turn";
  } else {
    content = reply.toolUse.map((t, i) => ({
      type: "tool_use",
      id: `toolu_fake_${i}`,
      name: t.name,
      input: t.input,
      caller: { type: "direct" },
    })) as Anthropic.ContentBlock[];
    stopReason = "tool_use";
  }
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { ...FAKE_SDK_USAGE },
  } as unknown as Anthropic.Message;
}

/** Stream events for a message: text arrives in a few deltas, like the real API. */
function* eventsOf(message: Anthropic.Message): Generator<Anthropic.MessageStreamEvent> {
  for (const [index, block] of message.content.entries()) {
    if (block.type !== "text") continue;
    const chars = Array.from(block.text); // whole code points, so Bangla and ৳ stay intact
    const parts: string[] = [];
    for (let i = 0; i < chars.length; i += 8) parts.push(chars.slice(i, i + 8).join(""));
    for (const text of parts) {
      yield {
        type: "content_block_delta",
        index,
        delta: { type: "text_delta", text },
      } as Anthropic.MessageStreamEvent;
    }
  }
}

export function fakeAnthropicClient(script: FakeSdkReply[]): FakeAnthropic {
  const queue = [...script];
  const calls: FakeAnthropic["calls"] = [];

  function next(method: "create" | "stream", params: Anthropic.MessageCreateParams) {
    calls.push({ method, params });
    const reply = queue.shift();
    if (!reply) throw new Error(`Fake AI: no scripted reply left for call ${calls.length}`);
    if ("error" in reply) throw reply.error;
    return toMessage(reply, params.model);
  }

  const messages = {
    create: async (params: Anthropic.MessageCreateParams) => next("create", params),
    stream: (params: Anthropic.MessageCreateParams) => {
      const message = next("stream", params);
      let aborted = false;
      return {
        async *[Symbol.asyncIterator]() {
          for (const event of eventsOf(message)) {
            if (aborted) return;
            yield event;
          }
        },
        finalMessage: async () => message,
        abort: () => {
          aborted = true;
        },
      };
    },
  };

  return { client: { messages } as unknown as AnthropicClient, calls };
}
