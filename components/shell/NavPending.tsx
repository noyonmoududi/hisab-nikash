"use client";

import { Loader2, type LucideIcon } from "lucide-react";
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState, type MouseEvent } from "react";

import { cn } from "@/lib/utils";

import { LoadingPill, TopProgressBar } from "./ProgressIndicators";

/**
 * Navigation feedback for the shell links. Pages are dynamic server renders, so a tap can take
 * a moment before the next page arrives; without feedback the app looks stuck (mobile most of all).
 * These must render inside a `<Link>`: `useLinkStatus` reads that link's pending state.
 */

/** The link's icon, swapped for a spinner while its page loads. */
export function NavLinkIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? (
    <Loader2 className={cn(className, "animate-spin")} aria-hidden />
  ) : (
    <Icon className={className} aria-hidden />
  );
}

/**
 * While the link's page loads: a progress bar across the top of the screen, an "Opening
 * <label>…" pill that stays in view (above the bottom nav on mobile), and a screen-reader
 * status. Both visuals fade in after a short delay so fast navigations don't flash.
 */
export function NavProgress({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <TopProgressBar />
      <LoadingPill label={`Opening ${label}…`} />
      <span role="status" className="sr-only">
        Opening {label}…
      </span>
    </>
  );
}

/**
 * Optimistic selection: the tapped link highlights at once, valid only while still on the
 * page it was tapped from, so it clears itself once navigation lands.
 */
export function useOptimisticNav() {
  const pathname = usePathname();
  const [pending, setPending] = useState<{ href: string; from: string | null } | null>(null);
  const selectedHref = pending && pending.from === pathname ? pending.href : null;

  function onNavClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    // Ctrl/Cmd/Shift/middle click opens elsewhere; don't move the highlight.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    setPending({ href, from: pathname });
  }

  return { pathname, selectedHref, onNavClick };
}
