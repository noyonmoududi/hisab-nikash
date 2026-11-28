import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { NewExpenseButton } from "@/features/expenses/components/NewExpenseButton";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Transactions · HisabNikash" };

// Placeholder from T1.2 with the T2.1 "+ Expense" button (FR-2.1); T2.2 builds the real page.
export default async function TransactionsPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title="Transactions"
      description="Every expense, plus money moved for lending, loans and savings. Newest first."
      actions={<NewExpenseButton />}
    />
  );
}
