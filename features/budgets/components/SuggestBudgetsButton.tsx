"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  SUGGESTION_MESSAGES,
  type BudgetSuggestion,
  type BudgetSuggestionsResponse,
} from "@/features/ai/budget-suggestions";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";

import { applyBudgetSuggestions } from "../actions";

// Spec 03 FR-3.6, spec 08 FR-8.11–FR-8.14; task T7.3. "Suggest with AI" posts to
// `/api/ai/budget-suggestions`, then the review dialog lists each suggestion with the current
// limit and a checkbox; "Apply selected" calls `applyBudgetSuggestions`. Copy and layout from
// the design prototype (`#suggestBudgetBtn`, `.preview-item`).

const FAILED = "The AI request didn't go through.";

type Review = { suggestions: BudgetSuggestion[]; money: MoneySettings };

export function SuggestBudgetsButton() {
  const [loading, setLoading] = useState(false);
  const [review, setReview] = useState<Review | null>(null);

  async function suggest() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch("/api/ai/budget-suggestions", { method: "POST" });
      const body = (await res.json().catch(() => null)) as
        (BudgetSuggestionsResponse & { message?: string }) | { message?: string } | null;
      if (!res.ok || !body || !("suggestions" in body)) {
        toast.error(body?.message ?? FAILED);
        return;
      }
      if (body.suggestions.length === 0) {
        toast(SUGGESTION_MESSAGES.nothingBack);
        return;
      }
      setReview({ suggestions: body.suggestions, money: body.money });
    } catch {
      toast.error(FAILED);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        onClick={suggest}
        disabled={loading}
        className="h-10 rounded-xl bg-accent px-4 font-semibold text-primary hover:bg-accent/70"
      >
        {loading ? (
          <>
            <Loader2 className="animate-spin" aria-hidden />
            Working…
          </>
        ) : (
          "Suggest with AI"
        )}
      </Button>
      <Dialog open={review !== null} onOpenChange={(open) => (open ? undefined : setReview(null))}>
        <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-[19px] font-semibold">Suggested budgets</DialogTitle>
            <DialogDescription className="text-[12.5px]">
              Based on your last 3 months. Untick any you don&apos;t want.
            </DialogDescription>
          </DialogHeader>
          {/* Keyed so a new set of suggestions starts with every box ticked again. */}
          {review ? (
            <ReviewForm
              key={review.suggestions.map((s) => `${s.name}${s.limit}`).join("|")}
              review={review}
              onApplied={() => setReview(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReviewForm({ review, onApplied }: { review: Review; onApplied: () => void }) {
  const [picked, setPicked] = useState<boolean[]>(() => review.suggestions.map(() => true));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const count = picked.filter(Boolean).length;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const chosen = review.suggestions.filter((_, i) => picked[i]);
    if (chosen.length === 0) return;
    setError(null);
    startTransition(async () => {
      const result = await applyBudgetSuggestions(
        chosen.map((s) =>
          s.scope === "ALL"
            ? { scope: "ALL", limit: s.limit }
            : { scope: "CATEGORY", categoryId: s.categoryId, limit: s.limit },
        ),
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const n = result.data.applied;
      toast.success(`${n} budget${n === 1 ? "" : "s"} applied`);
      onApplied();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2" aria-label="Suggested budgets">
        {review.suggestions.map((s, i) => (
          <li key={s.categoryId ?? "ALL"}>
            <label
              data-testid="budget-suggestion"
              className="flex cursor-pointer items-center gap-2.5 rounded-[10px] border bg-muted/60 px-2.5 py-2"
            >
              <Checkbox
                className="size-[18px]"
                checked={picked[i]}
                onCheckedChange={(v) =>
                  setPicked((prev) => prev.map((p, j) => (j === i ? v === true : p)))
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {s.name} · {formatMoney(s.limit, review.money)}
                  {s.currentLimit !== null ? (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      (now {formatMoney(Number(s.currentLimit), review.money)})
                    </span>
                  ) : null}
                </span>
                {s.reason ? (
                  <span className="block text-[12.5px] text-muted-foreground">{s.reason}</span>
                ) : null}
              </span>
            </label>
          </li>
        ))}
      </ul>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0 pt-1">
        <DialogClose asChild>
          <Button type="button" variant="outline" className="h-10 rounded-xl px-4 font-semibold">
            Cancel
          </Button>
        </DialogClose>
        <Button
          type="submit"
          className="h-10 rounded-xl px-4 font-semibold"
          disabled={pending || count === 0}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Apply selected
        </Button>
      </DialogFooter>
    </form>
  );
}
