import { Button } from "@/components/ui/button";
import { ExpenseDialog } from "@/features/expenses/components/ExpenseDialog";
import type { ExpenseFormOptions } from "@/features/expenses/queries";
import { cn } from "@/lib/utils";

import { welcomeText } from "../view";
import { ExampleDataButton } from "./ExampleDataButton";

// Spec 06 FR-6.8 (welcome) and FR-6.9 (example data). Prototype `.banner` / `.banner.welcome`.

const banner =
  "flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3 py-2 text-[13.5px]";

export function WelcomeBanner({
  name,
  options,
}: {
  name: string | null;
  options: ExpenseFormOptions;
}) {
  return (
    <div
      role="status"
      data-testid="welcome-banner"
      className={cn(banner, "border-transparent bg-accent")}
    >
      <span>{welcomeText(name)}</span>
      <span className="flex flex-wrap items-center gap-2">
        <ExampleDataButton mode="load" />
        <ExpenseDialog
          options={options}
          trigger={
            <Button size="sm" className="rounded-xl font-semibold">
              + Add first expense
            </Button>
          }
        />
      </span>
    </div>
  );
}

export function ExampleDataBanner() {
  return (
    <div
      role="status"
      data-testid="example-banner"
      className={cn(banner, "border-warning/30 bg-warning/15")}
    >
      <span>
        This includes example data. Remove it when you&apos;re ready to use only your own entries.
      </span>
      <ExampleDataButton mode="remove" />
    </div>
  );
}
