import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Settings · HisabNikash" };

// Placeholder from T1.2; T3.1 builds the real page.
export default async function SettingsPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title={"Settings"}
      description={
        "Set your preferences and edit the lists that appear in every form: categories, payment methods and people."
      }
    />
  );
}
