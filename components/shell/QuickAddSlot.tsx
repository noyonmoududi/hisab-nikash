import { QuickAddBar } from "@/features/ai/components/QuickAddBar";

/**
 * The AI quick-add bar (spec 08 FR-8.1) in the top bar (design prototype `.topbar .quick`).
 * With AI off (BR-8.5) it renders nothing at all.
 */
export function QuickAddSlot({ aiEnabled }: { aiEnabled: boolean }) {
  if (!aiEnabled) return null;
  return (
    <div data-slot="quick-add">
      <QuickAddBar />
    </div>
  );
}
