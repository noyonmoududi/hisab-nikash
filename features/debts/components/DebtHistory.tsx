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
import { shortDay } from "@/features/savings/format";
import type { DebtInfo } from "@/lib/domain/debt";
import { formatMoney } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { OPENING_WORD, PAYMENT_WORD } from "../copy";
import type { DebtFormOptions, DebtPaymentView, DebtView } from "../queries";
import { DeletePaymentDialog } from "./DeletePaymentDialog";
import { PaymentDialog } from "./PaymentDialog";

// Spec 05 FR-5.6, BR-5.3, BR-5.5. Layout from the design prototype's histBlock()/debtHistory():
// dashed toggle "Show history (n)" (payments + the opening row), payments newest first, then
// the opening row, then "<Received> ৳X of ৳Y" with "৳Z left". Payment rows: edit, delete;
// opening row: edit (the record's own dialog, owned by the card). Labels follow the current
// kind (BR-5.3).

type Props = {
  debt: DebtView & { info: DebtInfo };
  options: DebtFormOptions;
  onEditRecord: () => void;
};

const row =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t py-1.5 first:border-t-0";

function RowMenu({
  label,
  onEdit,
  onDelete,
}: {
  label: string;
  onEdit: () => void;
  onDelete?: () => void;
}) {
  return (
    // modal={false}: the menu must not hold focus while a dialog opens.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={`Actions for ${label}`}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil aria-hidden />
          Edit
        </DropdownMenuItem>
        {onDelete ? (
          <DropdownMenuItem onSelect={onDelete}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DebtHistory({ debt, options, onEditRecord }: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DebtPaymentView | null>(null);
  const [deleting, setDeleting] = useState<DebtPaymentView | null>(null);
  const { money, today } = options;
  const { info } = debt;
  const lent = debt.kind === "LENT";
  const payWord = PAYMENT_WORD[debt.kind];
  const openingTitle = `${OPENING_WORD[debt.kind]} · ${shortDay(debt.date, today)}`;
  const openingSub = [debt.methodName, debt.countsInTotals ? null : "not counted"]
    .filter(Boolean)
    .join(" · ");

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between border-t border-dashed pt-2 text-[13px] font-semibold text-primary"
        >
          <span>
            {open ? "Hide" : "Show"} history ({debt.payments.length + 1})
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-3.5 transition-transform", open && "rotate-180")}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col text-[13px]">
          <ul aria-label={`${debt.personName} history`}>
            {debt.payments.map((p) => {
              const title = `${payWord} · ${shortDay(p.date, today)}`;
              const sub = [p.methodName, p.note].filter(Boolean).join(" · ");
              return (
                <li key={p.id} data-testid="debt-payment" className={row}>
                  <div className="min-w-0">
                    <p className="font-medium">{title}</p>
                    {sub ? (
                      <p className="truncate text-[12px] text-muted-foreground">{sub}</p>
                    ) : null}
                  </div>
                  <span
                    className={cn(
                      "font-bold whitespace-nowrap tabular-nums",
                      lent && "text-positive",
                    )}
                  >
                    {formatMoney(Number(p.amount), money)}
                  </span>
                  <RowMenu
                    label={title}
                    onEdit={() => setEditing(p)}
                    onDelete={() => setDeleting(p)}
                  />
                </li>
              );
            })}
            <li data-testid="debt-opening" className={row}>
              <div className="min-w-0">
                <p className="font-medium">{openingTitle}</p>
                {openingSub ? (
                  <p className="truncate text-[12px] text-muted-foreground">{openingSub}</p>
                ) : null}
              </div>
              <span
                className={cn("font-bold whitespace-nowrap tabular-nums", lent && "text-money-out")}
              >
                {formatMoney(Number(debt.amount), money)}
              </span>
              <RowMenu label={openingTitle} onEdit={onEditRecord} />
            </li>
          </ul>
          <div className="flex justify-between gap-2 border-t pt-1.5 pb-0.5 text-[12.5px] text-muted-foreground">
            <span>
              {payWord} {formatMoney(info.paid, money)} of{" "}
              {formatMoney(Math.round(info.total), money)}
            </span>
            <b className="text-foreground tabular-nums">
              {formatMoney(info.remaining, money)} left
            </b>
          </div>
        </div>
      </CollapsibleContent>

      {editing ? (
        <PaymentDialog
          key={editing.id}
          options={options}
          debt={debt}
          payment={editing}
          open
          onOpenChange={(o) => !o && setEditing(null)}
        />
      ) : null}
      {deleting ? (
        <DeletePaymentDialog
          key={deleting.id}
          id={deleting.id}
          description={`${formatMoney(Number(deleting.amount), money)} on ${shortDay(
            deleting.date,
            today,
          )} for ${debt.personName}`}
          open
          onOpenChange={(o) => !o && setDeleting(null)}
        />
      ) : null}
    </Collapsible>
  );
}
