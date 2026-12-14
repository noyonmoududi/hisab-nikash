"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";

import { NavLinkIcon, NavProgress, useOptimisticNav } from "./NavPending";
import { MAIN_NAV, isNavActive, withAi } from "./nav-items";

/**
 * Mobile (< md) floating bottom nav from the design prototype (`#nav` at ≤ 820 px):
 * near-black pill, icon-only tabs, lime icon on a faint lime tint when active.
 * On tap the tab highlights at once, presses in, shows a spinner in place of its icon and
 * a progress bar runs across the top of the screen until the next page lands.
 */
export function BottomNav({ aiEnabled }: { aiEnabled: boolean }) {
  const { pathname, selectedHref, onNavClick } = useOptimisticNav();

  return (
    <nav
      aria-label="Tabs"
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 md:hidden"
    >
      <ul className="flex items-center justify-around rounded-3xl bg-[#0c1f16] p-2 shadow-[0_12px_30px_rgba(5,25,16,0.35)] dark:border dark:border-[#2a4236] dark:bg-[#17291f]">
        {withAi(MAIN_NAV, aiEnabled).map(({ href, label, icon }) => {
          const current = isNavActive(pathname, href);
          const selected = selectedHref ? selectedHref === href : current;
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-label={label}
                title={label}
                aria-current={current ? "page" : undefined}
                onClick={(e) => onNavClick(e, href)}
                className={cn(
                  "group flex touch-manipulation justify-center rounded-2xl py-2.5 transition-colors outline-none [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime",
                  selected ? "bg-lime/14 text-lime" : "text-[#9fb5a9] hover:text-white",
                )}
              >
                {/* Press feedback on the icon, not the link: a transform on the link would
                    trap NavProgress's fixed bar inside it. */}
                <span className="flex transition-transform duration-100 group-active:scale-85">
                  <NavLinkIcon icon={icon} className="size-[21px]" />
                </span>
                <NavProgress label={label} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
