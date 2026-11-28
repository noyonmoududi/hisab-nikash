import { Construction } from "lucide-react";

import { PageHeader } from "./PageHeader";

/**
 * Temporary page body until each feature's task builds the real page.
 */
export function PagePlaceholder({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  /** Header buttons, right-aligned (prototype `.view-head .actions`). */
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader title={title} description={description} actions={actions} />
      <div className="flex flex-col items-center justify-center gap-2 rounded-[18px] border bg-card px-6 py-14 text-center">
        <span className="grid size-11 place-items-center rounded-full bg-accent text-primary">
          <Construction className="size-5" aria-hidden />
        </span>
        <p className="font-semibold">Coming soon</p>
        <p className="max-w-xs text-sm text-muted-foreground">
          This section is being built. Check back after the next update.
        </p>
      </div>
    </div>
  );
}
