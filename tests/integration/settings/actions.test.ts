import { revalidatePath } from "next/cache";
import { describe, expect, test } from "vitest";

import { getExpenseFormOptions } from "@/features/expenses/queries";
import { updateSettings } from "@/features/settings/actions";
import { getSettings } from "@/features/settings/queries";
import { requireUser } from "@/lib/auth/require-user";

import { testDb } from "../../helpers/db";
import { actAs, seedUser } from "../helpers";

// Spec 09 › General preferences; AT-9.4, AT-9.5. CLAUDE.md hard rules 1–5.

describe("updateSettings", () => {
  test("AT-9.4 default method → bKash: new expense form pre-selects bKash", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await updateSettings({ defaultMethodId: a.methods.bKash });

    expect(result.ok).toBe(true);
    expect(requireUser).toHaveBeenCalled();
    const options = await getExpenseFormOptions(a.id);
    expect(options.defaultMethodId).toBe(a.methods.bKash);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  test("AT-9.5 number format → international reaches the money settings", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await updateSettings({ numberFormat: "INTL" });

    expect(result.ok).toBe(true);
    const options = await getExpenseFormOptions(a.id);
    expect(options.money).toEqual({ currency: "৳", numberFormat: "INTL" });
  });

  test("updates only the given field; blank currency is stored as ৳", async () => {
    const a = await seedUser("a");
    actAs(a);

    expect((await updateSettings({ currency: "Tk" })).ok).toBe(true);
    expect((await updateSettings({ alertPct: 90 })).ok).toBe(true);
    expect((await updateSettings({ aiLang: "BN" })).ok).toBe(true);
    let settings = await getSettings(a.id);
    expect(settings).toMatchObject({
      currency: "Tk",
      numberFormat: "LAKH",
      defaultMethodId: a.methods.Cash,
      alertPct: 90,
      aiLang: "BN",
    });

    expect((await updateSettings({ currency: "  " })).ok).toBe(true);
    settings = await getSettings(a.id);
    expect(settings.currency).toBe("৳");
  });

  test("another user's method id → Not found, nothing written", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await updateSettings({ defaultMethodId: a.methods.bKash });

    expect(result).toEqual({ ok: false, message: "Not found" });
    const row = await testDb.userSettings.findUniqueOrThrow({ where: { userId: b.id } });
    expect(row.defaultMethodId).toBe(b.methods.Cash);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("invalid input → field errors, nothing written", async () => {
    const a = await seedUser("a");
    actAs(a);

    const result = await updateSettings({ alertPct: 65, currency: "TOOLONG" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.alertPct).toBeDefined();
      expect(result.fieldErrors?.currency).toBeDefined();
    }
    const row = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    expect(row.alertPct).toBe(80);
    expect(row.currency).toBe("৳");
  });

  test("ignores a smuggled userId: only the session user's settings change", async () => {
    const a = await seedUser("a");
    const b = await seedUser("b");
    actAs(b);

    const result = await updateSettings({ numberFormat: "INTL", userId: a.id });

    expect(result.ok).toBe(false);
    const rowA = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    expect(rowA.numberFormat).toBe("LAKH");
  });

  test("creates the settings row when it is missing", async () => {
    const a = await seedUser("a");
    await testDb.userSettings.delete({ where: { userId: a.id } });
    actAs(a);

    const result = await updateSettings({ numberFormat: "INTL" });

    expect(result.ok).toBe(true);
    const row = await testDb.userSettings.findUniqueOrThrow({ where: { userId: a.id } });
    expect(row.numberFormat).toBe("INTL");
  });
});

describe("getSettings", () => {
  test("falls back to the defaults when the settings row is missing", async () => {
    const a = await seedUser("a");
    await testDb.userSettings.delete({ where: { userId: a.id } });

    expect(await getSettings(a.id)).toEqual({
      currency: "৳",
      numberFormat: "LAKH",
      defaultMethodId: null,
      alertPct: 80,
      aiLang: "EN",
    });
  });
});
