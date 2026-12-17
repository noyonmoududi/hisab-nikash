import type { Metadata } from "next";

import { TransactionsBodySkeleton } from "@/components/shell/Skeletons";
import { RefreshRegion } from "@/components/shell/RefreshState";
import { PageHeader } from "@/components/shell/PageHeader";
import { DownloadCsvButton } from "@/features/expenses/components/DownloadCsvButton";
import { KindsHelp } from "@/features/expenses/components/KindsHelp";
import { LedgerFilters } from "@/features/expenses/components/LedgerFilters";
import { LedgerList } from "@/features/expenses/components/LedgerList";
import { LedgerPagination } from "@/features/expenses/components/LedgerPagination";
import { LedgerTotals } from "@/features/expenses/components/LedgerTotals";
import { NewExpenseButton } from "@/features/expenses/components/NewExpenseButton";
import { dayLabel, hasFilters, parseLedgerParams } from "@/features/expenses/filters";
import { getExpenseFormOptions, listLedger } from "@/features/expenses/queries";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Transactions · HisabNikash" };

// Spec 02 FR-2.4–2.11; tasks T2.2, T2.3. Filters live in the URL (ADR-10): this Server
// Component parses them, reads one page of LedgerEntry and renders the list.

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const { filters, page, per } = parseLedgerParams(await searchParams);
  const [options, ledger] = await Promise.all([
    getExpenseFormOptions(user.id),
    listLedger(user.id, filters, page, per),
  ]);
  const days = ledger.days.map((d) => ({ ...d, label: dayLabel(d.date, options.today) }));
  const filtered = hasFilters(filters);

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title="Transactions"
        description="Every expense, plus money moved for lending, loans and savings. Newest first."
        actions={
          <>
            <DownloadCsvButton filters={filters} />
            <NewExpenseButton options={options} />
          </>
        }
      />

      <LedgerFilters
        filters={filters}
        categories={options.categories}
        methods={options.methods}
        today={options.today}
      />

      <RefreshRegion skeleton={<TransactionsBodySkeleton />} className="flex flex-col gap-[18px]">
        <LedgerTotals totals={ledger.totals} money={options.money} />

        <KindsHelp />

        <div className="rounded-[18px] border bg-card px-[18px] py-4">
          {ledger.total === 0 ? (
            <p className="px-2 py-[22px] text-center text-sm text-muted-foreground">
              {filtered
                ? `Nothing matches these filters.${filters.from || filters.to ? " Try a wider date range." : ""}`
                : "No transactions yet. Add your first expense above."}
            </p>
          ) : (
            <>
              <LedgerList days={days} options={options} />
              <LedgerPagination
                page={ledger.page}
                pages={ledger.pages}
                per={ledger.per}
                offset={ledger.offset}
                rowCount={ledger.rowCount}
                total={ledger.total}
              />
            </>
          )}
        </div>
      </RefreshRegion>
    </div>
  );
}
