import type { Metadata } from "next";

import { CardsBodySkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import {
  BudgetCard,
  type BudgetCardData,
  type CardMonth,
} from "@/features/budgets/components/BudgetCard";
import { BudgetDialog, type BudgetSummary } from "@/features/budgets/components/BudgetDialog";
import { BudgetTiles } from "@/features/budgets/components/BudgetTiles";
import { MonthPicker } from "@/features/budgets/components/MonthPicker";
import { SuggestBudgetsButton } from "@/features/budgets/components/SuggestBudgetsButton";
import {
  getBudgetProgress,
  listBudgetCategories,
  listBudgetMonths,
  resolveMonth,
} from "@/features/budgets/queries";
import { getSettings, moneySettingsOf } from "@/features/settings/queries";
import { aiEnabled } from "@/lib/ai";
import { requireUser } from "@/lib/auth/require-user";
import {
  budgetStatus,
  budgetTotals,
  isEditableMonth,
  monthName,
  perDayLeft,
  projection,
} from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

export const metadata: Metadata = { title: "Budgets · HisabNikash" };

// Spec 03 FR-3.1–3.10; tasks T4.1, T4.1b, T7.3. `?month=YYYY-MM` picks the month (FR-3.3),
// including the next 3 months for one-month limits. "Suggest with AI" (FR-3.6, spec 08) only
// shows when AI is enabled (BR-8.5).

export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const today = todayInDhaka();
  const [settings, months, categories, params] = await Promise.all([
    getSettings(user.id),
    listBudgetMonths(user.id, today),
    listBudgetCategories(user.id),
    searchParams,
  ]);
  const month = resolveMonth(params.month, months, today);
  const current = today.slice(0, 7);
  const isCurrent = month === current;
  const cardMonth: CardMonth = {
    key: month,
    label: monthName(month),
    shortLabel: monthName(month, { short: true }),
    editable: isEditableMonth(month, today),
  };
  const rows = await getBudgetProgress(user.id, month);
  const money = moneySettingsOf(settings);
  const withAi = aiEnabled();

  const budgets: BudgetSummary[] = rows.map((r) => ({
    id: r.id,
    scope: r.scope,
    categoryId: r.categoryId,
    limit: r.usualLimit,
  }));
  const cards: BudgetCardData[] = rows.map((r) => {
    const spent = Number(r.spent);
    const limit = Number(r.limit);
    return {
      id: r.id,
      scope: r.scope,
      categoryId: r.categoryId,
      limit: r.usualLimit,
      monthLimit: r.limit,
      overridden: r.overridden,
      overrideCount: r.overrideCount,
      name: r.name,
      spent,
      ...budgetStatus(spent, limit, settings.alertPct),
      projection: isCurrent ? projection(spent, today) : null,
    };
  });
  const totals = budgetTotals(
    rows.map((r) => ({ scope: r.scope, limit: Number(r.limit), spent: Number(r.spent) })),
  );
  const perDay = isCurrent ? perDayLeft(totals.budgeted, totals.spent, today) : null;

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Budgets"
        description={`Monthly limits per category. Bars turn amber at ${settings.alertPct}% and dark when you go over.`}
        actions={
          <>
            <MonthPicker months={months} value={month} current={current} />
            {withAi ? <SuggestBudgetsButton /> : null}
            <BudgetDialog
              categories={categories}
              budgets={budgets}
              money={money}
              trigger={<Button className="h-10 rounded-xl px-4 font-semibold">+ Budget</Button>}
            />
          </>
        }
      />

      <RefreshRegion skeleton={<CardsBodySkeleton />} className="flex flex-col gap-[18px]">
        <BudgetTiles totals={totals} perDay={perDay} money={money} />

        {cards.length === 0 ? (
          <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
            No budgets yet. Press “+ Budget” to set a monthly limit for a category or for all
            spending
            {withAi ? ", or “Suggest with AI” to get limits from your last 3 months" : ""}.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-3.5">
            {cards.map((card) => (
              <BudgetCard
                key={card.id}
                card={card}
                month={cardMonth}
                categories={categories}
                budgets={budgets}
                money={money}
              />
            ))}
          </div>
        )}
      </RefreshRegion>
    </div>
  );
}
