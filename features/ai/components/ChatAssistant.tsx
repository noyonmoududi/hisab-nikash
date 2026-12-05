"use client";

import { Loader2, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { CHAT_MESSAGE_MAX, CHAT_STARTERS, chatWindow, type ChatMessage } from "../chat";
import { AiMarkdown } from "./AiMarkdown";

// Spec 08 Chat assistant FR-8.15–FR-8.17; task T7.4. Layout and copy from the design prototype
// (`#v-assistant`). History lives in this component's state only (FR-8.15, hard rule 11); each
// send posts the last 20 turns to `/api/ai/chat` and renders the streamed markdown into the
// assistant bubble. One request at a time; "Stop" aborts it (FR-8.17).

const FAILED = "The AI request didn't go through.";
const GREETING =
  "Hi! I can answer questions about your spending, budgets, savings and debts. Try one of the suggestions below.";

type Bubble = {
  id: number;
  role: ChatMessage["role"];
  content: string;
  /** Assistant only: still waiting for or receiving text. */
  pending?: boolean;
  stopped?: boolean;
  error?: string;
};

let nextId = 1;

export function ChatAssistant() {
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [bubbles]);

  function patch(id: number, change: Partial<Bubble>) {
    setBubbles((list) => list.map((b) => (b.id === id ? { ...b, ...change } : b)));
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (busy || !text) return;

    const user: Bubble = { id: nextId++, role: "user", content: text };
    const bot: Bubble = { id: nextId++, role: "assistant", content: "", pending: true };
    // Failed or stopped-empty answers have no content; chatWindow drops them.
    const history = chatWindow(
      [...bubbles, user].map((b) => ({ role: b.role, content: b.error ? "" : b.content })),
    );
    setBubbles((list) => [...list, user, bot]);
    setDraft("");
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let content = "";
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        patch(bot.id, { pending: false, error: body?.message ?? FAILED });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        content += decoder.decode(value, { stream: true });
        patch(bot.id, { content });
      }
      content += decoder.decode();
      patch(
        bot.id,
        content.trim() ? { content, pending: false } : { pending: false, error: FAILED },
      );
    } catch {
      if (controller.signal.aborted) patch(bot.id, { content, pending: false, stopped: true });
      else patch(bot.id, { content, pending: false, error: FAILED });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function newChat() {
    abortRef.current?.abort();
    abortRef.current = null;
    setBubbles([]);
    setDraft("");
    setBusy(false);
    inputRef.current?.focus();
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="AI assistant"
        description="Ask about your own spending in English, বাংলা or Banglish. It reads your transactions, budgets, goals and debts."
        actions={
          <Button type="button" variant="outline" onClick={newChat}>
            New chat
          </Button>
        }
      />

      <section
        aria-label="Chat"
        className="flex min-h-[360px] min-w-0 flex-col gap-3 rounded-[18px] border bg-card px-[18px] py-4"
      >
        <div
          ref={logRef}
          role="log"
          aria-label="Conversation"
          aria-busy={busy}
          className="flex max-h-[52vh] flex-col gap-2.5 overflow-auto pr-1 md:max-h-[58vh]"
        >
          {bubbles.length === 0 ? (
            <BotBubble>
              <p className="my-1">{GREETING}</p>
            </BotBubble>
          ) : (
            bubbles.map((b) =>
              b.role === "user" ? (
                <div
                  key={b.id}
                  data-role="user"
                  className="max-w-[82%] self-end rounded-[14px] rounded-br-[4px] bg-primary px-3.5 py-2.5 text-[14.5px] leading-[1.55] break-words whitespace-pre-wrap text-primary-foreground"
                >
                  {b.content}
                </div>
              ) : (
                <BotBubble key={b.id} pending={b.pending}>
                  {b.content ? (
                    <AiMarkdown
                      text={b.content}
                      className="text-[14.5px] leading-[1.55] [&_p]:my-1 [&_ul]:my-1"
                    />
                  ) : b.pending ? (
                    <span className="flex items-center gap-2 py-1 text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                      Thinking…
                    </span>
                  ) : null}
                  {b.stopped ? (
                    <p className="my-1 text-[12.5px] text-muted-foreground">Stopped.</p>
                  ) : null}
                  {b.error ? (
                    <p role="alert" className="my-1 text-sm font-medium text-money-out">
                      {b.error}
                    </p>
                  ) : null}
                </BotBubble>
              ),
            )
          )}
        </div>

        {bubbles.length === 0 ? (
          <div className="flex flex-wrap gap-1.5" aria-label="Suggestions" role="group">
            {CHAT_STARTERS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="rounded-full border bg-card px-3 py-[5px] text-[13px] text-muted-foreground hover:border-muted-foreground hover:text-foreground"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}

        <form
          className="mt-auto flex gap-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft);
          }}
        >
          <Input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask anything about your money…"
            aria-label="Message"
            maxLength={CHAT_MESSAGE_MAX}
            className="h-auto min-w-0 flex-1 rounded-[10px] px-3 py-2.5 text-[15px]"
          />
          {/* Separate keys: if React reused one <button> and flipped its type to "submit"
              mid-click, pressing Stop would submit the draft. */}
          {busy ? (
            <Button key="stop" type="button" variant="outline" onClick={stop} className="h-auto">
              <Square className="fill-current" aria-hidden />
              Stop
            </Button>
          ) : (
            <Button key="send" type="submit" disabled={!draft.trim()} className="h-auto">
              Send
            </Button>
          )}
        </form>
      </section>
    </div>
  );
}

function BotBubble({ children, pending }: { children: React.ReactNode; pending?: boolean }) {
  return (
    <div
      data-role="assistant"
      aria-busy={pending || undefined}
      className="max-w-[82%] self-start rounded-[14px] rounded-bl-[4px] border bg-muted px-3.5 py-2.5 text-[14.5px] leading-[1.55] break-words"
    >
      {children}
    </div>
  );
}
