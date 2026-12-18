// Spec 02 FR-2.5–2.8, BR-2.5: the history filters as URL search params. Pure: shared by the
// server page (parsing), the filters bar (building URLs) and the unit tests. No React, no Prisma.

import { addDays, startOfPreviousMonth } from "@/lib/domain/dates";

import { KIND_GROUPS, LEDGER_KINDS, type KindGroup, type LedgerKind } from "./kinds";

export type { LedgerKind } from "./kinds";

function isKind(v: string): v is LedgerKind {
  return (LEDGER_KINDS as readonly string[]).includes(v);
}

/** The kinds a `kind` param selects: one kind, or every kind of a `g:<Group>`. */
export function kindsFor(kind: string): readonly LedgerKind[] {
  if (isKind(kind)) return [kind];
  const group = kind.startsWith("g:") ? kind.slice(2) : "";
  return Object.hasOwn(KIND_GROUPS, group) ? KIND_GROUPS[group as KindGroup] : [];
}

// ---------- Search params ----------

export const PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;
export const DEFAULT_PER_PAGE = 25;

export type LedgerFilters = {
  q?: string;
  kind?: string;
  category?: string;
  method?: string;
  from?: string;
  to?: string;
};

export type LedgerParams = { filters: LedgerFilters; page: number; per: number };

/** Keys that are filters: changing any of them drops `page` (FR-2.8). */
export const FILTER_KEYS = ["q", "kind", "category", "method", "from", "to"] as const;

type RawParams = Record<string, string | string[] | undefined>;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9]{1,40}$/i;
const MAX_QUERY = 100;

function isIsoDay(s: string): boolean {
  if (!ISO_DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

function positiveInt(s: string): number | null {
  return /^\d{1,9}$/.test(s) && Number(s) >= 1 ? Number(s) : null;
}

/**
 * Turns raw search params into safe filters. Anything malformed is ignored rather than
 * rejected, so a hand-edited URL still shows a page. `from > to` is swapped (FR-2.6).
 */
export function parseLedgerParams(raw: RawParams): LedgerParams {
  const filters: LedgerFilters = {};

  const q = first(raw.q).slice(0, MAX_QUERY).trim(); // BR-2.5: trimmed
  if (q) filters.q = q;

  const kind = first(raw.kind);
  if (kindsFor(kind).length > 0) filters.kind = kind;

  const category = first(raw.category);
  if (ID.test(category)) filters.category = category;

  const method = first(raw.method);
  if (ID.test(method)) filters.method = method;

  let from = first(raw.from);
  let to = first(raw.to);
  if (!isIsoDay(from)) from = "";
  if (!isIsoDay(to)) to = "";
  if (from && to && from > to) [from, to] = [to, from];
  if (from) filters.from = from;
  if (to) filters.to = to;

  const page = positiveInt(first(raw.page)) ?? 1;
  const perRaw = positiveInt(first(raw.per));
  const per = (PER_PAGE_OPTIONS as readonly number[]).includes(perRaw ?? 0)
    ? perRaw!
    : DEFAULT_PER_PAGE;

  return { filters, page, per };
}

export function hasFilters(filters: LedgerFilters): boolean {
  return FILTER_KEYS.some((k) => Boolean(filters[k]));
}

/**
 * `current` search string with `changes` applied. Empty values are removed (BR-2.5).
 * Changing a filter key, or `per`, drops `page` (FR-2.8). `per` at its default is removed.
 */
export function updateLedgerSearch(
  current: string,
  changes: Partial<Record<(typeof FILTER_KEYS)[number] | "page" | "per", string | null>>,
): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const keys = Object.keys(changes);
  if (keys.some((k) => k !== "page")) params.delete("page");
  if (params.get("page") === "1") params.delete("page");
  if (params.get("per") === String(DEFAULT_PER_PAGE)) params.delete("per");
  for (const [key, value] of [...params.entries()]) if (!value.trim()) params.delete(key);
  const s = params.toString();
  return s ? `?${s}` : "";
}

// ---------- Date presets (FR-2.6) ----------

export const DATE_PRESETS = [
  { value: "all", label: "All dates" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "m0", label: "This month" },
  { value: "m1", label: "Last month" },
  { value: "y0", label: "This year" },
  { value: "custom", label: "Custom" },
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number]["value"];

/** `from`/`to` for a preset relative to `today` (Asia/Dhaka). `all` and `custom` → empty. */
export function presetRange(preset: DatePreset, today: string): { from: string; to: string } {
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "m0":
      return { from: monthStart, to: today };
    case "m1":
      return { from: startOfPreviousMonth(today), to: addDays(monthStart, -1) };
    case "y0":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return { from: "", to: "" };
  }
}

/** The preset the date `Select` shows for a range: a matching preset, else Custom. */
export function presetFor(from: string | undefined, to: string | undefined, today: string) {
  if (!from && !to) return "all" satisfies DatePreset;
  const match = DATE_PRESETS.find(
    (p) =>
      p.value !== "all" &&
      p.value !== "custom" &&
      presetRange(p.value, today).from === from &&
      presetRange(p.value, today).to === to,
  );
  return match?.value ?? ("custom" satisfies DatePreset);
}

// ---------- Pagination (FR-2.7) ----------

/** Page count for `total` rows; at least 1. */
export function pageCount(total: number, per: number): number {
  return Math.max(1, Math.ceil(total / per));
}

/** First, last, current ±1, with `"…"` for each gap. */
export function pageItems(page: number, pages: number): (number | "…")[] {
  const items: (number | "…")[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) items.push(i);
    else if (items.at(-1) !== "…") items.push("…");
  }
  return items;
}

// ---------- Day headers (design prototype: "Today · Sunday", "20 Nov · Friday") ----------

export function dayLabel(iso: string, today: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(d);
  let name: string;
  if (iso === today) name = "Today";
  else if (iso === addDays(today, -1)) name = "Yesterday";
  else
    name = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
      timeZone: "UTC",
    }).format(d);
  return `${name} · ${weekday}`;
}

/** Refresh scope of a page / rows-per-page change: only the list reloads, the totals stay. */
export const LEDGER_LIST_SCOPE = "ledger-list";
/**
 * Refresh scope of an optimistic row delete (LedgerList): the row is already gone, so only the
 * numbers that depend on it reload (transaction totals, the dashboard and analytics bodies).
 */
export const LEDGER_TOTALS_SCOPE = "ledger-totals";
