import { PageHeader } from "@/components/shell/PageHeader";
import { AssistantBodySkeleton, PageSkeleton } from "@/components/shell/Skeletons";

// Same pattern as every other route: the page's real header above a body skeleton.
export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title="AI assistant"
          description="Ask about your own spending in English, বাংলা or Banglish. It reads your transactions, budgets, goals and debts."
        />
      }
    >
      <AssistantBodySkeleton />
    </PageSkeleton>
  );
}
