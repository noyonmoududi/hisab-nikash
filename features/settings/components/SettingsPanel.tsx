import type { ReactNode } from "react";

// The design prototype's `.panel` with an `h3` title and optional `.sub` text, as a labelled
// region (tests and screen readers find each card by its title).

type Props = { id: string; title: string; sub?: ReactNode; children: ReactNode };

export function SettingsPanel({ id, title, sub, children }: Props) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-[18px] border bg-card px-[18px] py-4">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h2 id={id} className="font-heading text-base font-semibold">
          {title}
        </h2>
        {sub ? (
          <span className="text-[12.5px] font-medium text-muted-foreground">{sub}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}
