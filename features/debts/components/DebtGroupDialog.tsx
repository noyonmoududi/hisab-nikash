"use client";

import { HistoryDialog } from "@/components/shell/HistoryDialog";
import { Badge } from "@/components/ui/badge";
import type { DebtInfo } from "@/lib/domain/debt";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { KIND_BADGE } from "../copy";
import type { DebtFormOptions, DebtView } from "../queries";
import { newestFirst, type DebtGroup } from "../view";
import { BADGE_CLASS, chip, DebtRecord } from "./DebtRecord";

// Spec 05 FR-5.6, FR-5.11 (T5.4). The group's history modal: "<name> · <kind badge>", the
// group's totals, then one section per record, newest first, with its actions and history.

type Row = DebtView & { info: DebtInfo };

type Props = {
  group: DebtGroup<Row>;
  options: DebtFormOptions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function DebtGroupDialog({ group, options, open, onOpenChange }: Props) {
  const { money } = options;
  const lent = group.kind === "LENT";
  const n = group.debts.length;

  return (
    <HistoryDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${group.personName} · ${KIND_BADGE[group.kind]}`}
      badge={
        <Badge className={cn(chip, "w-fit", BADGE_CLASS[group.kind])}>
          {KIND_BADGE[group.kind]}
        </Badge>
      }
      description={
        <>
          {n} {n === 1 ? "record" : "records"} ·{" "}
          <b
            className={cn("font-semibold tabular-nums", lent ? "text-positive" : "text-money-out")}
          >
            {formatMoney(group.remaining, money)}
          </b>{" "}
          {lent ? "to receive" : "to pay"} · {lent ? "Received" : "Repaid"}{" "}
          {formatMoney(group.paid, money)} of {formatMoney(Math.round(group.total), money)}
        </>
      }
    >
      {newestFirst(group.debts).map((debt) => (
        <DebtRecord key={debt.id} debt={debt} options={options} />
      ))}
    </HistoryDialog>
  );
}
