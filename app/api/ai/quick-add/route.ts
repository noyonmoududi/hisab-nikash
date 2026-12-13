import {
  RECORD_ENTRIES_SCHEMA,
  normaliseEntries,
  quickAddRequest,
  recordEntries,
  type QuickAddResponse,
} from "@/features/ai/quick-add";
import { quickAddSystem } from "@/features/ai/quick-add-prompt";
import { quickAddContext } from "@/features/ai/queries";
import { aiEnabled, getProvider } from "@/lib/ai";
import { aiErrorResponse } from "@/lib/ai/errors";
import { askJson } from "@/lib/ai/run";
import { requireUser } from "@/lib/auth/require-user";
import { crossSite } from "@/lib/auth/same-origin";
import { todayInDhaka } from "@/lib/domain/dates";

// Spec 08 FR-8.1–FR-8.5; task T7.2. `POST /api/ai/quick-add` with `{ text }` → the model reads
// the note (structured output `record_entries`, fast tier), the server normalises it onto the
// user's own lists and answers `{ entries, skippedIncome }`. Nothing is written here: the user
// confirms in the dialog and `applyQuickAddEntries` writes (BR-8.2).

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const user = await requireUser();
  if (crossSite(request)) return Response.json({ message: "Not allowed." }, { status: 403 });
  if (!aiEnabled()) return Response.json({ message: "Not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const input = quickAddRequest.safeParse(body);
  if (!input.success) {
    return Response.json(
      { message: input.error.issues[0]?.message ?? "Type what you spent." },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const today = todayInDhaka();
    const ctx = await quickAddContext(user.id, today);
    const raw = await askJson(getProvider(), {
      userId: user.id,
      feature: "quick-add",
      tier: "fast",
      system: quickAddSystem(today, ctx),
      user: input.data.text,
      name: "record_entries",
      schema: RECORD_ENTRIES_SCHEMA,
      parse: recordEntries,
      maxTokens: 2048,
      effort: "low",
    });
    const result = normaliseEntries(raw, {
      today,
      categories: ctx.categories,
      methods: ctx.methods,
      defaultMethodId: ctx.defaultMethodId,
    });
    const body: QuickAddResponse = { ...result, today, money: ctx.money };
    return Response.json(body, { headers: NO_STORE });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
