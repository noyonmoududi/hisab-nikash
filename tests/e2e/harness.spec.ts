import { expect, test } from "./fixtures";
import { testDb } from "../helpers/db";
import { SESSION_COOKIE } from "../helpers/auth";

// T0.3 sample: the harness gives each test an empty test database and a signed-in user.
test("signed-in test user has a session cookie and a User row", async ({ page, context, user }) => {
  const cookies = await context.cookies();
  expect(cookies.find((c) => c.name === SESSION_COOKIE)?.value).toBeTruthy();

  const row = await testDb.user.findUnique({ where: { id: user.id } });
  expect(row?.firebaseUid).toBe(user.firebaseUid);

  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
});

test("tables are truncated between tests", async () => {
  expect(await testDb.user.count()).toBe(0);
});
