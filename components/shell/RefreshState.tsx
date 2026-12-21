"use client";

import { useLinkStatus } from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { LoadingPill, TopProgressBar } from "./ProgressIndicators";

/**
 * "Data is reloading" state for the whole app shell. A save, an update, a delete, or a
 * filter/month change runs in a transition whose pending state lasts until the server has
 * re-rendered the page with fresh data. Components report that pending state here, and every
 * `RefreshRegion` on the page swaps its content for a skeleton until it ends, so the user sees
 * that the numbers are being refreshed.
 */

/**
 * A refresh either reloads the whole page (a save, a filter or month change: every number may
 * change) or only one part of it (`scope`), e.g. the transaction pager or the debts tab, where
 * the totals above stay the same. A scoped refresh only swaps the regions with that scope.
 */
const ALL = "*";
/**
 * A scope no region uses: only the "Updating…" pill and the top bar show. For saves whose
 * screen must stay as it is (settings forms, an optimistic delete).
 */
export const INDICATOR_ONLY = "indicator";
/**
 * A save from a dialog (add or edit an entry): the page stays on screen, dimmed a little, with
 * the "Updating…" pill, and the fresh numbers replace it in place. Swapping the whole page for
 * skeletons after every save felt like a full reload.
 */
export const SAVE = "save";

type RefreshContextValue = {
  /** Running refreshes per scope; `*` is a whole-page refresh. */
  counts: Record<string, number>;
  begin: (scope: string) => void;
  end: (scope: string) => void;
};

const RefreshContext = createContext<RefreshContextValue | null>(null);

export function RefreshProvider({ children }: { children: React.ReactNode }) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const begin = useCallback(
    (scope: string) => setCounts((c) => ({ ...c, [scope]: (c[scope] ?? 0) + 1 })),
    [],
  );
  const end = useCallback(
    (scope: string) => setCounts((c) => ({ ...c, [scope]: Math.max(0, (c[scope] ?? 0) - 1) })),
    [],
  );
  const value = useMemo(() => ({ counts, begin, end }), [counts, begin, end]);
  const anyBusy = Object.values(counts).some((n) => n > 0);
  return (
    <RefreshContext.Provider value={value}>
      {children}
      {/* The regions may be scrolled out of view: keep the refresh visible on screen. */}
      {anyBusy ? (
        <>
          <TopProgressBar />
          <LoadingPill label="Updating…" />
        </>
      ) : null}
    </RefreshContext.Provider>
  );
}

/**
 * Report a transition's pending state. While true, the page's data regions show skeletons:
 * all of them, or with `scope` only the regions given that scope.
 */
export function useRefreshOnPending(pending: boolean, scope: string = ALL) {
  const ctx = useContext(RefreshContext);
  const begin = ctx?.begin;
  const end = ctx?.end;
  useEffect(() => {
    if (!pending || !begin || !end) return;
    begin(scope);
    return () => end(scope);
  }, [pending, begin, end, scope]);
}

/** Inside a `<Link>` that reloads the current page's data (e.g. a pagination link). */
export function LinkRefresh({ scope }: { scope?: string }) {
  const { pending } = useLinkStatus();
  useRefreshOnPending(pending, scope);
  return null;
}

/**
 * A block of server-rendered data. While a whole-page refresh (or one of its `scope`) is running its content is hidden (but stays
 * mounted, so open dialogs and their state survive) and the skeleton shows in its place.
 */
export function RefreshRegion({
  skeleton,
  scope,
  className,
  children,
}: {
  skeleton: React.ReactNode;
  /** Also show the skeleton for refreshes of this scope, not only whole-page ones. */
  scope?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const counts = useContext(RefreshContext)?.counts;
  const busy = !!counts && ((counts[ALL] ?? 0) > 0 || (!!scope && (counts[scope] ?? 0) > 0));
  const saving = !busy && !!counts && (counts[SAVE] ?? 0) > 0;
  return (
    <>
      {busy ? (
        <div className={cn("reveal", className)} aria-busy="true" data-slot="refresh-skeleton">
          {skeleton}
          <span role="status" className="sr-only">
            Updating…
          </span>
        </div>
      ) : null}
      {/* `reveal` replays each time the content is shown again, so fresh data fades in. */}
      <div
        className={cn(
          "reveal transition-opacity duration-200",
          saving && "pointer-events-none opacity-60",
          className,
        )}
        hidden={busy}
        aria-busy={saving || undefined}
      >
        {children}
      </div>
    </>
  );
}
