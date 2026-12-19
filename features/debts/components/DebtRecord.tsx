"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { shortDay } from "@/features/savings/format";
import { emiPreset, type DebtInfo } from "@/lib/domain/debt";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { INTEREST_METHOD_LABEL, KIND_BADGE, paymentButtonLabel } from "../copy";
import type { DebtFormOptions, DebtView } from "../queries";
import { DebtDialog, toEditableDebt } from "./DebtDialog";
import { DebtHistory } from "./DebtHistory";
import { DeleteDebtDialog } from "./DeleteDebtDialog";
import { PaymentDialog } from "./PaymentDialog";

// Spec 05 FR-5.6 (T5.4). One record of a person's group, as a section of the history modal
// (it was the whole card before grouping): date · note, remaining ("to receive" / "to pay"),
// bar, paid of total with the due chip, loan terms with EMI, edit / delete, the payment buttons
// while open (FR-5.4: "Record money received" / "Record payment", "Pay 1 EMI" for loans) and
// the record's history. Its dialogs render inside the modal, so Radix nests them.

type Props = { debt: DebtView & { info: DebtInfo }; options: DebtFormOptions };

export const BADGE_CLASS = {
  LENT: "bg-accent text-positive",
  BORROWED: "bg-money-out text-card",
  LOAN: "bg-accent text-primary",
} as const;

export const chip = "rounded-full px-2 text-[11.5px] font-semibold";

export function DebtRecord({ debt, options }: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [payPreset, setPayPreset] = useState<number | null | undefined>(undefined);
  const { money, today } = options;
  const { info } = debt;
  const lent = debt.kind === "LENT";
  const pct = info.total > 0 ? Math.min(100, (info.paid / info.total) * 100) : 0;
  const name = debt.personName;
  const emi = emiPreset(info);
  const when = shortDay(debt.date, today);
  // Several records of one person can share the modal: say which one the buttons act on.
  const which = `${name}, ${formatMoney(Number(debt.amount), money)} on ${when}`;

  return (
    <section
      aria-label={`${KIND_BADGE[debt.kind]} ${which}`}
      data-testid="debt-record"
      className="flex min-w-0 flex-col gap-2.5 rounded-2xl border bg-card p-3.5 sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-sans text-[15px] font-semibold">
            {formatMoney(Number(debt.amount), money)} · {when}
          </h3>
          {debt.note ? (
            <p className="truncate text-[12.5px] text-muted-foreground">{debt.note}</p>
          ) : null}
        </div>
        <div className="flex shrink-0">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${which}`}
            className="text-muted-foreground"
            onClick={() => setEditOpen(true)}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${which}`}
            className="text-muted-foreground"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>

      <p className="font-heading text-[17px] font-semibold tabular-nums">
        <span
          data-testid="debt-record-remaining"
          className={lent ? "text-positive" : "text-money-out"}
        >
          {formatMoney(info.remaining, money)}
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
          {lent ? "Received" : "Repaid"} {formatMoney(info.paid, money)} of{" "}
          {formatMoney(Math.round(info.total), money)}
        </span>
        {info.settled ? (
          <Badge className={cn(chip, "bg-accent text-positive")}>Settled</Badge>
        ) : info.overdue && debt.dueDate ? (
          <Badge data-testid="overdue-chip" className={cn(chip, "bg-destructive text-card")}>
            Overdue · {shortDay(debt.dueDate, today)}
          </Badge>
        ) : debt.dueDate ? (
          <Badge className={cn(chip, "bg-muted text-muted-foreground")}>
            Due {shortDay(debt.dueDate, today)}
          </Badge>
        ) : null}
      </div>

      {debt.kind === "LOAN" && info.emi !== null ? (
        <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
          <span>
            {formatMoney(Number(debt.amount), money)} at {Number(debt.ratePct ?? 0)}%{" "}
            {INTEREST_METHOD_LABEL[debt.interestMethod].toLowerCase()} for {debt.tenureMonths}{" "}
            months
          </span>
          <b className="font-semibold whitespace-nowrap text-foreground tabular-nums">
            EMI {formatMoney(Math.round(info.emi), money)}
          </b>
        </div>
      ) : null}

      {info.settled ? null : (
        <div className="flex flex-wrap gap-2 max-sm:[&>button]:flex-1">
          <Button size="sm" className="rounded-xl font-semibold" onClick={() => setPayPreset(null)}>
            {paymentButtonLabel(debt.kind)}
          </Button>
          {emi !== null ? (
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl font-semibold"
              onClick={() => setPayPreset(emi)}
            >
              Pay 1 EMI
            </Button>
          ) : null}
        </div>
      )}

      <DebtHistory debt={debt} options={options} onEditRecord={() => setEditOpen(true)} />

      {payPreset !== undefined ? (
        <PaymentDialog
          key={String(payPreset)}
          options={options}
          debt={debt}
          preset={payPreset}
          open
          onOpenChange={(o) => !o && setPayPreset(undefined)}
        />
      ) : null}
      <DebtDialog
        options={options}
        debt={toEditableDebt(debt)}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteDebtDialog
        id={debt.id}
        description={`Delete ${name} (${formatMoney(Number(debt.amount), money)}) and all its payments?`}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </section>
  );
}
