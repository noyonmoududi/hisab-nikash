import { readFile } from "node:fs/promises";

import { addDays, todayInDhaka } from "../../lib/domain/dates";
import { testDb } from "../helpers/db";
import { seedOptions, type SeededOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 02, task T2.2: history, filters, pagination (FR-2.3–2.9).

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** `count` Food expenses of ৳10, one per day going back from `start`. */
async function seedExpenses(
  userId: string,
  options: SeededOptions,
  count: number,
  start = todayInDhaka(),
) {
  await testDb.expense.createMany({
    data: Array.from({ length: count }, (_, i) => ({
      userId,
      amount: "10.00",
      date: day(addDays(start, -i)),
      categoryId: options.categories.Food!,
      methodId: options.methods.Cash!,
      note: `Tea ${i + 1}`,
    })),
  });
}

test("AT-2.2 196 entries: 'Showing 1–25 of 196'; ?page=2 shows 26–50", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await seedExpenses(user.id, options, 196);

  await page.goto("/transactions");
  await expect(page.getByText("Showing 1–25 of 196")).toBeVisible();
  await expect(page.getByTestId("ledger-row")).toHaveCount(25);
  await expect(page.getByRole("region", { name: "Totals" })).toContainText("196");
  // Page links: first, current ±1, last, with an ellipsis.
  const pager = page.getByRole("navigation", { name: "pagination" });
  await expect(pager.getByRole("link", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
  await expect(pager.getByRole("link", { name: "Page 8" })).toBeVisible();
  await expect(pager.getByRole("link", { name: "Page 5" })).toHaveCount(0);

  await page.goto("/transactions?page=2");
  await expect(page.getByText("Showing 26–50 of 196")).toBeVisible();
  await expect(page.getByTestId("ledger-row").first()).toContainText("Tea 26");

  // Clicking "Next page" keeps going; out-of-range pages clamp to the last page.
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/[?&]page=3\b/);
  await expect(page.getByText("Showing 51–75 of 196")).toBeVisible();
  await page.goto("/transactions?page=99");
  await expect(page.getByText("Showing 176–196 of 196")).toBeVisible();
});

test("AT-2.3 Last 7 days sets from=today−6, to=today and filters the list", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();
  await seedExpenses(user.id, options, 10); // today … today−9

  await page.goto("/transactions");
  await expect(page.getByText("Showing 1–10 of 10")).toBeVisible();

  await page.getByRole("combobox", { name: "Date range" }).click();
  await page.getByRole("option", { name: "Last 7 days" }).click();

  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("from") === addDays(today, -6) && url.searchParams.get("to") === today,
  );
  await expect(page.getByText("Showing 1–7 of 7")).toBeVisible();
  await expect(page.getByTestId("ledger-row")).toHaveCount(7);
  await expect(page.getByText("Tea 8", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Date range" })).toHaveText("Last 7 days");
});

test("AT-2.4 on ?page=3, changing the type drops page and shows page 1", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await seedExpenses(user.id, options, 60);

  await page.goto("/transactions?page=3");
  await expect(page.getByText("Showing 51–60 of 60")).toBeVisible();

  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Expenses" }).click();

  await expect(page).toHaveURL((url) => url.searchParams.get("kind") === "expense");
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  await expect(page.getByText("Showing 1–25 of 60")).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "pagination" }).getByRole("link", { name: "Page 1" }),
  ).toHaveAttribute("aria-current", "page");
});

test("T2.2 FR-2.5 search is debounced into ?q= and No-match copy shows", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await seedExpenses(user.id, options, 3);

  await page.goto("/transactions?page=1");
  await page.getByRole("searchbox", { name: "Search" }).fill("  tea 2 ");
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === "tea 2");
  await expect(page.getByTestId("ledger-row")).toHaveCount(1);

  await page.getByRole("searchbox", { name: "Search" }).fill("biryani");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByTestId("ledger-row")).toHaveCount(3);
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("");
});

