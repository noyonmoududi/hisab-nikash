"use client";

import { Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { BudgetState } from "@/lib/domain/budget";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { clearBudgetOverride } from "../actions";
import type { BudgetCategory } from "../queries";
import { BudgetDialog, type BudgetSummary } from "./BudgetDialog";
import { DeleteBudgetDialog } from "./DeleteBudgetDialog";

// Spec 03 FR-3.2, FR-3.5, FR-3.8, FR-3.9, BR-3.3. Layout from the design prototype's budget
// `.card`: name + "Monthly limit", spent (large), coloured bar, status chip, "Left", projection.

export type BudgetCardData = BudgetSummary & {
  name: string;
  /** The selected month's limit (override or repeating), Decimal as string. */
  monthLimit: string;
  overridden: boolean;
  overrideCount: number;
  spent: number;
  pct: number;
  status: BudgetState;
  left: number;
  /** Current month only. */
  projection: number | null;
};

/** The selected month. `editable`: current or upcoming (BR-3.6). */
export type CardMonth = { key: string; label: string; shortLabel: string; editable: boolean };

const BAR: Record<BudgetState, string> = {
  ok: "[&_[data-slot=progress-indicator]]:bg-positive",
  warn: "[&_[data-slot=progress-indicator]]:bg-warning",
  over: "[&_[data-slot=progress-indicator]]:bg-money-out",
};

const CHIP: Record<BudgetState, string> = {
  ok: "bg-accent text-positive",
  warn: "bg-warning/15 text-warning-text",
  over: "bg-money-out text-card",
};

type Props = {
  card: BudgetCardData;
  month: CardMonth;
  categories: BudgetCategory[];
  budgets: BudgetSummary[];
  money: MoneySettings;
};

export function BudgetCard({ card, month, categories, budgets, money }: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [resetting, startReset] = useTransition();
  useRefreshOnPending(resetting, SAVE);
  const limit = Number(card.monthLimit);
  const usualText = formatMoney(Number(card.limit), money);
  const chip =
    card.status === "over"
      ? `Over by ${formatMoney(-card.left, money)}`
      : `${Math.round(card.pct)}% used`;

  function useUsualLimit() {
    startReset(async () => {
      const result = await clearBudgetOverride(card.id, month.key);
      if (result.ok) toast.success(`${card.name} is back to ${usualText} for ${month.label}`);
      else toast.error(result.message);
    });
  }

  return (
    <article
      aria-label={`${card.name} budget`}
      data-testid="budget-card"
      data-status={card.status}
      className="flex min-w-0 flex-col gap-2.5 rounded-[18px] border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{card.name}</h2>
          <p className="text-[12.5px] text-muted-foreground">
            Monthly limit {formatMoney(limit, money)}
            {card.overridden ? (
              <span className="font-semibold text-primary"> · {month.shortLabel} only</span>
            ) : null}
          </p>
          {card.overridden ? (
            <p className="text-[12px] text-muted-foreground">usual {usualText}</p>
          ) : null}
        </div>
        <div className="flex">
          {card.overridden && month.editable ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Use usual limit for ${card.name} in ${month.label}`}
              title="Use usual limit"
              className="text-muted-foreground"
              disabled={resetting}
              onClick={useUsualLimit}
            >
              <RotateCcw aria-hidden />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${card.name} budget`}
            className="text-muted-foreground"
            onClick={() => setEditOpen(true)}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${card.name} budget`}
            className="text-muted-foreground"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>

      <p className="font-heading text-[19px] font-semibold tabular-nums">
        {formatMoney(card.spent, money)}
      </p>

      <Progress
        value={Math.min(100, card.pct)}
        aria-label={`${card.name}: ${Math.round(card.pct)}% of limit used`}
        className={cn("h-2 bg-muted", BAR[card.status])}
      />

      <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <Badge className={cn("rounded-full px-2 text-[11.5px] font-semibold", CHIP[card.status])}>
          {chip}
        </Badge>
        {card.left >= 0 ? (
          <span>
            Left{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatMoney(card.left, money)}
            </b>
          </span>
        ) : null}
      </div>

      {card.projection !== null ? (
        <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
          <span>At this pace by month end</span>
          <b
            className={cn(
              "font-semibold tabular-nums",
              card.projection > limit ? "text-money-out" : "text-foreground",
            )}
          >
            {formatMoney(Math.round(card.projection), money)}
          </b>
        </div>
      ) : null}

      <BudgetDialog
        categories={categories}
        budgets={budgets}
        money={money}
        budget={card}
        override={
          month.editable
            ? {
                month: month.key,
                label: month.label,
                monthLimit: card.monthLimit,
                overridden: card.overridden,
              }
            : undefined
        }
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteBudgetDialog
        id={card.id}
        name={card.name}
        limitText={usualText}
        hasOverrides={card.overrideCount > 0}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </article>
  );
}
