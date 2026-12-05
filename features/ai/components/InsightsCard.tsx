"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { AiMarkdown } from "./AiMarkdown";

// Spec 06 FR-6.7, spec 08 FR-8.8–FR-8.10; task T7.3. "Analyse my month" posts to
// `/api/ai/insights` and renders the streamed markdown as it arrives. Copy and layout from the
// design prototype (`#insightPanel`). BR-8.4 errors arrive as JSON `{ message }` before the stream.

const FAILED = "The AI request didn't go through.";
const INTRO =
  "Get a short read on where your money went this month, how you're tracking against budgets, and one thing to try this week.";

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "streaming"; text: string }
  | { phase: "done"; text: string; at: string }
  | { phase: "error"; message: string; text: string };

const timeNow = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function InsightsCard() {
  const [state, setState] = useState<State>({ phase: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const busy = state.phase === "loading" || state.phase === "streaming";

  useEffect(() => () => abortRef.current?.abort(), []);

  async function analyse() {
    if (busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ phase: "loading" });
    let text = "";
    try {
      const res = await fetch("/api/ai/insights", { method: "POST", signal: controller.signal });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setState({ phase: "error", message: body?.message ?? FAILED, text: "" });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setState({ phase: "streaming", text });
      }
      text += decoder.decode();
      if (!text.trim()) {
        setState({ phase: "error", message: FAILED, text: "" });
        return;
      }
      setState({ phase: "done", text, at: timeNow() });
    } catch {
      if (controller.signal.aborted) return; // unmounted
      setState({ phase: "error", message: FAILED, text });
    }
  }

  return (
    <Card
      role="region"
      aria-label="AI insights"
      aria-busy={busy}
      className="min-w-0 gap-2.5 rounded-[18px] px-[18px] py-4 shadow-none ring-border"
    >
      <h2 className="flex items-center justify-between gap-2 text-base font-semibold">
        AI insights
        <Button
          type="button"
          size="sm"
          onClick={analyse}
          disabled={busy}
          className="h-8 rounded-xl bg-accent px-2.5 font-sans text-[13px] font-semibold text-primary hover:bg-accent/70"
        >
          {busy ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Thinking…
            </>
          ) : state.phase === "idle" ? (
            "Analyse my month"
          ) : (
            "Analyse again"
          )}
        </Button>
      </h2>

      <div aria-live="polite" data-testid="insights-output">
        {state.phase === "idle" ? (
          <p className="text-[14.5px] leading-[1.6] text-muted-foreground">{INTRO}</p>
        ) : null}
        {state.phase === "loading" ? (
          <p className="text-[14.5px] leading-[1.6] text-muted-foreground">
            Looking through this month…
          </p>
        ) : null}
        {"text" in state && state.text ? <AiMarkdown text={state.text} /> : null}
        {state.phase === "done" ? (
          <p className="text-[12.5px] text-muted-foreground">
            Generated {state.at} from your current data.
          </p>
        ) : null}
        {state.phase === "error" ? (
          <p role="alert" className="text-sm font-medium text-money-out">
            {state.message}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
