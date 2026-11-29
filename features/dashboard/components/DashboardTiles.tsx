import { Card } from "@/components/ui/card";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import type { Dashboard } from "../queries";
import { averageLine, leftInBudget, paceLine } from "../view";

// Spec 06 FR-6.3 and Formulas: six tiles (prototype renderDashboard()). "Spent this month" is
// the accent (hero) tile; the design has no red, so negative values use the "money out" colour.

function Tile({
  label,
  value,
  meta,
  valueClassName,
  negative,
}: {
  label: string;
  value: string;
  meta: React.ReactNode;
  valueClassName?: string;
  negative?: boolean;
}) {
  return (
    <Card
      role="group"
      aria-label={label}
      className="gap-0.5 rounded-[18px] px-4 py-3.5 shadow-none ring-border"
    >
      <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
      <span
        data-testid="tile-value"
        data-negative={negative ? "true" : undefined}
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

type Props = { data: Dashboard; money: MoneySettings };

export function DashboardTiles({ data, money }: Props) {
  const pace = paceLine(
    {
      spent: data.monthSpent,
      lastMonthTotal: data.lastMonthSpent,
      lastMonthDays: data.lastMonthDays,
      today: data.today,
    },
    money,
  );
  const left = leftInBudget(data.allLimit, data.monthSpent);
  const goals = data.savings.goals;

  return (
    <section
      aria-label="This month in numbers"
      className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      <Card
        role="group"
        aria-label="Spent this month"
        className="bg-hero relative col-span-2 gap-0.5 overflow-hidden rounded-[18px] border-transparent px-5 py-5 text-white shadow-[0_10px_30px_rgba(5,57,42,.25)] ring-0 lg:col-span-1 lg:px-4 lg:py-3.5"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -right-10 -bottom-[60px] size-40 rounded-full bg-[radial-gradient(circle,rgba(184,242,124,.35),transparent_70%)]"
        />
        <span className="relative text-[12.5px] font-medium opacity-80">Spent this month</span>
        <span
          data-testid="tile-value"
          className="relative font-heading text-[30px] font-semibold tracking-[-0.01em] tabular-nums lg:text-xl"
        >
          {formatMoney(data.monthSpent, money)}
        </span>
        <span data-testid="pace" className="relative text-[12.5px] opacity-90">
          {pace.kind === "none" ? (
            pace.text
          ) : (
            <>
              <span className="inline-block rounded-full bg-lime px-[7px] font-bold text-lime-foreground">
                {pace.amount}
              </span>{" "}
              {pace.rest}
            </>
          )}
        </span>
      </Card>

      <Tile
        label="Spent today"
        value={formatMoney(data.todaySpent, money)}
        meta={averageLine(data.monthSpent, data.today, money)}
      />
      <Tile
        label="Left in budget"
        value={left ? formatMoney(left.left, money) : "—"}
        valueClassName={left ? (left.negative ? "text-money-out" : "text-positive") : undefined}
        negative={left?.negative}
        meta={
          left && data.allLimit !== null
            ? `of ${formatMoney(data.allLimit, money)} for the month`
            : "Set an All spending budget"
        }
      />
      <Tile
        label="In savings goals"
        value={formatMoney(data.savings.saved, money)}
        meta={`${goals} ${goals === 1 ? "goal" : "goals"}`}
      />
      <Tile
        label="Others owe you"
        value={formatMoney(data.debts.owedToYou, money)}
        valueClassName="text-positive"
        meta="Money you lent"
      />
      <Tile
        label="You owe"
        value={formatMoney(data.debts.youOwe, money)}
        valueClassName="text-money-out"
        meta="Borrowed + loans"
      />
    </section>
  );
}
