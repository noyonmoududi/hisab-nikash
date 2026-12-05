/**
 * Placeholder for the AI quick-add bar (spec 08 FR-8.1). T7.2 renders the bar here,
 * inside the sticky top bar (design prototype `.topbar .quick`).
 * Empty on purpose: it only reserves the place in the layout. With AI off (BR-8.5) it renders
 * nothing at all.
 */
export function QuickAddSlot({ aiEnabled }: { aiEnabled: boolean }) {
  if (!aiEnabled) return null;
  return <div data-slot="quick-add" className="empty:hidden" />;
}
