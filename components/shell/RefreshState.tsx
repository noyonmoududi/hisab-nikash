"use client";

import { useLinkStatus } from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/**
 * "Data is reloading" state for the whole app shell. A save, an update, a delete, or a
 * filter/month change runs in a transition whose pending state lasts until the server has
 * re-rendered the page with fresh data. Components report that pending state here, and every
 * `RefreshRegion` on the page swaps its content for a skeleton until it ends, so the user sees
 * that the numbers are being refreshed.
 */

type RefreshContextValue = { busy: boolean; begin: () => void; end: () => void };

const RefreshContext = createContext<RefreshContextValue | null>(null);

export function RefreshProvider({ children }: { children: React.ReactNode }) {
  const [count, setCount] = useState(0);
  const begin = useCallback(() => setCount((c) => c + 1), []);
  const end = useCallback(() => setCount((c) => Math.max(0, c - 1)), []);
  const value = useMemo(() => ({ busy: count > 0, begin, end }), [count, begin, end]);
  return <RefreshContext.Provider value={value}>{children}</RefreshContext.Provider>;
}

/** Report a transition's pending state: while true, the page's data regions show skeletons. */
export function useRefreshOnPending(pending: boolean) {
  const ctx = useContext(RefreshContext);
  const begin = ctx?.begin;
  const end = ctx?.end;
  useEffect(() => {
    if (!pending || !begin || !end) return;
    begin();
    return end;
  }, [pending, begin, end]);
}

/** Inside a `<Link>` that reloads the current page's data (e.g. a pagination link). */
export function LinkRefresh() {
  const { pending } = useLinkStatus();
  useRefreshOnPending(pending);
  return null;
}

/**
 * A block of server-rendered data. While a refresh is running its content is hidden (but stays
 * mounted, so open dialogs and their state survive) and the skeleton shows in its place.
 */
export function RefreshRegion({
  skeleton,
  className,
  children,
}: {
  skeleton: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const busy = useContext(RefreshContext)?.busy ?? false;
  return (
    <>
      {busy ? (
        <div className={className} aria-busy="true" data-slot="refresh-skeleton">
          {skeleton}
          <span role="status" className="sr-only">
            Updating…
          </span>
        </div>
      ) : null}
      <div className={className} hidden={busy}>
        {children}
      </div>
    </>
  );
}
