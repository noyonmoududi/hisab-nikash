import type { Metadata } from "next";

import { CardGridSkeleton, TilesSkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { UrlSearch } from "@/components/shell/UrlSearch";
import { Button } from "@/components/ui/button";
import { DebtDialog } from "@/features/debts/components/DebtDialog";
import { DebtGroupCard } from "@/features/debts/components/DebtGroupCard";
import { DebtTabs } from "@/features/debts/components/DebtTabs";
import { DebtTiles } from "@/features/debts/components/DebtTiles";
import { getDebtFormOptions, listDebts } from "@/features/debts/queries";
import {
  DEBT_LIST_ID,
  DEBT_LIST_SCOPE,
  debtsForTab,
  debtTiles,
  groupDebts,
  kindForTab,
  matchesDebtQuery,
  parseDebtQuery,
  parseDebtTab,
  withInfo,
} from "@/features/debts/view";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Lent, borrowed & loans · HisabNikash" };

// Spec 05 FR-5.1, FR-5.5, FR-5.7, FR-5.8; task T5.1. Layout from the design prototype's debts
// view: header with "+ Add record", tiles, tabs (bound to `?tab=`), cards. T5.4: search
// (`?q=`, FR-5.10), one card per person and kind (FR-5.5), history in a modal (FR-5.6).
// FR-5.11 phones: the search sits right under the header (CSS order; the controls row turns
// into `display: contents`), tabs scroll sideways.

export default async function DebtsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const tab = parseDebtTab(params.tab);
  const q = parseDebtQuery(params.q);
  const [options, debts] = await Promise.all([getDebtFormOptions(user.id), listDebts(user.id)]);

  const all = withInfo(debts, options.today);
  const groups = groupDebts(
    debtsForTab(
      all.filter((d) => matchesDebtQuery(d, q)),
      tab,
    ),
  );
  const totals = debtTiles(all); // FR-5.10: tiles ignore the search

  return (
    <div className="flex flex-col gap-3.5 sm:gap-[18px]">
      <div className="max-sm:-order-2">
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
      </div>

      <RefreshRegion skeleton={<TilesSkeleton count={4} />}>
        <DebtTiles totals={totals} money={options.money} />
      </RefreshRegion>

      <div className="flex flex-wrap items-center gap-3 max-sm:contents">
        <DebtTabs tab={tab} q={q} />
        <UrlSearch
          q={q}
          placeholder="Search name or note"
          label="Search records"
          controls={DEBT_LIST_ID}
          scope={DEBT_LIST_SCOPE}
          className="w-full max-sm:-order-1 sm:ml-auto sm:w-[260px]"
        />
      </div>

      <RefreshRegion skeleton={<CardGridSkeleton />} scope={DEBT_LIST_SCOPE}>
        <div id={DEBT_LIST_ID}>
          {groups.length === 0 ? (
            <div className="rounded-[18px] border bg-card px-2 py-[22px] text-center text-sm text-muted-foreground">
              {q
                ? `No records match "${q}".`
                : tab === "settled"
                  ? "Nothing settled yet."
                  : "Nothing here. Use + Add record to note money you lent, borrowed, or a loan."}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-start gap-2.5 sm:gap-3.5">
              {groups.map((group) => (
                <DebtGroupCard key={group.key} group={group} options={options} />
              ))}
            </div>
          )}
        </div>
      </RefreshRegion>
    </div>
  );
}
