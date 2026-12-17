import { PageHeader } from "@/components/shell/PageHeader";
import { PageSkeleton, SettingsBodySkeleton } from "@/components/shell/Skeletons";

export default function Loading() {
  return (
    <PageSkeleton
      header={
        <PageHeader
          title="Settings"
          description="Set your preferences and edit the lists that appear in every form: categories, payment methods and people."
        />
      }
    >
      <SettingsBodySkeleton />
    </PageSkeleton>
  );
}
