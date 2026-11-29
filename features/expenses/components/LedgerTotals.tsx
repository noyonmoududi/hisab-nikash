import { Card } from "@/components/ui/card";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import type { LedgerTotals as Totals } from "../queries";

// Spec 02 UI › Totals; FR-2.9, BR-2.4. Four tiles over the full filtered set (prototype `.tile`).

function Tile({
  label,
  value,
  meta,
  valueClassName,
}: {
  label: string;
  value: string;
  meta: string;
  valueClassName?: string;
}) {
  return (
    <Card className="gap-0.5 rounded-[18px] px-4 py-3.5 shadow-none ring-border">
      <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-heading text-xl font-semibold tracking-[-0.01em] tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </span>
      <span className="text-[12.5px] text-muted-foreground">{meta}</span>
    </Card>
  );
}

export function LedgerTotals({ totals, money }: { totals: Totals; money: MoneySettings }) {
  return (
    <section
      aria-label="Totals"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Tile
        label="Spending"
        value={formatMoney(Number(totals.spending), money)}
        meta="expenses only"
        valueClassName="text-money-out"
      />
      <Tile
        label="Money out"
        value={formatMoney(Number(totals.moneyOut), money)}
        meta="spending, lending, repayments, savings"
      />
      <Tile
        label="Money back in"
        value={formatMoney(Number(totals.moneyIn), money)}
        meta="repaid to you, borrowed, loans, withdrawals"
        valueClassName="text-positive"
      />
      <Tile label="Entries" value={String(totals.entries)} meta="matching these filters" />
    </section>
  );
}
