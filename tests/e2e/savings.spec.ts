import { addDays, todayInDhaka } from "../../lib/domain/dates";
import { testDb } from "../helpers/db";
import { seedOptions } from "../helpers/seed";
import { expect, test } from "./fixtures";

// Spec 04, task T4.2: AT-4.1 – AT-4.5 through the UI, plus edit/delete of goals and entries
// and editing a savings row from /transactions (FR-2.11). The balance rules (BR-4.2, BR-4.7)
// are covered in depth in tests/integration/savings; AT-4.3's maths in tests/unit/domain.

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function seedGoal(
  userId: string,
  opts: { name?: string; target: string; saved?: string; deadline?: string; opening?: boolean },
) {
  const goal = await testDb.goal.create({
    data: {
      userId,
      name: opts.name ?? "Emergency fund",
      target: opts.target,
      deadline: opts.deadline ? day(opts.deadline) : null,
    },
  });
  if (opts.saved) {
    await testDb.goalEntry.create({
      data: {
        userId,
        goalId: goal.id,
        amount: opts.saved,
        date: day(todayInDhaka()),
        isOpening: opts.opening ?? true,
      },
    });
  }
  return goal;
}

test("AT-4.1 new goal with ৳10,000 already saved, box ticked → saved ৳10,000; this month ৳0", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);

  await page.goto("/savings");
  await expect(page.getByText("No savings goals yet.")).toBeVisible();
  await page.getByRole("button", { name: "+ Savings goal" }).click();
  const dialog = page.getByRole("dialog", { name: "New savings goal" });
  await dialog.getByLabel("Goal name").fill("Emergency fund");
  await dialog.getByLabel("Target (৳)").fill("150000");
  await dialog.getByLabel("Already saved (optional)").fill("10000");
  await expect(dialog.getByRole("checkbox", { name: /I saved this before/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Add goal" }).click();
  await expect(page.getByText("Goal “Emergency fund” added")).toBeVisible();

  const card = page.getByRole("article", { name: "Emergency fund goal" });
  await expect(card.getByTestId("goal-saved")).toHaveText("৳10,000");
  await expect(card).toContainText("7%");
  await expect(card).toContainText("Still to save৳1,40,000");
  await expect(page.getByRole("group", { name: "Saved in goals" })).toContainText("৳10,000");
  await expect(page.getByRole("group", { name: "Saved this month" })).toContainText("৳0");
  await expect(page.getByRole("group", { name: "Goals reached" })).toContainText("0 of 1");
});

test("AT-4.2 goal with ৳5,000, withdraw ৳6,000 → error; nothing saved", async ({ page, user }) => {
  await seedOptions(user.id);
  const goal = await seedGoal(user.id, { target: "20000", saved: "5000" });

  await page.goto("/savings");
  const card = page.getByRole("article", { name: "Emergency fund goal" });
  await card.getByRole("button", { name: "Withdraw" }).click();
  const dialog = page.getByRole("dialog", { name: "Withdraw from Emergency fund" });
  await expect(dialog.getByText("Moved to")).toBeVisible();
  await dialog.getByLabel("Amount (৳)").fill("6000");
  await dialog.getByRole("button", { name: "Withdraw" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("You only have ৳5,000 in this goal.");
  expect(await testDb.goalEntry.count({ where: { goalId: goal.id } })).toBe(1);

  // A valid withdrawal goes through.
  await dialog.getByLabel("Amount (৳)").fill("2000");
  await dialog.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByText("৳2,000 withdrawn from Emergency fund")).toBeVisible();
  await expect(card.getByTestId("goal-saved")).toHaveText("৳3,000");
});

test("AT-4.3 target ৳80,000, saved ৳30,000, deadline in 152 days → ৳10,000 per month", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  await seedGoal(user.id, {
    target: "80000",
    saved: "30000",
    deadline: addDays(todayInDhaka(), 152),
  });
  await seedGoal(user.id, { name: "Old plan", target: "5000", deadline: "2026-01-10" });
  await seedGoal(user.id, { name: "Done", target: "1000", saved: "1000" });

  await page.goto("/savings");
  const card = page.getByRole("article", { name: "Emergency fund goal" });
  await expect(card).toContainText(/Needed per month to hit .+৳10,000/);
  // BR-4.5 and the reached edge case.
  const passed = page.getByRole("article", { name: "Old plan goal" });
  await expect(passed).toContainText("Passed 10 Jan");
  await expect(passed).not.toContainText("Needed per month");
  const done = page.getByRole("article", { name: "Done goal" });
  await expect(done).toContainText("Reached");
  await expect(done).not.toContainText("Needed per month");
  await expect(page.getByRole("group", { name: "Goals reached" })).toContainText("1 of 3");
});

test("AT-4.4 “View history” opens a modal, latest entry first, with edit/delete", async ({
  page,
  user,
}) => {
  const { methods } = await seedOptions(user.id);
  const goal = await seedGoal(user.id, { target: "20000", saved: "5000" });
  await testDb.goalEntry.create({
    data: {
      userId: user.id,
      goalId: goal.id,
      amount: "1000",
      date: day(addDays(todayInDhaka(), -3)),
      methodId: methods.bKash,
      isOpening: false,
    },
  });

  await page.goto("/savings");
  const card = page.getByRole("article", { name: "Emergency fund goal" });
  await expect(card.getByTestId("goal-entry")).toHaveCount(0);
  await card.getByRole("button", { name: "View history (2)" }).click();
  const modal = page.getByRole("dialog", { name: "Emergency fund history" });
  await expect(modal).toContainText("2 entries · saved ৳6,000 of ৳20,000");
  const rows = modal.getByTestId("goal-entry");
  await expect(rows).toHaveCount(2);
  // Latest first: the opening entry (today) above the deposit from 3 days ago.
  await expect(rows.nth(0)).toContainText("Added · Today");
  await expect(rows.nth(0)).toContainText("saved before tracking");
  await expect(rows.nth(0)).toContainText("+৳5,000");
  await expect(rows.nth(1)).toContainText("bKash");
  await expect(rows.nth(1)).toContainText("+৳1,000");
  await expect(modal).toContainText("Added ৳6,000 · withdrawn ৳0");

  const row = rows.nth(0);
  await row.getByRole("button", { name: "Actions for Added · Today" }).click();
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeVisible();

  // Edit the opening amount from history (FR-4.2).
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit savings entry" });
  await dialog.getByLabel("Amount (৳)").fill("6000");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Savings entry updated")).toBeVisible();
  await expect(modal).toContainText("saved ৳7,000 of ৳20,000");

  // Delete it.
  await row.getByRole("button", { name: "Actions for Added · Today" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete savings entry?" })
    .getByRole("button", {
      name: "Delete",
    })
    .click();
  await expect(page.getByText("Savings entry removed")).toBeVisible();
  await expect(rows).toHaveCount(1);

  // While the modal is open Radix hides the page from role queries: close it first.
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(card.getByTestId("goal-saved")).toHaveText("৳1,000");
  await expect(card.getByRole("button", { name: "View history (1)" })).toBeVisible();
});

test("AT-4.5 deposit ৳1,000 today → “Saved to <goal>” row on /transactions, −৳1,000", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  await seedGoal(user.id, { name: "New phone", target: "30000" });

  await page.goto("/savings");
  const card = page.getByRole("article", { name: "New phone goal" });
  await card.getByRole("button", { name: "Add money" }).click();
  const dialog = page.getByRole("dialog", { name: "Add money to New phone" });
  await expect(dialog.getByRole("combobox", { name: "Moved from" })).toHaveText("Cash");
  await dialog.getByLabel("Amount (৳)").fill("1000");
  await dialog.getByRole("button", { name: "Add to goal" }).click();
  await expect(page.getByText("৳1,000 added to New phone")).toBeVisible();
  await expect(page.getByRole("group", { name: "Saved this month" })).toContainText("৳1,000");

  await page.goto("/transactions");
  const row = page.getByTestId("ledger-row").filter({ hasText: "Saved to New phone" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("−৳1,000");
  await expect(row).toContainText("Cash");

  // FR-2.11: the row opens the goal entry editor right here.
  await row.getByRole("button", { name: "Actions for Saved to New phone" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit savings entry" });
  await edit.getByLabel("Amount (৳)").fill("1500");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Savings entry updated")).toBeVisible();
  await expect(row).toContainText("−৳1,500");

  await row.getByRole("button", { name: "Actions for Saved to New phone" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete savings entry?" })
    .getByRole("button", {
      name: "Delete",
    })
    .click();
  await expect(page.getByText("Savings entry removed")).toBeVisible();
  await expect(page.getByTestId("ledger-row").filter({ hasText: "New phone" })).toHaveCount(0);
});

test("edit and delete a goal; deleting shows the saved amount", async ({ page, user }) => {
  await seedOptions(user.id);
  await seedGoal(user.id, { name: "Trip", target: "50000", saved: "2000" });

  await page.goto("/savings");
  let card = page.getByRole("article", { name: "Trip goal" });
  await card.getByRole("button", { name: "Edit Trip" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit goal" });
  await expect(dialog.getByLabel("Already saved (optional)")).toHaveCount(0);
  await dialog.getByLabel("Goal name").fill("Cox's Bazar trip");
  await dialog.getByLabel("Target (৳)").fill("0");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByText("Enter a target above zero.")).toBeVisible();
  await dialog.getByLabel("Target (৳)").fill("60000");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Goal updated")).toBeVisible();

  card = page.getByRole("article", { name: "Cox's Bazar trip goal" });
  await expect(card).toContainText("Target ৳60,000");
  await card.getByRole("button", { name: "Delete Cox's Bazar trip" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete goal?" });
  await expect(confirm).toContainText("Delete “Cox's Bazar trip” and its ৳2,000 history?");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Goal deleted")).toBeVisible();
  await expect(page.getByText("No savings goals yet.")).toBeVisible();
  expect(await testDb.goalEntry.count({ where: { userId: user.id } })).toBe(0);
});

test("AT-4.6 search goals by name; tiles ignore it; FR-4.8 each card has its own mini graph", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  await seedGoal(user.id, { name: "Emergency fund", target: "20000", saved: "5000" });
  await seedGoal(user.id, { name: "New phone", target: "30000", saved: "1000" });
  await seedGoal(user.id, { name: "Phone case", target: "1500" });

  await page.goto("/savings");
  await expect(page.getByRole("region", { name: "Saved into goals" })).toHaveCount(0);
  await expect(
    page
      .getByRole("article", { name: "New phone goal" })
      .getByRole("img", { name: /^New phone: net saved per month/ }),
  ).toBeVisible();

  await page.getByRole("searchbox", { name: "Search" }).fill("PHONE");
  await expect(page).toHaveURL(/[?&]q=PHONE/);
  await expect(page.getByTestId("goal-card")).toHaveCount(2);
  await expect(page.getByRole("article", { name: "New phone goal" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Phone case goal" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Goals 2 of 3/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Saved in goals" })).toContainText("৳6,000");

  await page.getByRole("searchbox", { name: "Search" }).fill("zzz");
  await expect(page.getByText('No goals match "zzz".')).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("");
  await expect(page.getByTestId("goal-card")).toHaveCount(3);
});
