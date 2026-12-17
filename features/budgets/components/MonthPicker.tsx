"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { monthName } from "@/lib/domain/budget";

// Spec 03 FR-3.3: months with expenses, the current one and the next 3 ("upcoming"),
// bound to `?month=YYYY-MM`.

type Props = { months: string[]; value: string; current: string };

export function MonthPicker({ months, value, current }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending);

  return (
    <Select
      value={value}
      onValueChange={(month) =>
        startTransition(() => router.replace(`${pathname}?month=${month}`, { scroll: false }))
      }
    >
      <SelectTrigger
        aria-label="Month"
        aria-busy={pending}
        className="h-10 w-[210px] rounded-xl bg-card font-semibold"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {months.map((m) => (
          <SelectItem key={m} value={m}>
            {monthName(m)}
            {m > current ? (
              <span className="ml-1 text-[12px] font-medium text-muted-foreground">· upcoming</span>
            ) : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
