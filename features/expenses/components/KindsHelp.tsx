import { ChevronDown } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

import { KIND_HELP, KIND_LABELS, KIND_STYLE, LEDGER_KINDS } from "../kinds";

// Spec 02 UI › Kinds help: the kinds table from architecture.md, copy from the design prototype.

export function KindsHelp() {
  return (
    <Collapsible className="rounded-[18px] border bg-card px-[18px] py-4">
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left font-semibold">
        How each entry type affects your money
        <ChevronDown
          className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13.5px]">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="border-b px-2 py-1.5 font-semibold">Type</th>
                <th className="border-b px-2 py-1.5 font-semibold">Created when you…</th>
                <th className="border-b px-2 py-1.5 font-semibold">Your money</th>
                <th className="border-b px-2 py-1.5 font-semibold">Counts as spending?</th>
              </tr>
            </thead>
            <tbody>
              {LEDGER_KINDS.map((kind) => {
                const { color, flow } = KIND_STYLE[kind];
                const [when, money, spending] = KIND_HELP[kind];
                return (
                  <tr key={kind} className="align-top">
                    <td className="border-b px-2 py-[7px]">
                      <span
                        className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap"
                        style={{ backgroundColor: `${color}22`, color }}
                      >
                        {KIND_LABELS[kind]}
                      </span>
                    </td>
                    <td className="border-b px-2 py-[7px]">{when}</td>
                    <td
                      className={cn(
                        "border-b px-2 py-[7px]",
                        flow > 0 ? "text-positive" : "text-money-out",
                      )}
                    >
                      {money}
                    </td>
                    <td className="border-b px-2 py-[7px]">{spending}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12.5px] text-muted-foreground">
          Records marked “not counted” (an old loan, or money already saved before you started) are
          tracked but left out of the money in/out totals. You choose this with a checkbox when
          adding them.
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}
