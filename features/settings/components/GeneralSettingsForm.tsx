"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { INDICATOR_ONLY, useRefreshOnPending } from "@/components/shell/RefreshState";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DEFAULT_CURRENCY } from "@/lib/domain/money";

import { updateSettings } from "../actions";
import type { MethodOption, UserSettingsView } from "../queries";
import { ALERT_PCTS, currencyInput, type SettingsPatch } from "../schema";

// Spec 09 › General preferences: each control saves on change (text debounced 500 ms) and
// toasts "Setting saved". Labels and option text from the design prototype's General panel.

const DEBOUNCE_MS = 500;

type Props = { settings: UserSettingsView; methods: MethodOption[] };

export function GeneralSettingsForm({ settings, methods }: Props) {
  const [values, setValues] = useState(settings);
  const [currencyText, setCurrencyText] = useState(settings.currency);
  const [currencyError, setCurrencyError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  // Settings stay on screen while saving: only the "Updating…" pill and top bar show.
  useRefreshOnPending(pending, INDICATOR_ONLY);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function save(patch: SettingsPatch, rollback: () => void) {
    startTransition(async () => {
      const result = await updateSettings(patch);
      if (result.ok) {
        toast.success("Setting saved");
      } else {
        rollback();
        toast.error(result.message);
      }
    });
  }

  function change<K extends keyof SettingsPatch>(key: K, value: NonNullable<SettingsPatch[K]>) {
    const previous = values[key as keyof UserSettingsView];
    setValues((v) => ({ ...v, [key]: value }));
    save({ [key]: value } as SettingsPatch, () => setValues((v) => ({ ...v, [key]: previous })));
  }

  function changeCurrency(text: string) {
    setCurrencyText(text);
    if (timer.current) clearTimeout(timer.current);
    const parsed = currencyInput.safeParse(text);
    if (!parsed.success) {
      setCurrencyError(parsed.error.issues[0]?.message);
      return;
    }
    setCurrencyError(undefined);
    timer.current = setTimeout(() => change("currency", parsed.data), DEBOUNCE_MS);
  }

  // Validate methods on the client too: a stale default (deleted method) shows as unselected.
  const defaultMethod = methods.some((m) => m.id === values.defaultMethodId)
    ? (values.defaultMethodId ?? "")
    : "";

  return (
    <div className="grid grid-cols-1 gap-3 min-[441px]:grid-cols-2">
      <Field data-invalid={Boolean(currencyError)} className="gap-1">
        <FieldLabel htmlFor="g-cur" className="text-muted-foreground">
          Currency symbol
        </FieldLabel>
        <Input
          id="g-cur"
          className="h-10"
          maxLength={4}
          autoComplete="off"
          placeholder={DEFAULT_CURRENCY}
          aria-invalid={Boolean(currencyError)}
          value={currencyText}
          onChange={(e) => changeCurrency(e.target.value)}
          onBlur={() => {
            if (!currencyText.trim()) setCurrencyText(DEFAULT_CURRENCY);
          }}
        />
        <FieldError errors={currencyError ? [{ message: currencyError }] : []} />
      </Field>

      <SettingSelect
        id="g-num"
        label="Number format"
        value={values.numberFormat}
        onChange={(v) => change("numberFormat", v as UserSettingsView["numberFormat"])}
        options={[
          { value: "LAKH", label: "1,00,000 (lakh)" },
          { value: "INTL", label: "100,000 (international)" },
        ]}
      />

      <SettingSelect
        id="g-def"
        label="Default payment method"
        value={defaultMethod}
        placeholder="Choose a method"
        onChange={(v) => change("defaultMethodId", v)}
        options={methods.map((m) => ({ value: m.id, label: m.name }))}
      />

      <SettingSelect
        id="g-alert"
        label="Budget warning at"
        value={String(values.alertPct)}
        onChange={(v) => change("alertPct", Number(v))}
        options={ALERT_PCTS.map((p) => ({ value: String(p), label: `${p}% of limit` }))}
      />

      <SettingSelect
        id="g-ai"
        label="AI replies in"
        value={values.aiLang}
        onChange={(v) => change("aiLang", v as UserSettingsView["aiLang"])}
        options={[
          { value: "EN", label: "English" },
          { value: "BN", label: "বাংলা" },
        ]}
      />
    </div>
  );
}

function SettingSelect({
  id,
  label,
  value,
  placeholder,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id} className="text-muted-foreground">
        {label}
      </FieldLabel>
      <Select value={value} onValueChange={(v) => v && v !== value && onChange(v)}>
        <SelectTrigger id={id} className="h-10 w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
