import { addDays, todayInDhaka } from "../../lib/domain/dates";
import { testDb } from "../helpers/db";
import { seedDebt, seedOptions } from "../helpers/seed";
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

// Spec 05, task T5.1: AT-5.1, AT-5.2, AT-5.4 through the UI, plus edit/delete of a record and
// editing a debt row from /transactions (FR-2.11). Task T5.2: AT-5.3, AT-5.5, Pay 1 EMI, the
// history (FR-5.6) and payment rows on /transactions. Ownership and person linking (FR-5.9) are
// covered in tests/integration/debts; tabs, sort and tiles in tests/unit/debts. Task T5.4: one
// card per person and kind, history in a modal (AT-5.8), search (AT-5.9); payments, edits and
// deletes now happen inside the modal.

/** FR-5.6: opens a group card's "View history (n)" modal. */
async function openHistory(page: Page, card: Locator, title: string) {
  await card.getByRole("button", { name: /^View history/ }).click();
  const modal = page.getByRole("dialog", { name: title });
  await expect(modal).toBeVisible();
  return modal;
}

test("AT-5.1 loan ৳10,000, 10%, 12 months (Flat) → EMI hint ৳917 / month · total ৳11,000", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);

  await page.goto("/debts");
  await page.getByRole("button", { name: "+ Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add lent, borrowed or loan" });
  await expect(dialog.getByRole("radio", { name: "I lent" })).toHaveAttribute("data-state", "on");
  await dialog.getByRole("radio", { name: "Loan" }).click();
  await expect(dialog.getByText(/A loan with interest and monthly installments/)).toBeVisible();
  await dialog.getByLabel("Loan amount (principal) (৳)").fill("10000");
  await dialog.getByLabel("Interest rate (% per year)").fill("10");
  await dialog.getByLabel("Tenure (months)").fill("12");
  await expect(dialog.getByRole("radio", { name: "Flat" })).toHaveAttribute("data-state", "on");
  await expect(dialog.getByTestId("emi-hint")).toHaveText(
    "EMI ৳917 / month · total payable ৳11,000",
  );

  await dialog.locator("#debt-person").fill("BRAC Bank");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Record added")).toBeVisible();
  const card = page.getByRole("article", { name: "Loan: BRAC Bank" });
  await expect(card).toContainText("৳10,000 at 10% flat for 12 months");
  await expect(card).toContainText("EMI ৳917");
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳11,000");
  await expect(page.getByRole("group", { name: "Loans outstanding" })).toContainText(
    "EMI ৳917 / month",
  );
});

test("AT-5.6 / AT-5.7 flat ৳2,00,000 at 13.29% for 12 → ৳2,26,580; Reducing balance is saved with the loan", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);

  await page.goto("/debts");
  await page.getByRole("button", { name: "+ Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add lent, borrowed or loan" });
  await dialog.getByRole("radio", { name: "Loan" }).click();
  await dialog.getByLabel("Loan amount (principal) (৳)").fill("200000");
  await dialog.getByLabel("Interest rate (% per year)").fill("13.29");
  await dialog.getByLabel("Tenure (months)").fill("12");
  await expect(dialog.getByTestId("emi-hint")).toHaveText(
    "EMI ৳18,882 / month · total payable ৳2,26,580",
  );

  await dialog.getByRole("radio", { name: "Reducing balance" }).click();
  await expect(dialog.getByTestId("emi-hint")).toHaveText(
    "EMI ৳17,891 / month · total payable ৳2,14,688",
  );
  await dialog.locator("#debt-person").fill("City Bank");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Record added")).toBeVisible();

  const card = page.getByRole("article", { name: "Loan: City Bank" });
  await expect(card).toContainText("at 13.29% reducing balance for 12 months");
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳2,14,688");
  const modal = await openHistory(page, card, "City Bank · Loan");
  await modal.getByRole("button", { name: /^Edit City Bank/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit record" });
  await expect(edit.getByRole("radio", { name: "Reducing balance" })).toHaveAttribute(
    "data-state",
    "on",
  );
});

