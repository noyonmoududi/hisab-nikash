"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useCallback, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteDebtDialog } from "@/features/debts/components/DeleteDebtDialog";
import { DeletePaymentDialog } from "@/features/debts/components/DeletePaymentDialog";
import { LedgerDebtEditor } from "@/features/debts/components/LedgerDebtEditor";
import { LedgerPaymentEditor } from "@/features/debts/components/LedgerPaymentEditor";
import { DeleteSavingsDialog } from "@/features/savings/components/DeleteSavingsDialog";
import { GoalEntryDialog } from "@/features/savings/components/GoalEntryDialog";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import { deleteExpense } from "../actions";
import { dayLabel, LEDGER_TOTALS_SCOPE } from "../filters";
import { KIND_LABELS, KIND_STYLE } from "../kinds";
import type { DayGroup, ExpenseFormOptions, LedgerRow } from "../queries";
import { ExpenseDialog, type EditableExpense } from "./ExpenseDialog";

// Spec 02 UI › List and Delete; FR-2.3, FR-2.4, FR-2.11. Day groups come from the server;
// this component adds the row menus, the edit dialog and the optimistic delete.
// Savings rows open the goal entry editors from spec 04 (FR-4.5); debt opening rows open the
// record editor from spec 05 (FR-5.2); payment rows open the payment editor (FR-5.6).

export type LabelledDay = DayGroup & { label: string };

type Props = {
  days: LabelledDay[];
  options: ExpenseFormOptions;
  /** Dashboard "Recent" (FR-6.6): one list without day headers; each row shows its date. */
  flat?: boolean;
};

/** "Today", "Yesterday", "12 Nov", or "12 Nov 2025" outside the current year. */
function rowDate(iso: string, today: string): string {
  return dayLabel(iso, today).split(" · ")[0]!;
}

function toEditable(row: LedgerRow): EditableExpense {
  return {
    id: row.sourceId,
    amount: row.amount,
    date: row.date,
    categoryId: row.categoryId ?? "",
    methodId: row.methodId,
    note: row.note,
  };
}

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