test("T2.2 FR-2.3 delete from the row menu, confirmed, removes the row", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "250.00",
      date: day(todayInDhaka()),
      categoryId: options.categories.Groceries!,
      methodId: options.methods.bKash!,
      note: "Bazar",
    },
  });

  await page.goto("/transactions");
  await page.getByRole("button", { name: "Actions for Bazar" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();

  const confirm = page.getByRole("alertdialog", { name: "Delete this expense?" });
  await expect(confirm).toContainText("Bazar · ৳250");
  await confirm.getByRole("button", { name: "Delete" }).click();

  await expect(page.getByText("Transaction deleted")).toBeVisible();
  await expect(page.getByTestId("ledger-row")).toHaveCount(0);
  await expect(page.getByText("No transactions yet.")).toBeVisible();
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0);
});

test("T2.2 edit from the row menu opens the filled form and saves", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "250.00",
      date: day(todayInDhaka()),
      categoryId: options.categories.Groceries!,
      methodId: options.methods.bKash!,
      note: "Bazar",
    },
  });

  await page.goto("/transactions");
  await page.getByRole("button", { name: "Actions for Bazar" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();

  const dialog = page.getByRole("dialog", { name: "Edit expense" });
  await expect(dialog.getByLabel("Amount (৳)")).toHaveValue("250.00");
  await expect(dialog.getByRole("combobox", { name: "Category" })).toHaveText("Groceries");
  await dialog.getByLabel("Amount (৳)").fill("300");
  await dialog.getByRole("button", { name: "Save changes" }).click();

  await expect(page.getByText("Expense updated")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("ledger-row")).toContainText("−৳300");
});

test("AT-2.5 Lending filter → Download CSV: header + only lending rows", async ({ page, user }) => {
  const options = await seedOptions(user.id);
  const today = todayInDhaka();
  await seedExpenses(user.id, options, 2);
  const rakib = await testDb.person.create({ data: { userId: user.id, name: "Rakib" } });
  const lent = await testDb.debt.create({
    data: { userId: user.id, kind: "LENT", personId: rakib.id, amount: "2000", date: day(today) },
  });
  await testDb.debtPayment.create({
    data: { userId: user.id, debtId: lent.id, amount: "500", date: day(today) },
  });
  await testDb.debt.create({
    data: {
      userId: user.id,
      kind: "BORROWED",
      personId: rakib.id,
      amount: "700",
      date: day(today),
    },
  });

  await page.goto("/transactions");
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "All lending" }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("kind") === "g:Lending");
  await expect(page.getByTestId("ledger-row")).toHaveCount(2);

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`hisabnikash-${today}.csv`);

  const text = (await readFile(await download.path(), "utf8")).replace(/^﻿/, "");
  const lines = text.split("\r\n").filter(Boolean);
  expect(lines[0]).toBe("Date,Type,Description,Category,In/Out,Amount,Method,Counted,Note");
  expect(
    lines
      .slice(1)
      .map((l) => l.split(",")[1])
      .sort(),
  ).toEqual(["Lent", "Received back"]);
});

test("T2.2 mobile: filters hide behind a Filters button that shows the active count", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  await seedExpenses(user.id, options, 3);
  await page.setViewportSize({ width: 360, height: 760 });

  await page.goto("/transactions");
  const toggle = page.getByRole("button", { name: /^Filters/ });
  const type = page.getByRole("combobox", { name: "Type" });
  // Search stays visible; the other fields start hidden.
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(type).toBeHidden();
  await expect(page.getByRole("combobox", { name: "Date range" })).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(type).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Date range" })).toBeVisible();

  await type.click();
  await page.getByRole("option", { name: "Expenses" }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("kind") === "expense");
  await expect(toggle).toHaveAccessibleName("Filters 1 active");

  await toggle.click();
  await expect(type).toBeHidden();
});
