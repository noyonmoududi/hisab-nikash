import { randomUUID } from "node:crypto";

import { vi } from "vitest";

import { requireUser, type SessionUser } from "@/lib/auth/require-user";
import { ensureUser } from "@/lib/auth/first-sign-in";

import { testDb } from "../helpers/db";

export type SeededUser = SessionUser & {
  categories: Record<string, string>; // name → id
  methods: Record<string, string>; // name → id
};

/** A user with the real first-sign-in defaults (14 categories, 6 methods, settings). */
export async function seedUser(label = "user"): Promise<SeededUser> {
  const firebaseUid = `${label}-${randomUUID()}`;
  const email = `${label}-${randomUUID()}@test.local`;
  const { id } = await ensureUser({ firebaseUid, email });
  const [categories, methods] = await Promise.all([
    testDb.category.findMany({ where: { userId: id }, select: { id: true, name: true } }),
    testDb.paymentMethod.findMany({ where: { userId: id }, select: { id: true, name: true } }),
  ]);
  return {
    id,
    firebaseUid,
    email,
    name: null,
    photoUrl: null,
    categories: Object.fromEntries(categories.map((c) => [c.name, c.id])),
    methods: Object.fromEntries(methods.map((m) => [m.name, m.id])),
  };
}

/** Makes `requireUser()` return `user` for the following calls. */
export function actAs(user: SessionUser): void {
  vi.mocked(requireUser).mockResolvedValue(user);
}
