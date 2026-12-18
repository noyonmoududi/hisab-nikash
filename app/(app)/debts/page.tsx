import type { Metadata } from "next";

import { CardGridSkeleton, TilesSkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { DebtCard } from "@/features/debts/components/DebtCard";
import { DebtDialog } from "@/features/debts/components/DebtDialog";
import { DebtTabs } from "@/features/debts/components/DebtTabs";
import { DebtTiles } from "@/features/debts/components/DebtTiles";
import { getDebtFormOptions, listDebts } from "@/features/debts/queries";
import {
  DEBT_LIST_ID,
  DEBT_LIST_SCOPE,
  debtsForTab,
  debtTiles,
  kindForTab,
  parseDebtTab,
  withInfo,
} from "@/features/debts/view";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Lent, borrowed & loans · HisabNikash" };

// Spec 05 FR-5.1, FR-5.5, FR-5.7, FR-5.8; task T5.1. Layout from the design prototype's debts
// view: header with "+ Add record", tiles, tabs (bound to `?tab=`), cards.

export default async function DebtsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const tab = parseDebtTab((await searchParams).tab);
  const [options, debts] = await Promise.all([getDebtFormOptions(user.id), listDebts(user.id)]);

  const all = withInfo(debts, options.today);
  const shown = debtsForTab(all, tab);
  const totals = debtTiles(all);

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Lent, borrowed & loans"
        description="Who owes you, who you owe, and loan repayments."
        actions={
          <DebtDialog
            key={tab} // FR-5.1: the type follows the open tab
            options={options}
            initialKind={kindForTab(tab)}
            trigger={<Button className="h-10 rounded-xl px-4 font-semibold">+ Add record</Button>}
          />
        }
      />

      <RefreshRegion skeleton={<TilesSkeleton count={4} />}>
        <DebtTiles totals={totals} money={options.money} />
      </RefreshRegion>

      <DebtTabs tab={tab} />

      <RefreshRegion skeleton={<CardGridSkeleton />} scope={DEBT_LIST_SCOPE}>
        <div id={DEBT_LIST_ID}>
          {shown.length === 0 ? (
            <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
              {tab === "settled"
                ? "Nothing settled yet."
                : "Nothing here. Use + Add record to note money you lent, borrowed, or a loan."}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-3.5">
              {shown.map((debt) => (
                <DebtCard key={debt.id} debt={debt} options={options} />
              ))}
            </div>
          )}
        </div>
      </RefreshRegion>
    </div>
  );
}
