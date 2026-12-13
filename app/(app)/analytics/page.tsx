import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/shell/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { AnalyticsTiles } from "@/features/analytics/components/AnalyticsTiles";
import { CategoryLegend } from "@/features/analytics/components/CategoryLegend";
import {
  CategoryDonut,
  CumulativeChart,
  MethodsChart,
  MonthlyChart,
} from "@/features/analytics/components/Charts";
import { PeriodTabs } from "@/features/analytics/components/PeriodTabs";
import { getAnalytics } from "@/features/analytics/queries";
import {
  ANALYTICS_CONTENT_ID,
  parsePeriod,
  periodRange,
  sharePct,
  type Period,
} from "@/features/analytics/view";
import { Panel } from "@/features/dashboard/components/Panels";
import { LedgerList } from "@/features/expenses/components/LedgerList";
import { getExpenseFormOptions } from "@/features/expenses/queries";
import { requireUser } from "@/lib/auth/require-user";
import { addMonths, monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

export const metadata: Metadata = { title: "Analytics · HisabNikash" };

// Spec 07 FR-7.1–7.7; task T6.2. Data is loaded on the server; the charts are client
// components that take plain arrays.

type Props = {
  searchParams: Promise<{ period?: string | string[]; month?: string | string[] }>;
};

export default async function AnalyticsPage({ searchParams }: Props) {
  const user = await requireUser();
  const today = todayInDhaka();
  const period = parsePeriod(await searchParams, today);
  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Analytics"
        description={periodRange(period, today).label}
        actions={<PeriodTabs period={period} today={today} />}
      />
      {/* id: the period tabs' aria-controls target (T8.2 a11y). */}
      <div id={ANALYTICS_CONTENT_ID} className="flex flex-col gap-[18px]">
        <Suspense key={period} fallback={<AnalyticsSkeleton />}>
          <AnalyticsContent userId={user.id} period={period} today={today} />
        </Suspense>
      </div>
    </div>
  );
}

const shortName = (month: string) => monthName(month, { short: true }).slice(0, 3);

async function AnalyticsContent({
  userId,
  period,
  today,
}: {
  userId: string;
  period: Period;
  today: string;
}) {
  const [data, options] = await Promise.all([
    getAnalytics(userId, period, today),
    getExpenseFormOptions(userId),
  ]);
  const money = options.money;
  const focus = data.focusMonth;
  const isCurrent = focus === today.slice(0, 7);
  const slices = data.categories.map((c) => ({ ...c, pct: sharePct(c.amount, data.spent) }));
  const monthly = data.monthly.map((m) => ({
    ...m,
    label: shortName(m.month),
    name: monthName(m.month),
  }));

  return (
    <>
      <AnalyticsTiles data={data} money={money} />

      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Monthly spending" sub="by month">
          <MonthlyChart data={monthly} money={money} />
        </Panel>
        <Panel title="Where it went">
          <CategoryDonut data={slices} money={money} />
          <div className="mt-1">
            <CategoryLegend data={slices} money={money} />
          </div>
        </Panel>
      </div>

      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel
          title="Cumulative spending"
          sub={
            isCurrent
              ? "this month vs last"
              : `${monthName(focus)} vs ${monthName(addMonths(focus, -1), { short: true })}`
          }
        >
          <CumulativeChart
            data={data.cumulative}
            labels={{
              current: shortName(focus),
              previous: shortName(addMonths(focus, -1)),
            }}
            budget={data.allLimit}
            money={money}
          />
        </Panel>
        <div className="flex min-w-0 flex-col gap-3.5">
          <Panel title="Payment methods">
            <MethodsChart data={data.methods} money={money} />
          </Panel>
          <Panel title="Biggest expenses">
            {data.top.length === 0 ? (
              <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
                No expenses in this period.
              </p>
            ) : (
              <LedgerList
                flat
                options={options}
                days={[{ date: "top", spent: "0", label: "Biggest expenses", entries: data.top }]}
              />
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="flex flex-col gap-[18px]" aria-busy="true">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-[300px] rounded-[18px]" />
        <Skeleton className="h-[300px] rounded-[18px]" />
      </div>
      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-[300px] rounded-[18px]" />
        <Skeleton className="h-[300px] rounded-[18px]" />
      </div>
    </div>
  );
}
