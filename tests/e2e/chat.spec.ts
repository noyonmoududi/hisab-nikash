import type { Route } from "@playwright/test";

import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 08 Chat assistant FR-8.15–FR-8.17; task T7.4. As in quick-add.spec.ts, the browser's call
// to `/api/ai/chat` is answered by `page.route` with the text the route would stream for the
// mocked model. The route's tool loop, AT-8.5 and AT-8.6 are covered in
// tests/integration/ai/chat.test.ts.

type ChatBody = { messages: { role: string; content: string }[] };

test("FR-8.15 starters, streamed markdown bubbles, history sent, New chat clears", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const bodies: ChatBody[] = [];
  const answers = [
    'You spent **৳370** on food this month:\n\n- Biryani ৳250\n- Tea ৳120 <img src="x" alt="injected">',
    "Last month it was **৳4,200**.",
  ];
  await page.route("**/api/ai/chat", async (route) => {
    bodies.push(route.request().postDataJSON() as ChatBody);
    await route.fulfill({
      status: 200,
      contentType: "text/plain; charset=utf-8",
      body: answers[bodies.length - 1]!,
    });
  });

  await page.goto("/assistant");
  await expect(page.getByRole("heading", { level: 1, name: "AI assistant" })).toBeVisible();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log).toContainText("Hi! I can answer questions about your spending");
  const starters = page.getByRole("group", { name: "Suggestions" }).getByRole("button");
  await expect(starters).toHaveCount(5);

  await starters.filter({ hasText: "How much did I spend on food this month?" }).click();

  const bot = log.locator('[data-role="assistant"]');
  await expect(log.locator('[data-role="user"]')).toHaveText([
    "How much did I spend on food this month?",
  ]);
  await expect(bot.first().locator("strong")).toHaveText("৳370");
  await expect(bot.first().getByRole("listitem")).toHaveCount(2);
  await expect(bot.first().locator("img")).toHaveCount(0); // BR-8.1
  await expect(page.getByRole("group", { name: "Suggestions" })).toHaveCount(0);
  expect(bodies[0]).toEqual({
    messages: [{ role: "user", content: "How much did I spend on food this month?" }],
  });

  await page.getByRole("textbox", { name: "Message" }).fill("And last month?");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(bot.nth(1)).toContainText("Last month it was ৳4,200.");
  expect(bodies[1]!.messages).toEqual([
    { role: "user", content: "How much did I spend on food this month?" },
    { role: "assistant", content: answers[0] },
    { role: "user", content: "And last month?" },
  ]);

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(log.locator('[data-role="user"]')).toHaveCount(0);
  await expect(log).toContainText("Hi! I can answer questions about your spending");
  await expect(starters).toHaveCount(5);
});

test("FR-8.17 one request at a time: Send turns into Stop, and Stop aborts", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  let pending: Route | null = null;
  let calls = 0;
  await page.route("**/api/ai/chat", (route) => {
    calls += 1;
    pending = route; // never answered: the request stays in flight until Stop
  });

  await page.goto("/assistant");
  const input = page.getByRole("textbox", { name: "Message" });
  await input.fill("Where can I cut back?");
  await input.press("Enter");

  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log).toContainText("Thinking…");
  await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
  await input.fill("second question");
  await input.press("Enter"); // ignored while busy
  await expect.poll(() => calls).toBe(1);

  await page.getByRole("button", { name: "Stop" }).click();

  await expect(log).toContainText("Stopped.");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await expect(log.locator('[data-role="user"]')).toHaveCount(1); // the draft was not sent
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("second question");
  expect(calls).toBe(1);
  await (pending as Route | null)?.abort().catch(() => {});
});

test("BR-8.4 an error shows its message in the answer bubble", async ({ page, user }) => {
  await seedOptions(user.id);
  await page.route("**/api/ai/chat", (route) =>
    route.fulfill({
      status: 503,
      json: { message: "Too many AI requests just now. Wait a minute and try again." },
    }),
  );

  await page.goto("/assistant");
  await page.getByRole("textbox", { name: "Message" }).fill("hi");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByRole("log", { name: "Conversation" }).getByRole("alert")).toHaveText(
    "Too many AI requests just now. Wait a minute and try again.",
  );
});
