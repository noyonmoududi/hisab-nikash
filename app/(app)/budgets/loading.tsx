import { PageHeader } from "@/components/shell/PageHeader";
import { CardsBodySkeleton, PageSkeleton } from "@/components/shell/Skeletons";

export default function Loading() {
  return (
    <PageSkeleton
      header={<PageHeader title="Budgets" description="Monthly limits per category." />}
    >
      <CardsBodySkeleton />
    </PageSkeleton>
  );
}
