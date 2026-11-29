"use client";

import { ChevronDown, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MINUS, formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { shortDay } from "../format";
import type { GoalEntryOptions, GoalEntryView, GoalView } from "../queries";
import { DeleteSavingsDialog } from "./DeleteSavingsDialog";
import { GoalEntryDialog } from "./GoalEntryDialog";

// Spec 04 FR-4.5, FR-4.6; AT-4.4. Layout from the design prototype's histBlock()/goalHistory():
// dashed toggle "Show history (n)", rows newest first, footer with the totals.

type Props = { goal: GoalView; options: GoalEntryOptions };

export function GoalHistory({ goal, options }: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<GoalEntryView | null>(null);
  const [deleting, setDeleting] = useState<GoalEntryView | null>(null);
  const money = options.money;
  const n = goal.entries.length;
  const withdrawn = Number(goal.withdrawn);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between border-t border-dashed pt-2 text-[13px] font-semibold text-primary"
        >
          <span>
            {open ? "Hide" : "Show"} history ({n})
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-3.5 transition-transform", open && "rotate-180")}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {n === 0 ? (
          <p className="p-2.5 text-center text-sm text-muted-foreground">No deposits yet.</p>
        ) : (
          <div className="flex flex-col text-[13px]">
            <ul aria-label={`${goal.name} history`}>
              {goal.entries.map((e) => {
                const amount = Number(e.amount);
                const title = `${amount >= 0 ? "Added" : "Withdrawn"} · ${shortDay(e.date, options.today)}`;
                const sub = [e.methodName, e.isOpening ? "saved before tracking" : null]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li
                    key={e.id}
                    data-testid="goal-entry"
                    className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t py-1.5 first:border-t-0"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{title}</p>
                      {sub ? (
                        <p className="truncate text-[12px] text-muted-foreground">{sub}</p>
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "font-bold whitespace-nowrap tabular-nums",
                        amount >= 0 ? "text-positive" : "text-money-out",
                      )}
                    >
                      {amount >= 0 ? "+" : MINUS}
                      {formatMoney(Math.abs(amount), money)}
                    </span>
                    {/* modal={false}: the menu must not hold focus while a dialog opens. */}
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground"
                          aria-label={`Actions for ${title}`}
                        >
                          <MoreHorizontal aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(e)}>
                          <Pencil aria-hidden />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setDeleting(e)}>
                          <Trash2 aria-hidden />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-between gap-2 border-t pt-1.5 pb-0.5 text-[12.5px] text-muted-foreground">
              <span>
                Added {formatMoney(Number(goal.added), money)} · withdrawn{" "}
                {formatMoney(withdrawn, money)}
              </span>
              <b className="text-foreground tabular-nums">
                {formatMoney(Number(goal.saved), money)}
              </b>
            </div>
          </div>
        )}
      </CollapsibleContent>

      {editing ? (
        <GoalEntryDialog
          key={editing.id}
          options={options}
          entry={{
            id: editing.id,
            goalId: editing.goalId,
            direction: Number(editing.amount) >= 0 ? "in" : "out",
            amount: editing.amount.replace("-", ""),
            date: editing.date,
            methodId: editing.methodId,
          }}
          open
          onOpenChange={(o) => !o && setEditing(null)}
        />
      ) : null}
      {deleting ? (
        <DeleteSavingsDialog
          key={deleting.id}
          target={{ kind: "entry", id: deleting.id }}
          description={`${formatMoney(Math.abs(Number(deleting.amount)), money)} on ${shortDay(
            deleting.date,
            options.today,
          )} in ${goal.name}`}
          open
          onOpenChange={(o) => !o && setDeleting(null)}
        />
      ) : null}
    </Collapsible>
  );
}
