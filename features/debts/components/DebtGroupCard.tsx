"use client";

import { History } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { shortDay } from "@/features/savings/format";
import type { DebtInfo } from "@/lib/domain/debt";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { INTEREST_METHOD_LABEL, KIND_BADGE } from "../copy";
import type { DebtFormOptions, DebtView } from "../queries";
import type { DebtGroup } from "../view";
import { DebtGroupDialog } from "./DebtGroupDialog";
import { BADGE_CLASS, chip } from "./DebtRecord";

// Spec 05 FR-5.5 (T5.4). One card per person and kind: kind badge, name, "n records" (or
// date · note for one), remaining summed, bar, paid of total with the group's due chip, loan
// terms (one loan) or summed EMI (several), and "View history (n)", which opens the modal
// where payments, edits and deletes happen (FR-5.6).

type Row = DebtView & { info: DebtInfo };

type Props = { group: DebtGroup<Row>; options: DebtFormOptions };

export function DebtGroupCard({ group, options }: Props) {
  const [open, setOpen] = useState(false);
  const { money, today } = options;
  const lent = group.kind === "LENT";
  const name = group.personName;
  const n = group.debts.length;
  const single = n === 1 ? group.debts[0]! : null;
  const pct = group.total > 0 ? Math.min(100, (group.paid / group.total) * 100) : 0;

  return (
    <article
      aria-label={`${KIND_BADGE[group.kind]}: ${name}`}
      data-testid="debt-card"
      className="flex min-w-0 flex-col gap-2.5 rounded-[18px] border bg-card p-3.5 sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Badge className={cn(chip, BADGE_CLASS[group.kind])}>{KIND_BADGE[group.kind]}</Badge>
          <h2 className="mt-1.5 truncate font-sans text-base font-semibold">{name}</h2>
          <p data-testid="debt-card-sub" className="truncate text-[12.5px] text-muted-foreground">
            {single
              ? `${shortDay(single.date, today)}${single.note ? ` · ${single.note}` : ""}`
              : `${n} records`}
          </p>
        </div>
      </div>

      <p className="font-heading text-[19px] font-semibold tabular-nums">
        <span data-testid="debt-remaining" className={lent ? "text-positive" : "text-money-out"}>
          {formatMoney(group.remaining, money)}
        </span>{" "}
        <span className="font-sans text-[13px] font-medium text-muted-foreground">
          {lent ? "to receive" : "to pay"}
        </span>
      </p>

      <Progress
        value={pct}
        aria-label={`${name}: ${Math.round(pct)}% paid`}
        className="h-2 bg-muted [&_[data-slot=progress-indicator]]:bg-positive"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span>
          {lent ? "Received" : "Repaid"} {formatMoney(group.paid, money)} of{" "}
          {formatMoney(Math.round(group.total), money)}
        </span>
        {group.settled ? (
          <Badge className={cn(chip, "bg-accent text-positive")}>Settled</Badge>
        ) : group.overdue && group.dueDate ? (
          <Badge data-testid="overdue-chip" className={cn(chip, "bg-destructive text-card")}>
            Overdue · {shortDay(group.dueDate, today)}
          </Badge>
        ) : group.dueDate ? (
          <Badge className={cn(chip, "bg-muted text-muted-foreground")}>
            Due {shortDay(group.dueDate, today)}
          </Badge>
        ) : null}
      </div>

      {single && single.kind === "LOAN" && single.info.emi !== null ? (
        <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
          <span>
            {formatMoney(Number(single.amount), money)} at {Number(single.ratePct ?? 0)}%{" "}
            {INTEREST_METHOD_LABEL[single.interestMethod].toLowerCase()} for {single.tenureMonths}{" "}
            months
          </span>
          <b className="font-semibold whitespace-nowrap text-foreground tabular-nums">
            EMI {formatMoney(Math.round(single.info.emi), money)}
          </b>
        </div>
      ) : !single && group.emiPerMonth > 0 ? (
        <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
          <span>{n} loans</span>
          <b className="font-semibold whitespace-nowrap text-foreground tabular-nums">
            EMI {formatMoney(Math.round(group.emiPerMonth), money)} / month
          </b>
        </div>
      ) : null}

      <Button
        variant="outline"
        size="sm"
        className="mt-0.5 w-full rounded-xl font-semibold"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <History aria-hidden />
        View history ({group.historyCount})
      </Button>

      <DebtGroupDialog group={group} options={options} open={open} onOpenChange={setOpen} />
    </article>
  );
}
