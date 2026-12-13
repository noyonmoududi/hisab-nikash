import { testDb } from "../helpers/db";
import { seedDebt, seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 10 › Backup, import & delete, task T8.1: AT-10.1 through the Settings "Backup & data"
// card (FR-10.1–10.4). AT-10.2 and AT-10.3 are covered against the routes in
// tests/integration/backup; AT-10.2's message is checked here as a toast too.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function counts(userId: string) {
  return {
    expenses: await testDb.expense.count({ where: { userId } }),
    goals: await testDb.goal.count({ where: { userId } }),
    debts: await testDb.debt.count({ where: { userId } }),
    people: await testDb.person.count({ where: { userId } }),
    categories: await testDb.category.count({ where: { userId } }),
  };
}

test("AT-10.1 download backup, delete all, restore: records return with the same values", async ({
  page,
  user,
}) => {
  test.slow(); // visits /settings and /transactions, which a cold dev server compiles first
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "432.10",
      date: day("2026-11-29"),
      categoryId: options.categories.Food!,
      methodId: options.methods.bKash!,
      note: "Biryani at Kacchi Bhai",
    },
  });
  await testDb.goal.create({ data: { userId: user.id, name: "New laptop", target: "110000" } });
  await seedDebt(user.id, { person: "Rakib", amount: "5000", date: "2026-10-01" });
  const before = await counts(user.id);

  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Backup & data" });

  // Download backup (FR-10.1).
  const downloading = page.waitForEvent("download");
  await card.getByRole("link", { name: "Download backup" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^hisabnikash-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();

  // Delete all data (FR-10.4): the button waits for the typed word.
  await card.getByRole("button", { name: "Delete all data" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete all data?" });
  const deleteButton = confirm.getByRole("button", { name: "Delete everything" });
  await expect(deleteButton).toBeDisabled();
  await confirm.getByLabel("Type DELETE to confirm").fill("DELETE");
  await deleteButton.click();
  await expect(page.getByText("All data deleted")).toBeVisible({ timeout: 15_000 });
  expect(await counts(user.id)).toEqual({ ...before, expenses: 0, goals: 0, debts: 0, people: 0 });

  // Restore (FR-10.2, FR-10.3).
  await card.getByTestId("backup-file").setInputFiles(file);
  const restore = page.getByRole("alertdialog", { name: "Restore this backup?" });
  await expect(restore).toContainText("This replaces all your current data.");
  await restore.getByRole("button", { name: "Restore" }).click();
  // The first call compiles the route, and the restore transaction runs against Neon.
  await expect(page.getByText("Backup restored")).toBeVisible({ timeout: 30_000 });

  expect(await counts(user.id)).toEqual(before);
  const expense = await testDb.expense.findFirstOrThrow({
    where: { userId: user.id },
    include: { category: true, method: true },
  });
  expect(expense.amount.toFixed(2)).toBe("432.10");
  expect(expense.date.toISOString().slice(0, 10)).toBe("2026-11-29");
  expect(expense.category.name).toBe("Food");
  expect(expense.method?.name).toBe("bKash");
  expect(expense.note).toBe("Biryani at Kacchi Bhai");

  await page.goto("/transactions");
  await expect(page.getByText("Biryani at Kacchi Bhai")).toBeVisible();
});

test("AT-10.2 a file with an invalid expense: error toast; nothing changes", async ({
  page,
  user,
}) => {
  const options = await seedOptions(user.id);
  await testDb.expense.create({
    data: {
      userId: user.id,
      amount: "50",
      date: day("2026-11-29"),
      categoryId: options.categories.Food!,
    },
  });
  const before = await counts(user.id);
  const bad = {
    version: 1,
    settings: {
      currency: "৳",
      numberFormat: "LAKH",
      defaultMethodId: null,
      alertPct: 80,
      aiLang: "EN",
    },
    categories: [{ id: "c1", name: "Food", color: "#2f7fb5", sortOrder: 0 }],
    expenses: [{ id: "e1", amount: "abc", date: "2026-11-29", categoryId: "c1" }],
  };

  await page.goto("/settings");
  const card = page.getByRole("region", { name: "Backup & data" });
  await card.getByTestId("backup-file").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(bad)),
  });
  await page
    .getByRole("alertdialog", { name: "Restore this backup?" })
    .getByRole("button", { name: "Restore" })
    .click();

  await expect(page.getByText("This backup has a problem at expenses[0].amount")).toBeVisible({
    timeout: 30_000,
  });
  expect(await counts(user.id)).toEqual(before);
});
