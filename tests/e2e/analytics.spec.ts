import { addMonths, monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../helpers/db";
import { seedDebt, seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 07, task T6.2: AT-7.1 – AT-7.4 through the UI. Formulas are covered in
// tests/unit/analytics and tests/integration/analytics.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

test("AT-7.1 example data → choose 6 months → 6 bars; tiles recompute", async ({ page, user }) => {
  await seedOptions(user.id);
  await page.goto("/dashboard");
  await page
    .getByTestId("welcome-banner")
    .getByRole("button", { name: "Load example data" })
    .click();
  await expect(page.getByTestId("example-banner")).toBeVisible({ timeout: 30_000 });

  await page.goto("/analytics");
  const total = page.getByRole("group", { name: "Total spent" });
  await expect(total).toBeVisible();
  const thisMonth = await total.getByTestId("tile-value").textContent();
  const thisMonthMeta = await total.textContent();

  await page.getByRole("tab", { name: "6 months" }).click();

  await expect(page).toHaveURL(/\/analytics\?period=6$/);
  await expect(page.getByRole("tab", { name: "6 months" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("monthly-bar")).toHaveCount(6);
  await expect(total.getByTestId("tile-value")).not.toHaveText(thisMonth!);
  await expect(total).not.toHaveText(thisMonthMeta!);
  await expect(page.getByRole("group", { name: "Average per day" })).toContainText(/1\d\d days/);
  await expect(page.getByTestId("category-legend-item").first()).toBeVisible();
});

test("month stepper: ‹ goes to last month, › comes back; a range tab unpicks the month", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();
  const current = today.slice(0, 7);
  const last = addMonths(current, -1);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "700.00",
      date: day(`${last}-15`),
      categoryId: options.categories.Food!,
    },
  });

  await page.goto("/analytics");
  const month = page.getByRole("group", { name: "Month" });
  const label = month.getByRole("button", { name: monthName(current), exact: true });
  await expect(label).toHaveAttribute("aria-pressed", "true");
  await expect(month.getByRole("button", { name: /^Next month/ })).toBeDisabled();

  await month.getByRole("button", { name: /^Previous month/ }).click();

  await expect(page).toHaveURL(new RegExp(`/analytics\\?month=${last}$`));
  await expect(page.getByRole("heading", { level: 1 }).locator("..")).toContainText(
    monthName(last),
  );
  await expect(page.getByRole("group", { name: "Total spent" })).toContainText("1 expense");
  await expect(month.getByRole("button", { name: /^Next month/ })).toBeEnabled();

  await page.getByRole("tab", { name: "3 months" }).click();
  await expect(page).toHaveURL(/\/analytics\?period=3$/);
  await expect(
    month.getByRole("button", { name: monthName(current), exact: true }),
  ).toHaveAttribute("aria-pressed", "false");

  await month.getByRole("button", { name: monthName(current), exact: true }).click();
  await expect(page).toHaveURL(/\/analytics$/);
});

test("AT-7.2 loan payment this month → 'Loan interest' in the legend", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "250.00",
      date: day(today),
      categoryId: options.categories.Food!,
    },
  });
  const loan = await seedDebt(user.id, {
    kind: "LOAN",
    person: "BRAC Bank",
    amount: "200000",
    date: "2026-06-01",
    ratePct: "11",
    tenureMonths: 24,
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: loan.id, amount: "9321.62", date: day(today) },
  });

  await page.goto("/analytics");

  const legend = page.getByRole("list", { name: "Categories" });
  const interest = legend.getByTestId("category-legend-item").filter({ hasText: "Loan interest" });
  await expect(interest).toBeVisible();
  await expect(interest.getByTestId("category-swatch")).toHaveCSS(
    "background-color",
    "rgb(163, 59, 92)", // #a33b5c
  );
  await expect(legend).toContainText("Food");
  // Lending/loan principal is not spending; only the interest part counts.
  await expect(page.getByRole("group", { name: "Total spent" })).toContainText("1 expense");
});

test("AT-7.3 category colour changed → donut and legend use the new colour", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "500.00",
      date: day(todayInDhaka()),
      categoryId: options.categories.Food!,
    },
  });
  await testDb.category.update({
    where: { id: options.categories.Food! },
    data: { color: "#c0ffee" },
  });

  await page.goto("/analytics");

  const item = page.getByTestId("category-legend-item").filter({ hasText: "Food" });
  await expect(item.getByTestId("category-swatch")).toHaveCSS(
    "background-color",
    "rgb(192, 255, 238)",
  );
  const donut = page.getByRole("img", { name: "Spending by category" });
  await expect(donut.locator(".recharts-pie-sector path").first()).toHaveAttribute(
    "fill",
    "#c0ffee",
  );
});

test("AT-7.4 dark theme → axes and grid use the dark tokens", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "1200.00",
      date: day(todayInDhaka()),
      categoryId: options.categories.Food!,
      methodId: options.methods.Cash,
    },
  });
  await page.emulateMedia({ colorScheme: "dark" });

  await page.goto("/analytics");
  await expect(page.locator("html")).toHaveClass(/dark/);

  for (const name of ["Spending by month", "Spending by payment method"]) {
    const chart = page.getByRole("img", { name: new RegExp(`^${name}`) });
    // --muted-foreground (#89a195) and --border (#1f3329) in .dark
    await expect(chart.locator(".recharts-cartesian-axis-tick-value").first()).toHaveCSS(
      "fill",
      "rgb(137, 161, 149)",
    );
    await expect(chart.locator(".recharts-cartesian-grid line").first()).toHaveCSS(
      "stroke",
      "rgb(31, 51, 41)",
    );
  }
  const cumulative = page.getByRole("img", { name: /^Cumulative spending/ });
  await expect(cumulative.locator(".recharts-cartesian-axis-tick-value").first()).toHaveCSS(
    "fill",
    "rgb(137, 161, 149)",
  );
});
