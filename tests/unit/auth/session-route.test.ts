import { beforeEach, describe, expect, test, vi } from "vitest";

// Plan T8.2 security review: login CSRF on POST /api/auth/session (NFR-3). A cross-site page
// could submit a text/plain form whose body happens to be valid JSON and sign the victim's
// browser into the attacker's account. These requests must be refused before any token work.

const verifyIdToken = vi.fn();
const createSessionCookie = vi.fn();
const setCookie = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/firebase-admin", () => ({
  adminAuth: () => ({ verifyIdToken, createSessionCookie, revokeRefreshTokens: vi.fn() }),
}));
vi.mock("@/lib/auth/first-sign-in", () => ({ ensureUser: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ getSessionUser: vi.fn(async () => null) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: setCookie, delete: vi.fn() }),
}));

const { POST } = await import("@/app/api/auth/session/route");

const post = (headers: Record<string, string>, body: string) =>
  POST(
    new Request("http://localhost:3002/api/auth/session", {
      method: "POST",
      headers: { host: "localhost:3002", ...headers },
      body,
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  verifyIdToken.mockResolvedValue({ uid: "u1", email: "a@b.c", auth_time: Date.now() / 1000 });
  createSessionCookie.mockResolvedValue("session-cookie");
});

describe("POST /api/auth/session", () => {
  test("same-origin JSON with a fresh token → sets the session cookie", async () => {
    const res = await post(
      { origin: "http://localhost:3002", "content-type": "application/json" },
      JSON.stringify({ idToken: "token" }),
    );
    expect(res.status).toBe(200);
    expect(setCookie).toHaveBeenCalledOnce();
  });

  test("cross-site Origin → 403, token never checked, no cookie", async () => {
    const res = await post(
      { origin: "https://evil.example", "content-type": "application/json" },
      JSON.stringify({ idToken: "attacker-token" }),
    );
    expect(res.status).toBe(403);
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  test("text/plain form body shaped like JSON → 415, no cookie", async () => {
    const res = await post(
      { "content-type": "text/plain" },
      '{"idToken":"attacker-token","x":"="}',
    );
    expect(res.status).toBe(415);
    expect(verifyIdToken).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  test("unknown keys in the body → 400 (strict schema)", async () => {
    const res = await post(
      { "content-type": "application/json" },
      JSON.stringify({ idToken: "token", x: "=" }),
    );
    expect(res.status).toBe(400);
    expect(setCookie).not.toHaveBeenCalled();
  });
});
