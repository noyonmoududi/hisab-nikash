import { PageHeader } from "@/components/shell/PageHeader";
import { AnalyticsBodySkeleton, PageSkeleton } from "@/components/shell/Skeletons";

export default function Loading() {
  return (
    <PageSkeleton header={<PageHeader title="Analytics" description="Loading…" />}>
      <AnalyticsBodySkeleton />
    </PageSkeleton>
  );
}
