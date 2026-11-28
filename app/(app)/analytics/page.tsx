import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Analytics · HisabNikash" };

// Placeholder from T1.2; T6.2 builds the real page.
export default async function AnalyticsPage() {
  await requireUser();
  return (
    <PagePlaceholder title="Analytics" description="Trends and breakdowns of your spending." />
  );
}
