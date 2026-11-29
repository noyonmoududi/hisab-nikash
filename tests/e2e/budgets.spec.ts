import { addMonths, monthName } from "@/lib/domain/budget";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 03, tasks T4.1 and T4.1b: AT-3.1, AT-3.2, AT-3.3, AT-3.6, AT-3.7, AT-3.8 through the UI,
// plus add / edit / delete. AT-3.9 and the month rules (BR-3.6) are in tests/integration/budgets.
// AT-3.4 and AT-3.5 depend on today's date and settings maths: tests/unit/domain/budget.test.ts.

async function seedFood(userId: string, limit: string, spent: string) {
  const options = await seedOptions(userId);
  await testDb.budget.create({
    data: { userId, scope: "CATEGORY", categoryId: options.categories.Food, limit },
  });
  await testDb.expense.create({
    data: {
      userId,
      amount: spent,
      date: new Date(`${todayInDhaka()}T00:00:00Z`),
      categoryId: options.categories.Food,
      methodId: options.methods.Cash,
    },
  });
  return options;
}

test("AT-3.1 Food limit ৳7,000, spent ৳5,600 → 80% used, amber", async ({ page, user }) => {
  await seedFood(user.id, "7000.00", "5600.00");

  await page.goto("/budgets");
  await expect(page.getByText("Bars turn amber at 80%")).toBeVisible();
  const card = page.getByRole("article", { name: "Food budget" });
  await expect(card).toContainText("৳5,600");
  await expect(card).toContainText("80% used");
  await expect(card).toHaveAttribute("data-status", "warn");
  await expect(card).toContainText("Left ৳1,400");
});

test("AT-3.2 Food spent ৳7,500 → red “Over by ৳500”; Over budget = 1", async ({ page, user }) => {
  await seedFood(user.id, "7000.00", "7500.00");

  await page.goto("/budgets");
  const card = page.getByRole("article", { name: "Food budget" });
  await expect(card).toContainText("Over by ৳500");
  await expect(card).toHaveAttribute("data-status", "over");
  await expect(page.getByRole("group", { name: "Over budget" })).toContainText("1");
});

test("AT-3.3 Food budgeted → Food not in the “+ Budget” list", async ({ page, user }) => {
  await seedFood(user.id, "7000.00", "100.00");

  await page.goto("/budgets");
  await page.getByRole("button", { name: "+ Budget" }).click();
  const dialog = page.getByRole("dialog", { name: "Add budget" });
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await expect(page.getByRole("option")).toHaveText(["All spending", "Groceries", "Transport"]);
});

test("add, edit and delete a budget; transactions stay", async ({ page, user }) => {
  await seedOptions(user.id);

  await page.goto("/budgets");
  await expect(page.getByText("No budgets yet.")).toBeVisible();

  await page.getByRole("button", { name: "+ Budget" }).click();
  let dialog = page.getByRole("dialog", { name: "Add budget" });
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Transport" }).click();
  await dialog.getByLabel("Monthly limit (৳)").fill("0");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog.getByText("Enter a limit above zero.")).toBeVisible();
  await dialog.getByLabel("Monthly limit (৳)").fill("3500");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("Budget added")).toBeVisible();

  const card = page.getByRole("article", { name: "Transport budget" });
  await expect(card).toContainText("Monthly limit ৳3,500");
  await expect(page.getByRole("group", { name: "Budgeted (categories)" })).toContainText("৳3,500");

  await card.getByRole("button", { name: "Edit Transport budget" }).click();
  dialog = page.getByRole("dialog", { name: "Edit budget" });
  await dialog.getByLabel("Monthly limit (৳)").fill("4000");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Budget updated")).toBeVisible();
  await expect(card).toContainText("Monthly limit ৳4,000");

  await card.getByRole("button", { name: "Delete Transport budget" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete budget?" });
  await expect(confirm).toContainText("Your transactions stay.");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Budget deleted")).toBeVisible();
  await expect(page.getByText("No budgets yet.")).toBeVisible();
  expect(await testDb.budget.count({ where: { userId: user.id } })).toBe(0);
});

// ---------- T4.1b one-month limits ----------

const current = () => todayInDhaka().slice(0, 7);

test("AT-3.8 the month picker lists the next 3 months as upcoming", async ({ page, user }) => {
  await seedOptions(user.id);

  await page.goto("/budgets");
  await page.getByRole("combobox", { name: "Month" }).click();
  const upcoming = [3, 2, 1].map((n) => `${monthName(addMonths(current(), n))}· upcoming`);
  await expect(page.getByRole("option")).toHaveText([...upcoming, monthName(current())]);
});

test("AT-3.6 + AT-3.7 a one-month limit for next month, then back to the usual limit", async ({
  page,
  user,
}) => {
  await seedFood(user.id, "7000.00", "100.00");
  const next = addMonths(current(), 1);
  const nextLabel = monthName(next);

  await page.goto(`/budgets?month=${next}`);
  const card = page.getByRole("article", { name: "Food budget" });
  await card.getByRole("button", { name: "Edit Food budget" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit budget" });
  await dialog.getByRole("radio", { name: `Only ${nextLabel}` }).click();
  await expect(dialog.getByRole("combobox", { name: "Category" })).toBeDisabled();
  await dialog.getByLabel("Monthly limit (৳)").fill("10000");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(`Limit for ${nextLabel} saved`)).toBeVisible();

  const short = monthName(next, { short: true });
  await expect(card).toContainText(`Monthly limit ৳10,000 · ${short} only`);
  await expect(card).toContainText("usual ৳7,000");

  // Other months keep the usual limit.
  await page.goto(`/budgets?month=${current()}`);
  await expect(card).toContainText("Monthly limit ৳7,000");
  await expect(card).not.toContainText("only");
  await page.goto(`/budgets?month=${addMonths(current(), 2)}`);
  await expect(card).toContainText("Monthly limit ৳7,000");

  // AT-3.7
  await page.goto(`/budgets?month=${next}`);
  await card.getByRole("button", { name: `Use usual limit for Food in ${nextLabel}` }).click();
  await expect(card).toContainText("Monthly limit ৳7,000");
  await expect(card).not.toContainText("usual");
  expect(await testDb.budgetOverride.count()).toBe(0);
});
