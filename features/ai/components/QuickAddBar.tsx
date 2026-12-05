"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { QUICK_ADD_MESSAGES, QUICK_ADD_TEXT_MAX, type QuickAddResponse } from "../quick-add";
import { QuickAddReviewDialog, type QuickAddReview } from "./QuickAddReviewDialog";

// Spec 08 FR-8.1, FR-8.5; task T7.2. The AI quick-add bar in the app top bar (design prototype
// `.quick`): posts `{ text }` to `/api/ai/quick-add`, then opens "Check before adding".
// BR-8.4 errors come back from the route as `{ message }` and show as a toast.

const FAILED = "The AI request didn't go through.";

export function QuickAddBar() {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<QuickAddReview | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const note = text.trim();
    if (!note || loading) return;
    setLoading(true);
    try {
      const res = await fetch("/api/ai/quick-add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: note }),
      });
      const body = (await res.json().catch(() => null)) as
        (QuickAddResponse & { message?: string }) | { message?: string } | null;
      if (!res.ok || !body || !("entries" in body)) {
        toast.error(body?.message ?? FAILED);
        return;
      }
      if (body.entries.length === 0) {
        toast(body.skippedIncome ? QUICK_ADD_MESSAGES.onlyIncome : QUICK_ADD_MESSAGES.nothingFound);
        return;
      }
      setReview({ entries: body.entries, today: body.today, money: body.money });
    } catch {
      toast.error(FAILED);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <form
        onSubmit={submit}
        autoComplete="off"
        aria-label="Quick add with AI"
        className="flex items-center gap-2 rounded-[18px] border bg-card py-1.5 pr-1.5 pl-3.5 shadow-[0_1px_2px_rgba(15,30,25,.05),0_4px_16px_rgba(15,30,25,.05)] transition-[border-color,box-shadow] focus-within:border-primary focus-within:shadow-[0_0_0_3px_var(--accent)]"
      >
        <Sparkles className="size-[18px] shrink-0 text-primary" aria-hidden />
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={QUICK_ADD_TEXT_MAX}
          disabled={loading}
          aria-label="Add with AI"
          placeholder="Type it like you'd say it: “lunch 250, rickshaw 60 bkash” or “Rakib ke 2000 dhar dilam”"
          className="min-w-0 flex-1 border-0 bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <Button
          type="submit"
          className="h-10 rounded-xl px-4 font-semibold"
          disabled={loading || text.trim() === ""}
        >
          {loading ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Reading…
            </>
          ) : (
            "Add with AI"
          )}
        </Button>
      </form>
      <QuickAddReviewDialog
        review={review}
        onClose={() => setReview(null)}
        onApplied={() => {
          setReview(null);
          setText("");
          inputRef.current?.focus();
        }}
      />
    </>
  );
}
