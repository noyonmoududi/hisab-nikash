"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import { AccountMenu, type AccountUser } from "./AccountMenu";
import { Logo } from "./Logo";
import { isNavActive } from "./nav-items";

/** Mobile (< md) sticky top bar from the design prototype: brand left, Settings + account right. */
export function MobileTopBar({ user }: { user: AccountUser }) {
  const pathname = usePathname();
  const onSettings = isNavActive(pathname, "/settings");

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-2.5 border-b bg-card px-4 py-2.5 md:hidden">
      <Logo tagline={false} />
      <div className="flex items-center gap-1">
        <Link
          href="/settings"
          aria-label="Settings"
          aria-current={onSettings ? "page" : undefined}
          className={cn(
            "grid size-9 place-items-center rounded-xl transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
            onSettings
              ? "bg-accent text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Settings className="size-5" aria-hidden />
        </Link>
        <AccountMenu user={user} variant="icon" />
      </div>
    </header>
  );
}
