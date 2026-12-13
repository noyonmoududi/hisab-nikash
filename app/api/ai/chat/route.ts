import { chatRequestSchema, chatWindow } from "@/features/ai/chat";
import { chatSystem } from "@/features/ai/chat-prompt";
import { getSettings } from "@/features/settings/queries";
import { aiEnabled, getProvider } from "@/lib/ai";
import { aiErrorResponse } from "@/lib/ai/errors";
import { streamChat } from "@/lib/ai/run";
import { aiTools } from "@/lib/ai/tools";
import { requireUser } from "@/lib/auth/require-user";
import { crossSite } from "@/lib/auth/same-origin";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 08 FR-8.15–FR-8.17; task T7.4. `POST /api/ai/chat` with `{ messages }` (client-held
// history) → the last 20 turns go to the main tier with the read-only tools, which run for the
// session user only (AT-8.5, AT-8.6). The answer streams back as plain UTF-8 text. Errors before
// the stream starts (bad input, quota, BR-8.4) are JSON `{ message }` with a 4xx/5xx status.

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const user = await requireUser();
  if (crossSite(request)) return Response.json({ message: "Not allowed." }, { status: 403 });
  if (!aiEnabled()) return Response.json({ message: "Not found" }, { status: 404 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const today = todayInDhaka();
    const settings = await getSettings(user.id);
    const stream = await streamChat(getProvider(), {
      userId: user.id,
      system: chatSystem(today, settings.aiLang),
      messages: chatWindow(parsed.data.messages),
      tools: aiTools(user.id, today),
      effort: "low",
      signal: request.signal,
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
