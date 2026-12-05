import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { getAiClient, STREAM_TIMEOUT_MS } from "./client";
import { addUsage, assertAiQuota, logAiRequest, type AiUsage } from "./quota";
import { AI_TOOLS, runAiTool } from "./tools";

// Spec 08 FR-8.16; task T7.4. The chat's server-side tool loop: stream a reply; while it stops
// with `tool_use`, run the requested read-only tools for the session user (BR-8.2, AT-8.6), send
// the `tool_result`s back and stream the next reply, up to `MAX_TOOL_ROUNDS` times. Text from
// every round streams to the client as it arrives. The whole turn is one AiRequest row with the
// summed usage (spec 08 Rate limit).

export const MAX_TOOL_ROUNDS = 5;

/** Appended when the model still wants tools after `MAX_TOOL_ROUNDS` rounds. */
export const TOO_MANY_ROUNDS = "I couldn't finish looking that up. Try asking a narrower question.";

export type ChatLoopInput = {
  /** From `requireUser()`; every tool runs for this user only. */
  userId: string;
  /** Asia/Dhaka "today" for the tools' month maths. */
  today: string;
  model: string;
  system: Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: Anthropic.OutputConfig["effort"];
  /** Client disconnect or "Stop" (FR-8.17) aborts the current Anthropic stream. */
  signal?: AbortSignal;
};

const ZERO_USAGE: AiUsage = { input_tokens: 0, output_tokens: 0 };

/**
 * Checks the quota (so a 429 can still be a normal JSON response), then returns the turn's text
 * as UTF-8 chunks. Tool errors go back to the model as `is_error` results; SDK and database
 * errors error the stream.
 */
export async function streamChatWithTools(
  input: ChatLoopInput,
): Promise<ReadableStream<Uint8Array>> {
  await assertAiQuota(input.userId);

  const client = getAiClient();
  const encoder = new TextEncoder();
  const messages = [...input.messages];
  let current: { abort(): void } | null = null;
  let cancelled = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let usage = ZERO_USAGE;
      // One row per chat turn, even a stopped one, so every turn counts against the quota.
      // Written before the stream ends, so the row exists once the client has the whole answer.
      const log = () =>
        logAiRequest(input.userId, "chat", input.model, usage).catch((error) =>
          console.error("AI usage log failed", error),
        );
      const send = (text: string) => {
        if (!cancelled) controller.enqueue(encoder.encode(text));
      };
      try {
        let needsBreak = false; // a paragraph break between rounds that both wrote text
        for (let toolRounds = 0; !cancelled; toolRounds++) {
          const stream = client.messages.stream(
            {
              model: input.model,
              max_tokens: input.maxTokens ?? 4096,
              system: input.system,
              messages,
              tools: AI_TOOLS,
              ...(input.effort ? { output_config: { effort: input.effort } } : {}),
            },
            { timeout: STREAM_TIMEOUT_MS, signal: input.signal },
          );
          current = stream;

          let wroteText = false;
          for await (const event of stream) {
            if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
              if (needsBreak && !wroteText) send("\n\n");
              wroteText = true;
              send(event.delta.text);
            }
          }
          const final = await stream.finalMessage();
          usage = addUsage(usage, final.usage);
          if (wroteText) needsBreak = true;

          if (final.stop_reason !== "tool_use") break;
          if (toolRounds >= MAX_TOOL_ROUNDS) {
            send(needsBreak ? `\n\n${TOO_MANY_ROUNDS}` : TOO_MANY_ROUNDS);
            break;
          }

          const toolUses = final.content.filter(
            (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
          );
          const results = await Promise.all(
            toolUses.map((t) => runAiTool(input.userId, input.today, t.name, t.input)),
          );
          messages.push({
            role: "assistant",
            content: final.content as Anthropic.ContentBlockParam[],
          });
          messages.push({
            role: "user",
            content: toolUses.map((t, i) => ({
              type: "tool_result" as const,
              tool_use_id: t.id,
              content: results[i]!.content,
              ...(results[i]!.isError ? { is_error: true } : {}),
            })),
          });
        }
        await log();
        if (!cancelled) controller.close();
      } catch (error) {
        await log();
        if (!cancelled) {
          console.error("AI chat failed", error);
          controller.error(error);
        }
      }
    },
    cancel() {
      cancelled = true;
      current?.abort();
    },
  });
}