export function LedgerList({ days, options, flat = false }: Props) {
  const [removed, markRemoved] = useOptimistic<ReadonlySet<string>, string>(
    new Set(),
    (current, key) => new Set(current).add(key),
  );
  const [deletePending, startTransition] = useTransition();
  useRefreshOnPending(deletePending, LEDGER_TOTALS_SCOPE);
  const [editing, setEditing] = useState<LedgerRow | null>(null);
  const [deleting, setDeleting] = useState<LedgerRow | null>(null);
  const [deletingGoalEntry, setDeletingGoalEntry] = useState<LedgerRow | null>(null);
  const [deletingDebt, setDeletingDebt] = useState<LedgerRow | null>(null);
  const [deletingPayment, setDeletingPayment] = useState<LedgerRow | null>(null);
  const closeEditor = useCallback(() => setEditing(null), []);

  function confirmDelete(row: LedgerRow) {
    setDeleting(null);
    startTransition(async () => {
      markRemoved(row.key); // FR-2.3: removed at once, restored if the delete fails
      const result = await deleteExpense(row.sourceId);
      if (result.ok) toast.success("Transaction deleted");
      else
        toast.error(
          result.message === "Not found" ? "That entry no longer exists." : result.message,
        );
    });
  }

  const visible = days
    .map((d) => ({ ...d, entries: d.entries.filter((e) => !removed.has(e.key)) }))
    .filter((d) => d.entries.length > 0);

  const rowItem = (row: LedgerRow, date?: string) => (
    <LedgerRowItem
      key={row.key}
      row={row}
      date={date}
      money={options.money}
      onEdit={() => setEditing(row)}
      onDelete={() =>
        row.source === "goal"
          ? setDeletingGoalEntry(row)
          : row.source === "debt"
            ? setDeletingDebt(row)
            : row.source === "payment"
              ? setDeletingPayment(row)
              : setDeleting(row)
      }
    />
  );

  return (
    <>
      {flat ? (
        <ul>
          {visible.flatMap((day) =>
            day.entries.map((row) => rowItem(row, rowDate(row.date, options.today))),
          )}
        </ul>
      ) : (
        <div className="flex flex-col">
          {visible.map((day) => (
            <section key={day.date} aria-label={day.label} className="pt-3.5 first:pt-0">
              <h2 className="flex justify-between gap-2 border-b pb-1 font-sans text-[12.5px] font-semibold tracking-normal text-muted-foreground">
                <span>{day.label}</span>
                {Number(day.spent) > 0 ? (
                  <span className="tabular-nums">
                    Spent {formatMoney(Number(day.spent), options.money)}
                  </span>
                ) : null}
              </h2>
              <ul>{day.entries.map((row) => rowItem(row))}</ul>
            </section>
          ))}
        </div>
      )}

      {editing?.source === "debt" ? (
        <LedgerDebtEditor key={editing.key} debtId={editing.sourceId} onClose={closeEditor} />
      ) : editing?.source === "payment" ? (
        <LedgerPaymentEditor key={editing.key} paymentId={editing.sourceId} onClose={closeEditor} />
      ) : editing?.source === "goal" ? (
        <GoalEntryDialog
          key={editing.key}
          options={options}
          entry={{
            id: editing.sourceId,
            goalId: editing.parentId ?? "",
            direction: editing.kind === "saved" ? "in" : "out",
            amount: editing.amount,
            date: editing.date,
            methodId: editing.methodId,
          }}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        />
      ) : editing ? (
        <ExpenseDialog
          key={editing.key}
          options={options}
          expense={toEditable(editing)}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        />
      ) : null}

      {deletingGoalEntry ? (
        <DeleteSavingsDialog
          key={deletingGoalEntry.key}
          target={{ kind: "entry", id: deletingGoalEntry.sourceId }}
          description={`${deletingGoalEntry.title} · ${formatMoney(
            Number(deletingGoalEntry.amount),
            options.money,
          )} · ${shortDate(deletingGoalEntry.date)}`}
          open
          onOpenChange={(open) => {
            if (!open) setDeletingGoalEntry(null);
          }}
        />
      ) : null}

      {deletingDebt ? (
        <DeleteDebtDialog
          key={deletingDebt.key}
          id={deletingDebt.sourceId}
          description={`Delete ${deletingDebt.title} (${formatMoney(
            Number(deletingDebt.amount),
            options.money,
          )}) and all its payments?`}
          open
          onOpenChange={(open) => {
            if (!open) setDeletingDebt(null);
          }}
        />
      ) : null}

      {deletingPayment ? (
        <DeletePaymentDialog
          key={deletingPayment.key}
          id={deletingPayment.sourceId}
          description={`${deletingPayment.title} · ${formatMoney(
            Number(deletingPayment.amount),
            options.money,
          )} · ${shortDate(deletingPayment.date)}`}
          open
          onOpenChange={(open) => {
            if (!open) setDeletingPayment(null);
          }}
        />
      ) : null}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this expense?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `${deleting.note || deleting.categoryName || deleting.title} · ${formatMoney(
                    Number(deleting.amount),
                    options.money,
                  )} · ${shortDate(deleting.date)}. This can't be undone.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl font-semibold">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl font-semibold"
              onClick={() => deleting && confirmDelete(deleting)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function LedgerRowItem({
  row,
  date,
  money,
  onEdit,
  onDelete,
}: {
  row: LedgerRow;
  /** Flat list only: the row's date, first in the sub-line. */
  date?: string;
  money: MoneySettings;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const isExpense = row.source === "expense";
  const style = KIND_STYLE[row.kind];
  const iconColor = isExpense ? (row.categoryColor ?? style.color) : style.color;
  const glyph = isExpense ? (row.categoryName ?? row.title).slice(0, 1) : style.glyph;
  const sub = isExpense
    ? [date, row.categoryName, row.methodName]
    : [date, row.methodName, row.countsInTotals ? null : "not counted", row.note];
  const amount = `${row.flow > 0 ? "+" : "−"}${formatMoney(Number(row.amount), money)}`;

  return (
    <li
      data-testid="ledger-row"
      className="grid grid-cols-[34px_minmax(0,1fr)_auto_auto] items-center gap-3 border-t py-[9px] first:border-t-0"
    >
      <span
        aria-hidden
        className="grid size-[34px] place-items-center rounded-[10px] font-heading text-[13px] font-bold text-white"
        style={{ backgroundColor: iconColor }}
      >
        {glyph}
      </span>
      <div className="min-w-0">
        <p className="truncate font-semibold">{row.title}</p>
        <p className="flex min-w-0 items-center gap-1 truncate text-[12.5px] text-muted-foreground">
          {!isExpense ? (
            <span
              className="kind-chip rounded-full px-2 py-px text-[11.5px] font-semibold whitespace-nowrap"
              style={{ "--kind": style.color } as React.CSSProperties}
            >
              {KIND_LABELS[row.kind]}
            </span>
          ) : null}
          <span className="truncate">{sub.filter(Boolean).join(" · ")}</span>
        </p>
      </div>
      <span
        className={cn(
          "text-right font-bold whitespace-nowrap tabular-nums",
          row.flow > 0 && "text-positive",
          !row.countsInTotals && "text-muted-foreground",
        )}
      >
        {amount}
      </span>
      {/* modal={false}: the menu must not hold focus while the edit/delete dialog opens. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={`Actions for ${row.title}`}
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil aria-hidden />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onDelete}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
