/**
 * Page header from the design prototype `.view-head`: 28 px display title (21 px on mobile)
 * with the accent → lime underline, muted subtitle, right-aligned actions.
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pt-1.5">
      <div>
        <h1 className="title-bar text-[21px] font-semibold tracking-[-0.01em] text-balance md:text-[28px]">
          {title}
        </h1>
        <p className="mt-0.5 text-[15px] text-muted-foreground">{description}</p>
      </div>
      {actions ? (
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
