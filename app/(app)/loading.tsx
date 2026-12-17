import { CardsBodySkeleton, HeaderSkeleton, PageSkeleton } from "@/components/shell/Skeletons";

// Fallback for any app route without its own loading.tsx: the shell stays, the content is a skeleton.
export default function Loading() {
  return (
    <PageSkeleton header={<HeaderSkeleton />}>
      <CardsBodySkeleton />
    </PageSkeleton>
  );
}
