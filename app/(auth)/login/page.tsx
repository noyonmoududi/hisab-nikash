import type { Metadata } from "next";

import { LoginForm } from "@/features/auth/components/LoginForm";
import { safeNextPath } from "@/lib/auth/safe-next";

// Public page: no requireUser(). Middleware sends signed-in users to /dashboard (FR-1.1).

export const metadata: Metadata = { title: "Sign in · HisabNikash" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <LoginForm next={safeNextPath(typeof next === "string" ? next : null)} />
    </main>
  );
}
