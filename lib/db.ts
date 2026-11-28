import "server-only";

import { PrismaClient } from "@prisma/client";

// One Prisma client per process. In dev, Next.js hot reload re-evaluates modules,
// so the client is cached on globalThis to avoid opening new connection pools.
// The app uses the pooled DATABASE_URL; migrations use DIRECT_URL (spec 10).

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
