import type { Metadata } from "next";

import { SavingsBodySkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { GoalCard } from "@/features/savings/components/GoalCard";
import { GoalDialog } from "@/features/savings/components/GoalDialog";
import { SavingsChart } from "@/features/savings/components/SavingsChart";
import { SavingsTiles } from "@/features/savings/components/SavingsTiles";
import { getGoalEntryOptions, listGoals, monthlyGoalNet } from "@/features/savings/queries";
import { requireUser } from "@/lib/auth/require-user";
import { monthName } from "@/lib/domain/budget";
import { monthlyAverage, savingsTotals } from "@/lib/domain/goal";

export const metadata: Metadata = { title: "Savings · HisabNikash" };

// Spec 04 FR-4.1–4.8; task T4.2. Layout from the design prototype's savings view:
// header, tiles, goal cards, then the monthly chart.

export default async function SavingsPage() {
  const user = await requireUser();
  const options = await getGoalEntryOptions(user.id);
  const [goals, nets] = await Promise.all([
    listGoals(user.id),
    monthlyGoalNet(user.id, 6, options.today),
  ]);
  const money = options.money;

  const totals = savingsTotals(
    goals.map((g) => ({ target: Number(g.target), saved: Number(g.saved) })),
  );
  const netValues = nets.map((n) => Number(n.net));
  const chart = nets.map((n, i) => ({
    label: monthName(n.month, { short: true }).slice(0, 3),
    net: netValues[i]!,
  }));

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Savings"
        description="Goals you're putting money aside for, and how much you move into them each month."
        actions={
          <GoalDialog
            money={money}
            trigger={<Button className="h-10 rounded-xl px-4 font-semibold">+ Savings goal</Button>}
          />
        }
      />

      <RefreshRegion skeleton={<SavingsBodySkeleton />} className="flex flex-col gap-[18px]">
        <SavingsTiles
          totals={totals}
          thisMonth={netValues.at(-1) ?? 0}
          average={monthlyAverage(netValues)}
          money={money}
        />

        {goals.length === 0 ? (
          <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
            No savings goals yet. Add one, like an emergency fund or a new phone.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-3.5">
            {goals.map((goal, i) => (
              <GoalCard key={goal.id} goal={goal} index={i} options={options} />
            ))}
          </div>
        )}

        <section
          aria-label="Saved into goals"
          className="min-w-0 rounded-[18px] border bg-card px-[18px] py-4"
        >
          <h2 className="mb-2.5 flex items-center justify-between gap-2 text-base font-semibold">
            Saved into goals
            <span className="font-sans text-[12.5px] font-medium text-muted-foreground">
              net per month
            </span>
          </h2>
          <SavingsChart data={chart} money={money} />
        </section>
      </RefreshRegion>
    </div>
  );
}
