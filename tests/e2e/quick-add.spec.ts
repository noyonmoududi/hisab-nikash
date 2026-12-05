import type { Page } from "@playwright/test";

import type { NormalisedEntry, QuickAddResponse } from "../../features/ai/quick-add";
import { todayInDhaka } from "../../lib/domain/dates";
import { testDb } from "../helpers/db";
import { seedDebt, seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 08 Quick add; task T7.2: AT-8.1, AT-8.2, AT-8.3 through the UI.
// The model can't be faked inside the Next.js dev server, so the browser's call to
// `/api/ai/quick-add` is answered by `page.route` with what the route would return for the
// mocked model reply. Applying is real: the dialog calls `applyQuickAddEntries`. The route's
// own model call and normalisation are covered in tests/integration/ai/quick-add.test.ts.

const money = { currency: "৳", numberFormat: "LAKH" as const };

function entry(over: Partial<NormalisedEntry>): NormalisedEntry {
  return {
    kind: "expense",
    amount: 0,
    date: todayInDhaka(),
    note: null,
    categoryId: null,
    categoryName: null,
    methodId: null,
    methodName: null,
    person: null,
    goal: null,
    ...over,
  };
}

async function answerQuickAdd(page: Page, body: Omit<QuickAddResponse, "today" | "money">) {
  const seen: unknown[] = [];
  await page.route("**/api/ai/quick-add", async (route) => {
    seen.push(route.request().postDataJSON());
    const full: QuickAddResponse = { ...body, today: todayInDhaka(), money };
    await route.fulfill({ json: full });
  });
  return seen;
}

async function typeNote(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Add with AI" }).fill(text);
  await page.getByRole("button", { name: "Add with AI" }).click();
}

test("AT-8.1 two expenses: preview 2; applying creates 2, the second with bKash", async ({
  page,
  user,
}) => {
  const { categories, methods } = await seedOptions(user.id);
  const seen = await answerQuickAdd(page, {
    skippedIncome: false,
    entries: [
      entry({
        amount: 250,
        note: "Lunch",
        categoryId: categories.Food!,
        categoryName: "Food",
        methodId: methods.Cash!,
        methodName: "Cash",
      }),
      entry({
        amount: 60,
        note: "Rickshaw",
        categoryId: categories.Transport!,
        categoryName: "Transport",
        methodId: methods.bKash!,
        methodName: "bKash",
      }),
    ],
  });

  await page.goto("/transactions");
  await typeNote(page, "lunch 250, rickshaw 60 bkash");

  const dialog = page.getByRole("dialog", { name: "Check before adding" });
  const items = dialog.getByTestId("quick-add-entry");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("Expense (money out, counts as spending) · ৳250");
  await expect(items.nth(1)).toContainText("Transport · bKash · Today · Rickshaw");
  expect(seen).toEqual([{ text: "lunch 250, rickshaw 60 bkash" }]);

  await dialog.getByRole("button", { name: "Add selected" }).click();
  await expect(page.getByText("2 entries added")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Add with AI" })).toHaveValue("");

  const rows = await testDb.expense.findMany({
    where: { userId: user.id },
    orderBy: { amount: "desc" },
    select: { amount: true, methodId: true },
  });
  expect(rows.map((r) => [r.amount.toString(), r.methodId])).toEqual([
    ["250", methods.Cash],
    ["60", methods.bKash],
  ]);
  await expect(page.getByText("Rickshaw")).toBeVisible(); // the list refreshed
});

test("AT-8.1 unticking an entry adds only the ticked one", async ({ page, user }) => {
  const { categories } = await seedOptions(user.id);
  await answerQuickAdd(page, {
    skippedIncome: false,
    entries: [
      entry({ amount: 250, note: "Lunch", categoryId: categories.Food!, categoryName: "Food" }),
      entry({ amount: 60, note: "Tea", categoryId: categories.Food!, categoryName: "Food" }),
    ],
  });

  await page.goto("/dashboard");
  await typeNote(page, "lunch 250, tea 60");
  const dialog = page.getByRole("dialog", { name: "Check before adding" });
  await dialog.getByRole("checkbox").nth(1).click();
  await dialog.getByRole("button", { name: "Add selected" }).click();

  await expect(page.getByText("Expense of ৳250 added")).toBeVisible();
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(1);
});

test("AT-8.2 only income: toast, no dialog, nothing written", async ({ page, user }) => {
  await seedOptions(user.id);
  await answerQuickAdd(page, { skippedIncome: true, entries: [] });

  await page.goto("/dashboard");
  await typeNote(page, "salary 50000");

  await expect(
    page.getByText("Income isn't tracked in this app, so nothing was added."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await testDb.expense.count({ where: { userId: user.id } })).toBe(0);
});

test("AT-8.3 open lent debt for Rakib: a repayment adds a payment to that debt", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const debt = await seedDebt(user.id, { person: "Rakib", amount: "2000.00", date: "2026-11-01" });
  await answerQuickAdd(page, {
    skippedIncome: false,
    entries: [entry({ kind: "repayment", amount: 500, person: "rakib", note: "Paid back" })],
  });

  await page.goto("/debts");
  await typeNote(page, "rakib 500 ferot dilo");
  const dialog = page.getByRole("dialog", { name: "Check before adding" });
  await expect(dialog.getByTestId("quick-add-entry")).toContainText("Repayment · ৳500");
  await dialog.getByRole("button", { name: "Add selected" }).click();

  await expect(page.getByText("Repayment of ৳500 recorded for Rakib")).toBeVisible();
  const payments = await testDb.debtPayment.findMany({ where: { debtId: debt.id } });
  expect(payments.map((p) => p.amount.toString())).toEqual(["500"]);
});

test("BR-8.4 the route's error message shows as a toast", async ({ page, user }) => {
  await seedOptions(user.id);
  await page.route("**/api/ai/quick-add", (route) =>
    route.fulfill({
      status: 429,
      json: { message: "You've used today's AI requests. Try again tomorrow." },
    }),
  );

  await page.goto("/dashboard");
  await typeNote(page, "tea 30");
  await expect(
    page.getByText("You've used today's AI requests. Try again tomorrow."),
  ).toBeVisible();
});
