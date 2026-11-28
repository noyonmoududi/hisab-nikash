import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Savings · HisabNikash" };

// Placeholder from T1.2; T4.2 builds the real page.
export default async function SavingsPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title={"Savings"}
      description={
        "Goals you're putting money aside for, and how much you move into them each month."
      }
    />
  );
}
