import { todayInDhaka } from "../../lib/domain/dates";
import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 02, tasks T2.1 (the expense form: FR-2.1, FR-2.2, BR-2.1) and T2.2 (AT-2.1's
// "appears under Today; Spending ৳120" on the history list and totals).

/** "29 Nov 2026", the form's date button label for an ISO date. */
function dateLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

test("AT-2.1 add ৳120 Food today from /transactions", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();

  await page.goto("/transactions");
  await page.getByRole("button", { name: "+ Expense" }).click();

  const dialog = page.getByRole("dialog", { name: "Add expense" });
  await expect(dialog).toBeVisible();
  // FR-2.1: today's date (Asia/Dhaka) and the default method are prefilled.
  await expect(dialog.getByRole("button", { name: "Date" })).toHaveText(dateLabel(today));
  await expect(dialog.getByRole("combobox", { name: "Paid with" })).toHaveText("Cash");

  await dialog.getByLabel("Amount (৳)").fill("120");
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Food" }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  // FR-2.2 toast, dialog closes.
  await expect(page.getByText("Expense of ৳120 added")).toBeVisible();
  await expect(dialog).toBeHidden();

  // AT-2.1: appears under Today; Spending ৳120.
  const todayGroup = page.getByRole("region", { name: /^Today · / });
  await expect(todayGroup.getByTestId("ledger-row")).toHaveCount(1);
  await expect(todayGroup.getByTestId("ledger-row")).toContainText("Food");
  await expect(todayGroup.getByTestId("ledger-row")).toContainText("−৳120");
  await expect(todayGroup).toContainText("Spent ৳120");
  await expect(page.getByRole("region", { name: "Totals" })).toContainText("Spending৳120");

  const rows = await testDb.expense.findMany({ where: { userId: user.id } });
  expect(rows).toHaveLength(1);
  expect(rows[0]!.amount.toFixed(2)).toBe("120.00");
  expect(rows[0]!.date.toISOString().slice(0, 10)).toBe(today);
  expect(rows[0]!.categoryId).toBe(options.categories.Food);
  expect(rows[0]!.methodId).toBe(options.methods.Cash);
});

test("T2.1 BR-2.1 the form rejects a zero amount and writes nothing", async ({ page, user }) => {
  await seedOptions(user.id);

  await page.goto("/transactions");
  await page.getByRole("button", { name: "+ Expense" }).click();
  const dialog = page.getByRole("dialog", { name: "Add expense" });
  await dialog.getByLabel("Amount (৳)").fill("0");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  await expect(dialog.getByText("Enter an amount above zero.")).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0);
});

test("T2.1 FR-2.1 the dashboard has + Expense too, and the date can be picked", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "+ Expense" }).click();
  const dialog = page.getByRole("dialog", { name: "Add expense" });
  await expect(dialog).toBeVisible();

  // Pick the 1st of the current month from the calendar.
  const first = `${today.slice(0, 8)}01`;
  await dialog.getByRole("button", { name: "Date" }).click();
  await page.locator(`td[data-day="${first}"]:not([data-outside]) button`).click();
  await expect(dialog.getByRole("button", { name: "Date" })).toHaveText(dateLabel(first));

  await dialog.getByLabel("Amount (৳)").fill("60.50");
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Transport" }).click();
  await dialog.getByRole("combobox", { name: "Paid with" }).click();
  await page.getByRole("option", { name: "bKash" }).click();
  await dialog.getByLabel("Note").fill("Rickshaw");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page.getByText("Expense of ৳60.50 added")).toBeVisible();
  const row = await testDb.expense.findFirstOrThrow({ where: { userId: user.id } });
  expect(row.amount.toFixed(2)).toBe("60.50");
  expect(row.date.toISOString().slice(0, 10)).toBe(first);
  expect(row.categoryId).toBe(options.categories.Transport);
  expect(row.methodId).toBe(options.methods.bKash);
  expect(row.note).toBe("Rickshaw");
});
