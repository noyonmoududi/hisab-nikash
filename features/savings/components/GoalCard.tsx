"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { goalProgress, isDeadlinePassed, neededPerMonth, stillToSave } from "@/lib/domain/goal";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { goalColor, shortDay } from "../format";
import type { GoalEntryOptions, GoalView } from "../queries";
import { DeleteSavingsDialog } from "./DeleteSavingsDialog";
import { GoalDialog } from "./GoalDialog";
import { GoalEntryDialog } from "./GoalEntryDialog";
import { GoalHistory } from "./GoalHistory";
import { SavingsChart, type ChartMonth } from "./SavingsChart";

// Spec 04 FR-4.4, BR-4.5, BR-4.6 and the "target reached" edge case. Layout from the design
// prototype's goal `.card`: colour stripe, name + target, saved with % badge, bar,
// still to save, needed per month (or a "Passed" chip), its own mini graph of the last 6
// months (FR-4.8, T4.3), Add money / Withdraw, history.

type Props = {
  goal: GoalView;
  index: number;
  options: GoalEntryOptions;
  /** FR-4.8: this goal's net per month, oldest first. */
  chart?: ChartMonth[];
};

export function GoalCard({ goal, index, options, chart }: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { money, today } = options;
  const target = Number(goal.target);
  const saved = Number(goal.saved);
  const { pct, reached } = goalProgress(target, saved);
  const left = stillToSave(target, saved);
  const perMonth = neededPerMonth({ target, saved, deadline: goal.deadline, today });
  const passed = isDeadlinePassed(target, saved, goal.deadline, today);
  const color = goalColor(index);

  return (
    <article
      aria-label={`${goal.name} goal`}
      data-testid="goal-card"
      className="flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-[18px] border bg-card p-4"
    >
      <div aria-hidden className="-mx-4 -mt-4 mb-1 h-1" style={{ backgroundColor: color }} />

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{goal.name}</h2>
          <p className="text-[12.5px] text-muted-foreground">Target {formatMoney(target, money)}</p>
        </div>
        <div className="flex">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${goal.name}`}
            className="text-muted-foreground"
            onClick={() => setEditOpen(true)}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${goal.name}`}
            className="text-muted-foreground"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>

      <p className="flex items-center gap-2 font-heading text-[19px] font-semibold tabular-nums">
        <span data-testid="goal-saved">{formatMoney(saved, money)}</span>
        <Badge
          className={cn(
            "rounded-full px-2 font-sans text-[11.5px] font-semibold",
            reached ? "bg-accent text-positive" : "bg-accent text-primary",
          )}
        >
          {reached ? "Reached" : `${Math.round(pct)}%`}
        </Badge>
      </p>

      <Progress
        value={pct}
        aria-label={`${goal.name}: ${Math.round(pct)}% saved`}
        className="h-2 bg-muted [&_[data-slot=progress-indicator]]:bg-(--goal-color)"
        style={{ "--goal-color": color } as React.CSSProperties}
      />

      <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
        <span>Still to save</span>
        <b className="font-semibold text-foreground tabular-nums">{formatMoney(left, money)}</b>
      </div>

      {perMonth !== null && goal.deadline ? (
        <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
          <span>Needed per month to hit {shortDay(goal.deadline, today)}</span>
          <b className="font-semibold text-foreground tabular-nums">
            {formatMoney(perMonth, money)}
          </b>
        </div>
      ) : null}
      {passed && goal.deadline ? (
        <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
          <span>Deadline</span>
          <Badge className="rounded-full bg-money-out px-2 text-[11.5px] font-semibold text-card">
            Passed {shortDay(goal.deadline, today)}
          </Badge>
        </div>
      ) : null}

      {chart?.length ? (
        <div className="rounded-xl bg-muted/50 px-2.5 pt-1.5 pb-1">
          <p className="flex justify-between gap-2 text-[11.5px] text-muted-foreground">
            <span className="font-medium">Saved per month</span>
            <span>last 6 months</span>
          </p>
          <SavingsChart data={chart} money={money} color={color} name={goal.name} />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <GoalEntryDialog
          options={options}
          goal={goal}
          direction="in"
          trigger={
            <Button size="sm" className="rounded-xl font-semibold">
              Add money
            </Button>
          }
        />
        <GoalEntryDialog
          options={options}
          goal={goal}
          direction="out"
          trigger={
            <Button size="sm" variant="outline" className="rounded-xl font-semibold">
              Withdraw
            </Button>
          }
        />
      </div>

      <GoalHistory goal={goal} options={options} />

      <GoalDialog money={money} goal={goal} open={editOpen} onOpenChange={setEditOpen} />
      <DeleteSavingsDialog
        target={{ kind: "goal", id: goal.id }}
        description={`Delete “${goal.name}” and its ${formatMoney(saved, money)} history?`}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </article>
  );
}
