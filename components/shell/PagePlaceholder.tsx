import { Construction } from "lucide-react";

/**
 * Temporary page body until each feature's task builds the real page.
 * Header follows the design prototype `.view-head`: 28 px display title (21 px on mobile)
 * with the accent → lime underline, muted subtitle.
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
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1.5">
        <div>
          <h1 className="title-bar text-[21px] font-semibold tracking-[-0.01em] text-balance md:text-[28px]">
            {title}
          </h1>
          <p className="mt-0.5 text-[15px] text-muted-foreground">{description}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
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
