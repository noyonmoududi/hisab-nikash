import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "AI assistant · HisabNikash" };

// Placeholder from T1.2; T7.4 builds the real page.
export default async function AssistantPage() {
  await requireUser();
  return (
    <PagePlaceholder
      title={"AI assistant"}
      description={"Ask about your own spending in English, বাংলা or Banglish."}
    />
  );
}
