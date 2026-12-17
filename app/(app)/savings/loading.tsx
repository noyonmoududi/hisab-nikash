import { PageHeader } from "@/components/shell/PageHeader";
import { PageSkeleton, SavingsBodySkeleton } from "@/components/shell/Skeletons";

export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title="Savings"
          description="Goals you're putting money aside for, and how much you move into them each month."
        />
      }
    >
      <SavingsBodySkeleton />
    </PageSkeleton>
  );
}
