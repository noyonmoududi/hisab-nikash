import { PageHeader } from "@/components/shell/PageHeader";
import { PageSkeleton, TransactionsBodySkeleton } from "@/components/shell/Skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title="Transactions"
          description="Every expense, plus money moved for lending, loans and savings. Newest first."
        />
      }
    >
      <Skeleton className="h-10 rounded-xl" />
      <TransactionsBodySkeleton />
    </PageSkeleton>
  );
}
