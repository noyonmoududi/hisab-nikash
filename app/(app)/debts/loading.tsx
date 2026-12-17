import { PageHeader } from "@/components/shell/PageHeader";
import { CardsBodySkeleton, PageSkeleton } from "@/components/shell/Skeletons";

export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title="Lent, borrowed & loans"
          description="Who owes you, who you owe, and loan repayments."
        />
      }
    >
      <CardsBodySkeleton />
    </PageSkeleton>
  );
}
