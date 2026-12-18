import { describe, expect, test } from "vitest";

import { parseBackupFile } from "@/features/backup/parse";
import { buildImportTemplate } from "@/features/backup/template";

// Spec 10 FR-10.6; AT-10.6 (pure part: the template is a valid backup as downloaded).

describe("buildImportTemplate (FR-10.6)", () => {
  test("AT-10.6 restoring the template unchanged is valid; _readme is dropped", () => {
    const result = parseBackupFile(JSON.parse(JSON.stringify(buildImportTemplate())));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(1);
    expect(result.backup).not.toHaveProperty("_readme");
  });

  test("no settings and none of the default categories or methods beyond the examples", () => {
    const t = buildImportTemplate();
    expect(t).not.toHaveProperty("settings");
    // Only the example names, which match the user's own "Food" and "Cash" on restore.
    expect(t.categories).toEqual([{ id: "category-1", name: "Food" }]);
    expect(t.methods).toEqual([{ id: "method-1", name: "Cash" }]);
  });

  test("one example row per section, with only the required fields", () => {
    const t = buildImportTemplate();
    for (const key of [
      "categories",
      "methods",
      "people",
      "expenses",
      "budgets",
      "budgetOverrides",
      "goals",
      "goalEntries",
      "debts",
      "payments",
    ] as const) {
      expect(t[key], key).toHaveLength(1);
    }
    expect(Object.keys(t.expenses![0]!)).toEqual(["id", "amount", "date", "categoryId"]);
    expect(Object.keys(t.debts![0]!)).toEqual(["id", "kind", "personId", "amount", "date"]);
    expect(Object.keys(t.goals![0]!)).toEqual(["id", "name", "target"]);
    expect(t._readme.length).toBeGreaterThan(0);
  });
});
