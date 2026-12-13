import "server-only";

import { AiExhaustedError, AiUnreachableError } from "./errors";
import type { AiProvider, AiTextStream, AiUsage } from "./provider";

// Spec 11 FR-11.9: with `AI_FALLBACK_PROVIDER` set, a request the primary provider can't reach
// (connection refused, timeout), or one it can't serve because every model is out of quota
// (spec 12 FR-12.15), is retried once on the fallback, and the switch is logged.
// Anything else (bad output, validation, busy, a stopped request) is never retried elsewhere.
// A stream falls back only if it failed before sending any text.

/** The failures the fallback takes over; anything else is the primary's answer. */
function canFallBack(error: unknown): error is AiUnreachableError | AiExhaustedError {
  return error instanceof AiUnreachableError || error instanceof AiExhaustedError;
}

function logSwitch(primary: AiProvider, fallback: AiProvider, error: Error) {
  const why = error instanceof AiExhaustedError ? "out of quota" : "unreachable";
  console.warn(`AI: ${primary.name} ${why} (${error.message}); using ${fallback.name} instead`);
}

function fallbackStream(
  primary: AiProvider,
  fallback: AiProvider,
  open: (provider: AiProvider) => AiTextStream,
): AiTextStream {
  let active: AiTextStream | undefined;
  let resolve!: (usage: Promise<AiUsage>) => void;
  const done = new Promise<Promise<AiUsage>>((r) => (resolve = r));

  async function* run(): AsyncGenerator<string> {
    try {
      active = open(primary);
      let sent = false;
      try {
        for await (const chunk of active) {
          sent = true;
          yield chunk;
        }
        return;
      } catch (error) {
        if (sent || !canFallBack(error)) throw error;
        logSwitch(primary, fallback, error);
      }
      active = open(fallback);
      yield* active;
    } finally {
      resolve(
        active
          ? active.usage()
          : Promise.resolve({ inputTokens: 0, outputTokens: 0, model: primary.name }),
      );
    }
  }
  return Object.assign(run(), { usage: () => done.then((usage) => usage) });
}

/** `primary`, retried once on `fallback` when it is unreachable. */
export function withFallback(primary: AiProvider, fallback: AiProvider): AiProvider {
  return {
    name: primary.name,
    async json(opts) {
      try {
        return await primary.json(opts);
      } catch (error) {
        if (!canFallBack(error)) throw error;
        logSwitch(primary, fallback, error);
        return fallback.json(opts);
      }
    },
    stream: (opts) => fallbackStream(primary, fallback, (p) => p.stream(opts)),
    chatWithTools: (opts) => fallbackStream(primary, fallback, (p) => p.chatWithTools(opts)),
  };
}
