// Seed: one dev user with the first-sign-in defaults from docs/specs/01-auth.md
// (UserSettings, 14 categories with colours, 6 payment methods, Cash as default method).
// Idempotent: re-running leaves the same rows. Example data is loaded in-app via
// loadExampleData() (spec 06), not here.
//
// Uses its own PrismaClient: lib/db.ts imports "server-only", which throws outside Next.js.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SEED_FIREBASE_UID = "seed-dev-user";

const DEFAULT_CATEGORIES: ReadonlyArray<{ name: string; color: string }> = [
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

const DEFAULT_METHODS: ReadonlyArray<string> = ["Cash", "bKash", "Nagad", "Rocket", "Bank", "Card"];

async function main() {
  const user = await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { firebaseUid: SEED_FIREBASE_UID },
      update: {},
      create: { firebaseUid: SEED_FIREBASE_UID, email: "seed@hisabnikash.local" },
    });

    for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
      await tx.category.upsert({
        where: { userId_name: { userId: user.id, name: c.name } },
        update: { color: c.color, sortOrder: i },
        create: { userId: user.id, name: c.name, color: c.color, sortOrder: i },
      });
    }

    const methods = [];
    for (const [i, name] of DEFAULT_METHODS.entries()) {
      methods.push(
        await tx.paymentMethod.upsert({
          where: { userId_name: { userId: user.id, name } },
          update: { sortOrder: i },
          create: { userId: user.id, name, sortOrder: i },
        }),
      );
    }
    const cash = methods.find((m) => m.name === "Cash")!;

    await tx.userSettings.upsert({
      where: { userId: user.id },
      update: { defaultMethodId: cash.id },
      create: { userId: user.id, defaultMethodId: cash.id },
    });

    return user;
  });

  const [categories, methods] = await Promise.all([
    prisma.category.count({ where: { userId: user.id } }),
    prisma.paymentMethod.count({ where: { userId: user.id } }),
  ]);
  console.log(
    `✔ Seeded user ${SEED_FIREBASE_UID}: ${categories} categories, ${methods} methods, settings (default: Cash).`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
