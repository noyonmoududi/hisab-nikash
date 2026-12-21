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

import { deletePayment } from "../actions";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";

// Spec 05 BR-5.5: deleting a payment asks for confirmation. Copy from the design prototype:
// "Delete payment?" / "<amount> on <date> for <name>" → "Payment removed".

type Props = {
  id: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function DeletePaymentDialog({ id, description, open, onOpenChange }: Props) {
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);

  function confirm(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the action answers
    startTransition(async () => {
      const result = await deletePayment(id);
      if (result.ok) {
        toast.success("Payment removed");
        onOpenChange(false);
      } else {
        toast.error(
          result.message === "Not found" ? "That payment no longer exists." : result.message,
        );
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete payment?</AlertDialogTitle>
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
