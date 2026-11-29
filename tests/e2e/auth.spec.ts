import { expect, test } from "./fixtures";
import { revokeSessions, SESSION_COOKIE } from "../helpers/auth";
import { testDb } from "../helpers/db";

// Spec 01: Authentication & data isolation.

test("AT-1.1 signed out visit to /transactions redirects to /login?next=/transactions", async ({
  page,
}) => {
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login\?next=\/transactions$/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/transactions");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test("AT-1.2 new Google user gets defaults and lands on /dashboard", async ({ page }) => {
  await page.goto("/login");

  // The Auth Emulator serves its own fake Google account picker in the popup.
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState("load");
  // The emulator page binds its buttons after load; a too-early click is silently lost.
  await expect(async () => {
    await popup.getByRole("button", { name: /add new account/i }).click({ timeout: 2_000 });
    await expect(popup.locator("#email-input")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await popup.locator("#email-input").fill("rahim@test.local");
  await popup.locator("#display-name-input").fill("Rahim Uddin");

  // The popup hands its result to an auth iframe in the opener, which needs gapi from
  // apis.google.com. Finishing the popup before that iframe is ready loses the result.
  await expect
    .poll(() => page.frames().find((f) => f.url().includes("/emulator/auth/iframe")), {
      timeout: 20_000,
    })
    .toBeTruthy();
  const authFrame = page.frames().find((f) => f.url().includes("/emulator/auth/iframe"))!;
  await authFrame.waitForFunction(
    () => typeof (window as unknown as { gapi?: { iframes?: unknown } }).gapi?.iframes === "object",
    undefined,
    { timeout: 20_000 },
  );

  await popup.getByRole("button", { name: /sign in with google\.com/i }).click();

  // First hit compiles /api/auth/session and /dashboard in `next dev`; allow for it.
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  // FR-1.6: the display name comes from the token and shows on the account card (FR-1.4).
  await expect(page.getByRole("button", { name: "Account menu" })).toContainText("Rahim Uddin");
  // FR-6.8: a new account sees the welcome banner with the first name (spec 06, T6.1).
  await expect(page.getByTestId("welcome-banner")).toContainText("Welcome, Rahim!");

  const user = await testDb.user.findFirstOrThrow({
    where: { email: "rahim@test.local" },
    include: { settings: true },
  });
  const [categories, methods] = await Promise.all([
    testDb.category.findMany({ where: { userId: user.id }, orderBy: { sortOrder: "asc" } }),
    testDb.paymentMethod.findMany({ where: { userId: user.id }, orderBy: { sortOrder: "asc" } }),
  ]);
  expect(categories).toHaveLength(14);
  expect(categories[0]).toMatchObject({ name: "Food", color: "#2f7fb5" });
  expect(categories[13]).toMatchObject({ name: "Other", color: "#5a9e9a" });
  expect(methods.map((m) => m.name)).toEqual(["Cash", "bKash", "Nagad", "Rocket", "Bank", "Card"]);
  expect(user.settings).not.toBeNull();
  expect(user.settings!.defaultMethodId).toBe(methods[0].id);

  // httpOnly session cookie, exactly one User row.
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === SESSION_COOKIE)?.httpOnly).toBe(true);
  expect(await testDb.user.count()).toBe(1);
});

test("AT-1.4 sign out clears the cookie and /dashboard then redirects to /login", async ({
  page,
  context,
  user,
}) => {
  void user;
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.cookies()).find((c) => c.name === SESSION_COOKIE)).toBeUndefined();

  // Sign-out replaces the history entry (no bfcache copy of the dashboard), so "back to
  // /dashboard" is a fresh visit.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=\/dashboard$/);
});

test("AT-1.5 a session revoked in Firebase redirects to /login on the next request", async ({
  page,
  context,
  user,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);

  // Firebase compares revocation time with auth_time at one-second granularity.
  await page.waitForTimeout(1_100);
  await revokeSessions(user.firebaseUid);

  await page.reload();
  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/dashboard");
  expect((await context.cookies()).find((c) => c.name === SESSION_COOKIE)).toBeUndefined();

  // And it stays on /login (no redirect loop back to /dashboard).
  await page.goto("/login");
  await expect(page).toHaveURL(/\/login$/);
});
