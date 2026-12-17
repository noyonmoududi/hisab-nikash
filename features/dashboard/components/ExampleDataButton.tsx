"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { useRefreshOnPending } from "@/components/shell/RefreshState";
import { Button } from "@/components/ui/button";
import { loadExampleData, removeExampleData } from "@/features/settings/actions";

// FR-6.8 "Load example data" and FR-6.9 "Remove example data".

const COPY = {
  load: {
    label: "Load example data",
    busy: "Loading…",
    done: "Example data loaded. Remove it any time from the banner.",
  },
  remove: {
    label: "Remove example data",
    busy: "Removing…",
    done: "Example data removed. Start adding your own.",
  },
} as const;

export function ExampleDataButton({ mode }: { mode: "load" | "remove" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useRefreshOnPending(pending);
  const copy = COPY[mode];

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="rounded-xl font-semibold"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await (mode === "load" ? loadExampleData() : removeExampleData());
          if (result.ok) {
            toast.success(copy.done);
            router.refresh();
          } else {
            toast.error(result.message);
          }
        })
      }
    >
      {pending ? copy.busy : copy.label}
    </Button>
  );
}
