import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// A stand-in Ollama server for spec 11 AT-11.2–AT-11.8: a real HTTP server on 127.0.0.1, so the
// `ollama` client, its NDJSON parsing and the adapter's error mapping all run for real.
// `/api/chat` answers from a script (one reply per request); `/api/tags` lists `pulled` models.

export type OllamaReply =
  | { json: Record<string, unknown> } // `stream: false` body
  | { ndjson: Record<string, unknown>[] } // streamed lines
  | { status: number; error: string };

export type OllamaRequest = {
  path: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
};

/** A `stream: false` chat answer with `content` and token counts. */
export const chatReply = (content: string, usage = { prompt: 200, output: 40 }) => ({
  json: {
    model: "m",
    created_at: new Date().toISOString(),
    message: { role: "assistant", content },
    done: true,
    done_reason: "stop",
    prompt_eval_count: usage.prompt,
    eval_count: usage.output,
  },
});

/** A streamed answer: one line per text chunk, then the `done` line with token counts. */
export function streamReply(
  chunks: string[],
  opts: {
    toolCalls?: { name: string; arguments: unknown }[];
    prompt?: number;
    output?: number;
  } = {},
): OllamaReply {
  const line = (message: Record<string, unknown>, done = false) => ({
    model: "m",
    created_at: new Date().toISOString(),
    message: { role: "assistant", ...message },
    done,
  });
  return {
    ndjson: [
      ...chunks.map((content) => line({ content })),
      ...(opts.toolCalls
        ? [
            line({
              content: "",
              tool_calls: opts.toolCalls.map((c) => ({ function: c })),
            }),
          ]
        : []),
      {
        ...line({ content: "" }, true),
        done_reason: "stop",
        prompt_eval_count: opts.prompt ?? 100,
        eval_count: opts.output ?? 20,
      },
    ],
  };
}

export type FakeOllama = {
  url: string;
  requests: OllamaRequest[];
  /** `/api/chat` requests only. */
  readonly chats: OllamaRequest[];
  script(...replies: OllamaReply[]): void;
  pulled: string[];
  close(): Promise<void>;
};

export async function startFakeOllama(): Promise<FakeOllama> {
  const queue: OllamaReply[] = [];
  const requests: OllamaRequest[] = [];
  const state = { pulled: [] as string[] };

  const server: Server = createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (c: string) => (raw += c));
    req.on("end", () => {
      const path = req.url ?? "";
      requests.push({
        path,
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
      });
      if (path === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            models: state.pulled.map((name) => ({ name, model: name, size: 1, digest: "x" })),
          }),
        );
        return;
      }
      const reply = queue.shift();
      if (!reply) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "fake ollama: no scripted reply" }));
      } else if ("status" in reply) {
        res.writeHead(reply.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: reply.error }));
      } else if ("json" in reply) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply.json));
      } else {
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        for (const line of reply.ndjson) res.write(`${JSON.stringify(line)}\n`);
        res.end();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    get chats() {
      return requests.filter((r) => r.path === "/api/chat");
    },
    script(...replies) {
      queue.splice(0, queue.length, ...replies);
      requests.length = 0;
    },
    get pulled() {
      return state.pulled;
    },
    set pulled(tags: string[]) {
      state.pulled = tags;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A local URL nothing listens on (connection refused). */
export async function closedPortUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}
