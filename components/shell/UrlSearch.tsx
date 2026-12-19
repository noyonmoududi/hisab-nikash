"use client";

import { Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { Input } from "@/components/ui/input";
import { SEARCH_MAX, withSearchQuery } from "@/lib/search-params";

// Debounced search box bound to `?q=` (spec 05 FR-5.10, spec 04 FR-4.10). Keeps the page's
// other params (e.g. `?tab=`). With `scope`, only the list regions of that scope reload.
// Same pattern as the /transactions search.

const SEARCH_DEBOUNCE_MS = 300;

type Props = {
  /** The current `?q=` from the server. */
  q: string;
  placeholder: string;
  /** Name of the `role="search"` landmark, e.g. "Search records". */
  label: string;
  /** id of the list the search filters. */
  controls?: string;
  scope?: string;
  className?: string;
};

export function UrlSearch({ q: urlQ, placeholder, label, controls, scope, className }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending, scope);

  const currentSearch = useRef(searchParams.toString());
  currentSearch.current = searchParams.toString(); // fresh for the debounce timer
  const [q, setQ] = useState(urlQ);
  const lastPushed = useRef(urlQ);

  // Follow the URL when it changes elsewhere (back button, a link).
  useEffect(() => {
    if (urlQ !== lastPushed.current) {
      lastPushed.current = urlQ;
      setQ(urlQ);
    }
  }, [urlQ]);

  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = trimmed;
      const next = withSearchQuery(currentSearch.current, trimmed);
      startTransition(() => router.replace(`${pathname}${next}`, { scroll: false }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, pathname, router]);

  return (
    <div role="search" aria-label={label} aria-busy={pending} className={className}>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label="Search"
          aria-controls={controls}
          maxLength={SEARCH_MAX}
          className="h-9 bg-card pl-8"
        />
      </div>
    </div>
  );
}
