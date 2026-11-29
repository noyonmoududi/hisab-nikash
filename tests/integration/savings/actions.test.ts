import { revalidatePath } from "next/cache";
import { describe, expect, test, vi } from "vitest";

import {
  addGoalEntry,
  createGoal,
  deleteGoal,
  deleteGoalEntry,
  updateGoal,
  updateGoalEntry,
} from "@/features/savings/actions";
import { listGoals, monthlyGoalNet } from "@/features/savings/queries";
import { requireUser } from "@/lib/auth/require-user";
import { todayInDhaka } from "@/lib/domain/dates";

import { testDb } from "../../helpers/db";
import { actAs, seedUser, type SeededUser } from "../helpers";

// Spec 04 FR-4.1–4.3, FR-4.5, BR-4.1, BR-4.2, BR-4.6, BR-4.7; AT-4.1, AT-4.2.
// CLAUDE.md hard rules 1–6.

const NOT_FOUND = { ok: false, message: "Not found" };
const today = () => todayInDhaka();

async function goalWith(user: SeededUser, saved: number) {
  actAs(user);
  const created = await createGoal({
    name: "Emergency fund",
    target: 150000,
    openingAmount: saved || undefined,
    openingIsPre: false,
  });
  if (!created.ok) throw new Error(created.message);
  return created.data.id;
}

async function entries(goalId: string) {
  const rows = await testDb.goalEntry.findMany({ where: { goalId }, orderBy: { id: "asc" } });
  return rows.map((r) => r.amount.toString());
}

describe("createGoal", () => {
  test("AT-4.1 ৳10,000 already saved, box ticked → saved ৳10,000; saved this month ৳0", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createGoal({
      name: "Emergency fund",
      target: "150000",
      deadline: "",
      openingAmount: "10000",
      openingIsPre: true,
    });

    expect(result.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const [goal] = await listGoals(a.id);
    expect(goal).toMatchObject({ name: "Emergency fund", target: "150000", saved: "10000" });
    expect(goal!.deadline).toBeNull();
    expect(goal!.entries).toMatchObject([{ amount: "10000", date: today(), isOpening: true }]);
    const nets = await monthlyGoalNet(a.id, 6, today());
    expect(nets.at(-1)).toEqual({ month: today().slice(0, 7), net: "0" });
    for (const path of ["/savings", "/transactions", "/dashboard"]) {
      expect(revalidatePath).toHaveBeenCalledWith(path);
    }
  });

  test("box unticked → the opening entry counts this month", async () => {
    const a = await seedUser("a");
    actAs(a);
    await createGoal({ name: "Phone", target: 30000, openingAmount: 5000, openingIsPre: false });

    const nets = await monthlyGoalNet(a.id, 6, today());
    expect(nets.at(-1)!.net).toBe("5000");
  });

  test("no opening amount → no entry; deadline stored", async () => {
    const a = await seedUser("a");
    actAs(a);
    await createGoal({ name: "Trip", target: 50000, deadline: "2027-06-30", openingIsPre: true });

    const [goal] = await listGoals(a.id);
    expect(goal).toMatchObject({ deadline: "2027-06-30", saved: "0", entries: [] });
  });

  test("BR-4.1 blank name and target ≤ 0 → field errors, nothing written", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await createGoal({ name: "  ", target: 0, openingIsPre: true });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.name?.[0]).toBe("Give the goal a name.");
      expect(result.fieldErrors?.target?.[0]).toBe("Enter a target above zero.");
    }
    expect(await testDb.goal.count()).toBe(0);
  });
});

describe("updateGoal / deleteGoal", () => {
  test("FR-4.2 edits name, target and date; a blank date clears it", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 1000);
    await updateGoal(id, { name: "Bike", target: 90000, deadline: "2027-01-31" });
    let [goal] = await listGoals(a.id);
    expect(goal).toMatchObject({ name: "Bike", target: "90000", deadline: "2027-01-31" });

    await updateGoal(id, { name: "Bike", target: 90000, deadline: "" });
    [goal] = await listGoals(a.id);
    expect(goal!.deadline).toBeNull();
    expect(goal!.saved).toBe("1000");
  });

  test("BR-4.6 deleting a goal deletes its entries", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 1000);
    await addGoalEntry({ goalId: id, direction: "in", amount: 500, date: today(), methodId: null });

    expect(await deleteGoal(id)).toEqual({ ok: true, data: undefined });
    expect(await testDb.goal.count()).toBe(0);
    expect(await testDb.goalEntry.count()).toBe(0);
  });

  test("another user's goal → Not found, unchanged", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await goalWith(a, 1000);

    actAs(b);
    expect(await updateGoal(id, { name: "Mine", target: 1 })).toEqual(NOT_FOUND);
    expect(await deleteGoal(id)).toEqual(NOT_FOUND);
    expect(await deleteGoal("not-an-id")).toEqual(NOT_FOUND);
    const row = await testDb.goal.findUniqueOrThrow({ where: { id } });
    expect(row.name).toBe("Emergency fund");
  });
});

