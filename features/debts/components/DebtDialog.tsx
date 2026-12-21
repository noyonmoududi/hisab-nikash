"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm, useWatch, type Resolver } from "react-hook-form";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DateField } from "@/features/savings/components/DateField";
import {
  DEFAULT_INTEREST_METHOD,
  INTEREST_METHODS,
  type DebtKind,
  type InterestMethod,
} from "@/lib/domain/debt";
import { currencySymbol } from "@/lib/domain/money";

import { createDebt, updateDebt } from "../actions";
import {
  amountLabel,
  countsHelp,
  countsLabel,
  dueLabel,
  emiHint,
  INTEREST_METHOD_HELP,
  INTEREST_METHOD_LABEL,
  KIND_HELP,
  KIND_TOGGLE_LABEL,
  methodLabel,
  PERSON_LABEL,
} from "../copy";
import type { DebtFormOptions, DebtView } from "../queries";
import { DEBT_KINDS, debtInput, type DebtInput } from "../schema";
import { PersonCombobox } from "./PersonCombobox";

// Spec 05 FR-5.1–5.3, FR-5.9, BR-5.1–5.3. Copy from the design prototype's debtForm():
// "Add lent, borrowed or loan" / "Edit record". One form for all three kinds, so switching
// the type keeps every value (FR-5.2); a loan's rate and tenure stay as drafts while another
// type is selected and are only validated and sent for loans.

type FormInput = z.input<typeof debtInput>;

/** An existing record, for edit mode. */
export type EditableDebt = {
  id: string;
  kind: DebtKind;
  personName: string;
  amount: string;
  date: string;
  dueDate: string | null;
  methodId: string | null;
  note: string | null;
  countsInTotals: boolean;
  ratePct: string | null;
  tenureMonths: number | null;
  interestMethod: InterestMethod;
};

export function toEditableDebt(debt: DebtView): EditableDebt {
  return {
    id: debt.id,
    kind: debt.kind,
    personName: debt.personName,
    amount: debt.amount,
    date: debt.date,
    dueDate: debt.dueDate,
    methodId: debt.methodId,
    note: debt.note,
    countsInTotals: debt.countsInTotals,
    ratePct: debt.ratePct,
    tenureMonths: debt.tenureMonths,
    interestMethod: debt.interestMethod,
  };
}

