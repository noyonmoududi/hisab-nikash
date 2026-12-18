"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DEBT_LIST_ID, DEBT_LIST_SCOPE, DEBT_TABS, TAB_LABELS, type DebtTab } from "../view";

// Spec 05 FR-5.7 and "Route": All, Lent, Borrowed, Loans, Settled, bound to `?tab=`.
// Styled like the design prototype's `.seg` control. The list itself is rendered by the page.

export function DebtTabs({ tab }: { tab: DebtTab }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // Only the list changes with the tab; the tiles count every record.
  useRefreshOnPending(pending, DEBT_LIST_SCOPE);

  return (
    <Tabs
      value={tab}
      onValueChange={(next) =>
        startTransition(() =>
          router.replace(next === "all" ? pathname : `${pathname}?tab=${next}`, { scroll: false }),
        )
      }
      aria-busy={pending}
    >
      <TabsList aria-label="Show records" className="h-auto rounded-[10px] border bg-muted p-[3px]">
        {DEBT_TABS.map((t) => (
          <TabsTrigger
            key={t}
            value={t}
            // Radix points aria-controls at a TabsContent; the page renders the list (T8.2).
            aria-controls={DEBT_LIST_ID}
            className="h-auto rounded-[7px] px-3 py-[5px] text-[13px] font-semibold"
          >
            {TAB_LABELS[t]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
