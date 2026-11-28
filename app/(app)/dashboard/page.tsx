import type { Metadata } from "next";

import { PagePlaceholder } from "@/components/shell/PagePlaceholder";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Dashboard · HisabNikash" };

// Placeholder from T1.2; T6.1 builds the real page.
export default async function DashboardPage() {
  await requireUser();
  return <PagePlaceholder title="Dashboard" description="This month at a glance." />;
}
