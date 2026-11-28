// FR-1.7: Firebase Auth error codes → friendly messages. Pure, used by the login form.

const GENERIC = "Something went wrong. Try again.";

const MESSAGES: Record<string, string> = {
  "auth/wrong-password": "Wrong email or password.",
  "auth/invalid-credential": "Wrong email or password.",
  "auth/invalid-login-credentials": "Wrong email or password.",
  "auth/user-not-found": "Wrong email or password.",
  "auth/account-exists-with-different-credential": "Sign in with Google for this email.",
  "auth/popup-closed-by-user": "The sign-in window was closed. Try again.",
  "auth/cancelled-popup-request": "The sign-in window was closed. Try again.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/weak-password": "Use a password with at least 6 characters.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
};

export function authErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export function authErrorMessage(error: unknown): string {
  const code = authErrorCode(error);
  return (code && MESSAGES[code]) || GENERIC;
}
