"use client";

import { ChevronsUpDown, LogOut, Monitor, Moon, Settings, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type AccountUser = { name: string | null; email: string | null; photoUrl: string | null };

function initials(name: string | null, email: string | null) {
  const source = name?.trim() || email?.split("@")[0] || "";
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2);
  return letters.toUpperCase() || "?";
}

function UserAvatar({ user, className }: { user: AccountUser; className?: string }) {
  return (
    // Decorative: the initials are not part of the trigger's name (WCAG 2.5.3, T8.2).
    <Avatar className={className} aria-hidden>
      {user.photoUrl && <AvatarImage src={user.photoUrl} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className="bg-accent text-[11px] font-semibold text-primary">
        {initials(user.name, user.email)}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * FR-1.4 account menu; FR-1.5 sign out; theme choice lives here too.
 * `card`: the rail-foot account card from the design prototype (`.acct`).
 * `icon`: avatar-only trigger for the mobile top bar.
 */
export function AccountMenu({ user, variant }: { user: AccountUser; variant: "card" | "icon" }) {
  const [signingOut, setSigningOut] = useState(false);
  const { theme, setTheme } = useTheme();

  async function signOut() {
    setSigningOut(true);
    try {
      const res = await fetch("/api/auth/session", { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      // Full navigation drops any cached signed-in pages from the client router.
      window.location.replace("/login");
    } catch {
      toast.error("Couldn't sign out. Try again.");
      setSigningOut(false);
    }
  }

  const display = user.name ?? user.email ?? "Your account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // WCAG 2.5.3 label in name (T8.2): the card's name comes from its visible text plus a
        // screen-reader-only "Account menu"; the icon variant has no text, so it gets a label.
        aria-label={variant === "icon" ? "Account menu" : undefined}
        className={cn(
          "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          variant === "card"
            ? "flex w-full items-center gap-[9px] rounded-[10px] border bg-muted p-2 text-left transition-colors hover:border-muted-foreground/40 data-[state=open]:border-muted-foreground/40"
            : "grid size-9 place-items-center rounded-full",
        )}
      >
        <UserAvatar user={user} className="size-[30px]" />
        {variant === "card" && (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px] font-semibold text-foreground">{display}</span>
              <span className="truncate text-[11.5px] text-muted-foreground">
                Signed in · data private to you
              </span>
            </span>
            <span className="sr-only">Account menu</span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={variant === "card" ? "start" : "end"}
        side={variant === "card" ? "top" : "bottom"}
        className="w-60"
      >
        <DropdownMenuLabel className="flex flex-col gap-0.5 py-1.5 font-normal">
          {user.name && (
            <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
          )}
          {user.email && (
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">
            <Sun aria-hidden /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon aria-hidden /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor aria-hidden /> System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings aria-hidden /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={(e) => {
            e.preventDefault(); // keep the menu open while the request runs
            void signOut();
          }}
        >
          <LogOut aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
