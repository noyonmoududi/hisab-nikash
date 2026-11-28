import { describe, expect, test } from "vitest";

import { authErrorMessage } from "@/lib/auth/auth-errors";

const err = (code: string) => Object.assign(new Error(code), { code });

describe("authErrorMessage (FR-1.7)", () => {
  test("wrong password / unknown account", () => {
    for (const code of ["auth/wrong-password", "auth/invalid-credential", "auth/user-not-found"]) {
      expect(authErrorMessage(err(code))).toBe("Wrong email or password.");
    }
  });

  test("account exists with another provider", () => {
    expect(authErrorMessage(err("auth/account-exists-with-different-credential"))).toBe(
      "Sign in with Google for this email.",
    );
  });

  test("popup closed", () => {
    expect(authErrorMessage(err("auth/popup-closed-by-user"))).toBe(
      "The sign-in window was closed. Try again.",
    );
    expect(authErrorMessage(err("auth/cancelled-popup-request"))).toBe(
      "The sign-in window was closed. Try again.",
    );
  });

  test("too many attempts", () => {
    expect(authErrorMessage(err("auth/too-many-requests"))).toBe(
      "Too many attempts. Wait a few minutes and try again.",
    );
  });

  test("sign-up errors", () => {
    expect(authErrorMessage(err("auth/email-already-in-use"))).toMatch(/already exists/);
    expect(authErrorMessage(err("auth/weak-password"))).toMatch(/at least 6/);
  });

  test("unknown and non-Firebase errors get a generic message", () => {
    expect(authErrorMessage(err("auth/something-new"))).toBe("Something went wrong. Try again.");
    expect(authErrorMessage(new Error("boom"))).toBe("Something went wrong. Try again.");
    expect(authErrorMessage("nope")).toBe("Something went wrong. Try again.");
  });
});
