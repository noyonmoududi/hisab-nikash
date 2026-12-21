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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { currencySymbol, type MoneySettings } from "@/lib/domain/money";

import { setBudgetOverride, upsertBudget } from "../actions";
import { ALL_VALUE, budgetTargetOptions } from "../options";
import type { BudgetCategory } from "../queries";
import { budgetInput, type BudgetInput } from "../schema";

// Spec 03 FR-3.1, FR-3.2, FR-3.8, BR-3.1, BR-3.2, BR-3.7. Copy from the design prototype's
// budgetForm(); "Apply to" (one-month override) is a HisabNikash addition.

type FormInput = z.input<typeof budgetInput> & { categoryId?: string };

export type BudgetSummary = {
  id: string;
  scope: "ALL" | "CATEGORY";
  categoryId: string | null;
  /** The repeating limit, Decimal as string. */
  limit: string;
};

/** FR-3.8: edit mode in the current or an upcoming month. */
export type OverrideContext = {
  month: string; // YYYY-MM
  label: string; // "December 2026"
  /** The month's limit (override or repeating), Decimal as string. */
  monthLimit: string;
  overridden: boolean;
};

type ApplyTo = "every" | "only";

type Props = {
  categories: BudgetCategory[];
  /** Every budget of the user, to hide taken targets. */
  budgets: BudgetSummary[];
  money: MoneySettings;
  /** Edit mode. */
  budget?: BudgetSummary;
  /** Edit mode in an editable month: offers "Apply to". */
  override?: OverrideContext;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function defaultsFor(
  firstValue: string | undefined,
  budget?: BudgetSummary,
  limitText?: string,
): FormInput {
  if (budget) {
    const limit = (limitText ?? budget.limit) as unknown as number;
    return budget.scope === "ALL"
      ? { scope: "ALL", limit }
      : { scope: "CATEGORY", categoryId: budget.categoryId ?? "", limit };
  }
  const limit = "" as unknown as number; // the input holds text; Zod coerces
  return !firstValue || firstValue === ALL_VALUE
    ? { scope: "ALL", limit }
    : { scope: "CATEGORY", categoryId: firstValue, limit };
}

export function BudgetDialog({
  categories,
  budgets,
  money,
  budget,
  override,
  trigger,
  open,
  onOpenChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = open ?? uncontrolledOpen;
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, SAVE);
  const editing = Boolean(budget);
  const initialApplyTo: ApplyTo = override?.overridden ? "only" : "every";
  const [applyTo, setApplyTo] = useState<ApplyTo>(initialApplyTo);
  const limitFor = (a: ApplyTo) => (a === "only" ? override?.monthLimit : budget?.limit);

  const options = budgetTargetOptions(categories, budgets, budget?.id);

  const form = useForm<FormInput, unknown, BudgetInput>({
    resolver: zodResolver(budgetInput),
    defaultValues: defaultsFor(options[0]?.value, budget, limitFor(initialApplyTo)),
  });

  function setOpen(next: boolean) {
    if (next) {
      form.reset(defaultsFor(options[0]?.value, budget, limitFor(initialApplyTo)));
      setApplyTo(initialApplyTo);
      setFormError(null);
    }
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const submit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const onlyThisMonth = applyTo === "only" && budget && override;
      const result = onlyThisMonth
        ? await setBudgetOverride({
            budgetId: budget.id,
            month: override.month,
            limit: values.limit,
          })
        : await upsertBudget(values, budget?.id);
      if (!result.ok) {
        const fieldErrors = Object.entries(result.fieldErrors ?? {});
        for (const [name, messages] of fieldErrors) {
          form.setError(name as keyof FormInput, { message: messages[0] });
        }
        if (fieldErrors.length === 0) setFormError(result.message);
        return;
      }
      toast.success(
        onlyThisMonth
          ? `Limit for ${override.label} saved`
          : editing
            ? "Budget updated"
            : "Budget added",
      );
      setOpen(false);
    });
  });

  const scope = form.watch("scope");
  const categoryId = form.watch("categoryId");
  const target = scope === "ALL" ? ALL_VALUE : (categoryId ?? "");

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="gap-3 rounded-2xl p-[18px] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold">
            {editing ? "Edit budget" : "Add budget"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            A category, or all spending, and its monthly limit.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate>
          <FieldGroup className="gap-3">
            {override ? (
              <Field className="gap-1">
                <FieldLabel id="budget-apply-label" className="text-muted-foreground">
                  Apply to
                </FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={0}
                  aria-labelledby="budget-apply-label"
                  value={applyTo}
                  onValueChange={(v) => {
                    if (v !== "every" && v !== "only") return; // keep one selected
                    setApplyTo(v);
                    form.setValue("limit", limitFor(v) as unknown as number);
                    form.clearErrors();
                    if (v === "only" && budget) {
                      // The category is locked to the budget's own (FR-3.8).
                      form.setValue("scope", budget.scope);
                      form.setValue("categoryId", budget.categoryId ?? undefined);
                    }
                  }}
                  className="w-full"
                >
                  <ToggleGroupItem value="every" className="h-10 flex-1 font-semibold">
                    Every month
                  </ToggleGroupItem>
                  <ToggleGroupItem value="only" className="h-10 flex-1 font-semibold">
                    Only {override.label}
                  </ToggleGroupItem>
                </ToggleGroup>
              </Field>
            ) : null}

            <Field data-invalid={Boolean(form.formState.errors.categoryId)} className="gap-1">
              <FieldLabel htmlFor="budget-category" className="text-muted-foreground">
                Category
              </FieldLabel>
              {options.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Every category already has a budget.
                </p>
              ) : (
                <Select
                  value={target}
                  disabled={applyTo === "only"}
                  onValueChange={(v) => {
                    if (v === ALL_VALUE) {
                      form.setValue("scope", "ALL");
                      form.setValue("categoryId", undefined);
                    } else {
                      form.setValue("scope", "CATEGORY");
                      form.setValue("categoryId", v);
                    }
                    form.clearErrors("categoryId");
                  }}
                >
                  <SelectTrigger id="budget-category" className="h-10 w-full">
                    <SelectValue placeholder="Choose a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.color ? (
                          <span
                            aria-hidden
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: o.color }}
                          />
                        ) : null}
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <FieldError errors={[form.formState.errors.categoryId]} />
            </Field>

            <Controller
              control={form.control}
              name="limit"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid} className="gap-1">
                  <FieldLabel htmlFor="budget-limit" className="text-muted-foreground">
                    Monthly limit ({currencySymbol(money)})
                  </FieldLabel>
                  <Input
                    id="budget-limit"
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

            <p className="text-[12.5px] text-muted-foreground">
              {applyTo === "only" && override
                ? `Only ${override.label} uses this limit. Other months keep the usual one.`
                : "“All spending” caps your total expenses for the month."}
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
                disabled={pending || options.length === 0}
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
