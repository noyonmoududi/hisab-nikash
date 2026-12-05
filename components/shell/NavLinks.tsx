"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type MouseEvent } from "react";

import { cn } from "@/lib/utils";

import { FOOTER_NAV, MAIN_NAV, isNavActive, withAi } from "./nav-items";

/**
 * Rail links (design prototype `.nav a`): muted text, 18 px icons, 9 px radius.
 * Active: mint fill, green text, semibold, 3 px green bar on the left edge.
 * The highlight moves on click, before the next page finishes loading.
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
  const pathname = usePathname();
  // Optimistic selection, valid only while still on the page it was clicked from,
  // so it clears itself once navigation lands.
  const [pending, setPending] = useState<{ href: string; from: string | null } | null>(null);
  const selectedHref = pending && pending.from === pathname ? pending.href : null;

  function handleClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    // Ctrl/Cmd/Shift/middle click opens elsewhere; don't move the highlight.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    setPending({ href, from: pathname });
  }

  return (
    <ul className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const current = isNavActive(pathname, href);
        const selected = selectedHref ? selectedHref === href : current;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              onClick={(e) => handleClick(e, href)}
              className={cn(
                "flex items-center gap-2.5 rounded-[9px] px-2.5 py-[9px] text-[15px] leading-6 transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                selected
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--primary)]"
                  : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-[18px] shrink-0" aria-hidden />
              <span className="truncate">{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
