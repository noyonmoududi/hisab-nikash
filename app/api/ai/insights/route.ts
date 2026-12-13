import { insightsMessage, insightsSystem } from "@/features/ai/analysis-prompts";
import { getSettings } from "@/features/settings/queries";
import { aiEnabled, getProvider } from "@/lib/ai";
import { aiErrorResponse } from "@/lib/ai/errors";
import { streamText } from "@/lib/ai/run";
import { getAiSnapshot } from "@/lib/ai/snapshot";
import { requireUser } from "@/lib/auth/require-user";
import { crossSite } from "@/lib/auth/same-origin";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 08 FR-8.8–FR-8.10; task T7.3. `POST /api/ai/insights` → the month's snapshot goes to
// the main model and its markdown streams back as plain UTF-8 text. Errors before the stream
// starts (quota, BR-8.4) are JSON `{ message }` with a 4xx/5xx status.

export async function POST(request: Request) {
  const user = await requireUser();
  if (crossSite(request)) return Response.json({ message: "Not allowed." }, { status: 403 });
  if (!aiEnabled()) return Response.json({ message: "Not found" }, { status: 404 });

  try {
    const today = todayInDhaka();
    const [snapshot, settings] = await Promise.all([
      getAiSnapshot(user.id, today),
      getSettings(user.id),
    ]);
    const stream = await streamText(getProvider(), {
      userId: user.id,
      feature: "insights",
      tier: "main",
      system: insightsSystem(snapshot, settings.aiLang),
      messages: [{ role: "user", content: insightsMessage(snapshot) }],
      maxTokens: 2048,
      effort: "low",
      signal: request.signal,
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
