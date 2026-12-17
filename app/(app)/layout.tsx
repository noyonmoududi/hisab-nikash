import { RefreshProvider } from "@/components/shell/RefreshState";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { BottomNav } from "@/components/shell/BottomNav";
import { MobileTopBar } from "@/components/shell/MobileTopBar";
import { QuickAddSlot } from "@/components/shell/QuickAddSlot";
import { aiEnabled as isAiEnabled } from "@/lib/ai";
import { requireUser } from "@/lib/auth/require-user";
import { cn } from "@/lib/utils";

// T1.2 app shell, following the design prototype: desktop rail with the account card,
// mobile top bar + floating bottom nav, sticky top bar holding the quick-add slot (T7.2).
// Every page below still calls requireUser() itself.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { name, email, photoUrl } = await requireUser();
  const user = { name, email, photoUrl };
  // Spec 08 BR-8.5: no ANTHROPIC_API_KEY → every AI entry point is hidden.
  const aiEnabled = isAiEnabled();

  return (
    <RefreshProvider>
      <div className="min-h-svh md:grid md:grid-cols-[220px_minmax(0,1fr)]">
        <a
          href="#content"
          className="fixed top-2 left-2 z-50 -translate-y-20 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground outline-none focus-visible:translate-y-0 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Skip to content
        </a>
        <AppSidebar user={user} aiEnabled={aiEnabled} />
        <MobileTopBar user={user} />
        <div className="min-w-0 px-4 pb-[104px] md:px-7 md:pb-12">
          {/* Top bar (prototype `.topbar`): sticky with a solid background on desktop once the
            quick-add bar fills it; static on mobile, where the mobile top bar is sticky. */}
          <div
            className={cn(
              "flex flex-col gap-2.5 pt-3 pb-3 md:pt-4",
              aiEnabled && "md:sticky md:top-0 md:z-20 md:bg-background",
            )}
          >
            <QuickAddSlot aiEnabled={aiEnabled} />
          </div>
          <main id="content" tabIndex={-1} className="outline-none">
            {children}
          </main>
        </div>
        <BottomNav aiEnabled={aiEnabled} />
      </div>
    </RefreshProvider>
  );
}
