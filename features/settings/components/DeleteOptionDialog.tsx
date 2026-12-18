"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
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
import { INDICATOR_ONLY, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ActionResult } from "@/lib/action-result";

// FR-9.6: an unused option confirms and deletes; a used one opens "Move to" and moves its
// records first. Copy from the design prototype's deleteOption().

type Target = { id: string; name: string };

type Props = {
  noun: string; // "category", "payment method", "name"
  name: string;
  usage: number;
  usageText: string; // "4 expenses", "2 entries"
  /** Category only: it has a budget that moves, or goes with it when unused. */
  hasBudget?: boolean;
  targets: Target[]; // the other options, in list order
  defaultTargetId?: string;
  onDelete: (moveToId?: string) => Promise<ActionResult>;
  onClose: () => void;
};

export function DeleteOptionDialog(props: Props) {
  return props.usage > 0 ? <MoveAndDelete {...props} /> : <ConfirmDelete {...props} />;
}

function ConfirmDelete({ noun, name, hasBudget, onDelete, onClose }: Props) {
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);

  function confirm(e: React.MouseEvent) {
    e.preventDefault(); // keep the dialog open until the action answers
    startTransition(async () => {
      const result = await onDelete();
      if (result.ok) {
        toast.success(`${name} deleted`);
        onClose();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {noun}?</AlertDialogTitle>
          <AlertDialogDescription>
            Delete “{name}”? It isn&apos;t used anywhere.
            {hasBudget ? " Its budget is removed too." : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl font-semibold">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="rounded-xl font-semibold"
            disabled={pending}
            onClick={confirm}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function MoveAndDelete({
  name,
  usageText,
  hasBudget,
  targets,
  defaultTargetId,
  onDelete,
  onClose,
}: Props) {
  const [targetId, setTargetId] = useState(
    targets.some((t) => t.id === defaultTargetId) ? defaultTargetId! : (targets[0]?.id ?? ""),
  );
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const target = targets.find((t) => t.id === targetId);
    if (!target) return;
    startTransition(async () => {
      const result = await onDelete(target.id);
      if (result.ok) {
        toast.success(`${name} deleted, entries moved to ${target.name}`);
        onClose();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">Delete “{name}”?</DialogTitle>
          <DialogDescription>
            It&apos;s used on {usageText}. Choose where to move them.
            {hasBudget
              ? " Its budget will be moved too, or removed if the new category already has one."
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <Field className="gap-1">
            <FieldLabel htmlFor="option-move-to" className="text-muted-foreground">
              Move to
            </FieldLabel>
            <Select value={targetId} onValueChange={setTargetId}>
              <SelectTrigger id="option-move-to" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0 pt-1">
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-xl px-4 font-semibold"
              >
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              className="h-10 rounded-xl px-4 font-semibold"
              disabled={pending || !targetId}
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Move &amp; delete
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
