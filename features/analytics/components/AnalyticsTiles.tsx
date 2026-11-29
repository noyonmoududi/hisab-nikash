import { Card } from "@/components/ui/card";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import type { Analytics } from "../queries";
import { sharePct, vsPrevious } from "../view";

// Spec 07 FR-7.1 and Formulas: five tiles (prototype renderAnalytics()). "Up" is bad (money-out
// colour, as on the dashboard; the design has no red), "down" is good (positive green).

function Tile({
  label,
  value,
  meta,
  valueClassName,
  trend,
}: {
  label: string;
  value: string;
  meta?: string;
  valueClassName?: string;
  trend?: "up" | "down";
}) {
  return (
    <Card
      role="group"
      aria-label={label}
      className="min-w-0 gap-0.5 rounded-[18px] px-4 py-3.5 shadow-none ring-border"
    >
      <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
      <span
        data-testid="tile-value"
        data-trend={trend}
        className={cn(
          "truncate font-heading text-xl font-semibold tracking-[-0.01em] tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </span>
      {meta ? <span className="text-[12.5px] text-muted-foreground">{meta}</span> : null}
    </Card>
  );
}

export function AnalyticsTiles({ data, money }: { data: Analytics; money: MoneySettings }) {
  const diff = vsPrevious(data.spent, data.previousSpent);
  const top = data.categories[0];
  const n = data.expenseCount;

  return (
    <section
      aria-label="Period in numbers"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Tile
        label="Total spent"
        value={formatMoney(data.spent, money)}
        meta={`${n} ${n === 1 ? "expense" : "expenses"}`}
      />
      <Tile
        label="vs previous period"
        value={diff === null ? "—" : `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${Math.abs(diff)}%`}
        trend={diff === null || diff === 0 ? undefined : diff > 0 ? "up" : "down"}
        valueClassName={
          diff === null || diff === 0 ? undefined : diff > 0 ? "text-money-out" : "text-positive"
        }
        meta={
          data.previousSpent ? `was ${formatMoney(data.previousSpent, money)}` : "No earlier data"
        }
      />
      <Tile
        label="Biggest single expense"
        value={data.biggest === null ? "—" : formatMoney(data.biggest, money)}
      />
      <Tile
        label="Average per day"
        value={formatMoney(Math.round(data.spent / data.days), money)}
        meta={`${data.days} ${data.days === 1 ? "day" : "days"}`}
      />
      <Tile
        label="Top category"
        value={top ? top.name : "—"}
        meta={
          top
            ? `${formatMoney(top.amount, money)} · ${sharePct(top.amount, data.spent)}%`
            : undefined
        }
      />
    </section>
  );
}
