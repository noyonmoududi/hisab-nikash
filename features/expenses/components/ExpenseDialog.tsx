"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format, parseISO } from "date-fns";
import { CalendarIcon, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { SAVE, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { calendarDropdownProps } from "@/lib/calendar";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { currencySymbol, formatMoney } from "@/lib/domain/money";

import { createExpense, updateExpense } from "../actions";
import type { ExpenseFormOptions } from "../queries";
import { expenseInput, type ExpenseInput } from "../schema";

// Spec 02 FR-2.1, FR-2.2; UI table "Expense form". Copy and layout from the design
// prototype's expense modal ("Add expense" / "Edit expense", two-column rows).

type FormInput = z.input<typeof expenseInput>;

/** An existing expense, for edit mode (T2.2 opens it from the history rows). */
export type EditableExpense = {
  id: string;
  amount: string; // Decimal as string
  date: string; // YYYY-MM-DD
  categoryId: string;
  methodId: string | null;
  note: string | null;
};

type Props = {
  options: ExpenseFormOptions;
  expense?: EditableExpense;
  /** Element that opens the dialog (uncontrolled use). */
  trigger?: React.ReactNode;
  /** Controlled use, e.g. from a row menu. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function defaultsFor(options: ExpenseFormOptions, expense?: EditableExpense): FormInput {
  if (expense) {
    return {
      amount: expense.amount as unknown as number, // the input holds text; Zod coerces
      date: expense.date,
      categoryId: expense.categoryId,
      methodId: expense.methodId,
      note: expense.note ?? "",
    };
  }
  return {
    amount: "" as unknown as number,
    date: options.today, // FR-2.1: today in Asia/Dhaka, from the server
    categoryId: options.categories[0]?.id ?? "",
    methodId: options.defaultMethodId, // FR-2.1: the default method
    note: "",
  };
}

/** `YYYY-MM-DD` ↔ local Date for the calendar (the day matters, never the time). */
const toLocalDate = (iso: string) => (iso ? parseISO(iso) : undefined);
const dateButtonLabel = (iso: string) =>
  iso ? format(parseISO(iso), "d MMM yyyy") : "Pick a date";

export function ExpenseDialog({ options, expense, trigger, open, onOpenChange }: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [dateOpen, setDateOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const editing = Boolean(expense);

  const form = useForm<FormInput, unknown, ExpenseInput>({
    resolver: zodResolver(expenseInput),
    defaultValues: defaultsFor(options, expense),
  });

  function setOpen(next: boolean) {
    if (next) {
      // Fresh form every time it opens: today's date, default method, no stale errors.
      form.reset(defaultsFor(options, expense));
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = expense
        ? await updateExpense(expense.id, values)
        : await createExpense(values);

      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) setFormError(result.message);
        return;
      }

      // FR-2.2 toasts.
      toast.success(
        editing
          ? "Expense updated"
          : `Expense of ${formatMoney(values.amount, options.money)} added`,
      );
      setOpen(false);
    });
  });

  const errors = form.formState.errors;

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">
            {editing ? "Edit expense" : "Add expense"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Amount, date, category, payment method and an optional note.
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
                    <FieldLabel htmlFor="expense-amount" className="text-muted-foreground">
                      Amount ({currencySymbol(options.money)})
                    </FieldLabel>
                    <Input
                      id="expense-amount"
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
                    <FieldLabel htmlFor="expense-date" className="text-muted-foreground">
                      Date
                    </FieldLabel>
                    <Popover open={dateOpen} onOpenChange={setDateOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          id="expense-date"
                          type="button"
                          variant="outline"
                          className="h-10 w-full justify-between font-normal"
                          aria-invalid={fieldState.invalid}
                        >
                          <span>{dateButtonLabel(field.value)}</span>
                          <CalendarIcon className="text-muted-foreground" aria-hidden />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          {...calendarDropdownProps}
                          selected={toLocalDate(field.value)}
                          defaultMonth={toLocalDate(field.value)}
                          onSelect={(d) => {
                            if (!d) return;
                            field.onChange(format(d, "yyyy-MM-dd"));
                            setDateOpen(false);
                          }}
                        />
                      </PopoverContent>
                    </Popover>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="expense-category" className="text-muted-foreground">
                      Category
                    </FieldLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="expense-category"
                        className="h-10 w-full"
                        aria-invalid={fieldState.invalid}
                        onBlur={field.onBlur}
                      >
                        <SelectValue placeholder="Choose a category" />
                      </SelectTrigger>
                      <SelectContent>
                        {options.categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            <span
                              aria-hidden
                              className="size-2.5 rounded-full"
                              style={{ backgroundColor: c.color }}
                            />
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />

              <Controller
                control={form.control}
                name="methodId"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="expense-method" className="text-muted-foreground">
                      Paid with
                    </FieldLabel>
                    <Select
                      value={field.value ?? ""}
                      onValueChange={(v) => field.onChange(v || null)}
                    >
                      <SelectTrigger
                        id="expense-method"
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
            </div>

            <Field data-invalid={Boolean(errors.note)} className="gap-1">
              <FieldLabel htmlFor="expense-note" className="text-muted-foreground">
                Note
              </FieldLabel>
              <Textarea
                id="expense-note"
                placeholder="e.g. Lunch with team"
                maxLength={120}
                rows={2}
                className="min-h-16 resize-y"
                aria-invalid={Boolean(errors.note)}
                {...form.register("note")}
              />
              <FieldError errors={[errors.note]} />
            </Field>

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
                {editing ? "Save changes" : "Add"}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
