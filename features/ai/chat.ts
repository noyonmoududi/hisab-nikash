import { z } from "zod";

// Spec 08 Chat assistant FR-8.15–FR-8.17; task T7.4. Pure parts shared by the /assistant page and
// `POST /api/ai/chat`: the request schema, the history window and the starter suggestions.
// History lives in client state only (FR-8.15); the server re-validates whatever it is sent.

/** FR-8.15: only the last 20 turns (messages) go to the model. */
export const CHAT_HISTORY_TURNS = 20;
export const CHAT_MESSAGE_MAX = 2000;
/** The client may send a longer history; the server trims it. Caps the request body. */
export const CHAT_REQUEST_MESSAGES_MAX = 200;

/** FR-8.15: five starter suggestions, copy from the design prototype. */
export const CHAT_STARTERS = [
  "How much did I spend on food this month?",
  "Where can I cut back?",
  "Who still owes me money?",
  "Will I hit my savings goals on time?",
  "Gotomash er sathe ei mash er tulona koro",
] as const;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(CHAT_MESSAGE_MAX * 4), // assistant answers can be long; trimmed below
});

export const chatRequestSchema = z
  .object({
    messages: z.array(chatMessageSchema).min(1).max(CHAT_REQUEST_MESSAGES_MAX),
  })
  .superRefine((value, ctx) => {
    const last = value.messages.at(-1);
    if (!last) return; // .min(1) already failed
    if (last.role !== "user") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "The last message must be the user's" });
    } else if (!last.content.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Type a message" });
    } else if (last.content.length > CHAT_MESSAGE_MAX) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Message is too long" });
    }
  });

export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;

/**
 * The messages sent to the model: the last `CHAT_HISTORY_TURNS`, with empty ones (a stopped or
 * failed answer) dropped, neighbours of the same role merged so roles alternate, and leading
 * assistant messages removed so the window starts with the user.
 */
export function chatWindow(messages: ChatMessage[]): ChatMessage[] {
  const merged: ChatMessage[] = [];
  for (const m of messages) {
    const content = m.content.trim();
    if (!content) continue;
    const prev = merged.at(-1);
    if (prev && prev.role === m.role) prev.content = `${prev.content}\n\n${content}`;
    else merged.push({ role: m.role, content });
  }
  const window = merged.slice(-CHAT_HISTORY_TURNS);
  while (window.length && window[0]!.role !== "user") window.shift();
  return window;
}
