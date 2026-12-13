import "server-only";

import {
  addUsage,
  type AiTextStream,
  type AiUsage,
  type ToolDef,
  type ToolResult,
} from "./provider";

// Shared stream plumbing for every provider adapter (spec 11). `runToolLoop` is the chat's
// server-side tool loop from spec 08 FR-8.16 / T7.4, written once: stream a reply; while the
// model asks for tools, run them (each `ToolDef` is already bound to the session user, BR-8.2),
// hand the results back and stream the next reply, up to `maxRounds` tool rounds. Text of every
// round streams as it arrives, rounds separated by a blank line. The usage is summed, so the
// whole turn is one AiRequest row (spec 08 Rate limit).

export const MAX_TOOL_ROUNDS = 5;

/** Appended when the model still wants tools after `MAX_TOOL_ROUNDS` rounds. */
export const TOO_MANY_ROUNDS = "I couldn't finish looking that up. Try asking a narrower question.";

/**
 * Wraps a generator as an `AiTextStream`. `track` adds a call's usage; `usage()` resolves with
 * the total once the generator ends, also when it fails or the reader stops early. The total
 * names the model of the latest call (`model` until then): a provider may switch models.
 */
export function textStream(
  model: string,
  body: (track: (usage: AiUsage) => void) => AsyncGenerator<string>,
): AiTextStream {
  let total: AiUsage = { inputTokens: 0, outputTokens: 0, model };
  let resolve!: (usage: AiUsage) => void;
  const done = new Promise<AiUsage>((r) => (resolve = r));

  async function* run(): AsyncGenerator<string> {
    try {
      yield* body((usage) => {
        total = { ...addUsage(total, usage), model: usage.model };
      });
    } finally {
      resolve(total);
    }
  }
  return Object.assign(run(), { usage: () => done });
}

export type ToolCall = { id: string; name: string; input: unknown };

/** One model call inside the loop. */
export type ModelRound = {
  text: AsyncIterable<string>;
  /** After `text` is drained: the call's usage and the tools it asks for (none = final answer). */
  finish(): Promise<{ usage: AiUsage; toolCalls: ToolCall[] }>;
};

/** What an adapter provides: its own message history in its own format. */
export type ToolLoopDriver = {
  /** Starts the next model call on the history so far. */
  next(): ModelRound;
  /** Appends the last reply and the results of its tool calls to the history. */
  addResults(calls: ToolCall[], results: ToolResult[]): void;
};

async function runTool(tools: ToolDef[], call: ToolCall): Promise<ToolResult> {
  const tool = tools.find((t) => t.name === call.name);
  if (!tool) return { content: `Unknown tool "${call.name}"`, isError: true };
  return tool.run(call.input);
}

export function runToolLoop(opts: {
  model: string;
  tools: ToolDef[];
  maxRounds: number;
  driver: ToolLoopDriver;
  signal?: AbortSignal;
}): AiTextStream {
  return textStream(opts.model, async function* (track) {
    let needsBreak = false; // a paragraph break between rounds that both wrote text
    for (let toolRounds = 0; !opts.signal?.aborted; toolRounds++) {
      const round = opts.driver.next();
      let wroteText = false;
      for await (const chunk of round.text) {
        if (!chunk) continue;
        if (needsBreak && !wroteText) yield "\n\n";
        wroteText = true;
        yield chunk;
      }
      const { usage, toolCalls } = await round.finish();
      track(usage);
      if (wroteText) needsBreak = true;

      if (toolCalls.length === 0) return;
      if (toolRounds >= opts.maxRounds) {
        yield needsBreak ? `\n\n${TOO_MANY_ROUNDS}` : TOO_MANY_ROUNDS;
        return;
      }
      const results = await Promise.all(toolCalls.map((c) => runTool(opts.tools, c)));
      opts.driver.addResults(toolCalls, results);
    }
  });
}
