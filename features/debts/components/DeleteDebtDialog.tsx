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

import { deleteDebt } from "../actions";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";

// Spec 05 BR-5.5: deleting a record deletes its payments. Copy from the design prototype:
// "Delete record?" / "Delete <name> (<amount>) and all its payments?".

type Props = {
  id: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function DeleteDebtDialog({ id, description, open, onOpenChange }: Props) {
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);

  function confirm(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the action answers
    startTransition(async () => {
      const result = await deleteDebt(id);
      if (result.ok) {
        toast.success("Record deleted");
        onOpenChange(false);
      } else {
        toast.error(
          result.message === "Not found" ? "That record no longer exists." : result.message,
        );
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete record?</AlertDialogTitle>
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
