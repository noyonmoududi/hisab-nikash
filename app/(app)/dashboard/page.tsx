import { SignOutButton } from "@/features/auth/components/SignOutButton";
import { requireUser } from "@/lib/auth/require-user";

// Placeholder for T1.1 (auth). T1.2 adds the app shell and account menu; T6.1 builds the
// real dashboard and the welcome banner (FR-6.8).
export default async function DashboardPage() {
  const user = await requireUser();
  const firstName = user.name?.split(" ")[0] ?? user.email ?? "there";

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Hi, {firstName}</h1>
      <p className="text-muted-foreground">The dashboard is coming soon.</p>
      <div>
        <SignOutButton />
      </div>
    </main>
  );
}
