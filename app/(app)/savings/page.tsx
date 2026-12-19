import type { Metadata } from "next";

import { CardGridSkeleton, SavingsBodySkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { UrlSearch } from "@/components/shell/UrlSearch";
import { Button } from "@/components/ui/button";
import { GoalCard } from "@/features/savings/components/GoalCard";
import { GoalDialog } from "@/features/savings/components/GoalDialog";
import { SavingsTiles } from "@/features/savings/components/SavingsTiles";
import {
  getGoalEntryOptions,
  listGoals,
  monthlyGoalNet,
  monthlyNetByGoal,
} from "@/features/savings/queries";
import { requireUser } from "@/lib/auth/require-user";
import { monthName } from "@/lib/domain/budget";
import { monthlyAverage, savingsTotals } from "@/lib/domain/goal";
import { parseSearchQuery, textMatches } from "@/lib/search-params";

export const metadata: Metadata = { title: "Savings · HisabNikash" };

// Spec 04 FR-4.1–4.8; task T4.2. Layout from the design prototype's savings view, changed in
// T4.3: header, tiles, then the goals with a search box (`?q=`, FR-4.10); each goal card has
// its own mini graph of the last 6 months (FR-4.8). The search only reloads the goal list.

const GOAL_LIST_ID = "goal-list";
const GOAL_LIST_SCOPE = "goal-list";

export default async function SavingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const q = parseSearchQuery((await searchParams).q);
  const options = await getGoalEntryOptions(user.id);
  const [goals, nets, byGoal] = await Promise.all([
    listGoals(user.id),
    monthlyGoalNet(user.id, 6, options.today),
    monthlyNetByGoal(user.id, 6, options.today),
  ]);
  const money = options.money;

  const totals = savingsTotals(
    goals.map((g) => ({ target: Number(g.target), saved: Number(g.saved) })),
  );
  const netValues = nets.map((n) => Number(n.net));
  const monthLabel = (month: string) => monthName(month, { short: true }).slice(0, 3);
  const chartFor = (goalId: string) =>
    (byGoal[goalId] ?? []).map((n) => ({ label: monthLabel(n.month), net: Number(n.net) }));
  // Keep each goal's position: its stripe colour follows it (goalColor), not the filtered list.
  const shown = goals
    .map((goal, index) => ({ goal, index }))
    .filter(({ goal }) => textMatches([goal.name], q));
  const thisMonth = netValues.at(-1) ?? 0;

  return (
    <div className="flex flex-col gap-3.5 sm:gap-[18px]">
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

      <RefreshRegion
        skeleton={<SavingsBodySkeleton />}
        className="flex flex-col gap-3.5 sm:gap-[18px]"
      >
        <SavingsTiles
          totals={totals}
          thisMonth={thisMonth}
          average={monthlyAverage(netValues)}
          money={money}
        />

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold">
            Goals{" "}
            <span className="font-sans text-[13px] font-medium text-muted-foreground">
              {q ? `${shown.length} of ${goals.length}` : goals.length}
            </span>
          </h2>
          {goals.length > 0 ? (
            <UrlSearch
              q={q}
              placeholder="Search goals"
              label="Search goals"
              controls={GOAL_LIST_ID}
              scope={GOAL_LIST_SCOPE}
              className="w-full sm:ml-auto sm:w-[260px]"
            />
          ) : null}
        </div>

        <RefreshRegion skeleton={<CardGridSkeleton />} scope={GOAL_LIST_SCOPE}>
          <div id={GOAL_LIST_ID}>
            {goals.length === 0 ? (
              <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
                No savings goals yet. Add one, like an emergency fund or a new phone.
              </div>
            ) : shown.length === 0 ? (
              <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
                {`No goals match "${q}".`}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-2.5 sm:gap-3.5">
                {shown.map(({ goal, index }) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    index={index}
                    options={options}
                    chart={chartFor(goal.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </RefreshRegion>
      </RefreshRegion>
    </div>
  );
}
