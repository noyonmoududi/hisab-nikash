// Pure money helpers. No React, no Prisma. Callers convert Prisma.Decimal with Number() first.

export type NumberFormat = "LAKH" | "INTL";

export type MoneySettings = {
  /** Currency symbol, max 4 chars. Blank → ৳. */
  currency?: string | null;
  numberFormat?: NumberFormat;
};

export const DEFAULT_CURRENCY = "৳";
/** U+2212 MINUS SIGN, used for every negative amount on screen. */
export const MINUS = "−";

/** Round to 2 decimals (half away from zero), avoiding float artefacts such as 1.005. */
export function round2(n: number): number {
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(n) * 100 + 1e-9)) / 100;
}

/** The symbol `formatMoney` prints, e.g. for "Amount (৳)" labels. */
export function currencySymbol(settings?: MoneySettings): string {
  const s = settings?.currency?.trim();
  return s ? s : DEFAULT_CURRENCY;
}

function localeOf(settings?: MoneySettings): string {
  return settings?.numberFormat === "INTL" ? "en-US" : "en-IN";
}

/**
 * `৳1,00,000` (lakh) or `৳100,000` (international). No decimals at ≥ 100;
 * below 100, cents are shown only when present (`৳45.50`, `৳45`). Negatives use `−৳`.
 */
export function formatMoney(n: number, settings?: MoneySettings): string {
  const abs = Math.abs(round2(n));
  const whole = abs >= 100 || Number.isInteger(abs);
  const digits = whole ? 0 : 2;
  const body = new Intl.NumberFormat(localeOf(settings), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  // A value that rounds to 0 is never shown as negative.
  const negative = n < 0 && body !== "0";
  return `${negative ? MINUS : ""}${currencySymbol(settings)}${body}`;
}

const LAKH_UNITS = [
  { value: 1e7, suffix: "Cr" },
  { value: 1e5, suffix: "L" },
  { value: 1e3, suffix: "k" },
] as const;

const INTL_UNITS = [
  { value: 1e6, suffix: "M" },
  { value: 1e3, suffix: "k" },
] as const;

/**
 * Short form for chart axes: k, L, Cr (lakh) or k, M (international), at most one decimal.
 * `compactMoney(150000)` → `৳1.5L`; INTL → `৳150k`. Pass `{ symbol: false }` to drop the symbol.
 */
export function compactMoney(
  n: number,
  settings?: MoneySettings,
  opts: { symbol?: boolean } = {},
): string {
  const units = settings?.numberFormat === "INTL" ? INTL_UNITS : LAKH_UNITS;
  const abs = Math.abs(n);
  const unit = units.find((u) => abs >= u.value);
  const scaled = unit ? abs / unit.value : abs;
  const body =
    new Intl.NumberFormat("en-US", { maximumFractionDigits: unit ? 1 : 0 }).format(scaled) +
    (unit?.suffix ?? "");
  const negative = n < 0 && body !== "0";
  const symbol = opts.symbol === false ? "" : currencySymbol(settings);
  return `${negative ? MINUS : ""}${symbol}${body}`;
}
