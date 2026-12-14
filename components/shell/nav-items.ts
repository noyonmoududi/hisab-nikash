import {
  ChartColumn,
  HandCoins,
  House,
  PiggyBank,
  ReceiptText,
  Settings,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";

// One list for the desktop rail and the mobile bottom nav (T1.2): main sections up top,
// Settings pinned to the rail footer (and the mobile top bar). Labels follow the design
// prototype; icons were swapped for ones that say what each section holds.

export type NavItem = {
  href: string;
  label: string;
  /** Short name shown under the icon in the mobile bottom nav (≈ 45 px per tab). */
  short: string;
  icon: LucideIcon;
  section: "main" | "footer";
  /** AI feature: hidden when AI is off (spec 08 BR-8.5). */
  ai?: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/dashboard", label: "Dashboard", short: "Home", icon: House, section: "main" },
  {
    href: "/transactions",
    label: "Transactions",
    short: "History",
    icon: ReceiptText,
    section: "main",
  },
  { href: "/budgets", label: "Budgets", short: "Budgets", icon: Wallet, section: "main" },
  { href: "/savings", label: "Savings", short: "Savings", icon: PiggyBank, section: "main" },
  { href: "/debts", label: "Lent & loans", short: "Loans", icon: HandCoins, section: "main" },
  { href: "/analytics", label: "Analytics", short: "Stats", icon: ChartColumn, section: "main" },
  {
    href: "/assistant",
    label: "AI assistant",
    short: "AI",
    icon: Sparkles,
    section: "main",
    ai: true,
  },
  { href: "/settings", label: "Settings", short: "Settings", icon: Settings, section: "footer" },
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
