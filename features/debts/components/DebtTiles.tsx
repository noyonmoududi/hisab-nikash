import { Card } from "@/components/ui/card";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import type { DebtTiles as Totals } from "../view";

// Spec 05 FR-5.8. Four tiles from the design prototype's renderDebts(): Others owe you,
// You borrowed, Loans outstanding (total EMI per month), Overdue.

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
      <span className="text-[12.5px] text-muted-foreground">{meta}</span>
    </Card>
  );
}

export function DebtTiles({ totals, money }: { totals: Totals; money: MoneySettings }) {
  return (
    <section
      aria-label="Debt totals"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Tile
        label="Others owe you"
        value={formatMoney(totals.owedToYou, money)}
        valueClassName="text-positive"
        meta={`${totals.lentOpen} open`}
      />
      <Tile
        label="You borrowed"
        value={formatMoney(totals.youOwe, money)}
        valueClassName="text-money-out"
        meta={`${totals.borrowedOpen} open`}
      />
      <Tile
        label="Loans outstanding"
        value={formatMoney(totals.loansOutstanding, money)}
        valueClassName="text-money-out"
        meta={
          totals.emiPerMonth > 0
            ? `EMI ${formatMoney(Math.round(totals.emiPerMonth), money)} / month`
            : `${totals.loansOpen} open`
        }
      />
      <Tile
        label="Overdue"
        value={String(totals.overdue)}
        valueClassName={totals.overdue > 0 ? "text-destructive" : "text-positive"}
        meta={totals.overdue > 0 ? "past due date" : "Nothing overdue"}
      />
    </section>
  );
}