describe("addGoalEntry", () => {
  test("FR-4.3 adds money and withdraws with a method", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 0);

    const add = await addGoalEntry({
      goalId: id,
      direction: "in",
      amount: "1000",
      date: today(),
      methodId: a.methods.bKash,
    });
    const out = await addGoalEntry({
      goalId: id,
      direction: "out",
      amount: 400,
      date: today(),
      methodId: a.methods.Cash,
    });

    expect(add.ok && out.ok).toBe(true);
    expect(await entries(id)).toEqual(["1000", "-400"]);
    const [goal] = await listGoals(a.id);
    expect(goal!.saved).toBe("600");
    expect(goal!.entries[0]).toMatchObject({ methodName: expect.any(String) });
  });

  test("AT-4.2 goal with ৳5,000, withdraw ৳6,000 → error; nothing saved", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 5000);
    vi.mocked(revalidatePath).mockClear();
    const result = await addGoalEntry({
      goalId: id,
      direction: "out",
      amount: 6000,
      date: today(),
      methodId: a.methods.Cash,
    });

    expect(result).toEqual({ ok: false, message: "You only have ৳5,000 in this goal." });
    expect(await entries(id)).toEqual(["5000"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("BR-4.2 withdrawing exactly the saved amount is allowed", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 5000);
    const result = await addGoalEntry({
      goalId: id,
      direction: "out",
      amount: 5000,
      date: today(),
      methodId: null,
    });
    expect(result.ok).toBe(true);
  });

  test("concurrent withdrawals can't overdraw the goal", async () => {
    const a = await seedUser("a");
    const id = await goalWith(a, 5000);
    const withdraw = () =>
      addGoalEntry({ goalId: id, direction: "out", amount: 3000, date: today(), methodId: null });

    const results = await Promise.all([withdraw(), withdraw()]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const [goal] = await listGoals(a.id);
    expect(goal!.saved).toBe("2000");
  });

  test("another user's goal or method → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const id = await goalWith(a, 0);

    actAs(b);
    expect(
      await addGoalEntry({ goalId: id, direction: "in", amount: 1, date: today(), methodId: null }),
    ).toEqual(NOT_FOUND);

    const own = await goalWith(b, 0);
    expect(
      await addGoalEntry({
        goalId: own,
        direction: "in",
        amount: 1,
        date: today(),
        methodId: a.methods.Cash,
      }),
    ).toEqual(NOT_FOUND);
    expect(await testDb.goalEntry.count()).toBe(0);
  });
});

describe("updateGoalEntry / deleteGoalEntry", () => {
  async function goalWithMoves(user: SeededUser) {
    const id = await goalWith(user, 0);
    const dep = await addGoalEntry({
      goalId: id,
      direction: "in",
      amount: 5000,
      date: today(),
      methodId: null,
    });
    const wd = await addGoalEntry({
      goalId: id,
      direction: "out",
      amount: 3000,
      date: today(),
      methodId: null,
    });
    if (!dep.ok || !wd.ok) throw new Error("seed failed");
    return { id, deposit: dep.data.id, withdrawal: wd.data.id };
  }

  test("BR-4.2 editing a withdrawal adds its own amount back first", async () => {
    const a = await seedUser("a");
    const g = await goalWithMoves(a);
    const fields = { direction: "out", date: today(), methodId: null } as const;

    expect((await updateGoalEntry(g.withdrawal, { ...fields, amount: 5000 })).ok).toBe(true);
    expect(await updateGoalEntry(g.withdrawal, { ...fields, amount: 5001 })).toEqual({
      ok: false,
      message: "You only have ৳5,000 in this goal.",
    });
    expect(await entries(g.id)).toEqual(["5000", "-5000"]);
  });

  test("BR-4.7 a deposit can't be lowered or deleted below what was withdrawn", async () => {
    const a = await seedUser("a");
    const g = await goalWithMoves(a);
    const message = "That would take the goal below ৳0. Change its withdrawals first.";

    expect(
      await updateGoalEntry(g.deposit, {
        direction: "in",
        amount: 2000,
        date: today(),
        methodId: null,
      }),
    ).toEqual({ ok: false, message });
    expect(await deleteGoalEntry(g.deposit)).toEqual({ ok: false, message });
    expect(await entries(g.id)).toEqual(["5000", "-3000"]);

    expect(
      (
        await updateGoalEntry(g.deposit, {
          direction: "in",
          amount: 3000,
          date: "2026-01-15",
          methodId: a.methods.Nagad,
        })
      ).ok,
    ).toBe(true);
    const row = await testDb.goalEntry.findUniqueOrThrow({ where: { id: g.deposit } });
    expect(row.date.toISOString().slice(0, 10)).toBe("2026-01-15");
    expect(row.methodId).toBe(a.methods.Nagad);
  });

  test("deleting a withdrawal puts the money back", async () => {
    const a = await seedUser("a");
    const g = await goalWithMoves(a);

    expect(await deleteGoalEntry(g.withdrawal)).toEqual({ ok: true, data: undefined });
    const [goal] = await listGoals(a.id);
    expect(goal!.saved).toBe("5000");
  });

  test("an opening entry keeps isOpening and can't become a withdrawal", async () => {
    const a = await seedUser("a");
    actAs(a);
    const created = await createGoal({
      name: "Fund",
      target: 1000,
      openingAmount: 800,
      openingIsPre: true,
    });
    if (!created.ok) throw new Error(created.message);
    const [opening] = await testDb.goalEntry.findMany({ where: { goalId: created.data.id } });

    const fields = { amount: 900, date: today(), methodId: null };
    expect((await updateGoalEntry(opening!.id, { ...fields, direction: "out" })).ok).toBe(false);
    expect((await updateGoalEntry(opening!.id, { ...fields, direction: "in" })).ok).toBe(true);
    const row = await testDb.goalEntry.findUniqueOrThrow({ where: { id: opening!.id } });
    expect(row.isOpening).toBe(true);
    expect(row.amount.toString()).toBe("900");
  });

  test("another user's entry → Not found, unchanged", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const g = await goalWithMoves(a);

    actAs(b);
    expect(
      await updateGoalEntry(g.deposit, {
        direction: "in",
        amount: 1,
        date: today(),
        methodId: null,
      }),
    ).toEqual(NOT_FOUND);
    expect(await deleteGoalEntry(g.withdrawal)).toEqual(NOT_FOUND);
    expect(await entries(g.id)).toEqual(["5000", "-3000"]);
  });
});
