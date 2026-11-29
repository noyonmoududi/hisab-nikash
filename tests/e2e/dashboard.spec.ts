import { monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

import { createTestUser, signIn } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 06, task T6.1: AT-6.1, AT-6.2, AT-6.4 through the UI. AT-6.3 depends on the server's
// "today" (day 10), so it is covered in tests/integration/dashboard and tests/unit/dashboard.

test("AT-6.1 empty account → welcome banner with the first name", async ({
  page,
  context,
  baseURL,
}) => {
  const user = await createTestUser(undefined, "Nusrat Jahan");
  await signIn(context, user, baseURL!);
  await seedOptions(user.id);

  await page.goto("/dashboard");

  const banner = page.getByTestId("welcome-banner");
  await expect(banner).toContainText(
    "Welcome, Nusrat! Your account has no entries yet. Add your first expense, or load example data to explore.",
  );
  await expect(banner.getByRole("button", { name: "Load example data" })).toBeVisible();
  await expect(banner.getByRole("button", { name: "+ Add first expense" })).toBeVisible();
  await expect(page.getByTestId("example-banner")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    monthName(todayInDhaka().slice(0, 7)),
  );
  await expect(page.getByText("No data for last month")).toBeVisible();
});

test("AT-6.2 load example data → isDemo rows and the example banner; remove clears them", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  await page.goto("/dashboard");

  await page
    .getByTestId("welcome-banner")
    .getByRole("button", { name: "Load example data" })
    .click();

  await expect(page.getByTestId("example-banner")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("welcome-banner")).toHaveCount(0);
  expect(await testDb.expense.count({ where: { userId: user.id, isDemo: false } })).toBe(0);
  expect(await testDb.expense.count({ where: { userId: user.id, isDemo: true } })).toBeGreaterThan(
    0,
  );
  expect(await testDb.debt.count({ where: { userId: user.id, isDemo: true } })).toBe(4);
  await expect(page.getByTestId("dashboard-budget")).toHaveCount(6);
  await expect(page.getByRole("group", { name: "Left in budget" })).toContainText("for the month");
  await expect(page.getByRole("region", { name: "Recent transactions" })).toContainText("See all");

  await page
    .getByTestId("example-banner")
    .getByRole("button", { name: "Remove example data" })
    .click();

  await expect(page.getByTestId("welcome-banner")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("example-banner")).toHaveCount(0);
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0);
});

test("AT-6.4 ALL limit ৳45,000, spent ৳49,624 → Left in budget −৳4,624 in red", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  await testDb.budget.create({ data: { userId: user.id, scope: "ALL", limit: "45000.00" } });
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "49624.00",
      date: new Date(`${todayInDhaka()}T00:00:00Z`),
      categoryId: options.categories.Food!,
      methodId: options.methods.Cash,
      note: "Big month",
    },
  });

  await page.goto("/dashboard");

  const tile = page.getByRole("group", { name: "Left in budget" });
  const value = tile.getByTestId("tile-value");
  await expect(value).toHaveText("−৳4,624");
  await expect(value).toHaveAttribute("data-negative", "true");
  await expect(value).toHaveClass(/text-money-out/);
  await expect(tile).toContainText("of ৳45,000 for the month");
  await expect(page.getByRole("group", { name: "Spent this month" })).toContainText("৳49,624");
  await expect(page.getByRole("group", { name: "Spent today" })).toContainText("৳49,624");
  await expect(page.getByRole("region", { name: "Recent transactions" })).toContainText(
    "Big month",
  );
  await expect(page.getByTestId("welcome-banner")).toHaveCount(0);
});
