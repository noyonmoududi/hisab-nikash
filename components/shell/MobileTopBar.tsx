"use client";

import { Settings } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

import { AccountMenu, type AccountUser } from "./AccountMenu";
import { Logo } from "./Logo";
import { NavLinkIcon, NavProgress, useOptimisticNav } from "./NavPending";
import { isNavActive } from "./nav-items";

/** Mobile (< md) sticky top bar from the design prototype: brand left, Settings + account right. */
export function MobileTopBar({ user }: { user: AccountUser }) {
  const { pathname, selectedHref, onNavClick } = useOptimisticNav();
  const onSettings = isNavActive(pathname, "/settings");
  const selected = selectedHref ? selectedHref === "/settings" : onSettings;

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-2.5 border-b bg-card px-4 py-2.5 md:hidden">
      <Logo tagline={false} />
      <div className="flex items-center gap-1">
        <Link
          href="/settings"
          aria-label="Settings"
          aria-current={onSettings ? "page" : undefined}
          onClick={(e) => onNavClick(e, "/settings")}
          className={cn(
            "grid size-9 touch-manipulation place-items-center rounded-xl transition-colors outline-none [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:bg-muted",
            selected
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <NavLinkIcon icon={Settings} className="size-5" />
          <NavProgress label="Settings" />
        </Link>
        <AccountMenu user={user} variant="icon" />
      </div>
    </header>
  );
}
