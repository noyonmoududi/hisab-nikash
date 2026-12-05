import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatAssistant } from "@/features/ai/components/ChatAssistant";
import { aiEnabled } from "@/lib/ai/client";
import { requireUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "AI assistant · HisabNikash" };

// Spec 08 Chat assistant FR-8.15–FR-8.17; task T7.4. The chat runs in the client; history is
// client state only, and every question goes to `POST /api/ai/chat`.
export default async function AssistantPage() {
  await requireUser();
  if (!aiEnabled()) notFound(); // BR-8.5
  return <ChatAssistant />;
}
