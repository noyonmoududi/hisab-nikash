import { Card } from "@/components/ui/card";
import type { BudgetTotals } from "@/lib/domain/budget";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

// Spec 03 FR-3.4, BR-3.4. Four tiles (prototype renderBudgets()).

function Tile({
  label,
  value,
  meta,
  valueClassName,
}: {
  label: string;
  value: string;
  meta?: string;
  valueClassName?: string;
}) {
  return (
    <Card
      role="group"
      aria-label={label}
      className="gap-0.5 rounded-[18px] px-4 py-3.5 shadow-none ring-border"
    >
      <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-heading text-xl font-semibold tracking-[-0.01em] tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </span>
      {meta ? <span className="text-[12.5px] text-muted-foreground">{meta}</span> : null}
    </Card>
  );
}

type Props = {
  totals: BudgetTotals;
  /** Current month only: "৳X per day for N days". */
  perDay: { amount: number; days: number } | null;
  money: MoneySettings;
};

export function BudgetTiles({ totals, perDay, money }: Props) {
  const over = totals.overCount;
  return (
    <section
      aria-label="Budget totals"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Tile label="Budgeted (categories)" value={formatMoney(totals.budgeted, money)} />
      <Tile
        label="Spent in those"
        value={formatMoney(totals.spent, money)}
        meta={totals.pctUsed !== null ? `${totals.pctUsed}% used` : undefined}
      />
      <Tile
        label="Left to spend"
        value={formatMoney(totals.left, money)}
        valueClassName={totals.left < 0 ? "text-money-out" : "text-positive"}
        meta={
          perDay
            ? `${formatMoney(perDay.amount, money)} per day for ${perDay.days} ${perDay.days === 1 ? "day" : "days"}`
            : undefined
        }
      />
      <Tile
        label="Over budget"
        value={String(over)}
        valueClassName={over > 0 ? "text-money-out" : "text-positive"}
        meta={over > 0 ? (over === 1 ? "budget" : "budgets") : "All within limits"}
      />
    </section>
  );
}
