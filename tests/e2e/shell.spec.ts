import type { Page } from "@playwright/test";

import { monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

import { expect, test } from "./fixtures";

// Plan T1.2: app shell. No AT ids; tests follow the task's "Done when":
// every route renders a placeholder behind auth, and keyboard navigation works.

// `nav` is the rail/bottom-nav label, `title` the page's <h1> (design prototype copy). The
// dashboard's <h1> is the current month's name (spec 06 FR-6.1).
const ROUTES = [
  { path: "/dashboard", nav: "Dashboard", title: monthName(todayInDhaka().slice(0, 7)) },
  { path: "/transactions", nav: "Transactions", title: "Transactions" },
  { path: "/budgets", nav: "Budgets", title: "Budgets" },
  { path: "/savings", nav: "Savings", title: "Savings" },
  { path: "/debts", nav: "Lent & loans", title: "Lent, borrowed & loans" },
  { path: "/analytics", nav: "Analytics", title: "Analytics" },
  { path: "/assistant", nav: "AI assistant", title: "AI assistant" },
  { path: "/settings", nav: "Settings", title: "Settings" },
];

/** Presses Tab until `matches()` is true (bounded), so the test follows the real tab order. */
async function tabTo(page: Page, matches: () => Promise<boolean>, max = 30) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await matches()) return;
  }
  throw new Error("element never received focus via Tab");
}

test("T1.2 signed out, every app route redirects to /login", async ({ page }) => {
  for (const { path } of ROUTES) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${path.replace("/", "\\/")}$`));
  }
});

test("T1.2 signed in, every app route renders its placeholder in the shell", async ({
  page,
  user,
}) => {
  void user;
  for (const { path, nav, title } of ROUTES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const sidebar = page.getByRole("navigation", { name: "Main" });
    await expect(sidebar.getByRole("link", { name: nav, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  }
});

test("T1.2 / redirects to /dashboard", async ({ page, user }) => {
  void user;
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("T1.2 keyboard: skip link, sidebar links and account menu", async ({ page, user }) => {
  await page.goto("/dashboard");

  // First Tab reaches the skip link, which moves focus to the main content.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();

  // Tab through the sidebar to Budgets and follow it with Enter.
  await page.keyboard.press("Shift+Tab");
  const budgets = page.getByRole("navigation", { name: "Main" }).getByRole("link", {
    name: "Budgets",
  });
  await tabTo(page, () => budgets.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/budgets$/);
  await expect(page.getByRole("heading", { level: 1, name: "Budgets" })).toBeVisible();

  // Account menu opens with Enter, shows the email, closes with Escape and returns focus.
  const trigger = page.getByRole("button", { name: "Account menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(user.email)).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("T1.2 FR-1.4 sign out from the account menu", async ({ page, user }) => {
  void user;
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=\/dashboard$/);
});

test("T1.2 theme choice in the account menu switches to dark mode", async ({ page, user }) => {
  void user;
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("T1.2 mobile: top bar and floating bottom nav", async ({ page, user }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/dashboard");

  // Desktop rail is gone; the bottom nav has an icon tab for each main section.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  await expect(tabs.getByRole("link")).toHaveCount(ROUTES.length - 1);
  await tabs.getByRole("link", { name: "Budgets" }).click();
  await expect(page).toHaveURL(/\/budgets$/);
  await expect(tabs.getByRole("link", { name: "Budgets" })).toHaveAttribute("aria-current", "page");

  // Keyboard reaches the tabs too.
  const debts = tabs.getByRole("link", { name: "Lent & loans" });
  await debts.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Lent, borrowed & loans" }),
  ).toBeVisible();

  // No horizontal scrolling at 360 px (NFR-8).
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // Top bar: Settings link and the account menu.
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menu").getByText(user.email)).toBeVisible();
});

test("T1.2 unknown URL shows the not-found page", async ({ page, user }) => {
  void user;
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