type Props = {
  options: DebtFormOptions;
  /** Add mode: the type the toggle starts on (FR-5.1). */
  initialKind?: DebtKind;
  /** Edit mode. */
  debt?: EditableDebt;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** Text inputs hold strings; Zod coerces. */
const asText = (v: string | number | null | undefined) => (v ?? "") as unknown as number;

function defaultsFor(options: DebtFormOptions, kind: DebtKind, debt?: EditableDebt): FormInput {
  if (debt) {
    return {
      kind: debt.kind,
      personName: debt.personName,
      amount: asText(debt.amount),
      date: debt.date,
      dueDate: debt.dueDate ?? "",
      methodId: debt.methodId,
      note: debt.note ?? "",
      countsInTotals: debt.countsInTotals,
      ratePct: asText(debt.ratePct),
      tenureMonths: asText(debt.tenureMonths),
      interestMethod: debt.interestMethod,
    };
  }
  return {
    kind,
    personName: "",
    amount: asText(""),
    date: options.today,
    dueDate: "",
    methodId: options.defaultMethodId,
    note: "",
    countsInTotals: true,
    ratePct: asText(""),
    tenureMonths: asText(""),
    interestMethod: DEFAULT_INTEREST_METHOD,
  };
}

const zod = zodResolver(debtInput);

/** Loan drafts are ignored (not validated, not sent) unless the type is Loan. */
const resolver: Resolver<FormInput, unknown, DebtInput> = (values, context, options) =>
  zod(
    values.kind === "LOAN"
      ? values
      : { ...values, ratePct: undefined, tenureMonths: undefined, interestMethod: undefined },
    context,
    options as never,
  ) as ReturnType<Resolver<FormInput, unknown, DebtInput>>;

export function DebtDialog({
  options,
  initialKind = "LENT",
  debt,
  trigger,
  open,
  onOpenChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const editing = Boolean(debt);
  const symbol = currencySymbol(options.money);

  const form = useForm<FormInput, unknown, DebtInput>({
    resolver,
    defaultValues: defaultsFor(options, initialKind, debt),
  });
  const kind = useWatch({ control: form.control, name: "kind" });
  const [amount, ratePct, tenureMonths, interestMethod] = useWatch({
    control: form.control,
    name: ["amount", "ratePct", "tenureMonths", "interestMethod"],
  });
  // z.preprocess makes the input type `unknown`; the toggle only ever sets a method.
  const method = (interestMethod as InterestMethod | undefined) ?? DEFAULT_INTEREST_METHOD;

  function setOpen(next: boolean) {
    if (next) {
      form.reset(defaultsFor(options, initialKind, debt));
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = debt ? await updateDebt(debt.id, values) : await createDebt(values);
      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) {
          setFormError(
            result.message === "Not found"
              ? "That record, person or payment method no longer exists."
              : result.message,
          );
        }
        return;
      }
      toast.success(editing ? "Record updated" : "Record added");
      setOpen(false);
    });
  });

  const textInput = (
    name: "amount" | "ratePct" | "tenureMonths",
    id: string,
    inputMode: "decimal" | "numeric",
    placeholder?: string,
  ) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <>
          <Input
            id={id}
            inputMode={inputMode}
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
      <DialogContent className="max-h-[92dvh] gap-3 overflow-y-auto rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">
            {editing ? "Edit record" : "Add lent, borrowed or loan"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Money you lent, borrowed, or a loan with interest.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate>
          <FieldGroup className="gap-3">
            <Field className="gap-1">
              <FieldLabel id="debt-kind-label" className="text-muted-foreground">
                Type
              </FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={0}
                aria-labelledby="debt-kind-label"
                value={kind}
                onValueChange={(v) => {
                  if (!(DEBT_KINDS as readonly string[]).includes(v)) return; // keep one selected
                  form.setValue("kind", v as DebtKind);
                  form.clearErrors(["ratePct", "tenureMonths"]);
                }}
                className="self-start"
              >
                {DEBT_KINDS.map((k) => (
                  <ToggleGroupItem key={k} value={k} className="h-9 px-3 font-semibold">
                    {KIND_TOGGLE_LABEL[k]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <p className="text-[12.5px] text-muted-foreground">{KIND_HELP[kind]}</p>
            </Field>

            <Controller
              control={form.control}
              name="personName"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid} className="gap-1">
                  <FieldLabel htmlFor="debt-person" className="text-muted-foreground">
                    {PERSON_LABEL[kind]}
                  </FieldLabel>
                  <PersonCombobox
                    id="debt-person"
                    value={(field.value as string | undefined) ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    people={options.people}
                    placeholder={kind === "LOAN" ? "e.g. City Bank home loan" : "Name"}
                    invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.amount)} className="gap-1">
                <FieldLabel htmlFor="debt-amount" className="text-muted-foreground">
                  {amountLabel(kind, symbol)}
                </FieldLabel>
                {textInput("amount", "debt-amount", "decimal")}
              </Field>
              <Controller
                control={form.control}
                name="date"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="debt-date" className="text-muted-foreground">
                      Date
                    </FieldLabel>
                    <DateField
                      id="debt-date"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </div>

            {kind === "LOAN" ? (
              <>
                <Field className="gap-1">
                  <FieldLabel id="debt-method-label" className="text-muted-foreground">
                    Interest type
                  </FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    spacing={0}
                    aria-labelledby="debt-method-label"
                    value={method}
                    onValueChange={(v) => {
                      if (!(INTEREST_METHODS as readonly string[]).includes(v)) return;
                      form.setValue("interestMethod", v as InterestMethod);
                    }}
                    className="self-start"
                  >
                    {INTEREST_METHODS.map((m) => (
                      <ToggleGroupItem key={m} value={m} className="h-9 px-3 font-semibold">
                        {INTEREST_METHOD_LABEL[m]}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <p className="text-[12.5px] text-muted-foreground">
                    {INTEREST_METHOD_HELP[method]}
                  </p>
                </Field>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field data-invalid={Boolean(errors.ratePct)} className="gap-1">
                    <FieldLabel htmlFor="debt-rate" className="text-muted-foreground">
                      Interest rate (% per year)
                    </FieldLabel>
                    {textInput("ratePct", "debt-rate", "decimal", "e.g. 11")}
                  </Field>
                  <Field data-invalid={Boolean(errors.tenureMonths)} className="gap-1">
                    <FieldLabel htmlFor="debt-tenure" className="text-muted-foreground">
                      Tenure (months)
                    </FieldLabel>
                    {textInput("tenureMonths", "debt-tenure", "numeric", "e.g. 24")}
                  </Field>
                </div>
                <p
                  data-testid="emi-hint"
                  aria-live="polite"
                  className="text-[12.5px] text-muted-foreground"
                >
                  {emiHint(amount, ratePct, tenureMonths, method, options.money)}
                </p>
              </>
            ) : null}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="dueDate"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="debt-due" className="text-muted-foreground">
                      {dueLabel(kind)}
                    </FieldLabel>
                    <DateField
                      id="debt-due"
                      value={(field.value as string | undefined) || undefined}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                      clearable
                      placeholder="No due date"
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="methodId"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid} className="gap-1">
                    <FieldLabel htmlFor="debt-method" className="text-muted-foreground">
                      {methodLabel(kind)}
                    </FieldLabel>
                    <Select
                      value={(field.value as string | null | undefined) ?? ""}
                      onValueChange={(v) => field.onChange(v || null)}
                    >
                      <SelectTrigger
                        id="debt-method"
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
              <FieldLabel htmlFor="debt-note" className="text-muted-foreground">
                Note
              </FieldLabel>
              <Input
                id="debt-note"
                maxLength={120}
                autoComplete="off"
                className="h-10"
                aria-invalid={Boolean(errors.note)}
                {...form.register("note")}
              />
              <FieldError errors={[errors.note]} />
            </Field>

            <Controller
              control={form.control}
              name="countsInTotals"
              render={({ field }) => (
                <label className="flex items-start gap-2 text-[13px] leading-snug text-muted-foreground">
                  <Checkbox
                    className="mt-px"
                    checked={field.value ?? true}
                    onCheckedChange={(v) => field.onChange(v === true)}
                    aria-describedby="debt-counts-help"
                  />
                  <span>
                    <b className="font-semibold text-foreground">{countsLabel(kind)}</b>
                    <br />
                    <span id="debt-counts-help">{countsHelp(kind)}</span>
                  </span>
                </label>
              )}
            />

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
                Save
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
