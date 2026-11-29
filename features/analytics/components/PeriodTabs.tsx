"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { PERIOD_LABELS, PERIODS, type Period } from "../view";

// Spec 07 › Route: `Tabs` bound to `?period=` (default `m0` = no param). Styled like the
// prototype's `.seg` control, same as the debts tabs.

export function PeriodTabs({ period }: { period: Period }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  return (
    <Tabs
      value={period}
      onValueChange={(next) =>
        startTransition(() =>
          router.replace(next === "m0" ? pathname : `${pathname}?period=${next}`, {
            scroll: false,
          }),
        )
      }
      aria-busy={pending}
      className="max-w-full min-w-0"
    >
      <TabsList
        aria-label="Period"
        className="h-auto max-w-full justify-start overflow-x-auto rounded-[10px] border bg-muted p-[3px]"
      >
        {PERIODS.map((p) => (
          <TabsTrigger
            key={p}
            value={p}
            className="h-auto flex-none rounded-[7px] px-3 py-[5px] text-[13px] font-semibold"
          >
            {PERIOD_LABELS[p]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
