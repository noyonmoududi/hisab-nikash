import { cn } from "@/lib/utils";

/**
 * Screen-fixed loading indicators shared by navigation (NavProgress) and data refreshes
 * (RefreshProvider). Both stay in view wherever the user has scrolled, on mobile and desktop:
 *  - a progress bar across the top that eases towards the end while the wait lasts;
 *  - a small pill ("Opening Budgets…", "Updating…") floating above the bottom nav on mobile,
 *    at the bottom centre of the content on desktop.
 * Both fade in after a short delay (CSS) so fast loads don't flash. Purely visual: callers
 * announce the status to screen readers themselves.
 */

export function TopProgressBar() {
  return (
    <span
      aria-hidden
      data-slot="nav-progress"
      className="top-progress pointer-events-none fixed inset-x-0 top-0 z-60 block h-[3px]"
    >
      <span className="top-progress-fill block h-full w-full origin-left bg-linear-to-r from-primary to-lime shadow-[0_0_10px_var(--lime)]" />
    </span>
  );
}

export function LoadingPill({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="loading-pill"
      className={cn(
        "loading-pill pointer-events-none fixed left-1/2 z-60 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card/95 py-1.5 pr-3.5 pl-2 text-[13px] font-medium whitespace-nowrap text-foreground shadow-[0_8px_24px_rgba(5,25,16,0.18)] backdrop-blur",
        // Mobile: just above the floating bottom nav. Desktop: bottom centre of the content area.
        "bottom-[calc(max(12px,env(safe-area-inset-bottom))+76px)] md:bottom-6 md:left-[calc(50%+110px)]",
        className,
      )}
    >
      <span className="loading-dots flex items-center gap-[3px] px-1" aria-hidden>
        <span className="size-1.5 rounded-full bg-primary" />
        <span className="size-1.5 rounded-full bg-primary" />
        <span className="size-1.5 rounded-full bg-primary" />
      </span>
      {label}
    </span>
  );
}
