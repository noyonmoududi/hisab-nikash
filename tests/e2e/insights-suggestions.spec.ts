import type { Page } from "@playwright/test";

import type {
  BudgetSuggestion,
  BudgetSuggestionsResponse,
} from "../../features/ai/budget-suggestions";
import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 08 Insights and Budget suggestions; task T7.3. Done when: insights stream in the
// dashboard card; suggestions apply via `applyBudgetSuggestions`.
// As in quick-add.spec.ts, the browser's calls to the AI routes are answered by `page.route`
// with what the route would return for the mocked model; the routes themselves are covered in
// tests/integration/ai/insights-suggestions.test.ts. Applying is real.

const money = { currency: "৳", numberFormat: "LAKH" as const };

test("FR-8.9 insights stream into the dashboard card as markdown, HTML not rendered", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  let calls = 0;
  await page.route("**/api/ai/insights", async (route) => {
    calls += 1;
    await route.fulfill({
      status: 200,
      contentType: "text/plain; charset=utf-8",
      body: [
        "- Spending is **৳12,400** so far, a little ahead of last month.",
        '- Food is at 80% of its budget. <img src="x" alt="injected">',
        "",
        "**This week:** cook at home twice.",
      ].join("\n"),
    });
  });

  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "AI insights" });
  await expect(card).toContainText("Get a short read on where your money went this month");

  await card.getByRole("button", { name: "Analyse my month" }).click();

  const output = card.getByTestId("insights-output");
  await expect(output.getByRole("listitem")).toHaveCount(2);
  await expect(output.locator("strong").first()).toHaveText("৳12,400");
  await expect(output).toContainText("This week: cook at home twice.");
  await expect(output.locator("img")).toHaveCount(0); // BR-8.1
  await expect(output).toContainText("Generated");
  await expect(card.getByRole("button", { name: "Analyse again" })).toBeEnabled();
  expect(calls).toBe(1);
});

test("BR-8.4 insights error shows the message in the card", async ({ page, user }) => {
  await seedOptions(user.id);
  await page.route("**/api/ai/insights", (route) =>
    route.fulfill({
      status: 429,
      json: { message: "You've used today's AI requests. Try again tomorrow." },
    }),
  );

  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "AI insights" });
  await card.getByRole("button", { name: "Analyse my month" }).click();

  await expect(card.getByRole("alert")).toHaveText(
    "You've used today's AI requests. Try again tomorrow.",
  );
});

function suggestion(over: Partial<BudgetSuggestion>): BudgetSuggestion {
  return {
    scope: "CATEGORY",
    categoryId: null,
    name: "",
    limit: 0,
    reason: "",
    currentLimit: null,
    ...over,
  };
}

async function answerSuggestions(
  page: Page,
  body: BudgetSuggestionsResponse | { message: string },
  status = 200,
) {
  await page.route("**/api/ai/budget-suggestions", (route) =>
    route.fulfill({ status, json: body }),
  );
}

test("FR-8.13 suggestions: review with current limits, untick one, apply the rest", async ({
  page,
  user,
}) => {
  const { categories } = await seedOptions(user.id);
  await testDb.budget.create({
    data: { userId: user.id, scope: "CATEGORY", categoryId: categories.Food!, limit: "7000" },
  });
  await answerSuggestions(page, {
    money,
    suggestions: [
      suggestion({
        scope: "ALL",
        name: "All spending",
        limit: 42_000,
        reason: "Under your ৳45,000 average.",
      }),
      suggestion({
        categoryId: categories.Food!,
        name: "Food",
        limit: 6500,
        reason: "Food ran ৳7,100 a month.",
        currentLimit: "7000.00",
      }),
      suggestion({
        categoryId: categories.Transport!,
        name: "Transport",
        limit: 3000,
        reason: "Rides.",
      }),
    ],
  });

  await page.goto("/budgets");
  await page.getByRole("button", { name: "Suggest with AI" }).click();

  const dialog = page.getByRole("dialog", { name: "Suggested budgets" });
  const items = dialog.getByTestId("budget-suggestion");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("All spending · ৳42,000");
  await expect(items.nth(1)).toContainText("Food · ৳6,500 (now ৳7,000)");
  await expect(items.nth(1)).toContainText("Food ran ৳7,100 a month.");

  await items.nth(2).getByRole("checkbox").click(); // not Transport
  await dialog.getByRole("button", { name: "Apply selected" }).click();

  await expect(page.getByText("2 budgets applied")).toBeVisible();
  await expect(dialog).toBeHidden();
  const rows = await testDb.budget.findMany({
    where: { userId: user.id },
    select: { scope: true, categoryId: true, limit: true },
    orderBy: { limit: "desc" },
  });
  expect(rows.map((r) => [r.scope, r.categoryId, r.limit.toString()])).toEqual([
    ["ALL", null, "42000"],
    ["CATEGORY", categories.Food, "6500"],
  ]);
  await expect(page.getByText("All spending").first()).toBeVisible(); // the page refreshed
});

test("FR-8.14 no recent expenses: the route's 422 message shows as a toast", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  await answerSuggestions(
    page,
    { message: "Add a month or so of expenses first, then AI can suggest budgets." },
    422,
  );

  await page.goto("/budgets");
  await expect(
    page.getByText("“Suggest with AI” to get limits from your last 3 months"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Suggest with AI" }).click();

  await expect(
    page.getByText("Add a month or so of expenses first, then AI can suggest budgets."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
