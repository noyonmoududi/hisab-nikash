import "server-only";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

// Spec 01, step 5: upsert the User by firebaseUid; on first sign-in also create
// UserSettings, 14 default categories, 6 default methods and set Cash as the default
// method, all in one transaction. "First sign-in" = the user has no UserSettings yet.
// (prisma/seed.ts keeps its own copy of these lists for the seed user.)

export const DEFAULT_CATEGORIES: ReadonlyArray<{ name: string; color: string }> = [
  { name: "Food", color: "#2f7fb5" },
  { name: "Groceries", color: "#e07b39" },
  { name: "Transport", color: "#3aa676" },
  { name: "Rent", color: "#c9505b" },
  { name: "Utilities", color: "#8a6bc4" },
  { name: "Mobile & Internet", color: "#c9a227" },
  { name: "Shopping", color: "#3fb0b8" },
  { name: "Health", color: "#d16aa5" },
  { name: "Education", color: "#6f8a3a" },
  { name: "Entertainment", color: "#7a7f8c" },
  { name: "Family", color: "#b8664a" },
  { name: "Gifts & Charity", color: "#4d6fd1" },
  { name: "Personal care", color: "#9c8b6e" },
  { name: "Other", color: "#5a9e9a" },
];

export const DEFAULT_METHODS: ReadonlyArray<string> = [
  "Cash",
  "bKash",
  "Nagad",
  "Rocket",
  "Bank",
  "Card",
];

const DEFAULT_METHOD = "Cash";

type Identity = { firebaseUid: string; email: string | null };

async function ensureUserOnce({ firebaseUid, email }: Identity) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { firebaseUid },
      update: email ? { email } : {},
      create: { firebaseUid, email },
      select: { id: true, settings: { select: { userId: true } } },
    });
    if (user.settings) return { id: user.id, created: false };

    await tx.category.createMany({
      data: DEFAULT_CATEGORIES.map((c, i) => ({
        userId: user.id,
        name: c.name,
        color: c.color,
        sortOrder: i,
      })),
      skipDuplicates: true,
    });
    await tx.paymentMethod.createMany({
      data: DEFAULT_METHODS.map((name, i) => ({ userId: user.id, name, sortOrder: i })),
      skipDuplicates: true,
    });
    const cash = await tx.paymentMethod.findUniqueOrThrow({
      where: { userId_name: { userId: user.id, name: DEFAULT_METHOD } },
      select: { id: true },
    });
    await tx.userSettings.create({ data: { userId: user.id, defaultMethodId: cash.id } });

    return { id: user.id, created: true };
  });
}

/** Returns the User id; `created` is true when the defaults were just created. */
export async function ensureUser(identity: Identity): Promise<{ id: string; created: boolean }> {
  try {
    return await ensureUserOnce(identity);
  } catch (error) {
    // Two first sign-ins racing (e.g. two tabs): one wins on a unique constraint; retry once.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return ensureUserOnce(identity);
    }
    throw error;
  }
}
