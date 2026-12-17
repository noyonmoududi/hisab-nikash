"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { addMonths, monthName } from "@/lib/domain/budget";

import {
  ANALYTICS_CONTENT_ID,
  isRangePeriod,
  MIN_MONTH,
  periodQuery,
  RANGE_LABELS,
  RANGES,
  type MonthPeriod,
  type Period,
} from "../view";

// Spec 07 › Route: a month stepper (‹ December 2026 ›, bound to `?month=YYYY-MM`, no param =
// this month) next to range tabs (`?period=3|6|12`). Styled like the prototype's `.seg`
// control, same as the debts tabs. Next is off at the current month; future months never show.

const SEG = "flex items-center rounded-[10px] border bg-muted p-[3px]";
const ARROW =
  "inline-flex size-[27px] items-center justify-center rounded-[7px] text-foreground/60 transition-colors hover:bg-background hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";

export function PeriodTabs({ period, today }: { period: Period; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending);

  const current = today.slice(0, 7);
  const isMonth = !isRangePeriod(period);
  const shown = isMonth ? period : current;
  const prev = addMonths(shown, -1);
  const next = addMonths(shown, 1);

  const go = (p: Period) =>
    startTransition(() => router.replace(`${pathname}${periodQuery(p, today)}`, { scroll: false }));

  return (
    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2" aria-busy={pending}>
      <div role="group" aria-label="Month" className={SEG}>
        <button
          type="button"
          className={ARROW}
          aria-label={`Previous month, ${monthName(prev)}`}
          disabled={prev < MIN_MONTH}
          onClick={() => go(prev as MonthPeriod)}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-pressed={isMonth}
          onClick={() => go(shown as MonthPeriod)}
          className={cn(
            "min-w-[124px] rounded-[7px] border border-transparent px-3 py-[5px] text-center text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
            isMonth
              ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
              : "text-foreground/60 hover:text-foreground dark:text-muted-foreground",
          )}
        >
          {monthName(shown)}
        </button>
        <button
          type="button"
          className={ARROW}
          aria-label={`Next month, ${monthName(next)}`}
          disabled={next > current}
          onClick={() => go(next as MonthPeriod)}
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      <Tabs
        value={isMonth ? "" : period}
        onValueChange={(v) => go(v as Period)}
        className="max-w-full min-w-0"
      >
        <TabsList
          aria-label="Range"
          className="h-auto max-w-full justify-start overflow-x-auto rounded-[10px] border bg-muted p-[3px]"
        >
          {RANGES.map((r) => (
            <TabsTrigger
              key={r}
              value={r}
              // Radix points aria-controls at a TabsContent; the page renders the content.
              aria-controls={ANALYTICS_CONTENT_ID}
              className="h-auto flex-none rounded-[7px] px-3 py-[5px] text-[13px] font-semibold"
            >
              {RANGE_LABELS[r]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}