test("AT-5.2 name and amount typed, switch Lent → Loan → Borrowed → values kept; saves Borrowed", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);

  await page.goto("/debts");
  await page.getByRole("button", { name: "+ Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add lent, borrowed or loan" });
  const person = dialog.locator("#debt-person");
  const amount = dialog.locator("#debt-amount");
  await dialog.getByLabel("Who did you lend to?").fill("Rakib");
  await amount.fill("5000");
  await dialog.getByLabel("Note").fill("Exam fees");

  await dialog.getByRole("radio", { name: "Loan" }).click();
  await expect(dialog.getByLabel("Lender (bank, NGO or person)")).toHaveValue("Rakib");
  await expect(dialog.getByLabel("Loan amount (principal) (৳)")).toHaveValue("5000");
  await dialog.getByLabel("Interest rate (% per year)").fill("9");

  await dialog.getByRole("radio", { name: "I borrowed" }).click();
  await expect(dialog.getByLabel("Who did you borrow from?")).toHaveValue("Rakib");
  await expect(person).toHaveValue("Rakib");
  await expect(amount).toHaveValue("5000");
  await expect(dialog.getByLabel("Note")).toHaveValue("Exam fees");
  await expect(dialog.getByLabel("Received in")).toBeVisible();
  await expect(dialog.getByText("Count this in my 'Money back in' total")).toBeVisible();
  await expect(dialog.getByLabel("Interest rate (% per year)")).toHaveCount(0);

  // The loan draft comes back when switching to Loan again (FR-5.2).
  await dialog.getByRole("radio", { name: "Loan" }).click();
  await expect(dialog.getByLabel("Interest rate (% per year)")).toHaveValue("9");
  await dialog.getByRole("radio", { name: "I borrowed" }).click();

  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Record added")).toBeVisible();

  const card = page.getByRole("article", { name: "You borrowed: Rakib" });
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳5,000");
  await expect(card).toContainText("to pay");
  const debts = await testDb.debt.findMany({ where: { userId: user.id } });
  expect(debts).toHaveLength(1);
  expect(debts[0]).toMatchObject({ kind: "BORROWED", ratePct: null, tenureMonths: null });
  await expect(page.getByRole("group", { name: "You borrowed" })).toContainText("৳5,000");
});

test("AT-5.4 due yesterday, unpaid → first card, red Overdue; Overdue tile 1", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, { person: "No due", amount: "800", date: addDays(today, -20) });
  await seedDebt(user.id, {
    person: "Later",
    amount: "1500",
    date: addDays(today, -9),
    dueDate: addDays(today, 20),
  });
  await seedDebt(user.id, {
    person: "Rakib",
    amount: "5000",
    date: addDays(today, -40),
    dueDate: addDays(today, -1),
  });

  await page.goto("/debts");
  const cards = page.getByTestId("debt-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toHaveAttribute("aria-label", "You lent: Rakib");
  const chip = cards.first().getByTestId("overdue-chip");
  await expect(chip).toHaveText("Overdue · Yesterday");
  await expect(chip).toHaveClass(/bg-destructive/);
  await expect(cards.nth(1)).toHaveAttribute("aria-label", "You lent: Later");
  await expect(cards.nth(2)).toHaveAttribute("aria-label", "You lent: No due");

  const tile = page.getByRole("group", { name: "Overdue" });
  await expect(tile).toContainText("1");
  await expect(tile).toContainText("past due date");
  await expect(page.getByRole("group", { name: "Others owe you" })).toContainText("৳7,300");
});

test("tabs bound to ?tab=; + Add record follows the open tab; Settled lists settled", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, { person: "Rakib", amount: "1000", date: today });
  await seedDebt(user.id, { kind: "BORROWED", person: "Karim", amount: "2000", date: today });

  await page.goto("/debts");
  await page.getByRole("tab", { name: "Borrowed" }).click();
  await expect(page).toHaveURL(/\?tab=borrowed$/);
  await expect(page.getByTestId("debt-card")).toHaveCount(1);
  await expect(page.getByRole("article", { name: "You borrowed: Karim" })).toBeVisible();

  await page.getByRole("button", { name: "+ Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add lent, borrowed or loan" });
  await expect(dialog.getByRole("radio", { name: "I borrowed" })).toHaveAttribute(
    "data-state",
    "on",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("tab", { name: "Settled" }).click();
  await expect(page).toHaveURL(/\?tab=settled$/);
  await expect(page.getByText("Nothing settled yet.")).toBeVisible();
});

