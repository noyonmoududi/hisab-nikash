"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { NOT_FOUND, UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/auth/require-user";
import { prisma } from "@/lib/db";

import { settingsPatch } from "./schema";

// Spec 09 › General preferences; Actions `updateSettings(partial)`; Revalidates
// `revalidatePath('/', 'layout')`. CLAUDE.md hard rules 1–5.

export async function updateSettings(raw: unknown): Promise<ActionResult> {
  const user = await requireUser(); // outside try: its redirect must reach Next.js
  const parsed = settingsPatch.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).filter(
        (entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
      ),
    );
    return { ok: false, message: "That setting can't be saved.", fieldErrors };
  }
  const patch = parsed.data;

  try {
    if (patch.defaultMethodId) {
      const owned = await prisma.paymentMethod.count({
        where: { id: patch.defaultMethodId, userId: user.id },
      });
      if (owned !== 1) return NOT_FOUND;
    }
    await prisma.userSettings.upsert({
      where: { userId: user.id },
      update: patch,
      create: { userId: user.id, ...patch },
    });
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    const requestId = randomUUID();
    console.error(
      JSON.stringify({
        level: "error",
        action: "updateSettings",
        requestId,
        userId: user.id,
        error: String(error),
      }),
    );
    return { ok: false, message: UNEXPECTED_ERROR_MESSAGE };
  }
}
