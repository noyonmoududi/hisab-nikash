"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";

// FR-9.5 rename dialog: "The new name shows everywhere “X” is used."

type Props = {
  title: string; // e.g. "Rename category"
  currentName: string;
  maxLength: number;
  onRename: (name: string) => Promise<ActionResult>;
  onClose: () => void;
};

export function RenameOptionDialog({ title, currentName, maxLength, onRename, onClose }: Props) {
  const [value, setValue] = useState(currentName);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = value.trim().replace(/\s+/g, " ");
    if (!name) return setError("Enter a name.");
    if (name === currentName) return onClose();
    startTransition(async () => {
      const result = await onRename(name);
      if (result.ok) {
        toast.success(`Renamed to ${name}`);
        onClose();
      } else {
        setError(result.message);
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">{title}</DialogTitle>
          <DialogDescription>
            The new name shows everywhere “{currentName}” is used.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <Field data-invalid={Boolean(error)} className="gap-1">
            <FieldLabel htmlFor="option-rename" className="text-muted-foreground">
              New name
            </FieldLabel>
            <Input
              id="option-rename"
              className="h-10"
              autoFocus
              autoComplete="off"
              maxLength={maxLength}
              aria-invalid={Boolean(error)}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(undefined);
              }}
            />
            <FieldError errors={error ? [{ message: error }] : []} />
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
            <Button type="submit" className="h-10 rounded-xl px-4 font-semibold" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
