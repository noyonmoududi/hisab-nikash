import {
  ArrowDownUp,
  ChartNoAxesColumn,
  ChartPie,
  LayoutDashboard,
  Lock,
  Maximize2,
  Settings,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

// One list for the desktop rail and the mobile bottom nav (T1.2). Labels and icons follow
// the design prototype: main sections up top, Settings pinned to the rail footer
// (and the mobile top bar).

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  section: "main" | "footer";
  /** AI feature: hidden when AI is off (spec 08 BR-8.5). */
  ai?: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, section: "main" },
  { href: "/transactions", label: "Transactions", icon: ArrowDownUp, section: "main" },
  { href: "/budgets", label: "Budgets", icon: ChartPie, section: "main" },
  { href: "/savings", label: "Savings", icon: Lock, section: "main" },
  { href: "/debts", label: "Lent & loans", icon: Maximize2, section: "main" },
  { href: "/analytics", label: "Analytics", icon: ChartNoAxesColumn, section: "main" },
  { href: "/assistant", label: "AI assistant", icon: Sparkles, section: "main", ai: true },
  { href: "/settings", label: "Settings", icon: Settings, section: "footer" },
];

export const MAIN_NAV: readonly NavItem[] = NAV_ITEMS.filter((i) => i.section === "main");
export const FOOTER_NAV: readonly NavItem[] = NAV_ITEMS.filter((i) => i.section === "footer");

/** `items` without the AI entries when AI is off (BR-8.5: `aiEnabled` from the layout). */
export function withAi(items: readonly NavItem[], aiEnabled: boolean): readonly NavItem[] {
  return aiEnabled ? items : items.filter((i) => !i.ai);
}

/** True on the item's own path and nested paths (`/transactions/x`), not on look-alikes. */
export function isNavActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
