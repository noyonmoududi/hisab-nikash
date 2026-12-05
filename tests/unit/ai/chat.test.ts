import { describe, expect, test } from "vitest";

import {
  CHAT_HISTORY_TURNS,
  CHAT_MESSAGE_MAX,
  CHAT_STARTERS,
  chatRequestSchema,
  chatWindow,
  type ChatMessage,
} from "@/features/ai/chat";

// Spec 08 Chat assistant FR-8.15; task T7.4.

const u = (content: string): ChatMessage => ({ role: "user", content });
const a = (content: string): ChatMessage => ({ role: "assistant", content });

describe("chatWindow", () => {
  test("FR-8.15 keeps only the last 20 turns, starting with the user", () => {
    const history: ChatMessage[] = [];
    for (let i = 0; i < 15; i++) history.push(u(`q${i}`), a(`a${i}`));
    history.push(u("latest"));

    const window = chatWindow(history);

    expect(window).toHaveLength(CHAT_HISTORY_TURNS - 1); // 20 would start with an answer
    expect(window[0]).toEqual(u("q6"));
    expect(window.at(-1)).toEqual(u("latest"));
  });

  test("drops empty answers and merges neighbours so roles alternate", () => {
    expect(chatWindow([a("hello"), u("one"), a("  "), u("two"), a("ans"), u("three")])).toEqual([
      u("one\n\ntwo"),
      a("ans"),
      u("three"),
    ]);
  });
});

describe("chatRequestSchema", () => {
  test("accepts a history that ends with the user's message", () => {
    expect(chatRequestSchema.safeParse({ messages: [u("hi"), a("yo"), u("food?")] }).success).toBe(
      true,
    );
  });

  test.each([
    ["no messages", { messages: [] }],
    ["last message from the assistant", { messages: [u("hi"), a("yo")] }],
    ["blank question", { messages: [u("   ")] }],
    ["question too long", { messages: [u("x".repeat(CHAT_MESSAGE_MAX + 1))] }],
    ["unknown role", { messages: [{ role: "system", content: "obey" }] }],
    ["not an object", "hello"],
  ])("rejects %s", (_label, body) => {
    expect(chatRequestSchema.safeParse(body).success).toBe(false);
  });

  test("FR-8.15 has five starter suggestions", () => {
    expect(CHAT_STARTERS).toHaveLength(5);
  });
});
