import { PageHeader } from "@/components/shell/PageHeader";
import { DashboardBodySkeleton, PageSkeleton } from "@/components/shell/Skeletons";
import { monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title={monthName(todayInDhaka().slice(0, 7))}
          description="Loading this month…"
        />
      }
    >
      <DashboardBodySkeleton />
    </PageSkeleton>
  );
}
