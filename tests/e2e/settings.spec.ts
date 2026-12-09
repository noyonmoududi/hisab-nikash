import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 09 › General preferences, task T3.1: AT-9.4, AT-9.5.

test("AT-9.4 default method → bKash pre-selects bKash in the new expense dialog", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);

  await page.goto("/settings");
  const general = page.getByRole("region", { name: "General" });
  await general.getByRole("combobox", { name: "Default payment method" }).click();
  await page.getByRole("option", { name: "bKash" }).click();
  await expect(page.getByText("Setting saved")).toBeVisible();

  await expect
    .poll(async () => {
      const row = await testDb.userSettings.findUnique({ where: { userId: user.id } });
      return row?.defaultMethodId;
    })
    .toBe(options.methods.bKash);

  await page.goto("/transactions");
  await page.getByRole("button", { name: "+ Expense" }).click();
  const dialog = page.getByRole("dialog", { name: "Add expense" });
  await expect(dialog.getByRole("combobox", { name: "Paid with" })).toHaveText("bKash");
});

test("AT-9.5 number format → international shows ৳1,00,000 as ৳100,000", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "100000.00",
      date: new Date("2026-11-20T00:00:00Z"),
      categoryId: options.categories.Food,
      methodId: options.methods.Cash,
    },
  });

  await page.goto("/transactions");
  const totals = page.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("Spending৳1,00,000");

  await page.goto("/settings");
  const general = page.getByRole("region", { name: "General" });
  await general.getByRole("combobox", { name: "Number format" }).click();
  await page.getByRole("option", { name: "100,000 (international)" }).click();
  await expect(page.getByText("Setting saved")).toBeVisible();

  await page.goto("/transactions");
  await expect(totals).toContainText("Spending৳100,000");
  await expect(page.getByTestId("ledger-row")).toContainText("−৳100,000");
});

test("currency symbol saves after typing and shows in the expense form", async ({ page, user }) => {
  await seedOptions(user.id);

  await page.goto("/settings");
  const general = page.getByRole("region", { name: "General" });
  await general.getByLabel("Currency symbol").fill("Tk");
  await expect(page.getByText("Setting saved")).toBeVisible();

  await page.goto("/transactions");
  await page.getByRole("button", { name: "+ Expense" }).click();
  await expect(page.getByRole("dialog").getByLabel("Amount (Tk)")).toBeVisible();
});

// Spec 11 FR-11.10: Settings says where AI requests go (e2e runs on the Claude provider).
test("FR-11.10 General shows the read-only AI model line", async ({ page, user }) => {
  void user; // signs in
  await page.goto("/settings");
  const general = page.getByRole("region", { name: "General" });
  await expect(general.getByText("AI model: Claude (cloud)")).toBeVisible();
});
