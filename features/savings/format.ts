import { addDays } from "@/lib/domain/dates";

// Display helpers for the savings page (design prototype: niceDate(), PALETTE). Pure.

/** Card stripe colours, in the prototype's order. A goal's colour follows its position. */
const GOAL_COLORS = [
  "#0b6b45",
  "#2f9a62",
  "#5cbf7f",
  "#1c2b23",
  "#3a7d6b",
  "#c9a227",
  "#2b8a8a",
  "#7aa843",
  "#4f6b5d",
  "#9bbf5a",
  "#0f4c5c",
  "#b97a10",
  "#6d8b7c",
  "#86d1a5",
] as const;

export function goalColor(index: number): string {
  return GOAL_COLORS[(index * 3) % GOAL_COLORS.length]!;
}

/** "Today", "Yesterday", "12 Nov", or "12 Nov 2025" outside the current year. */
export function shortDay(iso: string, today: string): string {
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}
