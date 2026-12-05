import { AccountMenu, type AccountUser } from "./AccountMenu";
import { Logo } from "./Logo";
import { NavLinks } from "./NavLinks";

/**
 * Desktop rail (md and up), from the design prototype `.rail`: 220 px, white surface,
 * brand, main sections, Settings pinned to the bottom, then the account card.
 * Below md the MobileTopBar and BottomNav take over.
 */
export function AppSidebar({ user, aiEnabled }: { user: AccountUser; aiEnabled: boolean }) {
  return (
    <aside className="sticky top-0 hidden h-svh w-[220px] shrink-0 flex-col gap-[18px] border-r border-sidebar-border bg-sidebar px-3.5 py-5 text-sidebar-foreground md:flex">
      <Logo />
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <NavLinks section="main" aiEnabled={aiEnabled} />
        <div className="mt-auto pt-2">
          <NavLinks section="footer" aiEnabled={aiEnabled} />
        </div>
      </nav>
      <AccountMenu user={user} variant="card" />
    </aside>
  );
}
