// Spec 07 › Periods, Formulas, FR-7.1–7.5: period ranges and the page's numbers. Pure.

import { addMonths, isMonthKey, monthBounds, monthName } from "@/lib/domain/budget";
import { addDays, daysBetween, daysInMonth } from "@/lib/domain/dates";
import { round2 } from "@/lib/domain/money";

/** The multi-month ranges, each ending with the current month. */
export const RANGES = ["3", "6", "12"] as const;
export type RangePeriod = (typeof RANGES)[number];
/** One calendar month, `YYYY-MM`. */
export type MonthPeriod = `${number}-${number}`;
/** Spec 07 › Periods: a single month (default: the current one) or a 3/6/12-month range. */
export type Period = MonthPeriod | RangePeriod;

export const RANGE_LABELS: Record<RangePeriod, string> = {
  "3": "3 months",
  "6": "6 months",
  "12": "12 months",
};

/** The earliest month the picker goes back to. */
export const MIN_MONTH = "2000-01";

export function isRangePeriod(p: Period): p is RangePeriod {
  return (RANGES as readonly string[]).includes(p);
}

const one = (v: unknown) => (Array.isArray(v) ? undefined : v);

/**
 * `?period=3|6|12` → that range; else `?month=YYYY-MM` (not after the current month, not before
 * MIN_MONTH) → that month; else the current month. Old links: `period=m1` → last month,
 * `period=m0` → this month.
 */
export function parsePeriod(params: { period?: unknown; month?: unknown }, today: string): Period {
  const current = today.slice(0, 7) as MonthPeriod;
  const period = one(params.period);
  const month = one(params.month);
  if (typeof period === "string" && (RANGES as readonly string[]).includes(period)) {
    return period as RangePeriod;
  }
  if (period === "m1") return addMonths(current, -1) as MonthPeriod;
  if (isMonthKey(month) && month <= current && month >= MIN_MONTH) return month as MonthPeriod;
  return current;
}

/** The month the cumulative chart and the ALL budget refer to: the picked month, else this one. */
export function focusMonth(period: Period, today: string): string {
  return isRangePeriod(period) ? today.slice(0, 7) : period;
}

/** The last day of `month` that has happened: today for the current month, else its last day. */
export function monthEnd(month: string, today: string): string {
  return month === today.slice(0, 7) ? today : lastDay(month);
}

/** The URL query for `period`; the current month needs none. */
export function periodQuery(period: Period, today: string): string {
  if (isRangePeriod(period)) return `?period=${period}`;
  return period === today.slice(0, 7) ? "" : `?month=${period}`;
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

/**
 * Spec 07 › Periods. A month runs from its 1st to its last day (to today for the current month);
 * a range ends today. "Compared with" is always whole months before the period's first month.
 */
export function periodRange(period: Period, today: string): PeriodRange {
  const current = today.slice(0, 7);
  const n = isRangePeriod(period) ? Number(period) : 1;
  const last = isRangePeriod(period) || period > current ? current : period;
  const months = monthsEnding(last, n);
  const first = months[0]!;
  const prevFirst = addMonths(first, -n);
  const prevLast = addMonths(first, -1);
  return {
    from: `${first}-01`,
    to: monthEnd(last, today),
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
  /** The focus month's running total, null after `end`. */
  current: number | null;
  /** The month before's running total, null past its last day. */
  previous: number | null;
};

/**
 * FR-7.4: x = day 1 … max(days in the focus month, days in the month before). `end` is the
 * focus month's last day so far (`monthEnd`): today for the current month. `running` maps each
 * date of both months (up to `end`) to its running total within its own month.
 */
export function cumulativeSeries(running: Map<string, number>, end: string): CumulativePoint[] {
  const current = end.slice(0, 7);
  const previous = addMonths(current, -1);
  const curDays = daysInMonth(end);
  const prevDays = daysInMonth(`${previous}-01`);
  const todayDay = Number(end.slice(8, 10));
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

/** id of the analytics content on the page, controlled by the range tabs (T8.2 a11y). */
export const ANALYTICS_CONTENT_ID = "analytics-content";
