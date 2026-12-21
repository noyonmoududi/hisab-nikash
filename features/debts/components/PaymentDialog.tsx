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
import { DateField } from "@/features/savings/components/DateField";
import type { DebtInfo } from "@/lib/domain/debt";
import { currencySymbol, formatMoney } from "@/lib/domain/money";

import type { ActionResult } from "@/lib/action-result";

import { addPayment, updatePayment, type AddPaymentResult } from "../actions";
import { paymentHelp, paymentMethodLabel, paymentTitle } from "../copy";
import type { DebtFormOptions, DebtPaymentView, DebtView } from "../queries";
import { paymentInput, type PaymentInput } from "../schema";

// Spec 05 FR-5.4, FR-5.6, BR-5.1, BR-5.4; AT-5.3. Copy from the design prototype's payForm():
// "Money received from <name>" / "Payment to <name>" / "Edit payment", the remaining and, for
// loans, the interest share. "Pay 1 EMI" opens it with `preset` = min(EMI, remaining).
// Also opened from a payment row on /transactions (FR-2.11).

type FormInput = z.input<typeof paymentInput>;

type Props = {
  options: DebtFormOptions;
  debt: DebtView & { info: DebtInfo };
  /** Edit mode. */
  payment?: DebtPaymentView;
  /** Add mode: the amount to start with ("Pay 1 EMI"). */
  preset?: number | null;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function defaultsFor(
  options: DebtFormOptions,
  debt: DebtView,
  payment?: DebtPaymentView,
  preset?: number | null,
): FormInput {
  if (payment) {
    return {
      debtId: debt.id,
      amount: payment.amount as unknown as number,
      date: payment.date,
      methodId: payment.methodId,
      note: payment.note ?? "",
    };
  }
  // Prototype: the record's own method if it still exists, else the default method.
  const recordMethod = options.methods.some((m) => m.id === debt.methodId) ? debt.methodId : null;
  return {
    debtId: debt.id,
    amount: (preset ? String(preset) : "") as unknown as number, // the input holds text
    date: options.today,
    methodId: recordMethod ?? options.defaultMethodId,
    note: "",
  };
}

export function PaymentDialog({
  options,
  debt,
  payment,
  preset,
  trigger,
  open,
  onOpenChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const { money } = options;

  const form = useForm<FormInput, unknown, PaymentInput>({
    resolver: zodResolver(paymentInput),
    defaultValues: defaultsFor(options, debt, payment, preset),
  });

  function setOpen(next: boolean) {
    if (next) {
      form.reset(defaultsFor(options, debt, payment, preset));
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      // updatePayment's schema ignores `debtId`: a payment stays on its record.
      const result: ActionResult<{ id: string } | AddPaymentResult> = payment
        ? await updatePayment(payment.id, values)
        : await addPayment(values);
      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) {
          setFormError(
            result.message === "Not found" ? "That record no longer exists." : result.message,
          );
        }
        return;
      }
      const added = "personName" in result.data ? result.data : null;
      if (!added) toast.success("Payment updated");
      else if (added.settled) toast.success(`${added.personName}: fully settled`);
      else toast.success(`${formatMoney(values.amount, money)} recorded`);
      setOpen(false);
    });
  });

  const title = payment ? "Edit payment" : paymentTitle(debt.kind, debt.personName);

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">{title}</DialogTitle>
          <DialogDescription className="text-[12.5px] text-muted-foreground">
            Remaining:{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatMoney(debt.info.remaining, money)}
            </b>
            . {paymentHelp(debt.kind, debt.info.interestShare)}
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
                    <FieldLabel htmlFor="payment-amount" className="text-muted-foreground">
                      Amount ({currencySymbol(money)})
                    </FieldLabel>
                    <Input
                      id="payment-amount"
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
                    <FieldLabel htmlFor="payment-date" className="text-muted-foreground">
                      Date
                    </FieldLabel>
                    <DateField
                      id="payment-date"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="methodId"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="payment-method" className="text-muted-foreground">
                      {paymentMethodLabel(debt.kind)}
                    </FieldLabel>
                    <Select
                      value={(field.value as string | null | undefined) ?? ""}
                      onValueChange={(v) => field.onChange(v || null)}
                    >
                      <SelectTrigger
                        id="payment-method"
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
              <Field data-invalid={Boolean(form.formState.errors.note)} className="gap-1">
                <FieldLabel htmlFor="payment-note" className="text-muted-foreground">
                  Note (optional)
                </FieldLabel>
                <Input
                  id="payment-note"
                  maxLength={120}
                  autoComplete="off"
                  className="h-10"
                  aria-invalid={Boolean(form.formState.errors.note)}
                  {...form.register("note")}
                />
                <FieldError errors={[form.formState.errors.note]} />
              </Field>
            </div>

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
                {payment ? "Save changes" : "Record"}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
