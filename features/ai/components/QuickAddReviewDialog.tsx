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
import { dayLabel } from "@/features/expenses/filters";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";

import { applyQuickAddEntries } from "../actions";
import { QUICK_ADD_KIND_LABELS, type NormalisedEntry } from "../quick-add";

// Spec 08 FR-8.6: "Check before adding". One checkbox per entry, all ticked; "Add selected"
// sends the ticked ones to `applyQuickAddEntries`. Layout and copy from the design prototype
// (`.preview-item`).

export type QuickAddReview = {
  entries: NormalisedEntry[];
  today: string;
  money: MoneySettings;
};

function describe(e: NormalisedEntry, today: string, money: MoneySettings): [string, string] {
  const main = `${QUICK_ADD_KIND_LABELS[e.kind]} · ${formatMoney(e.amount, money)}`;
  const sub = [
    e.categoryName,
    e.person,
    e.goal ? `Goal: ${e.goal}` : null,
    e.methodName,
    dayLabel(e.date, today).split(" · ")[0],
    e.note,
  ]
    .filter(Boolean)
    .join(" · ");
  return [main, sub];
}

export function QuickAddReviewDialog({
  review,
  onClose,
  onApplied,
}: {
  review: QuickAddReview | null;
  onClose: () => void;
  onApplied: () => void;
}) {
  return (
    <Dialog open={review !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">Check before adding</DialogTitle>
          <DialogDescription className="text-[12.5px]">AI read your note as:</DialogDescription>
        </DialogHeader>
        {/* Keyed so a new note starts with every box ticked again. */}
        {review ? (
          <ReviewForm
            key={review.entries.map((e) => `${e.kind}${e.amount}${e.note}`).join("|")}
            review={review}
            onApplied={onApplied}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ReviewForm({ review, onApplied }: { review: QuickAddReview; onApplied: () => void }) {
  const [picked, setPicked] = useState<boolean[]>(() => review.entries.map(() => true));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const count = picked.filter(Boolean).length;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const chosen = review.entries.filter((_, i) => picked[i]);
    if (chosen.length === 0) return;
    setError(null);
    startTransition(async () => {
      const result = await applyQuickAddEntries(chosen);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const { added, messages, skipped } = result.data;
      if (messages.length === 1) {
        if (added === 1) toast.success(messages[0]);
        else toast(messages[0]);
      } else if (added === 0) {
        toast("Nothing was added", { description: skipped.join(". ") });
      } else {
        toast.success(`${added} ${added === 1 ? "entry" : "entries"} added`, {
          description: skipped.length ? skipped.join(". ") : undefined,
        });
      }
      onApplied();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2" aria-label="Entries the AI found">
        {review.entries.map((entry, i) => {
          const [main, sub] = describe(entry, review.today, review.money);
          return (
            <li key={i}>
              <label
                data-testid="quick-add-entry"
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
                  <span className="block font-semibold">{main}</span>
                  {sub ? (
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {sub}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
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
          Add selected
        </Button>
      </DialogFooter>
    </form>
  );
}
