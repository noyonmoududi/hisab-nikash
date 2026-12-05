import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/shell/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { InsightsCard } from "@/features/ai/components/InsightsCard";
import { ExampleDataBanner, WelcomeBanner } from "@/features/dashboard/components/Banners";
import { DailySpendingChart } from "@/features/dashboard/components/DailySpendingChart";
import { DashboardTiles } from "@/features/dashboard/components/DashboardTiles";
import { BudgetsPanel, Panel, RecentPanel } from "@/features/dashboard/components/Panels";
import { getDashboard } from "@/features/dashboard/queries";
import { chartDayLabel, dashboardHeading, topBudgets } from "@/features/dashboard/view";
import { NewExpenseButton } from "@/features/expenses/components/NewExpenseButton";
import { getExpenseFormOptions } from "@/features/expenses/queries";
import { getSettings } from "@/features/settings/queries";
import { aiEnabled } from "@/lib/ai/client";
import { requireUser, type SessionUser } from "@/lib/auth/require-user";
import { monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

export const metadata: Metadata = { title: "Dashboard · HisabNikash" };

// Spec 06 FR-6.1–6.9; tasks T6.1, T7.3. The AI insights card (FR-6.7, spec 08 FR-8.8) sits
// next to Recent and is hidden while AI is disabled (BR-8.5).

export default async function DashboardPage() {
  const user = await requireUser();
  const today = todayInDhaka();
  return (
    <Suspense fallback={<DashboardSkeleton today={today} />}>
      <DashboardContent user={user} today={today} />
    </Suspense>
  );
}

async function DashboardContent({ user, today }: { user: SessionUser; today: string }) {
  const [data, options, settings] = await Promise.all([
    getDashboard(user.id, today),
    getExpenseFormOptions(user.id),
    getSettings(user.id),
  ]);
  const money = options.money;
  const heading = dashboardHeading(today, data.entryCount);
  const chart = data.daily.map((d) => ({ ...d, label: chartDayLabel(d.date) }));

  return (
    <div className="flex flex-col gap-[18px]">
      {!data.hasData ? <WelcomeBanner name={user.name} options={options} /> : null}
      {data.hasDemo ? <ExampleDataBanner /> : null}

      <PageHeader
        title={heading.title}
        description={heading.subtitle}
        actions={<NewExpenseButton options={options} />}
      />

      <DashboardTiles data={data} money={money} />

      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Daily spending" sub="last 30 days">
          <DailySpendingChart data={chart} today={today} money={money} />
        </Panel>
        <BudgetsPanel budgets={topBudgets(data.budgets, settings.alertPct)} money={money} />
      </div>

      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <RecentPanel rows={data.recent} options={options} />
        {aiEnabled() ? <InsightsCard /> : null}
      </div>
    </div>
  );
}

function DashboardSkeleton({ today }: { today: string }) {
  return (
    <div className="flex flex-col gap-[18px]" aria-busy="true">
      <PageHeader title={monthName(today.slice(0, 7))} description="Loading this month…" />
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[86px] rounded-[18px]" />
        ))}
      </div>
      <div className="grid gap-3.5 min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-[230px] rounded-[18px]" />
        <Skeleton className="h-[230px] rounded-[18px]" />
      </div>
      <Skeleton className="h-[320px] rounded-[18px] min-[900px]:w-[60%]" />
    </div>
  );
}
