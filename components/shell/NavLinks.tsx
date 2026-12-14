"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";

import { NavLinkIcon, NavProgress, useOptimisticNav } from "./NavPending";
import { FOOTER_NAV, MAIN_NAV, isNavActive, withAi } from "./nav-items";

/**
 * Rail links (design prototype `.nav a`): muted text, 18 px icons, 9 px radius.
 * Active: mint fill, green text, semibold, 3 px green bar on the left edge.
 * The highlight moves on click, before the next page finishes loading; the icon turns into a
 * spinner and a progress bar runs across the top until it does.
 */
// Takes a section name, not items: icons are functions and can't be passed from the
// (server) rail to this client component.
export function NavLinks({
  section,
  aiEnabled,
}: {
  section: "main" | "footer";
  aiEnabled: boolean;
}) {
  const items = withAi(section === "main" ? MAIN_NAV : FOOTER_NAV, aiEnabled);
  const { pathname, selectedHref, onNavClick } = useOptimisticNav();

  return (
    <ul className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon }) => {
        const current = isNavActive(pathname, href);
        const selected = selectedHref ? selectedHref === href : current;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              onClick={(e) => onNavClick(e, href)}
              className={cn(
                "flex items-center gap-2.5 rounded-[9px] px-2.5 py-[9px] text-[15px] leading-6 transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                selected
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--primary)]"
                  : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <NavLinkIcon icon={icon} className="size-[18px] shrink-0" />
              <span className="truncate">{label}</span>
              <NavProgress label={label} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
