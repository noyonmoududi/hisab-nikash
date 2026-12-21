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

import { deleteGoal, deleteGoalEntry } from "../actions";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";

// Spec 04 BR-4.6 (goal delete shows the saved amount) and FR-4.5 (entry delete).
// Copy from the design prototype's confirm modals.

type Props = {
  /** What to delete. */
  target: { kind: "goal"; id: string } | { kind: "entry"; id: string };
  /** The question under the title, e.g. "Delete “Phone” and its ৳5,000 history?". */
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function DeleteSavingsDialog({ target, description, open, onOpenChange }: Props) {
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const isGoal = target.kind === "goal";

  function confirm(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the action answers
    startTransition(async () => {
      const result = isGoal ? await deleteGoal(target.id) : await deleteGoalEntry(target.id);
      if (result.ok) {
        toast.success(isGoal ? "Goal deleted" : "Savings entry removed");
        onOpenChange(false);
      } else {
        toast.error(
          result.message === "Not found" ? "That entry no longer exists." : result.message,
        );
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isGoal ? "Delete goal?" : "Delete savings entry?"}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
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
