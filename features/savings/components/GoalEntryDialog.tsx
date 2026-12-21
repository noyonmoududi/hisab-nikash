"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { currencySymbol, formatMoney } from "@/lib/domain/money";

import { addGoalEntry, updateGoalEntry } from "../actions";
import type { GoalEntryOptions } from "../queries";
import { goalEntryInput, type GoalEntryInput } from "../schema";
import { DateField } from "./DateField";

// Spec 04 FR-4.3, FR-4.5, BR-4.2, BR-4.4. Copy from the design prototype's goalMove():
// "Add money to <goal>" / "Withdraw from <goal>" / "Edit savings entry".
// Also opened from the history on /transactions (FR-2.11).

type FormInput = z.input<typeof goalEntryInput>;
type Direction = GoalEntryInput["direction"];

/** An existing entry, for edit mode. */
export type EditableGoalEntry = {
  id: string;
  goalId: string;
  direction: Direction;
  amount: string; // absolute, Decimal as string
  date: string;
  methodId: string | null;
};

type Props = {
  options: GoalEntryOptions;
  /** Add mode: the goal and direction. */
  goal?: { id: string; name: string };
  direction?: Direction;
  /** Edit mode. */
  entry?: EditableGoalEntry;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function defaultsFor(
  options: GoalEntryOptions,
  goalId: string,
  direction: Direction,
  entry?: EditableGoalEntry,
): FormInput {
  if (entry) {
    return {
      goalId: entry.goalId,
      direction: entry.direction,
      amount: entry.amount as unknown as number,
      date: entry.date,
      methodId: entry.methodId,
    };
  }
  return {
    goalId,
    direction,
    amount: "" as unknown as number, // the input holds text; Zod coerces
    date: options.today,
    methodId: options.defaultMethodId,
  };
}

export function GoalEntryDialog({
  options,
  goal,
  direction: addDirection = "in",
  entry,
  trigger,
  open,
  onOpenChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const direction = entry?.direction ?? addDirection;
  const goalId = entry?.goalId ?? goal?.id ?? "";

  const form = useForm<FormInput, unknown, GoalEntryInput>({
    resolver: zodResolver(goalEntryInput),
    defaultValues: defaultsFor(options, goalId, direction, entry),
  });

  function setOpen(next: boolean) {
    if (next) {
      form.reset(defaultsFor(options, goalId, direction, entry));
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = entry ? await updateGoalEntry(entry.id, values) : await addGoalEntry(values);
      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) setFormError(result.message);
        return;
      }
      const amount = formatMoney(values.amount, options.money);
      toast.success(
        entry
          ? "Savings entry updated"
          : direction === "in"
            ? `${amount} added to ${goal?.name}`
            : `${amount} withdrawn from ${goal?.name}`,
      );
      setOpen(false);
    });
  });

  const title = entry
    ? "Edit savings entry"
    : direction === "in"
      ? `Add money to ${goal?.name}`
      : `Withdraw from ${goal?.name}`;

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">{title}</DialogTitle>
          <DialogDescription className="sr-only">
            Amount, date and the payment method the money moved through.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate>
          <FieldGroup className="gap-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="amount"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="goal-entry-amount" className="text-muted-foreground">
                      Amount ({currencySymbol(options.money)})
                    </FieldLabel>
                    <Input
                      id="goal-entry-amount"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      autoFocus
                      className="h-10 tabular-nums"
                      aria-invalid={fieldState.invalid}
                      name={field.name}
                      ref={field.ref}
                      value={(field.value as unknown as string | number | undefined) ?? ""}
                      onChange={(e) => field.onChange(e.target.value)}
                      onBlur={field.onBlur}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="date"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="goal-entry-date" className="text-muted-foreground">
                      Date
                    </FieldLabel>
                    <DateField
                      id="goal-entry-date"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </div>

            <Controller
              control={form.control}
              name="methodId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid} className="gap-1">
                  <FieldLabel htmlFor="goal-entry-method" className="text-muted-foreground">
                    {direction === "in" ? "Moved from" : "Moved to"}
                  </FieldLabel>
                  <Select
                    value={field.value ?? ""}
                    onValueChange={(v) => field.onChange(v || null)}
                  >
                    <SelectTrigger
                      id="goal-entry-method"
                      className="h-10 w-full"
                      aria-invalid={fieldState.invalid}
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Choose a method" />
                    </SelectTrigger>
                    <SelectContent>
                      {options.methods.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />

            <p className="text-[12.5px] text-muted-foreground">
              {direction === "in"
                ? "Counted as money out (moved into the goal), not as spending."
                : "Counted as money back in."}
            </p>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}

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
                className="h-10 rounded-xl px-4 font-semibold"
                disabled={pending}
              >
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {entry ? "Save changes" : direction === "in" ? "Add to goal" : "Withdraw"}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
