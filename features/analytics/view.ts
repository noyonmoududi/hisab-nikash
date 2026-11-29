// Spec 07 › Periods, Formulas, FR-7.1–7.5: period ranges and the page's numbers. Pure.

import { addMonths, monthBounds, monthName } from "@/lib/domain/budget";
import { addDays, daysBetween, daysInMonth } from "@/lib/domain/dates";
import { round2 } from "@/lib/domain/money";

export const PERIODS = ["m0", "m1", "3", "6", "12"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABELS: Record<Period, string> = {
  m0: "This month",
  m1: "Last month",
  "3": "3 months",
  "6": "6 months",
  "12": "12 months",
};

/** `?period=` value → Period; anything else is the default "This month". */
export function parsePeriod(v: unknown): Period {
  return typeof v === "string" && (PERIODS as readonly string[]).includes(v) ? (v as Period) : "m0";
}

export type DateRange = { from: string; to: string }; // both inclusive, YYYY-MM-DD

export type PeriodRange = DateRange & {
  /** `YYYY-MM` keys of the period, oldest first. */
  months: string[];
  previous: DateRange;
  label: string;
};

const lastDay = (month: string) => addDays(monthBounds(month).to, -1);

const monthsEnding = (last: string, n: number) =>
  Array.from({ length: n }, (_, i) => addMonths(last, i - (n - 1)));

const shortMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

/** Spec 07 › Periods. "Compared with" is always whole months before the period's first month. */
export function periodRange(period: Period, today: string): PeriodRange {
  const current = today.slice(0, 7);
  const n = period === "m0" || period === "m1" ? 1 : Number(period);
  const last = period === "m1" ? addMonths(current, -1) : current;
  const months = monthsEnding(last, n);
  const first = months[0]!;
  const prevFirst = addMonths(first, -n);
  const prevLast = addMonths(first, -1);
  return {
    from: `${first}-01`,
    to: period === "m1" ? lastDay(last) : today,
    months,
    previous: { from: `${prevFirst}-01`, to: lastDay(prevLast) },
    label: n === 1 ? monthName(last) : `${shortMonth(first)} – ${shortMonth(last)}`,
  };
}

/** FR-7.2: the period's months, or the 6 months ending with its last month when shorter. */
export function chartMonths(range: Pick<PeriodRange, "months">): string[] {
  const { months } = range;
  return months.length >= 6 ? months : monthsEnding(months.at(-1)!, 6);
}

/** Inclusive days of a range ("Average per day"). */
export function inclusiveDays({ from, to }: DateRange): number {
  return Math.max(1, daysBetween(from, to) + 1);
}

/** (spent − previous) ÷ previous × 100, rounded; null ("—") when previous is 0. */
export function vsPrevious(spent: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((spent - previous) / previous) * 100);
}

/** Share of `total` in whole %, 0 for an empty total. */
export function sharePct(amount: number, total: number): number {
  return total > 0 ? Math.round((amount / total) * 100) : 0;
}

export const LOAN_INTEREST = "Loan interest";
export const LOAN_INTEREST_COLOR = "#a33b5c";
export const UNKNOWN_COLOR = "#7a7f8c";

const HEX = /^#[0-9a-f]{6}$/i;

/** Formulas › Category colour: the category's own colour, loan interest #a33b5c, else grey. */
export function categoryColor(color: string | null | undefined): string {
  return color && HEX.test(color) ? color : UNKNOWN_COLOR;
}

export type CategorySlice = { key: string; name: string; color: string; amount: number };

/** FR-7.3: category totals plus "Loan interest" when > 0, largest first. */
export function categorySlices(
  rows: { id: string; name: string; color: string | null; amount: number }[],
  interest: number,
): CategorySlice[] {
  const slices: CategorySlice[] = rows
    .filter((r) => r.amount > 0)
    .map((r) => ({ key: r.id, name: r.name, color: categoryColor(r.color), amount: r.amount }));
  if (interest > 0)
    slices.push({
      key: "loan-interest",
      name: LOAN_INTEREST,
      color: LOAN_INTEREST_COLOR,
      amount: interest,
    });
  return slices.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

export type CumulativePoint = {
  day: number;
  /** This month's running total, null after today. */
  current: number | null;
  /** Last month's running total, null past its last day. */
  previous: number | null;
};

/**
 * FR-7.4: x = day 1 … max(days this month, days last month). `running` maps each date of last
 * month and this month (up to today) to its running total within its own month.
 */
export function cumulativeSeries(running: Map<string, number>, today: string): CumulativePoint[] {
  const current = today.slice(0, 7);
  const previous = addMonths(current, -1);
  const curDays = daysInMonth(today);
  const prevDays = daysInMonth(`${previous}-01`);
  const todayDay = Number(today.slice(8, 10));
  const at = (month: string, d: number) =>
    running.get(`${month}-${String(d).padStart(2, "0")}`) ?? null;
  return Array.from({ length: Math.max(curDays, prevDays) }, (_, i) => {
    const d = i + 1;
    return {
      day: d,
      current: d <= todayDay ? (at(current, d) ?? 0) : null,
      previous: d <= prevDays ? (at(previous, d) ?? 0) : null,
    };
  });
}

/**
 * Adds loan interest (per date) into per-date running expense totals, keeping each month's
 * running sum separate. Both maps are keyed by `YYYY-MM-DD`; `running` must hold every date.
 */
export function addRunningInterest(
  running: Map<string, number>,
  interestByDay: Map<string, number>,
): Map<string, number> {
  const out = new Map<string, number>();
  let month = "";
  let extra = 0;
  for (const date of [...running.keys()].sort()) {
    if (date.slice(0, 7) !== month) {
      month = date.slice(0, 7);
      extra = 0;
    }
    extra = round2(extra + (interestByDay.get(date) ?? 0));
    out.set(date, round2(running.get(date)! + extra));
  }
  return out;
}
