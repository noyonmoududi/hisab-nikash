import { describe, expect, test } from "vitest";

import { listGoals, monthlyGoalNet } from "@/features/savings/queries";

import { testDb } from "../../helpers/db";
import { seedUser } from "../helpers";

// Spec 04 UI, data & API: `listGoals`, `monthlyGoalNet`; FR-4.5, FR-4.7, FR-4.8, BR-4.3.

const TODAY = "2026-11-29";

async function goal(userId: string, name = "Fund") {
  return testDb.goal.create({ data: { userId, name, target: "10000.00" } });
}

async function entry(
  userId: string,
  goalId: string,
  amount: string,
  date: string,
  isOpening = false,
) {
  return testDb.goalEntry.create({
    data: { userId, goalId, amount, date: new Date(`${date}T00:00:00Z`), isOpening },
  });
}

describe("monthlyGoalNet", () => {
  test("FR-4.8 six months oldest first, net per month, openings and other users left out", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const g = await goal(a.id);
    await entry(a.id, g.id, "9000.00", "2026-11-01", true); // BR-4.3 opening
    await entry(a.id, g.id, "2000.00", "2026-11-03");
    await entry(a.id, g.id, "-500.00", "2026-11-20");
    await entry(a.id, g.id, "-1000", "2026-09-10");
    await entry(a.id, g.id, "3000", "2026-06-30");
    await entry(a.id, g.id, "4000.00", "2026-05-31"); // before the window
    await entry(a.id, g.id, "4000.00", "2026-12-01"); // after the window
    const other = await goal(b.id);
    await entry(b.id, other.id, "7777.00", "2026-11-10");

    expect(await monthlyGoalNet(a.id, 6, TODAY)).toEqual([
      { month: "2026-06", net: "3000" },
      { month: "2026-07", net: "0" },
      { month: "2026-08", net: "0" },
      { month: "2026-09", net: "-1000" },
      { month: "2026-10", net: "0" },
      { month: "2026-11", net: "1500" },
    ]);
  });
});

describe("listGoals", () => {
  test("saved is summed per goal; entries newest first; only the user's goals", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    const g1 = await goal(a.id, "Phone");
    const g2 = await goal(a.id, "Trip");
    await entry(a.id, g1.id, "1000.00", "2026-11-01", true);
    await entry(a.id, g1.id, "-250.50", "2026-11-20");
    await entry(a.id, g1.id, "500.00", "2026-11-10");
    await goal(b.id, "Not mine");

    const goals = await listGoals(a.id);

    expect(goals.map((g) => [g.name, g.saved, g.added, g.withdrawn])).toEqual([
      ["Phone", "1249.5", "1500", "250.5"],
      ["Trip", "0", "0", "0"],
    ]);
    expect(goals[0]!.entries.map((e) => [e.date, e.amount, e.isOpening])).toEqual([
      ["2026-11-20", "-250.5", false],
      ["2026-11-10", "500", false],
      ["2026-11-01", "1000", true],
    ]);
    expect(goals[1]!.id).toBe(g2.id);
  });
});
