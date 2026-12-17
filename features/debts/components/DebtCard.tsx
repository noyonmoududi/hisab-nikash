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

// Spec 05 FR-5.5. Layout from the design prototype's debt `.card`: kind badge, name,
// date · note, remaining ("to receive" / "to pay"), bar, paid of total with the due chip,
// loan terms with EMI, edit / delete, the payment buttons while open (FR-5.4: "Record money
// received" / "Record payment", "Pay 1 EMI" for loans) and the history (FR-5.6).

type Props = { debt: DebtView & { info: DebtInfo }; options: DebtFormOptions };

const BADGE_CLASS = {
  LENT: "bg-accent text-positive",
  BORROWED: "bg-money-out text-card",
  LOAN: "bg-accent text-primary",
} as const;

const chip = "rounded-full px-2 text-[11.5px] font-semibold";

export function DebtCard({ debt, options }: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [payPreset, setPayPreset] = useState<number | null | undefined>(undefined);
  const { money, today } = options;
  const { info } = debt;
  const lent = debt.kind === "LENT";
  const pct = info.total > 0 ? Math.min(100, (info.paid / info.total) * 100) : 0;
  const name = debt.personName;
  const emi = emiPreset(info);

  return (
    <article
      aria-label={`${KIND_BADGE[debt.kind]}: ${name}`}
      data-testid="debt-card"
      className="flex min-w-0 flex-col gap-2.5 rounded-[18px] border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Badge className={cn(chip, BADGE_CLASS[debt.kind])}>{KIND_BADGE[debt.kind]}</Badge>
          <h2 className="mt-1.5 truncate font-sans text-base font-semibold">{name}</h2>
          <p className="truncate text-[12.5px] text-muted-foreground">
            {shortDay(debt.date, today)}
            {debt.note ? ` · ${debt.note}` : ""}
          </p>
        </div>
        <div className="flex">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${name}`}
            className="text-muted-foreground"
            onClick={() => setEditOpen(true)}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${name}`}
            className="text-muted-foreground"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>

      <p className="font-heading text-[19px] font-semibold tabular-nums">
        <span data-testid="debt-remaining" className={lent ? "text-positive" : "text-money-out"}>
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

      <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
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
        <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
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
        <div className="flex flex-wrap gap-2">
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
    </article>
  );
}
