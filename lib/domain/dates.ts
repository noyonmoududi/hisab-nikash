// Pure date helpers. Dates are `YYYY-MM-DD` strings at the edges; "today" is Asia/Dhaka.

export const APP_TIME_ZONE = "Asia/Dhaka";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today's calendar date in Asia/Dhaka as `YYYY-MM-DD`. `now` is injectable for tests. */
export function todayInDhaka(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parts(iso: string): { y: number; m: number; d: number } {
  const match = ISO_DATE.exec(iso);
  if (!match) throw new Error(`Invalid ISO date: ${iso}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function toUtcMs(iso: string): number {
  const { y, m, d } = parts(iso);
  return Date.UTC(y, m - 1, d);
}

/** Day of the month (1–31) of an ISO date. */
export function dayOfMonth(iso: string): number {
  return parts(iso).d;
}

/** Number of days in the month containing the ISO date. */
export function daysInMonth(iso: string): number {
  const { y, m } = parts(iso);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** First day of the previous month, e.g. `2026-03-31` → `2026-02-01`. */
export function startOfPreviousMonth(iso: string): string {
  const { y, m } = parts(iso);
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return prev.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86_400_000);
}

/** `iso` shifted by `n` days (negative goes back), e.g. `addDays("2026-03-01", -1)` → `2026-02-28`. */
export function addDays(iso: string, n: number): string {
  return new Date(toUtcMs(iso) + n * 86_400_000).toISOString().slice(0, 10);
}
