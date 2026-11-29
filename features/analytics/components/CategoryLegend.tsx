import { formatMoney, type MoneySettings } from "@/lib/domain/money";

import type { SliceDatum } from "./Charts";

// Spec 07 FR-7.3: legend rows of colour, name, % and amount, largest first (prototype .legend).

export function CategoryLegend({ data, money }: { data: SliceDatum[]; money: MoneySettings }) {
  if (data.length === 0)
    return (
      <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
        No expenses in this period.
      </p>
    );
  return (
    <ul aria-label="Categories" className="flex flex-col gap-1.5 text-[13.5px]">
      {data.map((d) => (
        <li
          key={d.key}
          data-testid="category-legend-item"
          className="grid grid-cols-[10px_minmax(0,1fr)_auto_auto] items-center gap-2"
        >
          <i
            aria-hidden
            data-testid="category-swatch"
            className="size-2.5 rounded-[3px]"
            style={{ backgroundColor: d.color }}
          />
          <span className="truncate">{d.name}</span>
          <span className="text-muted-foreground tabular-nums">{d.pct}%</span>
          <b className="font-semibold tabular-nums">{formatMoney(d.amount, money)}</b>
        </li>
      ))}
    </ul>
  );
}
