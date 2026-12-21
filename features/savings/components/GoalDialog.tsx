"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { currencySymbol, type MoneySettings } from "@/lib/domain/money";

import { createGoal, updateGoal } from "../actions";
import { createGoalInput, type CreateGoalInput } from "../schema";
import { DateField } from "./DateField";

// Spec 04 FR-4.1, FR-4.2, BR-4.1, BR-4.3. Copy from the design prototype's goalForm():
// "New savings goal" / "Edit goal". Editing changes name, target and date only.

type FormInput = z.input<typeof createGoalInput>;

export type EditableGoal = {
  id: string;
  name: string;
  target: string; // Decimal as string
  deadline: string | null;
};

type Props = {
  money: MoneySettings;
  goal?: EditableGoal;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function defaultsFor(goal?: EditableGoal): FormInput {
  return {
    name: goal?.name ?? "",
    target: (goal?.target ?? "") as unknown as number, // the input holds text; Zod coerces
    deadline: goal?.deadline ?? "",
    openingAmount: "",
    openingIsPre: true,
  };
}

export function GoalDialog({ money, goal, trigger, open, onOpenChange }: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const editing = Boolean(goal);
  const symbol = currencySymbol(money);

  const form = useForm<FormInput, unknown, CreateGoalInput>({
    resolver: zodResolver(createGoalInput),
    defaultValues: defaultsFor(goal),
  });

  function setOpen(next: boolean) {
    if (next) {
      form.reset(defaultsFor(goal));
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = goal
        ? await updateGoal(goal.id, {
            name: values.name,
            target: values.target,
            deadline: values.deadline ?? "",
          })
        : await createGoal(values);
      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) setFormError(result.message);
        return;
      }
      toast.success(editing ? "Goal updated" : `Goal “${values.name}” added`);
      setOpen(false);
    });
  });

  const textInput = (name: "target" | "openingAmount", id: string, placeholder?: string) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <>
          <Input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder={placeholder}
            className="h-10 tabular-nums"
            aria-invalid={fieldState.invalid}
            name={field.name}
            ref={field.ref}
            value={(field.value as unknown as string | number | undefined) ?? ""}
            onChange={(e) => field.onChange(e.target.value)}
            onBlur={field.onBlur}
          />
          <FieldError errors={[fieldState.error]} />
        </>
      )}
    />
  );

  const errors = form.formState.errors;

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">
            {editing ? "Edit goal" : "New savings goal"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            A name, a target amount and an optional target date.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate>
          <FieldGroup className="gap-3">
            <Field data-invalid={Boolean(errors.name)} className="gap-1">
              <FieldLabel htmlFor="goal-name" className="text-muted-foreground">
                Goal name
              </FieldLabel>
              <Input
                id="goal-name"
                placeholder="e.g. Emergency fund"
                maxLength={60}
                autoComplete="off"
                autoFocus
                className="h-10"
                aria-invalid={Boolean(errors.name)}
                {...form.register("name")}
              />
              <FieldError errors={[errors.name]} />
            </Field>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.target)} className="gap-1">
                <FieldLabel htmlFor="goal-target" className="text-muted-foreground">
                  Target ({symbol})
                </FieldLabel>
                {textInput("target", "goal-target")}
              </Field>
              <Controller
                control={form.control}
                name="deadline"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="goal-deadline" className="text-muted-foreground">
                      Target date (optional)
                    </FieldLabel>
                    <DateField
                      id="goal-deadline"
                      value={(field.value as string | undefined) || undefined}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                      clearable
                      placeholder="No date"
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </div>

            {editing ? null : (
              <>
                <Field data-invalid={Boolean(errors.openingAmount)} className="gap-1">
                  <FieldLabel htmlFor="goal-opening" className="text-muted-foreground">
                    Already saved (optional)
                  </FieldLabel>
                  {textInput("openingAmount", "goal-opening", "0")}
                </Field>
                <Controller
                  control={form.control}
                  name="openingIsPre"
                  render={({ field }) => (
                    <label className="flex items-start gap-2 text-[13px] leading-snug text-muted-foreground">
                      <Checkbox
                        className="mt-px"
                        checked={field.value ?? true}
                        onCheckedChange={(v) => field.onChange(v === true)}
                      />
                      <span>
                        I saved this before I started using HisabNikash. It counts toward the goal,
                        but not as money out.
                      </span>
                    </label>
                  )}
                />
              </>
            )}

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
                {editing ? "Save changes" : "Add goal"}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
