import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 09 › Option lists, task T3.2: AT-9.1, AT-9.3, AT-9.6 through the UI.
// (AT-9.2 and AT-10.4 are covered against the database in tests/integration/settings.)

test("AT-9.1 add category 'Pets': appears last and in the expense form", async ({ page, user }) => {
  await seedOptions(user.id);

  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Expense categories" });
  await expect(card).toContainText("3 categories");
  await card.getByLabel("New category").fill("Pets");
  await card.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("Pets added")).toBeVisible();

  await expect(card.getByTestId("option-row").last()).toContainText("Pets");
  await expect(card).toContainText("4 categories");

  await page.goto("/transactions");
  await page.getByRole("button", { name: "+ Expense" }).click();
  const dialog = page.getByRole("dialog", { name: "Add expense" });
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await expect(page.getByRole("option").last()).toHaveText("Pets");
});

test("AT-9.6 'food' exists: adding 'Food' is rejected", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await testDb.category.update({ where: { id: options.categories.Food }, data: { name: "food" } });

  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Expense categories" });
  await card.getByLabel("New category").fill("Food");
  await card.getByRole("button", { name: "Add" }).click();

  await expect(page.getByText("“Food” already exists")).toBeVisible();
  expect(await testDb.category.count({ where: { userId: user.id } })).toBe(3);
});

test("AT-9.3 delete used Transport → move to Other: expenses and budget move", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  const other = await testDb.category.create({
    data: { userId: user.id, name: "Other", color: "#5a9e9a", sortOrder: 9 },
  });
  await testDb.expense.createMany({
    data: [1, 2].map((i) => ({
      userId: user.id,
      amount: `${i * 100}.00`,
      date: new Date("2026-11-20T00:00:00Z"),
      categoryId: options.categories.Transport,
      methodId: options.methods.Cash,
    })),
  });
  await testDb.budget.create({
    data: {
      userId: user.id,
      scope: "CATEGORY",
      categoryId: options.categories.Transport,
      limit: "3500.00",
    },
  });

  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Expense categories" });
  await expect(card.getByTestId("option-row").filter({ hasText: "Transport" })).toContainText(
    "2 expenses",
  );
  await card.getByRole("button", { name: "Actions for Transport" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();

  const dialog = page.getByRole("dialog", { name: "Delete “Transport”?" });
  await expect(dialog).toContainText("It's used on 2 expenses.");
  await expect(dialog.getByRole("combobox", { name: "Move to" })).toHaveText("Other");
  await dialog.getByRole("button", { name: "Move & delete" }).click();
  await expect(page.getByText("Transport deleted, entries moved to Other")).toBeVisible();

  await expect(card.getByTestId("option-row").filter({ hasText: "Transport" })).toHaveCount(0);
  await expect(card.getByTestId("option-row").filter({ hasText: "Other" })).toContainText(
    "2 expenses",
  );
  expect(await testDb.expense.count({ where: { categoryId: other.id } })).toBe(2);
  const budget = await testDb.budget.findFirstOrThrow({ where: { userId: user.id } });
  expect(budget.categoryId).toBe(other.id);
});

test("rename a payment method and delete an unused person", async ({ page, user }) => {
  await seedOptions(user.id);
  await testDb.person.create({ data: { userId: user.id, name: "Sumi" } });

  await page.goto("/settings");
  const methods = page.getByRole("region", { name: "Payment methods" });
  await expect(methods.getByTestId("option-row").first()).toContainText("Default");
  await methods.getByRole("button", { name: "Actions for Nagad" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename payment method" });
  await expect(rename).toContainText("The new name shows everywhere “Nagad” is used.");
  await rename.getByLabel("New name").fill("Nagad Wallet");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(methods).toContainText("Nagad Wallet");

  const people = page.getByRole("region", { name: "People & lenders" });
  await people.getByRole("button", { name: "Actions for Sumi" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(people).toContainText("No names yet.");
});
