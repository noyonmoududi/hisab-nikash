import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Skeleton shapes for every app page. Route `loading.tsx` files show them (with the page's
 * real header) while a page loads; `RefreshRegion` shows the body shapes while data reloads
 * after a save, an update or a filter change.
 */

const TWO_COLUMNS = "grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]";
const CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-3.5";

export function TilesSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]",
        className,
      )}
    >
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-[86px] rounded-[18px]" />
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 3, height = 190 }: { count?: number; height?: number }) {
  return (
    <div className={CARD_GRID}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="rounded-[18px]" style={{ height }} />
      ))}
    </div>
  );
}

/** A day-grouped list of rows inside a card (transactions). */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 rounded-[18px] border bg-card px-[18px] py-4">
      <Skeleton className="h-4 w-32" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

/** A page title + description placeholder, for routes whose header depends on data. */
export function HeaderSkeleton() {
  return (
    <div className="flex flex-col gap-2 pt-1.5">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72 max-w-full" />
    </div>
  );
}

export function DashboardBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <div className={TWO_COLUMNS}>
        <Skeleton className="h-[230px] rounded-[18px]" />
        <Skeleton className="h-[230px] rounded-[18px]" />
      </div>
      <Skeleton className="h-[320px] rounded-[18px] min-[900px]:w-[60%]" />
    </div>
  );
}

export function AnalyticsBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <div className={TWO_COLUMNS}>
        <Skeleton className="h-[300px] rounded-[18px]" />
        <Skeleton className="h-[300px] rounded-[18px]" />
      </div>
      <div className={TWO_COLUMNS}>
        <Skeleton className="h-[300px] rounded-[18px]" />
        <Skeleton className="h-[300px] rounded-[18px]" />
      </div>
    </div>
  );
}

/** Totals tiles + the list (transactions, below the filters). */
export function TransactionsBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <TilesSkeleton count={4} />
      <ListSkeleton />
    </div>
  );
}

/** Tiles + a grid of cards (budgets, debts). */
export function CardsBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <TilesSkeleton count={4} />
      <CardGridSkeleton />
    </div>
  );
}

export function SavingsBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <TilesSkeleton count={4} />
      <CardGridSkeleton />
      <Skeleton className="h-[260px] rounded-[18px]" />
    </div>
  );
}

export function SettingsBodySkeleton() {
  return (
    <div className="flex flex-col gap-[18px]">
      <div className="grid gap-3.5 min-[901px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-[260px] rounded-[18px]" />
        <Skeleton className="h-[260px] rounded-[18px]" />
      </div>
      <div className="grid gap-3.5 min-[901px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-[260px] rounded-[18px]" />
        <Skeleton className="h-[260px] rounded-[18px]" />
      </div>
      <Skeleton className="h-[160px] rounded-[18px]" />
    </div>
  );
}

/** The chat panel and the message box (assistant). */
export function AssistantBodySkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-[55svh] rounded-[18px]" />
      <Skeleton className="h-12 rounded-xl" />
    </div>
  );
}

/** Route loading state: the page's header (real or placeholder) above a body skeleton. */
export function PageSkeleton({
  header,
  children,
}: {
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="reveal flex flex-col gap-[18px]" aria-busy="true">
      {header}
      {children}
      <span role="status" className="sr-only">
        Loading…
      </span>
    </div>
  );
}
