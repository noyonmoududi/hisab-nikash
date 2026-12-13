import { z } from "zod";

// POST /api/auth/session body (spec 01, Data & API).
export const sessionRequestSchema = z
  .object({
    idToken: z.string().min(1).max(8192),
  })
  .strict();
export type SessionRequest = z.infer<typeof sessionRequestSchema>;

// Email/password form on /login. Firebase enforces the real password rules.
export const emailSignInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});
export type EmailSignIn = z.infer<typeof emailSignInSchema>;

export const emailSignUpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Use a password with at least 6 characters."),
});
export type EmailSignUp = z.infer<typeof emailSignUpSchema>;

export const resetPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});
export type ResetPassword = z.infer<typeof resetPasswordSchema>;