test("edit and delete a record on /debts; picking an existing person", async ({ page, user }) => {
  await seedOptions(user.id);
  await seedDebt(user.id, { person: "Sumon bhai", amount: "300", date: todayInDhaka() });
  await seedDebt(user.id, { person: "Rakib", amount: "1500", date: todayInDhaka() });

  await page.goto("/debts");
  let card = page.getByRole("article", { name: "You lent: Rakib" });
  let modal = await openHistory(page, card, "Rakib · You lent");
  await modal.getByRole("button", { name: /^Edit Rakib/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit record" });
  await expect(dialog.locator("#debt-amount")).toHaveValue("1500");
  const person = dialog.locator("#debt-person");
  await person.fill("sum");
  await page.getByRole("option", { name: "Sumon bhai" }).click();
  await expect(person).toHaveValue("Sumon bhai");
  await dialog.locator("#debt-amount").fill("0");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Enter an amount above zero.")).toBeVisible();
  await dialog.locator("#debt-amount").fill("2000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Record updated")).toBeVisible();
  expect(await testDb.person.count({ where: { userId: user.id } })).toBe(2);

  // Rakib's record moved to Sumon bhai: one card for both (FR-5.5), Rakib's card is gone.
  await expect(page.getByRole("article", { name: "You lent: Rakib" })).toHaveCount(0);
  card = page.getByRole("article", { name: "You lent: Sumon bhai" });
  await expect(card.getByTestId("debt-card-sub")).toHaveText("2 records");
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳2,300");
  modal = await openHistory(page, card, "Sumon bhai · You lent");
  await expect(modal.getByTestId("debt-record")).toHaveCount(2);
  await modal.getByRole("button", { name: /^Delete Sumon bhai, ৳2,000/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete record?" });
  await expect(confirm).toContainText("Delete Sumon bhai (৳2,000) and all its payments?");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Record deleted")).toBeVisible();
  await expect(modal.getByTestId("debt-record")).toHaveCount(1);
  // While a dialog is open Radix hides the page from role queries: close it first.
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("debt-card")).toHaveCount(1);
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳300");
});

test("FR-2.11 a debt row on /transactions opens the record editor", async ({ page, user }) => {
  const { methods } = await seedOptions(user.id);
  await seedDebt(user.id, {
    kind: "LOAN",
    person: "BRAC Bank",
    amount: "200000",
    date: todayInDhaka(),
    ratePct: "11",
    tenureMonths: 24,
    methodId: methods.bKash,
  });

  await page.goto("/transactions");
  const row = page.getByTestId("ledger-row").filter({ hasText: "Loan from BRAC Bank" });
  await row.getByRole("button", { name: "Actions for Loan from BRAC Bank" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit record" });
  await expect(dialog.getByRole("radio", { name: "Loan" })).toHaveAttribute("data-state", "on");
  await expect(dialog.getByLabel("Interest rate (% per year)")).toHaveValue("11");
  await expect(dialog.getByRole("radio", { name: "Flat" })).toHaveAttribute("data-state", "on");
  await expect(dialog.getByTestId("emi-hint")).toHaveText(
    "EMI ৳10,167 / month · total payable ৳2,44,000",
  );
  await dialog.getByLabel("Note").fill("Home loan");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Record updated")).toBeVisible();
  await expect(row).toContainText("Home loan");
});

test("AT-5.3 lent ৳5,000, record ৳5,000 received → moves to Settled; toast '<name>: fully settled'", async ({
  page,
  user,
}) => {
  const { methods } = await seedOptions(user.id);
  await seedDebt(user.id, {
    person: "Rakib",
    amount: "5000",
    date: addDays(todayInDhaka(), -10),
    methodId: methods.bKash,
  });

  await page.goto("/debts");
  const card = page.getByRole("article", { name: "You lent: Rakib" });
  const modal = await openHistory(page, card, "Rakib · You lent");
  await modal.getByRole("button", { name: "Record money received" }).click();
  const dialog = page.getByRole("dialog", { name: "Money received from Rakib" });
  await expect(dialog).toContainText("Remaining: ৳5,000. This is counted as money back in.");
  await expect(dialog.getByLabel("Received in")).toHaveText("bKash");
  await dialog.getByLabel("Amount (৳)").fill("5000");
  await dialog.getByRole("button", { name: "Record" }).click();

  await expect(page.getByText("Rakib: fully settled")).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByRole("tab", { name: "Settled" }).click();
  await expect(page).toHaveURL(/tab=settled/);
  const settled = page.getByRole("article", { name: "You lent: Rakib" });
  await expect(settled).toContainText("Settled");
  const settledModal = await openHistory(page, settled, "Rakib · You lent");
  await expect(settledModal.getByTestId("debt-record")).toHaveCount(1);
  await expect(settledModal.getByRole("button", { name: "Record money received" })).toHaveCount(0);
});

test("AT-5.5 old loan, box unticked → /transactions row 'not counted', excluded from Money back in", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, {
    kind: "LOAN",
    person: "BRAC Bank",
    amount: "200000",
    date: today,
    ratePct: "11",
    tenureMonths: 24,
    countsInTotals: false,
  });
  await seedDebt(user.id, { kind: "BORROWED", person: "Tania", amount: "3000", date: today });

  await page.goto("/transactions");
  const row = page.getByTestId("ledger-row").filter({ hasText: "Loan from BRAC Bank" });
  await expect(row).toContainText("not counted");
  const totals = page.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("Money back in৳3,000");
});

test("FR-5.4 Pay 1 EMI pre-fills the EMI and shows the interest share; FR-5.6 history edit and delete", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, {
    kind: "LOAN",
    person: "IDLC",
    amount: "10000",
    date: addDays(today, -40),
    ratePct: "10",
    tenureMonths: 12,
    interestMethod: "REDUCING", // Pay 1 EMI follows the loan's saved method
  });

  await page.goto("/debts");
  const card = page.getByRole("article", { name: "Loan: IDLC" });
  await expect(card.getByRole("button", { name: "View history (1)" })).toBeVisible();
  const modal = await openHistory(page, card, "IDLC · Loan");
  await modal.getByRole("button", { name: "Pay 1 EMI" }).click();
  const dialog = page.getByRole("dialog", { name: "Payment to IDLC" });
  await expect(dialog.getByLabel("Amount (৳)")).toHaveValue("879.16");
  await expect(dialog).toContainText(
    "Remaining: ৳10,550. This is counted as money out. About 5% of each installment is interest",
  );
  await dialog.getByLabel("Note (optional)").fill("November EMI");
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("৳879 recorded")).toBeVisible();
  await expect(modal.getByTestId("debt-record-remaining")).toHaveText("৳9,671");

  const payments = modal.getByTestId("debt-payment");
  await expect(payments).toHaveCount(1);
  await expect(payments.first()).toContainText("Installment paid · Today");
  await expect(payments.first()).toContainText("November EMI");
  await expect(modal.getByTestId("debt-opening")).toContainText("Loan received");
  await expect(modal).toContainText("Installment paid ৳879 of ৳10,550");
  await expect(modal).toContainText("৳9,671 left");

  await payments
    .first()
    .getByRole("button", { name: /Actions for Installment paid/ })
    .click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit payment" });
  await edit.getByLabel("Amount (৳)").fill("1000");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Payment updated")).toBeVisible();
  await expect(modal.getByTestId("debt-record-remaining")).toHaveText("৳9,550");

  await payments
    .first()
    .getByRole("button", { name: /Actions for Installment paid/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete payment?" });
  await expect(confirm).toContainText("৳1,000 on Today for IDLC");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Payment removed")).toBeVisible();
  await expect(modal.getByTestId("debt-record-remaining")).toHaveText("৳10,550");

  // The card behind the modal follows (Radix hides it from role queries while open).
  await modal.getByRole("button", { name: "Close" }).click();
  await expect(card.getByTestId("debt-remaining")).toHaveText("৳10,550");
  await expect(card.getByRole("button", { name: "View history (1)" })).toBeVisible();
});

test("FR-2.11 a payment row on /transactions opens the payment editor and can be deleted", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  const debt = await seedDebt(user.id, { person: "Rakib", amount: "5000", date: today });
  await testDb.debtPayment.create({
    data: {
      debtId: debt.id,
      userId: user.id,
      amount: "2000",
      date: new Date(`${today}T00:00:00Z`),
    },
  });

  await page.goto("/transactions");
  const row = page.getByTestId("ledger-row").filter({ hasText: "Rakib paid back" });
  await row.getByRole("button", { name: "Actions for Rakib paid back" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit payment" });
  await expect(dialog.getByLabel("Amount (৳)")).toHaveValue("2000");
  await expect(dialog).toContainText("Remaining: ৳3,000");
  await dialog.getByLabel("Amount (৳)").fill("2500");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Payment updated")).toBeVisible();
  await expect(row).toContainText("+৳2,500");

  await row.getByRole("button", { name: "Actions for Rakib paid back" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete payment?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("Payment removed")).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("AT-5.8 records of one person and kind share a card; history modal lists each record", async ({
  page,
  user,
}) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, { person: "Rakib", amount: "1000", date: addDays(today, -5) });
  await seedDebt(user.id, { person: "Rakib", amount: "2000", date: today, note: "Bike" });
  await seedDebt(user.id, { kind: "BORROWED", person: "Rakib", amount: "500", date: today });

  await page.goto("/debts");
  await expect(page.getByTestId("debt-card")).toHaveCount(2);
  const lent = page.getByRole("article", { name: "You lent: Rakib" });
  await expect(lent.getByTestId("debt-card-sub")).toHaveText("2 records");
  await expect(lent.getByTestId("debt-remaining")).toHaveText("৳3,000");
  await expect(lent).toContainText("to receive");
  const borrowed = page.getByRole("article", { name: "You borrowed: Rakib" });
  await expect(borrowed.getByTestId("debt-remaining")).toHaveText("৳500");

  const modal = await openHistory(page, lent, "Rakib · You lent");
  await expect(modal).toContainText("2 records");
  const records = modal.getByTestId("debt-record");
  await expect(records).toHaveCount(2);
  // FR-5.6: latest record first (today's ৳2,000, then the one from 5 days ago).
  await expect(records.nth(0)).toContainText("Bike");
  await expect(records.nth(0)).toContainText("৳2,000");
  await expect(records.nth(1)).toContainText("৳1,000");
  await expect(modal.getByTestId("debt-opening")).toHaveCount(2);

  await modal.getByRole("button", { name: "Close" }).click();
  await expect(modal).toHaveCount(0);
});

test("AT-5.9 search by name or note, kept across tabs; tiles ignore it", async ({ page, user }) => {
  await seedOptions(user.id);
  const today = todayInDhaka();
  await seedDebt(user.id, { person: "Rakib", amount: "1000", date: today });
  await seedDebt(user.id, { person: "Karim", amount: "2000", date: today, note: "House rent" });
  await seedDebt(user.id, { kind: "BORROWED", person: "Tania", amount: "700", date: today });

  await page.goto("/debts");
  await page.getByRole("searchbox", { name: "Search" }).fill("RENT");
  await expect(page).toHaveURL(/[?&]q=RENT/);
  await expect(page.getByTestId("debt-card")).toHaveCount(1);
  await expect(page.getByRole("article", { name: "You lent: Karim" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Others owe you" })).toContainText("৳3,000");

  await page.getByRole("tab", { name: "Borrowed" }).click();
  await expect(page).toHaveURL(/tab=borrowed/);
  await expect(page).toHaveURL(/q=RENT/);
  await expect(page.getByText('No records match "RENT".')).toBeVisible();

  await page.getByRole("searchbox", { name: "Search" }).fill("tan");
  await expect(page.getByRole("article", { name: "You borrowed: Tania" })).toBeVisible();
});
