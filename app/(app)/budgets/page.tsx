import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Budgets · HisabNikash" };

// Placeholder from T1.2; T4.1 builds the real page.
export default async function BudgetsPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title={"Budgets"}
      description={
        "Monthly limits per category. Bars turn amber near the limit and dark when you go over."
      }
    />
  );
}
