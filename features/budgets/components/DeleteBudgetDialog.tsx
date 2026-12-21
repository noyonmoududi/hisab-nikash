"use client";

import { Loader2 } from "lucide-react";
import { useTransition } from "react";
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

import { deleteBudget } from "../actions";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";

// Spec 03 FR-3.2, BR-3.7: delete confirms that transactions stay (and one-month limits go). Copy from the prototype.

type Props = {
  id: string;
  name: string;
  limitText: string;
  /** BR-3.7: the budget has one-month limits, which are deleted with it. */
  hasOverrides?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function DeleteBudgetDialog({
  id,
  name,
  limitText,
  hasOverrides,
  open,
  onOpenChange,
}: Props) {
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);

  function confirm(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the action answers
    startTransition(async () => {
      const result = await deleteBudget(id);
      if (result.ok) {
        toast.success("Budget deleted");
        onOpenChange(false);
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete budget?</AlertDialogTitle>
          <AlertDialogDescription>
            Remove the {name} budget of {limitText}? Your transactions stay.
            {hasOverrides ? " Its one-month limits are removed too." : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={confirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
