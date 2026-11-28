import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Lent, borrowed & loans · HisabNikash" };

// Placeholder from T1.2; T5.1 builds the real page.
export default async function DebtsPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title={"Lent, borrowed & loans"}
      description={"Who owes you, who you owe, and loan repayments."}
    />
  );
}
