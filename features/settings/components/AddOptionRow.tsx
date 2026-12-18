"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { INDICATOR_ONLY, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";

// Inline add row under each option list (prototype `.add-row`). Server messages, such as
// "“Food” already exists" (FR-9.4), come back as toasts like in the prototype.

type Props = {
  label: string; // accessible name of the text input
  placeholder: string;
  maxLength: number;
  before?: ReactNode; // the colour picker for categories
  onAdd: (name: string) => Promise<ActionResult<unknown>>;
  onAdded?: () => void;
};

export function AddOptionRow({ label, placeholder, maxLength, before, onAdd, onAdded }: Props) {
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = value.trim().replace(/\s+/g, " ");
    if (!name) return;
    startTransition(async () => {
      const result = await onAdd(name);
      if (result.ok) {
        setValue("");
        toast.success(`${name} added`);
        onAdded?.();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <form className="mt-2.5 flex items-center gap-2" onSubmit={submit} noValidate>
      {before}
      <Input
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        className="h-9 min-w-0 flex-1 bg-muted"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button
        type="submit"
        size="sm"
        className="h-8 rounded-xl px-3 font-semibold"
        disabled={pending}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        Add
      </Button>
    </form>
  );
}
