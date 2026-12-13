"use client";

import { format, parseISO } from "date-fns";
import { CalendarIcon, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

import {
  DATE_PRESETS,
  FILTER_KEYS,
  presetFor,
  presetRange,
  updateLedgerSearch,
  type DatePreset,
  type LedgerFilters as Filters,
} from "../filters";
import { KIND_FILTER_GROUPS, KIND_LABELS } from "../kinds";

// Spec 02 UI › Filters bar; FR-2.5, FR-2.6, FR-2.8, BR-2.5. The URL is the state: every
// change replaces the search params (dropping `page`) and the server page re-renders.

const ALL = "all"; // Radix Select items can't have an empty value.
const SEARCH_DEBOUNCE_MS = 300;

type Props = {
  filters: Filters;
  categories: { id: string; name: string; color: string }[];
  methods: { id: string; name: string }[];
  /** Today in Asia/Dhaka, from the server (date presets). */
  today: string;
};

export function LedgerFilters({ filters, categories, methods, today }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const currentSearch = useRef(searchParams.toString());
  currentSearch.current = searchParams.toString(); // fresh for the debounced search timer

  function apply(changes: Parameters<typeof updateLedgerSearch>[1]) {
    const next = updateLedgerSearch(currentSearch.current, changes);
    startTransition(() => router.replace(`${pathname}${next}`, { scroll: false }));
  }

  // Debounced search box; follows the URL when it changes elsewhere (e.g. Clear filters).
  const [q, setQ] = useState(filters.q ?? "");
  const lastPushed = useRef(filters.q ?? "");
  useEffect(() => {
    if ((filters.q ?? "") !== lastPushed.current) {
      lastPushed.current = filters.q ?? "";
      setQ(filters.q ?? "");
    }
  }, [filters.q]);
  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = trimmed;
      apply({ q: trimmed });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text triggers it
  }, [q]);

  const preset = presetFor(filters.from, filters.to, today);

  function choosePreset(value: string) {
    if (value === "custom") return; // keeps the current dates; the pickers set them
    const { from, to } = presetRange(value as DatePreset, today);
    apply({ from, to });
  }

  function chooseDate(which: "from" | "to", iso: string) {
    let from = which === "from" ? iso : (filters.from ?? "");
    let to = which === "to" ? iso : (filters.to ?? "");
    if (from && to && from > to) [from, to] = [to, from]; // FR-2.6
    apply({ from, to });
  }

  const active = FILTER_KEYS.some((k) => Boolean(filters[k])) || q.trim() !== "";

  return (
    <div
      className={cn("flex flex-col gap-2 transition-opacity", pending && "opacity-70")}
      role="search"
      aria-label="Filter transactions"
      aria-busy={pending}
    >
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search note or category"
            aria-label="Search"
            maxLength={100}
            className="h-9 bg-card pl-8"
          />
        </div>

        <Select
          value={filters.kind ?? ALL}
          onValueChange={(v) => apply({ kind: v === ALL ? null : v })}
        >
          <SelectTrigger aria-label="Type" className="h-9 w-[160px] bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All types</SelectItem>
            <SelectItem value="expense">Expenses</SelectItem>
            {KIND_FILTER_GROUPS.map((g) => (
              <SelectGroup key={g.label}>
                <SelectLabel>{g.label}</SelectLabel>
                <SelectItem value={`g:${g.label}`}>{g.all}</SelectItem>
                {g.kinds.map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={categories.some((c) => c.id === filters.category) ? filters.category : ALL}
          onValueChange={(v) => apply({ category: v === ALL ? null : v })}
        >
          <SelectTrigger aria-label="Category" className="h-9 w-[160px] bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: c.color }}
                />
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={methods.some((m) => m.id === filters.method) ? filters.method : ALL}
          onValueChange={(v) => apply({ method: v === ALL ? null : v })}
        >
          <SelectTrigger aria-label="Payment method" className="h-9 w-[150px] bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All methods</SelectItem>
            {methods.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={preset} onValueChange={choosePreset}>
          <SelectTrigger aria-label="Date range" className="h-9 w-[150px] bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DATE_PRESETS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <DateFilter label="From" value={filters.from} onPick={(iso) => chooseDate("from", iso)} />
        <DateFilter label="To" value={filters.to} onPick={(iso) => chooseDate("to", iso)} />

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 rounded-xl px-3 font-semibold"
          disabled={!active}
          onClick={() => {
            lastPushed.current = "";
            setQ("");
            apply(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])));
          }}
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}

function DateFilter({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string | undefined;
  onPick: (iso: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseISO(value) : undefined;
  const shown = selected ? format(selected, "d MMM yyyy") : "Any";

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[12.5px] font-semibold text-muted-foreground" aria-hidden>
        {label}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            // WCAG 2.5.3: the accessible name includes the visible date (T8.2).
            aria-label={`${label} date: ${shown}`}
            className="h-9 w-[136px] justify-between bg-card font-normal"
          >
            <span className={cn(!value && "text-muted-foreground")}>{shown}</span>
            <CalendarIcon className="text-muted-foreground" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected}
            onSelect={(d) => {
              if (!d) return;
              onPick(format(d, "yyyy-MM-dd")); // editing a date makes the preset Custom
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
