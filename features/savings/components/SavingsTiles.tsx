import { Card } from "@/components/ui/card";
import type { SavingsTotals } from "@/lib/domain/goal";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

// Spec 04 FR-4.7. Four tiles (design prototype renderSavings()); the first is the hero tile.

function Tile({
  label,
  value,
  meta,
  hero,
  valueClassName,
}: {
  label: string;
  value: string;
  meta?: string;
  hero?: boolean;
  valueClassName?: string;
}) {
  return (
    <Card
      role="group"
      aria-label={label}
      className={cn(
        "gap-0.5 rounded-[18px] px-4 py-3.5 shadow-none ring-border",
        hero &&
          "bg-hero col-span-2 text-white shadow-[0_10px_30px_rgba(5,57,42,0.25)] ring-0 lg:col-span-1",
      )}
    >
      <span
        className={cn(
          "text-[12.5px] font-medium",
          hero ? "text-white/80" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "font-heading text-xl font-semibold tracking-[-0.01em] tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </span>
      {meta ? (
        <span className={cn("text-[12.5px]", hero ? "text-white/80" : "text-muted-foreground")}>
          {meta}
        </span>
      ) : null}
    </Card>
  );
}

type Props = {
  totals: SavingsTotals;
  /** Deposits − withdrawals this month (openings excluded). */
  thisMonth: number;
  /** Mean of the last 6 months' nets. */
  average: number;
  money: MoneySettings;
};

export function SavingsTiles({ totals, thisMonth, average, money }: Props) {
  return (
    <section
      aria-label="Savings totals"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Tile
        hero
        label="Saved in goals"
        value={formatMoney(totals.saved, money)}
        meta={
          totals.pctOfTarget !== null
            ? `${totals.pctOfTarget}% of ${formatMoney(totals.target, money)} total target`
            : undefined
        }
      />
      <Tile
        label="Saved this month"
        value={formatMoney(thisMonth, money)}
        valueClassName={thisMonth >= 0 ? "text-positive" : "text-money-out"}
        meta="deposits minus withdrawals"
      />
      <Tile label="Monthly average" value={formatMoney(average, money)} meta="last 6 months" />
      <Tile label="Goals reached" value={`${totals.reached} of ${totals.count}`} />
    </section>
  );
}
