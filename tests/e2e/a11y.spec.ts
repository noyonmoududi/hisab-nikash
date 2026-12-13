import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Plan T8.2: accessibility pass (architecture NFR-7, WCAG 2.1 AA). Every app route with example
// data loaded, plus the main dialogs, in light and dark themes, must have no axe violations.

const ROUTES = [
  "/dashboard",
  "/transactions",
  "/budgets",
  "/savings",
  "/debts",
  "/analytics",
  "/assistant",
  "/settings",
];

const DIALOGS = [
  { path: "/dashboard", button: "+ Expense" },
  { path: "/budgets", button: "+ Budget" },
  { path: "/savings", button: "+ Savings goal" },
  { path: "/debts", button: "+ Add record" },
];

const THEMES = ["light", "dark"] as const;

async function expectNoViolations(page: Page, label: string, include?: string) {
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  const summary = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes
      .slice(0, 5)
      .map((n) => `${n.target.join(" ")} ${n.html.slice(0, 300)} — ${n.failureSummary ?? ""}`),
  }));
  expect.soft(summary, `${label}: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
}

/** Loads the in-app example data (spec 06) so every page shows its full, filled-in state. */
async function loadExampleData(page: Page, userId: string) {
  await seedOptions(userId);
  await page.goto("/dashboard");
  await page
    .getByTestId("welcome-banner")
    .getByRole("button", { name: "Load example data" })
    .click();
  await expect(page.getByTestId("example-banner")).toBeVisible({ timeout: 30_000 });
}

test("T8.2 a11y: sign-in page has no WCAG 2.1 AA violations", async ({ page }) => {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoViolations(page, `/login (${theme})`);
  }
});

for (const theme of THEMES) {
  test(`T8.2 a11y: every app route with data has no violations (${theme})`, async ({
    page,
    user,
  }) => {
    test.slow(); // cold compile of every route
    await page.emulateMedia({ colorScheme: theme });
    await loadExampleData(page, user.id);
    for (const path of ROUTES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoViolations(page, `${path} (${theme})`);
    }
  });

  test(`T8.2 a11y: main dialogs have no violations (${theme})`, async ({ page, user }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await loadExampleData(page, user.id);
    for (const { path, button } of DIALOGS) {
      await page.goto(path);
      await page.getByRole("button", { name: button }).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      // The page behind is covered by the route test; scan only the dialog here.
      await expectNoViolations(page, `${path} → ${button} (${theme})`, '[role="dialog"]');
    }
  });
}
