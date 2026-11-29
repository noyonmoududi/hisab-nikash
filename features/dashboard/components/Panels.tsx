import Link from "next/link";

import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { LedgerList } from "@/features/expenses/components/LedgerList";
import type { ExpenseFormOptions, LedgerRow } from "@/features/expenses/queries";
import type { BudgetState } from "@/lib/domain/budget";
import { formatMoney, type MoneySettings } from "@/lib/domain/money";
import { cn } from "@/lib/utils";

import type { DashboardBudget } from "../view";

// Spec 06 FR-6.5 (budgets panel) and FR-6.6 (recent). Prototype `.panel` with an `h3` header.

export function Panel({
  title,
  sub,
  children,
  className,
}: {
  title: string;
  sub?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card
      role="region"
      aria-label={title}
      className={cn(
        "min-w-0 gap-2.5 rounded-[18px] px-[18px] py-4 shadow-none ring-border",
        className,
      )}
    >
      <h2 className="flex items-center justify-between gap-2 text-base font-semibold">
        {title}
        {sub ? (
          <span className="font-sans text-[12.5px] font-medium text-muted-foreground">{sub}</span>
        ) : null}
      </h2>
      {children}
    </Card>
  );
}

const BAR: Record<BudgetState, string> = {
  ok: "[&_[data-slot=progress-indicator]]:bg-positive",
  warn: "[&_[data-slot=progress-indicator]]:bg-warning",
  over: "[&_[data-slot=progress-indicator]]:bg-money-out",
};

const linkClass = "text-muted-foreground underline-offset-2 hover:text-foreground hover:underline";

export function BudgetsPanel({
  budgets,
  money,
}: {
  budgets: DashboardBudget[];
  money: MoneySettings;
}) {
  return (
    <Panel
      title="Budgets this month"
      sub={
        <Link href="/budgets" className={linkClass}>
          Manage
        </Link>
      }
    >
      {budgets.length === 0 ? (
        <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
          No budgets yet.{" "}
          <Link
            href="/budgets"
            className="font-semibold text-primary underline-offset-2 hover:underline"
          >
            Set one
          </Link>{" "}
          to see how you&apos;re tracking.
        </p>
      ) : (
        <ul>
          {budgets.map((b) => (
            <li
              key={b.id}
              data-testid="dashboard-budget"
              className="flex flex-col gap-[5px] py-[7px]"
            >
              <div className="flex justify-between gap-2 text-[13px] text-muted-foreground">
                <span className="font-semibold text-foreground">{b.name}</span>
                <span className="tabular-nums">
                  <b className="font-semibold text-foreground">{formatMoney(b.spent, money)}</b> /{" "}
                  {formatMoney(b.limit, money)}
                </span>
              </div>
              <Progress
                value={Math.min(100, b.pct)}
                aria-label={`${b.name}: ${Math.round(b.pct)}% of limit used`}
                className={cn("h-2 bg-muted", BAR[b.status])}
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function RecentPanel({ rows, options }: { rows: LedgerRow[]; options: ExpenseFormOptions }) {
  return (
    <Panel
      title="Recent transactions"
      sub={
        <Link href="/transactions" className={linkClass}>
          See all
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
          No transactions yet. Add your first expense above.
        </p>
      ) : (
        <LedgerList
          flat
          options={options}
          days={[{ date: "recent", spent: "0", label: "Recent", entries: rows }]}
        />
      )}
    </Panel>
  );
}
