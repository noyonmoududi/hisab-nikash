import { describe, expect, test } from "vitest";

import { cn } from "@/lib/utils";

// T0.3 sample: proves Vitest runs, resolves the `@/` alias and type-checks.
describe("harness", () => {
  test("resolves @/ imports", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });
});
